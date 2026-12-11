import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import multer from 'multer';
import * as archiverNs from 'archiver';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  buildGstClientExcelTemplateBuffer,
  generateSampleGstFile,
  GstImportManager,
  parseGstClientExcelBuffer,
  type ServerGstDatasetType,
} from './server/gstImportEngine';
import {
  buildReconciledPair,
  buildReconciliationExcelBuffer,
  buildSampleReconciliationPair,
  DEFAULT_ENGINE_RULES,
  runGstReconciliationEngine,
} from './server/gstReconciliationEngine';
import {
  buildExceptionAnalysisExcelBuffer,
  buildItcAnalysisExcelBuffer,
  type ExceptionExportPayload,
  type ItcExportPayload,
} from './server/gstAnalyticsExport';
import {
  buildSampleGstr1Pair,
  runGstr1ReconciliationEngine,
} from './server/gstr1ReconciliationEngine';
import {
  buildGstr1ReconciliationExcelBuffer,
  buildGstr3bComparisonExcelBuffer,
  type Gstr3bExportPayload,
} from './server/gstReturnComparisonExport';
import {
  ALLOWED_GST_REPORT_KINDS,
  buildBrandedGstReportExcelBuffer,
  buildBrandedGstReportPdfBuffer,
  detectSafeImageBuffer,
  type ResolvedImageAsset,
} from './server/gstReportExportEngine';
import { runGstAiAssistant } from './server/gstAiAssistant';
import type {
  GstInvoiceRecord,
  GstMatchCorrection,
  GstNormalizedRowPreview,
  Gstr1ReconciliationResult,
  Gstr1ReconciliationRules,
  GstReconciliationResult,
  GstReconciliationRules,
  GstReportExportPayload,
} from './src/types/index.js';

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const METADATA_DIR = path.resolve(DATA_DIR, 'metadata');
const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');
const SHARES_FILE = path.resolve(METADATA_DIR, 'shares.json');
const TOTP_STORE_FILE = path.resolve(METADATA_DIR, 'totp_store.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(METADATA_DIR, { recursive: true });
fs.mkdirSync(BACKUPS_DIR, { recursive: true });

const gstImportManager = new GstImportManager(DATA_DIR);

// Load public Firebase Web API key for token verification via Firebase Auth REST API
interface FirebaseAppletConfig {
  apiKey: string;
  projectId: string;
  firestoreDatabaseId?: string;
}

let firebaseConfig: FirebaseAppletConfig = { apiKey: '', projectId: '' };
try {
  const configPath = path.resolve(ROOT_DIR, 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseAppletConfig;
  }
} catch (err) {
  console.error('Failed to read firebase-applet-config.json:', err);
}

// Shared Gemini AI server-side client
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// ============================================================================
// AUTHENTICATION MIDDLEWARE (VERIFIES FIREBASE ID TOKENS SERVER-SIDE)
// ============================================================================

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
}

interface AuthedRequest extends Request {
  user?: VerifiedUser;
}

const tokenCache = new Map<string, { user: VerifiedUser; expiresAt: number }>();

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedUser | null> {
  if (!idToken || !firebaseConfig.apiKey) return null;
  const cacheKey = crypto.createHash('sha256').update(idToken).digest('hex');
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{
        localId: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
      }>;
    };
    const u = data.users?.[0];
    if (!u || !u.localId || !u.email) return null;

    const verified: VerifiedUser = {
      uid: u.localId,
      email: u.email.toLowerCase(),
      emailVerified: Boolean(u.emailVerified),
      displayName: u.displayName || u.email.split('@')[0],
    };

    // Bounded cache cleanup
    if (tokenCache.size > 500) {
      const now = Date.now();
      for (const [k, v] of tokenCache.entries()) {
        if (v.expiresAt <= now) tokenCache.delete(k);
      }
    }
    tokenCache.set(cacheKey, { user: verified, expiresAt: Date.now() + 2 * 60 * 1000 });
    return verified;
  } catch {
    return null;
  }
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const user = await verifyFirebaseIdToken(token);
  if (!user || !user.emailVerified) {
    res.status(401).json({ error: 'Invalid or unverified authentication token.' });
    return;
  }
  req.user = user;
  next();
}

// ============================================================================
// SAFE FILE STORAGE HELPERS & SHARE REGISTRY
// ============================================================================

const ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.png', '.jpg', '.jpeg', '.webp',
  '.xlsx', '.xls', '.csv', '.docx', '.doc', '.txt',
]);

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'general';
}

function sanitizeFileName(raw: string): string {
  const base = path.basename(raw).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 140) || 'document.bin';
}

function resolveConfinedPath(relativeStoragePath: string): string | null {
  if (!relativeStoragePath || typeof relativeStoragePath !== 'string') return null;
  const cleaned = relativeStoragePath.replace(/^\/+/, '');
  const resolved = path.resolve(UPLOADS_DIR, cleaned);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

interface ShareRecord {
  token: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  clientId: string;
  documentId: string;
  createdBy: string;
  createdByEmail: string;
  createdAt: string;
  expiresAt: string;
  allowDownload: boolean;
  revoked: boolean;
}

function loadShares(): ShareRecord[] {
  try {
    if (!fs.existsSync(SHARES_FILE)) return [];
    const raw = fs.readFileSync(SHARES_FILE, 'utf-8');
    return JSON.parse(raw) as ShareRecord[];
  } catch {
    return [];
  }
}

function saveShares(shares: ShareRecord[]): void {
  fs.writeFileSync(SHARES_FILE, JSON.stringify(shares, null, 2), 'utf-8');
}

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25MB max per file
    files: 10,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error(`Unsupported file type (${ext}). Allowed: PDF, Images, Excel, CSV, Word, TXT.`));
      return;
    }
    cb(null, true);
  },
});

// ============================================================================
// EXPRESS APPLICATION & API ROUTES
// ============================================================================

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // --------------------------------------------------------------------------
  // 1. PERSISTENT FILE UPLOAD (STORES ON DISK + RETURNS SHA-256 CHECKSUM)
  // --------------------------------------------------------------------------
  app.post('/api/files/upload', requireAuth, (req: AuthedRequest, res: Response) => {
    uploadMiddleware.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'File upload failed.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No file uploaded.' });
        return;
      }

      try {
        const clientId = sanitizeId(String(req.body.clientId || 'general'));
        const safeName = sanitizeFileName(req.file.originalname);
        const uniquePrefix = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
        const relativePath = `${clientId}/${uniquePrefix}_${safeName}`;
        const targetPath = resolveConfinedPath(relativePath);

        if (!targetPath) {
          res.status(400).json({ error: 'Invalid target storage path.' });
          return;
        }

        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, req.file.buffer);

        const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');

        res.json({
          storagePath: relativePath,
          originalName: req.file.originalname.slice(0, 260),
          fileName: safeName,
          mimeType: req.file.mimetype || 'application/octet-stream',
          fileSize: req.file.size,
          sha256,
        });
      } catch (writeErr) {
        console.error('File write error:', writeErr);
        res.status(500).json({ error: 'Failed to persist uploaded file.' });
      }
    });
  });

  // --------------------------------------------------------------------------
  // 2. DOWNLOAD / PREVIEW STORED FILE (AUTHENTICATED)
  // --------------------------------------------------------------------------
  app.get('/api/files/download', requireAuth, (req: AuthedRequest, res: Response) => {
    const storagePath = String(req.query.storagePath || '');
    const fileName = sanitizeFileName(String(req.query.fileName || 'document'));
    const inline = req.query.inline === 'true';

    const resolved = resolveConfinedPath(storagePath);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found in persistent storage.' });
      return;
    }

    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${fileName}"`
    );
    res.sendFile(resolved);
  });

  // --------------------------------------------------------------------------
  // 3. BULK & CLIENT/FY ZIP EXPORT
  // --------------------------------------------------------------------------
  app.post('/api/files/export-zip', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const { archiveName, items } = req.body as {
        archiveName?: string;
        items?: Array<{ storagePath: string; folderPath?: string; fileName: string }>;
      };

      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'No files selected for ZIP export.' });
        return;
      }

      if (items.length > 200) {
        res.status(400).json({ error: 'Maximum 200 files per ZIP export.' });
        return;
      }

      const safeArchiveName = sanitizeFileName(archiveName || 'LedgerAxis_Export.zip').replace(/\.zip$/i, '') + '.zip';
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${safeArchiveName}"`);

      type ArchiverFn = (format: 'zip', options?: { zlib?: { level?: number } }) => archiverNs.Archiver;
      const createArchive =
        (archiverNs as unknown as { default?: ArchiverFn }).default ||
        (archiverNs as unknown as ArchiverFn);
      const archive = createArchive('zip', { zlib: { level: 6 } });
      archive.on('error', (archErr: Error) => {
        console.error('Archiver error:', archErr);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to generate ZIP archive.' });
        }
      });

      archive.pipe(res);

      let addedCount = 0;
      const usedEntryNames = new Set<string>();

      for (const item of items) {
        const resolved = resolveConfinedPath(item.storagePath);
        if (!resolved || !fs.existsSync(resolved)) continue;

        const cleanFolder = (item.folderPath || '')
          .split('/')
          .map((seg) => seg.replace(/[^a-zA-Z0-9._ -]/g, '_').trim())
          .filter(Boolean)
          .join('/');

        let entryName = cleanFolder
          ? `${cleanFolder}/${sanitizeFileName(item.fileName)}`
          : sanitizeFileName(item.fileName);

        let suffix = 1;
        while (usedEntryNames.has(entryName)) {
          const ext = path.extname(entryName);
          const base = entryName.slice(0, entryName.length - ext.length);
          entryName = `${base}_${suffix}${ext}`;
          suffix++;
        }
        usedEntryNames.add(entryName);

        archive.file(resolved, { name: entryName });
        addedCount++;
      }

      if (addedCount === 0) {
        archive.append(
          'No physical files were available on disk for the selected records.\n',
          { name: 'README.txt' }
        );
      }

      await archive.finalize();
    } catch (err) {
      console.error('ZIP export failed:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'ZIP export failed.' });
      }
    }
  });

  // --------------------------------------------------------------------------
  // 4. SEED SAMPLE PHYSICAL FILES (FOR REAL DOWNLOAD/ZIP/OCR ON DEMO DATA)
  // --------------------------------------------------------------------------
  app.post('/api/files/seed-sample', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const { clientId, fileName, content } = req.body as {
        clientId?: string;
        fileName?: string;
        content?: string;
      };
      if (!clientId || !fileName || !content) {
        res.status(400).json({ error: 'clientId, fileName, and content are required.' });
        return;
      }
      const safeClient = sanitizeId(clientId);
      const safeName = sanitizeFileName(fileName);
      const uniquePrefix = `seed_${crypto.randomBytes(4).toString('hex')}`;
      const relativePath = `${safeClient}/${uniquePrefix}_${safeName}`;
      const targetPath = resolveConfinedPath(relativePath);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid path.' });
        return;
      }

      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      const buf = Buffer.from(content, 'utf-8');
      fs.writeFileSync(targetPath, buf);
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

      res.json({
        storagePath: relativePath,
        fileSize: buf.length,
        sha256,
      });
    } catch (err) {
      console.error('Seed file error:', err);
      res.status(500).json({ error: 'Failed to create sample file.' });
    }
  });

  // --------------------------------------------------------------------------
  // 5. SECURE EXPIRING DOCUMENT SHARE LINKS
  // --------------------------------------------------------------------------
  app.post('/api/shares', requireAuth, (req: AuthedRequest, res: Response) => {
    const { storagePath, fileName, mimeType, clientId, documentId, expiresInHours, allowDownload } = req.body as {
      storagePath?: string;
      fileName?: string;
      mimeType?: string;
      clientId?: string;
      documentId?: string;
      expiresInHours?: number;
      allowDownload?: boolean;
    };

    if (!storagePath || !fileName || !clientId || !documentId) {
      res.status(400).json({ error: 'Missing required share fields.' });
      return;
    }

    const resolved = resolveConfinedPath(storagePath);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Target file does not exist.' });
      return;
    }

    const hours = Math.min(Math.max(Number(expiresInHours) || 72, 1), 720);
    const token = crypto.randomBytes(24).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + hours * 3600 * 1000);

    const record: ShareRecord = {
      token,
      storagePath,
      fileName: sanitizeFileName(fileName),
      mimeType: String(mimeType || 'application/octet-stream'),
      clientId: sanitizeId(clientId),
      documentId: sanitizeId(documentId),
      createdBy: req.user!.uid,
      createdByEmail: req.user!.email,
      createdAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      allowDownload: allowDownload !== false,
      revoked: false,
    };

    const shares = loadShares();
    shares.push(record);
    saveShares(shares);

    res.json({
      token: record.token,
      shareUrl: `/api/share/${record.token}`,
      expiresAt: record.expiresAt,
      allowDownload: record.allowDownload,
    });
  });

  app.get('/api/shares/document/:documentId', requireAuth, (req: AuthedRequest, res: Response) => {
    const docId = sanitizeId(String(req.params.documentId || ''));
    const shares = loadShares().filter((s) => s.documentId === docId && !s.revoked);
    res.json({ shares });
  });

  app.post('/api/shares/:token/revoke', requireAuth, (req: AuthedRequest, res: Response) => {
    const token = String(req.params.token || '');
    const shares = loadShares();
    const target = shares.find((s) => s.token === token);
    if (!target) {
      res.status(404).json({ error: 'Share link not found.' });
      return;
    }
    target.revoked = true;
    saveShares(shares);
    res.json({ revoked: true });
  });

  // Public expiring share link resolver (strictly token-gated)
  app.get('/api/share/:token', (req: Request, res: Response) => {
    const token = String(req.params.token || '');
    if (!/^[a-f0-9]{48}$/.test(token)) {
      res.status(404).send('Invalid share link.');
      return;
    }

    const shares = loadShares();
    const record = shares.find((s) => s.token === token);
    if (!record || record.revoked) {
      res.status(404).send('This secure document share link has been revoked or does not exist.');
      return;
    }
    if (new Date(record.expiresAt).getTime() < Date.now()) {
      res.status(410).send('This secure document share link has expired.');
      return;
    }

    const resolved = resolveConfinedPath(record.storagePath);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).send('Shared document file could not be found.');
      return;
    }

    res.setHeader(
      'Content-Disposition',
      `${record.allowDownload ? 'attachment' : 'inline'}; filename="${record.fileName}"`
    );
    res.sendFile(resolved);
  });

  // --------------------------------------------------------------------------
  // 6. EXCEL BULK CLIENT IMPORT & TEMPLATE DOWNLOAD
  // --------------------------------------------------------------------------
  app.get('/api/clients/excel-template', requireAuth, async (_req: AuthedRequest, res: Response) => {
    try {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Clients');
      sheet.columns = [
        { header: 'Client Name', key: 'name', width: 34 },
        { header: 'Entity Type', key: 'entityType', width: 16 },
        { header: 'Category', key: 'category', width: 14 },
        { header: 'PAN', key: 'pan', width: 14 },
        { header: 'TAN', key: 'tan', width: 14 },
        { header: 'CIN', key: 'cin', width: 24 },
        { header: 'GSTIN', key: 'gstin', width: 20 },
        { header: 'State', key: 'state', width: 16 },
        { header: 'Primary Email', key: 'primaryEmail', width: 28 },
        { header: 'Phone', key: 'phone', width: 18 },
        { header: 'City', key: 'city', width: 16 },
        { header: 'Responsible CA', key: 'responsibleCa', width: 22 },
        { header: 'Notes', key: 'notes', width: 36 },
      ];

      sheet.addRow({
        name: 'Aarav Precision Components Pvt Ltd',
        entityType: 'Company',
        category: 'Company',
        pan: 'AAKCA4821F',
        tan: 'MUMA19482B',
        cin: 'U28999MH2021PTC362104',
        gstin: '27AAKCA4821F1Z5',
        state: 'Maharashtra',
        primaryEmail: 'finance@aaravprecision.in',
        phone: '+91 98204 51120',
        city: 'Mumbai',
        responsibleCa: 'CA Neeraj Sharma',
        notes: 'Monthly GSTR-1/3B and statutory audit client',
      });

      sheet.addRow({
        name: 'Dr. Meera Kulkarni',
        entityType: 'Individual',
        category: 'NRI',
        pan: 'BHTPK8219D',
        tan: '',
        cin: '',
        gstin: '',
        state: 'Karnataka',
        primaryEmail: 'meera.kulkarni@example.com',
        phone: '+91 98450 22918',
        city: 'Bengaluru',
        responsibleCa: 'CA Ritu Verma',
        notes: 'NRI capital gains & DTAA filing for FY 2026-27',
      });

      const buffer = await workbook.xlsx.writeBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="LedgerAxis_Client_Import_Template.xlsx"');
      res.send(Buffer.from(buffer));
    } catch (err) {
      console.error('Excel template error:', err);
      res.status(500).json({ error: 'Failed to generate Excel template.' });
    }
  });

  app.post('/api/clients/import-excel', requireAuth, (req: AuthedRequest, res: Response) => {
    uploadMiddleware.single('file')(req, res, async (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Excel upload failed.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Please select an Excel (.xlsx) or CSV file.' });
        return;
      }

      try {
        const ext = path.extname(req.file.originalname).toLowerCase();
        const rawRows: Array<Record<string, string>> = [];

        if (ext === '.csv') {
          const text = req.file.buffer.toString('utf-8').replace(/^\uFEFF/, '');
          const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
          if (lines.length >= 2) {
            const headers = lines[0].split(',').map((h) => h.replace(/^"|"$/g, '').trim());
            for (let i = 1; i < Math.min(lines.length, 201); i++) {
              const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
              const obj: Record<string, string> = {};
              headers.forEach((h, idx) => {
                obj[h] = cols[idx] || '';
              });
              rawRows.push(obj);
            }
          }
        } else {
          const workbook = new ExcelJS.Workbook();
          const arrayBuf = req.file.buffer.buffer.slice(
            req.file.buffer.byteOffset,
            req.file.buffer.byteOffset + req.file.buffer.byteLength
          ) as ArrayBuffer;
          await workbook.xlsx.load(arrayBuf);
          const sheet = workbook.worksheets[0];
          if (!sheet) {
            res.status(400).json({ error: 'Workbook contains no sheets.' });
            return;
          }
          const headers: string[] = [];
          sheet.getRow(1).eachCell((cell, colNumber) => {
            headers[colNumber] = String(cell.text || cell.value || '').trim();
          });
          sheet.eachRow((row, rowNumber) => {
            if (rowNumber === 1 || rawRows.length >= 200) return;
            const obj: Record<string, string> = {};
            let hasAny = false;
            row.eachCell((cell, colNumber) => {
              const header = headers[colNumber];
              if (!header) return;
              const val = String(cell.text || cell.value || '').trim();
              if (val) hasAny = true;
              obj[header] = val;
            });
            if (hasAny) rawRows.push(obj);
          });
        }

        const validEntities = new Set(['Individual', 'Proprietorship', 'Partnership', 'LLP', 'Company']);
        const validCategories = new Set(['Individual', 'Business', 'Company', 'Startup', 'NRI', 'Trust', 'HUF']);

        const parsed = rawRows.slice(0, 200).map((row, idx) => {
          const getVal = (...keys: string[]) => {
            for (const k of keys) {
              const foundKey = Object.keys(row).find(
                (rk) => rk.trim().toLowerCase() === k.toLowerCase()
              );
              if (foundKey !== undefined && String(row[foundKey]).trim()) {
                return String(row[foundKey]).trim();
              }
            }
            return '';
          };

          const rawEntity = getVal('Entity Type', 'EntityType', 'Type');
          const rawCategory = getVal('Category', 'Client Category');

          return {
            rowNumber: idx + 2,
            name: getVal('Client Name', 'Name', 'Business Name').slice(0, 160),
            entityType: validEntities.has(rawEntity) ? rawEntity : rawEntity === 'Business' ? 'Proprietorship' : 'Company',
            category: validCategories.has(rawCategory) ? rawCategory : 'Business',
            pan: getVal('PAN', 'PAN Number').toUpperCase().slice(0, 20),
            tan: getVal('TAN', 'TAN Number').toUpperCase().slice(0, 20),
            cin: getVal('CIN', 'CIN / LLPIN').toUpperCase().slice(0, 32),
            gstin: getVal('GSTIN', 'GST Number', 'GST').toUpperCase().slice(0, 20),
            state: getVal('State').slice(0, 80) || 'Maharashtra',
            primaryEmail: getVal('Primary Email', 'Email', 'Contact Email').toLowerCase().slice(0, 160),
            phone: getVal('Phone', 'Mobile', 'Contact Number').slice(0, 32),
            city: getVal('City').slice(0, 80),
            responsibleCaName: getVal('Responsible CA', 'Relationship Manager', 'CA').slice(0, 120) || 'CA Neeraj Sharma',
            notes: getVal('Notes', 'Instructions').slice(0, 1000),
          };
        });

        res.json({
          totalRows: parsed.length,
          rows: parsed,
        });
      } catch (parseErr) {
        console.error('Excel parse error:', parseErr);
        res.status(400).json({ error: 'Could not parse spreadsheet. Please upload an .xlsx or .csv file matching the template.' });
      }
    });
  });

  // --------------------------------------------------------------------------
  // 7. GEMINI AI DOCUMENT OCR, EXTRACTION, QUALITY & MISMATCH VERIFICATION
  // --------------------------------------------------------------------------
  app.post('/api/ai/analyze-document', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const {
        storagePath,
        mimeType,
        fileName,
        expectedClient,
        existingInvoices,
      } = req.body as {
        storagePath?: string;
        mimeType?: string;
        fileName?: string;
        expectedClient?: {
          name?: string;
          pan?: string;
          gstins?: string[];
        };
        existingInvoices?: Array<{ docId: string; fileName: string; invoiceNumber?: string; sha256?: string }>;
      };

      if (!storagePath) {
        res.status(400).json({ error: 'storagePath is required for AI document analysis.' });
        return;
      }

      const resolved = resolveConfinedPath(storagePath);
      if (!resolved || !fs.existsSync(resolved)) {
        res.status(404).json({ error: 'Uploaded file not found on server for OCR analysis.' });
        return;
      }

      const fileBuffer = fs.readFileSync(resolved);
      const ext = path.extname(resolved).toLowerCase();
      const detectedMime = mimeType || 'application/octet-stream';

      const ai = getGeminiClient();

      const systemPrompt =
        'You are a Chartered Accountancy document verification & OCR engine for an Indian CA firm. ' +
        'Analyze the uploaded financial/tax document carefully. Extract exact PAN (10-char format like ABCDE1234F), ' +
        'GSTIN (15-char format like 27ABCDE1234F1Z5), invoice or reference number, document date, total monetary amount, ' +
        'and party/entity name if present. Assess scan clarity (0-100), detect whether the image/scan is blurred or ' +
        'truncated/incomplete, detect if pages appear missing (e.g. "Page 1 of 3" with missing subsequent pages or cut-off totals), ' +
        'classify the document type and CA category (GST, ITR, TDS, Audit, ROC, KYC, Bank, Report, Other), ' +
        'and write a concise 2-sentence audit-ready summary. Return strictly valid JSON matching the schema.';

      const parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> = [];

      if (
        detectedMime.startsWith('image/') ||
        detectedMime === 'application/pdf' ||
        ['.png', '.jpg', '.jpeg', '.webp', '.pdf'].includes(ext)
      ) {
        const safeMime =
          ext === '.pdf'
            ? 'application/pdf'
            : ext === '.png'
              ? 'image/png'
              : ext === '.webp'
                ? 'image/webp'
                : 'image/jpeg';

        parts.push({
          inlineData: {
            mimeType: safeMime,
            data: fileBuffer.toString('base64'),
          },
        });
        parts.push({
          text: `Filename: ${fileName || path.basename(resolved)}. Perform OCR, extract statutory identifiers (PAN, GSTIN, invoice number, date, total amount), evaluate image clarity/completeness/missing pages, and summarize for the CA review team.`,
        });
      } else if (ext === '.xlsx') {
        const wb = new ExcelJS.Workbook();
        const ab = fileBuffer.buffer.slice(
          fileBuffer.byteOffset,
          fileBuffer.byteOffset + fileBuffer.byteLength
        ) as ArrayBuffer;
        await wb.xlsx.load(ab);
        const lines: string[] = [];
        for (const ws of wb.worksheets.slice(0, 3)) {
          lines.push(`--- Sheet: ${ws.name} ---`);
          ws.eachRow((row, rowNum) => {
            if (rowNum > 150) return;
            const vals: string[] = [];
            row.eachCell((cell) => vals.push(String(cell.text || cell.value || '').trim()));
            lines.push(vals.join(', '));
          });
        }
        parts.push({
          text: `Filename: ${fileName || path.basename(resolved)}\nSpreadsheet content:\n${lines.join('\n').slice(0, 14000)}`,
        });
      } else if (ext === '.csv') {
        const csvText = fileBuffer.toString('utf-8').slice(0, 14000);
        parts.push({
          text: `Filename: ${fileName || path.basename(resolved)}\nCSV spreadsheet content:\n${csvText}`,
        });
      } else {
        // Text or Word document best-effort text extraction
        const rawText = fileBuffer
          .toString('utf-8')
          .replace(/[^\x20-\x7E\r\n\t]/g, ' ')
          .replace(/\s+/g, ' ')
          .slice(0, 14000);
        parts.push({
          text: `Filename: ${fileName || path.basename(resolved)}\nExtracted document text:\n${rawText}`,
        });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedType: { type: Type.STRING, description: 'Specific document type, e.g. Tax Invoice, GSTR-3B, PAN Card, Bank Statement, Form 16, TDS Challan, Audit Report' },
              suggestedCategory: { type: Type.STRING, description: 'One of: GST, ITR, TDS, Audit, ROC, KYC, Bank, Report, Other' },
              extractedPan: { type: Type.STRING, description: 'Extracted 10-character PAN or empty string' },
              extractedGstin: { type: Type.STRING, description: 'Extracted 15-character GSTIN or empty string' },
              extractedInvoiceNumber: { type: Type.STRING, description: 'Extracted invoice, voucher, or acknowledgement number or empty string' },
              extractedDate: { type: Type.STRING, description: 'Document or invoice date (YYYY-MM-DD or readable format) or empty string' },
              extractedAmount: { type: Type.STRING, description: 'Total amount with currency symbol if applicable or empty string' },
              extractedPartyName: { type: Type.STRING, description: 'Entity or taxpayer name appearing on the document or empty string' },
              summary: { type: Type.STRING, description: 'Concise 2-sentence audit-ready summary of the document' },
              clarityScore: { type: Type.NUMBER, description: 'Document legibility and scan clarity score from 0 to 100' },
              isBlurred: { type: Type.BOOLEAN, description: 'True if scan or image is blurry, low-resolution, or hard to read' },
              isIncomplete: { type: Type.BOOLEAN, description: 'True if required fields, totals, or signatures are cut off or missing' },
              missingPagesSuspected: { type: Type.BOOLEAN, description: 'True if page numbering or abrupt truncation indicates missing pages' },
              missingPagesNote: { type: Type.STRING, description: 'Explanation if missing pages or truncation is suspected, otherwise empty string' },
              completenessScore: { type: Type.NUMBER, description: 'Overall document completeness score from 0 to 100' },
            },
            required: [
              'detectedType',
              'suggestedCategory',
              'extractedPan',
              'extractedGstin',
              'extractedInvoiceNumber',
              'extractedDate',
              'extractedAmount',
              'extractedPartyName',
              'summary',
              'clarityScore',
              'isBlurred',
              'isIncomplete',
              'missingPagesSuspected',
              'missingPagesNote',
              'completenessScore',
            ],
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as {
        detectedType: string;
        suggestedCategory: string;
        extractedPan: string;
        extractedGstin: string;
        extractedInvoiceNumber: string;
        extractedDate: string;
        extractedAmount: string;
        extractedPartyName: string;
        summary: string;
        clarityScore: number;
        isBlurred: boolean;
        isIncomplete: boolean;
        missingPagesSuspected: boolean;
        missingPagesNote: string;
        completenessScore: number;
      };

      // Cross-check extracted PAN/GSTIN against expected client profile
      const mismatches: string[] = [];
      const extPan = (parsed.extractedPan || '').trim().toUpperCase();
      const expPan = (expectedClient?.pan || '').trim().toUpperCase();
      if (extPan && expPan && extPan !== expPan) {
        mismatches.push(`PAN mismatch: document shows ${extPan}, client record has ${expPan}`);
      }

      const extGstin = (parsed.extractedGstin || '').trim().toUpperCase();
      const expGstins = (expectedClient?.gstins || [])
        .map((g) => g.trim().toUpperCase())
        .filter(Boolean);
      if (extGstin && expGstins.length > 0 && !expGstins.includes(extGstin)) {
        mismatches.push(`GSTIN mismatch: ${extGstin} is not in client's registered GSTINs (${expGstins.join(', ')})`);
      }

      // Check duplicate invoice number against client's existing documents
      let isDuplicate = false;
      let duplicateOfDocId = '';
      const invNorm = (parsed.extractedInvoiceNumber || '').trim().toUpperCase();
      if (invNorm && Array.isArray(existingInvoices)) {
        const dup = existingInvoices.find(
          (item) => (item.invoiceNumber || '').trim().toUpperCase() === invNorm
        );
        if (dup) {
          isDuplicate = true;
          duplicateOfDocId = dup.docId;
        }
      }

      let adjustedCompleteness = Math.min(100, Math.max(0, Math.round(Number(parsed.completenessScore) || 80)));
      if (mismatches.length > 0) adjustedCompleteness = Math.max(20, adjustedCompleteness - 25);
      if (parsed.isBlurred) adjustedCompleteness = Math.max(15, adjustedCompleteness - 20);
      if (parsed.missingPagesSuspected) adjustedCompleteness = Math.max(20, adjustedCompleteness - 20);

      res.json({
        status: 'completed',
        detectedType: String(parsed.detectedType || 'Financial Document').slice(0, 100),
        suggestedCategory: String(parsed.suggestedCategory || 'Other').slice(0, 64),
        extractedPan: extPan.slice(0, 20),
        extractedGstin: extGstin.slice(0, 20),
        extractedInvoiceNumber: String(parsed.extractedInvoiceNumber || '').slice(0, 80),
        extractedDate: String(parsed.extractedDate || '').slice(0, 40),
        extractedAmount: String(parsed.extractedAmount || '').slice(0, 40),
        extractedPartyName: String(parsed.extractedPartyName || '').slice(0, 120),
        summary: String(parsed.summary || '').slice(0, 500),
        clarityScore: Math.min(100, Math.max(0, Math.round(Number(parsed.clarityScore) || 85))),
        isBlurred: Boolean(parsed.isBlurred),
        isIncomplete: Boolean(parsed.isIncomplete),
        missingPagesSuspected: Boolean(parsed.missingPagesSuspected),
        missingPagesNote: String(parsed.missingPagesNote || '').slice(0, 240),
        mismatchDetected: mismatches.length > 0,
        mismatchDetails: mismatches.join('; ').slice(0, 400),
        isDuplicate,
        duplicateOfDocId,
        completenessScore: adjustedCompleteness,
        analyzedAt: new Date().toISOString(),
      });
    } catch (aiErr) {
      console.error('Gemini document analysis error:', aiErr);
      const msg = aiErr instanceof Error ? aiErr.message : 'AI OCR analysis failed.';
      res.status(502).json({ error: msg });
    }
  });

  // --------------------------------------------------------------------------
  // 8. WHATSAPP BUSINESS CLOUD API, EMAIL DISPATCH & WEBHOOKS (A4)
  // --------------------------------------------------------------------------
  const WEBHOOK_EVENTS_FILE = path.resolve(METADATA_DIR, 'whatsapp_webhook_events.json');

  interface WhatsAppWebhookEvent {
    id: string;
    type: 'status' | 'reply';
    providerMessageId: string;
    fromPhone: string;
    status?: 'sent' | 'delivered' | 'read' | 'failed';
    replyText?: string;
    timestamp: string;
  }

  function loadWebhookEvents(): WhatsAppWebhookEvent[] {
    try {
      if (!fs.existsSync(WEBHOOK_EVENTS_FILE)) return [];
      return JSON.parse(fs.readFileSync(WEBHOOK_EVENTS_FILE, 'utf-8')) as WhatsAppWebhookEvent[];
    } catch {
      return [];
    }
  }

  function saveWebhookEvents(events: WhatsAppWebhookEvent[]): void {
    fs.writeFileSync(WEBHOOK_EVENTS_FILE, JSON.stringify(events.slice(-250), null, 2), 'utf-8');
  }

  function normalizePhoneDigits(raw: string): string {
    const digits = String(raw || '').replace(/[^\d]/g, '');
    if (digits.length === 10) return `91${digits}`;
    return digits;
  }

  app.get('/api/communications/status', requireAuth, (_req: AuthedRequest, res: Response) => {
    const whatsappConfigured = Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    );
    const emailConfigured = Boolean(process.env.RESEND_API_KEY);
    const webhookConfigured = Boolean(process.env.WHATSAPP_VERIFY_TOKEN);
    res.json({
      whatsappConfigured,
      emailConfigured,
      webhookConfigured,
      whatsappApiVersion: 'v21.0',
    });
  });

  interface OutboundMessageRequest {
    clientId: string;
    clientName: string;
    channel: 'whatsapp' | 'email';
    recipient: string;
    subject?: string;
    messageBody: string;
    language: 'en' | 'hi' | 'gu';
    consentVerified: boolean;
    metaTemplateName?: string;
    templateParams?: string[];
  }

  app.post('/api/communications/send', requireAuth, async (req: AuthedRequest, res: Response) => {
    const { messages } = req.body as { messages?: OutboundMessageRequest[] };
    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'Provide at least one message to dispatch.' });
      return;
    }
    if (messages.length > 200) {
      res.status(400).json({ error: 'Maximum 200 recipients per batch dispatch.' });
      return;
    }

    const waToken = process.env.WHATSAPP_ACCESS_TOKEN || '';
    const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
    const resendKey = process.env.RESEND_API_KEY || '';
    const emailFrom = process.env.EMAIL_FROM || 'LedgerAxis Practice <notifications@ledgeraxis.in>';

    const results: Array<{
      clientId: string;
      channel: 'whatsapp' | 'email';
      providerMode: 'whatsapp_cloud_api' | 'resend_email' | 'sandbox_preview';
      providerMessageId: string;
      deliveryStatus: 'queued' | 'sent' | 'failed' | 'consent_skipped';
      errorMessage: string;
      waDeepLink?: string;
    }> = [];

    for (const msg of messages) {
      const channel = msg.channel === 'email' ? 'email' : 'whatsapp';
      const bodyText = String(msg.messageBody || '').slice(0, 2500);
      const subjectText = String(msg.subject || 'Update from LedgerAxis CA Firm').slice(0, 200);

      if (channel === 'whatsapp') {
        const digits = normalizePhoneDigits(msg.recipient);
        if (!msg.consentVerified) {
          results.push({
            clientId: String(msg.clientId || ''),
            channel: 'whatsapp',
            providerMode: waToken && waPhoneId ? 'whatsapp_cloud_api' : 'sandbox_preview',
            providerMessageId: '',
            deliveryStatus: 'consent_skipped',
            errorMessage: 'Skipped: WhatsApp Business opt-in consent is not recorded for this client.',
          });
          continue;
        }
        if (digits.length < 10 || digits.length > 15) {
          results.push({
            clientId: String(msg.clientId || ''),
            channel: 'whatsapp',
            providerMode: waToken && waPhoneId ? 'whatsapp_cloud_api' : 'sandbox_preview',
            providerMessageId: '',
            deliveryStatus: 'failed',
            errorMessage: 'Invalid WhatsApp phone number format.',
          });
          continue;
        }

        const waDeepLink = `https://wa.me/${digits}?text=${encodeURIComponent(bodyText)}`;

        if (waToken && waPhoneId) {
          try {
            const langCode = msg.language === 'hi' ? 'hi' : msg.language === 'gu' ? 'gu' : 'en';
            const payload =
              msg.metaTemplateName && /^[a-z0-9_]+$/.test(msg.metaTemplateName)
                ? {
                    messaging_product: 'whatsapp',
                    to: digits,
                    type: 'template',
                    template: {
                      name: msg.metaTemplateName,
                      language: { code: langCode },
                      components:
                        Array.isArray(msg.templateParams) && msg.templateParams.length > 0
                          ? [
                              {
                                type: 'body',
                                parameters: msg.templateParams.slice(0, 8).map((p) => ({
                                  type: 'text',
                                  text: String(p).slice(0, 200),
                                })),
                              },
                            ]
                          : undefined,
                    },
                  }
                : {
                    messaging_product: 'whatsapp',
                    recipient_type: 'individual',
                    to: digits,
                    type: 'text',
                    text: { preview_url: false, body: bodyText },
                  };

            const waResp = await fetch(
              `https://graph.facebook.com/v21.0/${encodeURIComponent(waPhoneId)}/messages`,
              {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${waToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify(payload),
              }
            );
            const waData = (await waResp.json().catch(() => ({}))) as {
              messages?: Array<{ id?: string }>;
              error?: { message?: string };
            };
            if (!waResp.ok) {
              results.push({
                clientId: String(msg.clientId || ''),
                channel: 'whatsapp',
                providerMode: 'whatsapp_cloud_api',
                providerMessageId: '',
                deliveryStatus: 'failed',
                errorMessage: String(waData.error?.message || `WhatsApp API HTTP ${waResp.status}`).slice(0, 300),
                waDeepLink,
              });
            } else {
              results.push({
                clientId: String(msg.clientId || ''),
                channel: 'whatsapp',
                providerMode: 'whatsapp_cloud_api',
                providerMessageId: String(waData.messages?.[0]?.id || ''),
                deliveryStatus: 'sent',
                errorMessage: '',
                waDeepLink,
              });
            }
          } catch (waErr) {
            results.push({
              clientId: String(msg.clientId || ''),
              channel: 'whatsapp',
              providerMode: 'whatsapp_cloud_api',
              providerMessageId: '',
              deliveryStatus: 'failed',
              errorMessage: waErr instanceof Error ? waErr.message.slice(0, 300) : 'WhatsApp dispatch error',
              waDeepLink,
            });
          }
        } else {
          // Official API credentials not configured — record cleanly in sandbox mode with official wa.me launch link
          results.push({
            clientId: String(msg.clientId || ''),
            channel: 'whatsapp',
            providerMode: 'sandbox_preview',
            providerMessageId: `wa_sandbox_${crypto.randomBytes(6).toString('hex')}`,
            deliveryStatus: 'queued',
            errorMessage: '',
            waDeepLink,
          });
        }
      } else {
        // Email channel
        const recipientEmail = String(msg.recipient || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
          results.push({
            clientId: String(msg.clientId || ''),
            channel: 'email',
            providerMode: resendKey ? 'resend_email' : 'sandbox_preview',
            providerMessageId: '',
            deliveryStatus: 'failed',
            errorMessage: 'Invalid recipient email address.',
          });
          continue;
        }

        if (resendKey) {
          try {
            const emResp = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${resendKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: emailFrom,
                to: [recipientEmail],
                subject: subjectText,
                text: bodyText,
              }),
            });
            const emData = (await emResp.json().catch(() => ({}))) as { id?: string; message?: string };
            if (!emResp.ok) {
              results.push({
                clientId: String(msg.clientId || ''),
                channel: 'email',
                providerMode: 'resend_email',
                providerMessageId: '',
                deliveryStatus: 'failed',
                errorMessage: String(emData.message || `Email API HTTP ${emResp.status}`).slice(0, 300),
              });
            } else {
              results.push({
                clientId: String(msg.clientId || ''),
                channel: 'email',
                providerMode: 'resend_email',
                providerMessageId: String(emData.id || ''),
                deliveryStatus: 'sent',
                errorMessage: '',
              });
            }
          } catch (emErr) {
            results.push({
              clientId: String(msg.clientId || ''),
              channel: 'email',
              providerMode: 'resend_email',
              providerMessageId: '',
              deliveryStatus: 'failed',
              errorMessage: emErr instanceof Error ? emErr.message.slice(0, 300) : 'Email dispatch failed',
            });
          }
        } else {
          results.push({
            clientId: String(msg.clientId || ''),
            channel: 'email',
            providerMode: 'sandbox_preview',
            providerMessageId: `em_sandbox_${crypto.randomBytes(6).toString('hex')}`,
            deliveryStatus: 'queued',
            errorMessage: '',
          });
        }
      }
    }

    res.json({ results });
  });

  // Meta WhatsApp Business Cloud API Webhook Verification (GET)
  app.get('/api/webhooks/whatsapp', (req: Request, res: Response) => {
    const mode = String(req.query['hub.mode'] || '');
    const token = String(req.query['hub.verify_token'] || '');
    const challenge = String(req.query['hub.challenge'] || '');
    const expected = process.env.WHATSAPP_VERIFY_TOKEN || '';

    if (
      mode === 'subscribe' &&
      expected &&
      token.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected))
    ) {
      res.status(200).type('text/plain').send(challenge);
      return;
    }
    res.sendStatus(403);
  });

  // Meta WhatsApp Business Cloud API Delivery & Inbound Reply Webhook (POST)
  app.post('/api/webhooks/whatsapp', (req: Request, res: Response) => {
    const appSecret = process.env.WHATSAPP_APP_SECRET || '';
    if (appSecret) {
      const sigHeader = String(req.headers['x-hub-signature-256'] || '');
      const rawBuf = (req as Request & { rawBody?: Buffer }).rawBody;
      if (!sigHeader.startsWith('sha256=') || !rawBuf) {
        res.sendStatus(401);
        return;
      }
      const expectedSig = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBuf).digest('hex');
      if (
        sigHeader.length !== expectedSig.length ||
        !crypto.timingSafeEqual(Buffer.from(sigHeader), Buffer.from(expectedSig))
      ) {
        res.sendStatus(401);
        return;
      }
    }

    try {
      const body = req.body as {
        entry?: Array<{
          changes?: Array<{
            value?: {
              statuses?: Array<{ id?: string; status?: string; recipient_id?: string }>;
              messages?: Array<{ id?: string; from?: string; text?: { body?: string } }>;
            };
          }>;
        }>;
      };
      const existingEvents = loadWebhookEvents();
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          const val = change.value;
          for (const st of val?.statuses || []) {
            if (st.id && st.status && ['sent', 'delivered', 'read', 'failed'].includes(st.status)) {
              existingEvents.push({
                id: crypto.randomBytes(8).toString('hex'),
                type: 'status',
                providerMessageId: String(st.id),
                fromPhone: String(st.recipient_id || ''),
                status: st.status as 'sent' | 'delivered' | 'read' | 'failed',
                timestamp: new Date().toISOString(),
              });
            }
          }
          for (const inbound of val?.messages || []) {
            if (inbound.from && inbound.text?.body) {
              existingEvents.push({
                id: crypto.randomBytes(8).toString('hex'),
                type: 'reply',
                providerMessageId: String(inbound.id || ''),
                fromPhone: String(inbound.from),
                replyText: String(inbound.text.body).slice(0, 800),
                timestamp: new Date().toISOString(),
              });
            }
          }
        }
      }
      saveWebhookEvents(existingEvents);
    } catch (whErr) {
      console.error('WhatsApp webhook parse error:', whErr);
    }
    res.sendStatus(200);
  });

  app.get('/api/communications/webhook-events', requireAuth, (_req: AuthedRequest, res: Response) => {
    res.json({ events: loadWebhookEvents() });
  });

  // --------------------------------------------------------------------------
  // 9. PROFESSIONAL GST PDF INVOICE GENERATOR (A7)
  // --------------------------------------------------------------------------
  app.post('/api/invoices/pdf', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const { invoice, client, firm } = req.body as {
        invoice?: {
          invoiceNumber?: string;
          financialYear?: string;
          issueDate?: string;
          dueDate?: string;
          serviceDescription?: string;
          lineItems?: Array<{
            description: string;
            sacCode?: string;
            quantity?: number;
            rate?: number;
            taxableAmount?: number;
            gstRate?: number;
          }>;
          gstEnabled?: boolean;
          gstRate?: number;
          gstType?: string;
          cgstAmount?: number;
          sgstAmount?: number;
          igstAmount?: number;
          clientGstin?: string;
          placeOfSupply?: string;
          subtotal?: number;
          gstAmount?: number;
          totalAmount?: number;
          creditAdjusted?: number;
          paidAmount?: number;
          payments?: Array<{ date: string; amount: number; method: string; referenceNo?: string }>;
          status?: string;
          notes?: string;
        };
        client?: {
          name?: string;
          entityType?: string;
          pan?: string;
          address?: string;
          city?: string;
          state?: string;
          primaryEmail?: string;
          phone?: string;
        };
        firm?: {
          firmName?: string;
          firmGstin?: string;
          firmPan?: string;
          firmAddress?: string;
          firmCity?: string;
          firmState?: string;
          firmEmail?: string;
          firmPhone?: string;
          bankDetails?: string;
        };
      };

      if (!invoice || !invoice.invoiceNumber) {
        res.status(400).json({ error: 'Invoice payload with invoiceNumber is required.' });
        return;
      }

      const fmtInr = (n: number) =>
        `Rs. ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

      const safeFile = sanitizeFileName(`Invoice_${invoice.invoiceNumber.replace(/[/\\]/g, '-')}.pdf`);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFile}"`);

      const doc = new PDFDocument({ size: 'A4', margin: 44 });
      doc.pipe(res);

      const firmName = firm?.firmName || 'LedgerAxis Chartered Accountants';
      const firmGstin = firm?.firmGstin || '27AADFL4821K1Z8';
      const firmPan = firm?.firmPan || 'AADFL4821K';
      const firmAddr = [firm?.firmAddress || '704 Peninsula Business Park, Lower Parel', firm?.firmCity || 'Mumbai', firm?.firmState || 'Maharashtra']
        .filter(Boolean)
        .join(', ');
      const firmContact = [firm?.firmEmail || 'billing@ledgeraxis.in', firm?.firmPhone || '+91 22 4890 1200']
        .filter(Boolean)
        .join('  |  ');

      const gstActive = invoice.gstEnabled !== false && invoice.gstType !== 'EXEMPT' && (invoice.gstAmount || 0) > 0;

      // Header Banner
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(18).text(firmName, 44, 44);
      doc.fillColor('#475569').font('Helvetica').fontSize(9).text(firmAddr, 44, 67, { width: 310 });
      doc.text(`GSTIN: ${firmGstin}   |   PAN: ${firmPan}`, 44, 82);
      doc.text(firmContact, 44, 95);

      doc.fillColor('#0F766E').font('Helvetica-Bold').fontSize(16)
        .text(gstActive ? 'TAX INVOICE' : 'FEE INVOICE', 370, 44, { align: 'right', width: 180 });
      doc.fillColor('#334155').font('Helvetica').fontSize(9.5);
      doc.text(`Invoice No: ${invoice.invoiceNumber}`, 370, 66, { align: 'right', width: 180 });
      doc.text(`Issue Date: ${invoice.issueDate || '-'}`, 370, 80, { align: 'right', width: 180 });
      doc.text(`Due Date: ${invoice.dueDate || '-'}`, 370, 94, { align: 'right', width: 180 });
      doc.text(`Financial Year: ${invoice.financialYear || '2026-27'}`, 370, 108, { align: 'right', width: 180 });

      doc.moveTo(44, 128).lineTo(551, 128).strokeColor('#CBD5E1').lineWidth(1).stroke();

      // Bill To Box
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8.5).text('BILL TO', 44, 140);
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(11.5).text(client?.name || 'Valued Client', 44, 154);
      doc.fillColor('#334155').font('Helvetica').fontSize(9);
      const clientAddr = [client?.address, client?.city, client?.state].filter(Boolean).join(', ');
      let yCursor = 170;
      if (clientAddr) {
        doc.text(clientAddr, 44, yCursor, { width: 290 });
        yCursor += 14;
      }
      if (client?.pan) {
        doc.text(`Client PAN: ${client.pan}`, 44, yCursor);
        yCursor += 13;
      }
      if (invoice.clientGstin) {
        doc.text(`Client GSTIN: ${invoice.clientGstin}`, 44, yCursor);
        yCursor += 13;
      }
      doc.text(`Place of Supply: ${invoice.placeOfSupply || client?.state || 'Maharashtra'}`, 44, yCursor);

      // Status Box on Right
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8.5).text('INVOICE STATUS', 380, 140, { align: 'right', width: 170 });
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(11)
        .text(String(invoice.status || 'unpaid').replace('_', ' ').toUpperCase(), 380, 154, { align: 'right', width: 170 });
      if (client?.primaryEmail) {
        doc.fillColor('#475569').font('Helvetica').fontSize(9)
          .text(client.primaryEmail, 380, 172, { align: 'right', width: 170 });
      }

      // Line Items Table
      const tableTop = Math.max(225, yCursor + 24);
      doc.rect(44, tableTop, 507, 22).fill('#F1F5F9');
      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(8.5);
      doc.text('#', 50, tableTop + 7, { width: 20 });
      doc.text('Professional Service Description', 72, tableTop + 7, { width: 220 });
      doc.text('SAC', 296, tableTop + 7, { width: 46 });
      doc.text('Qty', 344, tableTop + 7, { width: 30, align: 'right' });
      doc.text('Rate', 378, tableTop + 7, { width: 72, align: 'right' });
      doc.text('Amount', 456, tableTop + 7, { width: 88, align: 'right' });

      const items =
        Array.isArray(invoice.lineItems) && invoice.lineItems.length > 0
          ? invoice.lineItems
          : [
              {
                description: invoice.serviceDescription || 'Chartered Accountancy Professional Services',
                sacCode: '998221',
                quantity: 1,
                rate: Number(invoice.subtotal || 0),
                taxableAmount: Number(invoice.subtotal || 0),
                gstRate: Number(invoice.gstRate || 0),
              },
            ];

      let rowY = tableTop + 28;
      doc.font('Helvetica').fontSize(9).fillColor('#0F172A');
      items.forEach((item, idx) => {
        const taxable = Number(item.taxableAmount ?? (item.quantity || 1) * (item.rate || 0));
        doc.text(String(idx + 1), 50, rowY, { width: 20 });
        doc.text(String(item.description || ''), 72, rowY, { width: 220 });
        doc.text(String(item.sacCode || '998221'), 296, rowY, { width: 46 });
        doc.text(String(item.quantity || 1), 344, rowY, { width: 30, align: 'right' });
        doc.text(fmtInr(Number(item.rate || taxable)), 378, rowY, { width: 72, align: 'right' });
        doc.text(fmtInr(taxable), 456, rowY, { width: 88, align: 'right' });
        rowY += 22;
        doc.moveTo(44, rowY - 4).lineTo(551, rowY - 4).strokeColor('#E2E8F0').lineWidth(0.5).stroke();
      });

      // Totals Block
      let sumY = rowY + 14;
      const drawSummaryRow = (label: string, val: string, bold = false, color = '#0F172A') => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 10 : 9).fillColor(color);
        doc.text(label, 310, sumY, { width: 140, align: 'right' });
        doc.text(val, 456, sumY, { width: 88, align: 'right' });
        sumY += bold ? 18 : 15;
      };

      const subtotal = Number(invoice.subtotal || 0);
      const gstAmt = Number(invoice.gstAmount || 0);
      const total = Number(invoice.totalAmount || subtotal + gstAmt);
      const creditAdj = Number(invoice.creditAdjusted || 0);
      const paid = Number(invoice.paidAmount || 0);
      const balanceDue = Math.max(0, total - creditAdj - paid);

      drawSummaryRow('Taxable Subtotal', fmtInr(subtotal));
      if (gstActive) {
        if (invoice.gstType === 'IGST') {
          drawSummaryRow(`IGST (${invoice.gstRate || 18}%)`, fmtInr(invoice.igstAmount ?? gstAmt));
        } else {
          const halfRate = (invoice.gstRate || 18) / 2;
          const cgst = invoice.cgstAmount ?? gstAmt / 2;
          const sgst = invoice.sgstAmount ?? gstAmt - cgst;
          drawSummaryRow(`CGST (${halfRate}%)`, fmtInr(cgst));
          drawSummaryRow(`SGST (${halfRate}%)`, fmtInr(sgst));
        }
      } else {
        drawSummaryRow('GST (Exempt / N/A)', fmtInr(0), false, '#64748B');
      }

      doc.moveTo(320, sumY - 2).lineTo(551, sumY - 2).strokeColor('#CBD5E1').lineWidth(1).stroke();
      sumY += 6;
      drawSummaryRow('Total Invoice Value', fmtInr(total), true);
      if (creditAdj > 0) {
        drawSummaryRow('Less: Credit Note Adjusted', `- ${fmtInr(creditAdj)}`, false, '#0F766E');
      }
      if (paid > 0) {
        drawSummaryRow('Less: Payments Received', `- ${fmtInr(paid)}`, false, '#047857');
      }
      drawSummaryRow('Balance Payable', fmtInr(balanceDue), true, balanceDue > 0 ? '#B45309' : '#047857');

      // Payment History (if any)
      if (Array.isArray(invoice.payments) && invoice.payments.length > 0 && sumY < 640) {
        sumY += 12;
        doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8.5).text('RECORDED PAYMENTS', 44, sumY);
        sumY += 14;
        doc.font('Helvetica').fontSize(8.5).fillColor('#334155');
        for (const p of invoice.payments.slice(0, 6)) {
          doc.text(
            `${p.date}  |  ${p.method}${p.referenceNo ? ` (Ref: ${p.referenceNo})` : ''}  —  ${fmtInr(p.amount)}`,
            44,
            sumY
          );
          sumY += 13;
        }
      }

      // Bank Details & Signatory
      const footerY = Math.max(sumY + 24, 650);
      doc.moveTo(44, footerY - 10).lineTo(551, footerY - 10).strokeColor('#E2E8F0').lineWidth(0.8).stroke();
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text('BANK DETAILS FOR NEFT / RTGS / UPI', 44, footerY);
      doc.fillColor('#475569').font('Helvetica').fontSize(8.5)
        .text(
          firm?.bankDetails || 'Bank: HDFC Bank, Lower Parel Branch | A/C: 50200048192041 | IFSC: HDFC0000143 | UPI: ledgeraxis@hdfcbank',
          44,
          footerY + 13,
          { width: 320 }
        );
      if (invoice.notes) {
        doc.text(`Notes: ${invoice.notes}`, 44, footerY + 42, { width: 320 });
      }

      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9)
        .text(`For ${firmName}`, 380, footerY, { align: 'right', width: 170 });
      doc.fillColor('#64748B').font('Helvetica').fontSize(8)
        .text('Authorized Signatory (Partner)', 380, footerY + 42, { align: 'right', width: 170 });
      doc.fillColor('#94A3B8').font('Helvetica').fontSize(7.5)
        .text('Computer-generated tax invoice via LedgerAxis Practice Management.', 44, 780, { align: 'center', width: 507 });

      doc.end();
    } catch (pdfErr) {
      console.error('PDF invoice generation error:', pdfErr);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to generate PDF invoice.' });
      }
    }
  });

  // --------------------------------------------------------------------------
  // 10. REAL RFC 6238 TOTP TWO-FACTOR AUTHENTICATION (A9)
  // --------------------------------------------------------------------------
  const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const runtimeKeySeed = process.env.TOTP_ENCRYPTION_KEY || crypto.randomBytes(32).toString('hex');
  const totpAesKey = crypto.scryptSync(runtimeKeySeed, 'ledgeraxis_totp_aes_salt_v1', 32);

  function base32Encode(buf: Buffer): string {
    let bits = 0;
    let value = 0;
    let out = '';
    for (const byte of buf) {
      value = (value << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) {
      out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }
    return out;
  }

  function base32Decode(str: string): Buffer {
    const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = 0;
    let value = 0;
    const out: number[] = [];
    for (const ch of clean) {
      const idx = BASE32_ALPHABET.indexOf(ch);
      if (idx === -1) continue;
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        out.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    return Buffer.from(out);
  }

  function generateTotpCode(secretBase32: string, stepOffset = 0): string {
    const key = base32Decode(secretBase32);
    const counter = Math.floor(Date.now() / 1000 / 30) + stepOffset;
    const counterBuf = Buffer.alloc(8);
    counterBuf.writeBigUInt64BE(BigInt(Math.max(0, counter)));
    const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const codeInt =
      (((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff)) %
      1000000;
    return String(codeInt).padStart(6, '0');
  }

  function verifyTotpCode(secretBase32: string, inputCode: string): boolean {
    const cleaned = String(inputCode || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) return false;
    for (const offset of [-1, 0, 1]) {
      const expected = generateTotpCode(secretBase32, offset);
      if (crypto.timingSafeEqual(Buffer.from(cleaned), Buffer.from(expected))) {
        return true;
      }
    }
    return false;
  }

  function encryptSecret(plaintext: string): { iv: string; tag: string; data: string } {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', totpAesKey, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf-8'), cipher.final()]);
    return {
      iv: iv.toString('hex'),
      tag: cipher.getAuthTag().toString('hex'),
      data: encrypted.toString('hex'),
    };
  }

  function decryptSecret(enc: { iv: string; tag: string; data: string }): string | null {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', totpAesKey, Buffer.from(enc.iv, 'hex'));
      decipher.setAuthTag(Buffer.from(enc.tag, 'hex'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(enc.data, 'hex')),
        decipher.final(),
      ]);
      return decrypted.toString('utf-8');
    } catch {
      return null;
    }
  }

  interface StoredTotpEntry {
    enabled: boolean;
    verifiedAt: string;
    encryptedSecret: { iv: string; tag: string; data: string };
  }

  function loadTotpStore(): Record<string, StoredTotpEntry> {
    try {
      if (!fs.existsSync(TOTP_STORE_FILE)) return {};
      return JSON.parse(fs.readFileSync(TOTP_STORE_FILE, 'utf-8')) as Record<string, StoredTotpEntry>;
    } catch {
      return {};
    }
  }

  function saveTotpStore(store: Record<string, StoredTotpEntry>): void {
    fs.writeFileSync(TOTP_STORE_FILE, JSON.stringify(store, null, 2), 'utf-8');
  }

  app.get('/api/security/totp/status', requireAuth, (req: AuthedRequest, res: Response) => {
    const store = loadTotpStore();
    const entry = store[req.user!.uid];
    const readable = entry ? decryptSecret(entry.encryptedSecret) !== null : false;
    res.json({
      enabled: Boolean(entry?.enabled && readable),
      verifiedAt: entry?.verifiedAt || '',
      persistentKeyConfigured: Boolean(process.env.TOTP_ENCRYPTION_KEY),
    });
  });

  app.post('/api/security/totp/setup', requireAuth, (req: AuthedRequest, res: Response) => {
    const secretBase32 = base32Encode(crypto.randomBytes(20));
    const store = loadTotpStore();
    store[req.user!.uid] = {
      enabled: false,
      verifiedAt: '',
      encryptedSecret: encryptSecret(secretBase32),
    };
    saveTotpStore(store);

    const issuer = 'LedgerAxis CA';
    const accountName = req.user!.email;
    const otpauthUri = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

    res.json({
      secretBase32,
      otpauthUri,
      issuer,
      accountName,
    });
  });

  app.post('/api/security/totp/verify', requireAuth, (req: AuthedRequest, res: Response) => {
    const { code } = req.body as { code?: string };
    const store = loadTotpStore();
    const entry = store[req.user!.uid];
    if (!entry) {
      res.status(400).json({ error: 'Two-factor setup has not been started for this account.' });
      return;
    }
    const secret = decryptSecret(entry.encryptedSecret);
    if (!secret) {
      res.status(400).json({ error: 'Stored 2FA key could not be decrypted. Please re-run 2FA setup.' });
      return;
    }
    if (!verifyTotpCode(secret, String(code || ''))) {
      res.status(400).json({ error: 'Invalid 6-digit authenticator code. Check your device clock and try again.' });
      return;
    }
    entry.enabled = true;
    entry.verifiedAt = new Date().toISOString();
    saveTotpStore(store);
    res.json({ verified: true, enabled: true, verifiedAt: entry.verifiedAt });
  });

  app.post('/api/security/totp/disable', requireAuth, (req: AuthedRequest, res: Response) => {
    const store = loadTotpStore();
    delete store[req.user!.uid];
    saveTotpStore(store);
    res.json({ enabled: false });
  });

  // --------------------------------------------------------------------------
  // 11. CLIENT DATA EXPORT ZIP & ENCRYPTED AUTOMATED BACKUPS (A9)
  // --------------------------------------------------------------------------
  function resolveBackupPath(fileName: string): string | null {
    if (!fileName || !/^[a-zA-Z0-9._-]+$/.test(fileName)) return null;
    const resolved = path.resolve(BACKUPS_DIR, fileName);
    if (!resolved.startsWith(BACKUPS_DIR + path.sep)) return null;
    return resolved;
  }

  app.post('/api/admin/export-client-data', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const { client, documents, requests, complianceItems, invoices, queries, fileItems } = req.body as {
        client?: { clientCode?: string; name?: string; [key: string]: unknown };
        documents?: unknown[];
        requests?: unknown[];
        complianceItems?: unknown[];
        invoices?: unknown[];
        queries?: unknown[];
        fileItems?: Array<{ storagePath: string; fileName: string; financialYear?: string }>;
      };

      if (!client || !client.name) {
        res.status(400).json({ error: 'Client record is required for data export.' });
        return;
      }

      const dateTag = new Date().toISOString().slice(0, 10);
      const safeName = sanitizeFileName(
        `ClientDataExport_${client.clientCode || client.name}_${dateTag}.zip`
      );
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);

      type ArchiverFn = (format: 'zip', options?: { zlib?: { level?: number } }) => archiverNs.Archiver;
      const createArchive =
        (archiverNs as unknown as { default?: ArchiverFn }).default ||
        (archiverNs as unknown as ArchiverFn);
      const archive = createArchive('zip', { zlib: { level: 6 } });
      archive.pipe(res);

      archive.append(JSON.stringify({ exportedAt: new Date().toISOString(), exportedBy: req.user!.email, client }, null, 2), {
        name: '01_client_profile.json',
      });
      archive.append(JSON.stringify(documents || [], null, 2), { name: '02_documents_metadata.json' });
      archive.append(JSON.stringify(requests || [], null, 2), { name: '03_document_requests.json' });
      archive.append(JSON.stringify(complianceItems || [], null, 2), { name: '04_compliance_history.json' });
      archive.append(JSON.stringify(invoices || [], null, 2), { name: '05_invoices_and_payments.json' });
      archive.append(JSON.stringify(queries || [], null, 2), { name: '06_client_queries.json' });

      const usedNames = new Set<string>();
      for (const item of (fileItems || []).slice(0, 200)) {
        const resolved = resolveConfinedPath(item.storagePath);
        if (!resolved || !fs.existsSync(resolved)) continue;
        const fyFolder = sanitizeId(item.financialYear || 'General');
        let entry = `files/${fyFolder}/${sanitizeFileName(item.fileName)}`;
        let n = 1;
        while (usedNames.has(entry)) {
          entry = `files/${fyFolder}/${n}_${sanitizeFileName(item.fileName)}`;
          n++;
        }
        usedNames.add(entry);
        archive.file(resolved, { name: entry });
      }

      await archive.finalize();
    } catch (expErr) {
      console.error('Client data export error:', expErr);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Client data export failed.' });
      }
    }
  });

  app.post('/api/admin/backups/create', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const { firmId, firmName, encrypted, snapshot } = req.body as {
        firmId?: string;
        firmName?: string;
        encrypted?: boolean;
        snapshot?: Record<string, unknown>;
      };

      const safeFirm = sanitizeId(firmId || 'firm_ledgeraxis_primary');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const isEnc = encrypted !== false;
      const fileName = `backup_${safeFirm}_${stamp}${isEnc ? '.enc.json' : '.json'}`;
      const target = resolveBackupPath(fileName);
      if (!target) {
        res.status(400).json({ error: 'Invalid backup filename.' });
        return;
      }

      const payloadObj = {
        schemaVersion: 'ledgeraxis-backup-v1',
        firmId: safeFirm,
        firmName: String(firmName || 'LedgerAxis CA Firm').slice(0, 160),
        createdAt: new Date().toISOString(),
        createdBy: req.user!.email,
        snapshot: snapshot || {},
      };
      const rawJson = JSON.stringify(payloadObj, null, 2);

      let finalContent: string;
      if (isEnc) {
        const enc = encryptSecret(rawJson);
        finalContent = JSON.stringify(
          {
            format: 'ledgeraxis-encrypted-backup-v1',
            algorithm: 'AES-256-GCM',
            firmId: safeFirm,
            createdAt: payloadObj.createdAt,
            createdBy: req.user!.email,
            iv: enc.iv,
            tag: enc.tag,
            ciphertext: enc.data,
          },
          null,
          2
        );
      } else {
        finalContent = rawJson;
      }

      const buf = Buffer.from(finalContent, 'utf-8');
      fs.writeFileSync(target, buf);
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

      res.json({
        fileName,
        sizeBytes: buf.length,
        sha256,
        encrypted: isEnc,
        createdAt: payloadObj.createdAt,
      });
    } catch (bErr) {
      console.error('Backup creation failed:', bErr);
      res.status(500).json({ error: 'Failed to create firm backup snapshot.' });
    }
  });

  app.get('/api/admin/backups/list', requireAuth, (_req: AuthedRequest, res: Response) => {
    try {
      const files = fs.readdirSync(BACKUPS_DIR).filter((f) => f.endsWith('.json'));
      const items = files
        .map((f) => {
          const full = resolveBackupPath(f);
          if (!full) return null;
          const stat = fs.statSync(full);
          const buf = fs.readFileSync(full);
          const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
          return {
            fileName: f,
            sizeBytes: stat.size,
            sha256,
            encrypted: f.endsWith('.enc.json'),
            createdAt: stat.mtime.toISOString(),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 50);

      res.json({ backups: items });
    } catch (err) {
      console.error('Backup list error:', err);
      res.status(500).json({ error: 'Failed to list backup snapshots.' });
    }
  });

  app.get('/api/admin/backups/download/:fileName', requireAuth, (req: AuthedRequest, res: Response) => {
    const fileName = String(req.params.fileName || '');
    const resolved = resolveBackupPath(fileName);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Backup snapshot not found.' });
      return;
    }
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.sendFile(resolved);
  });

  // --------------------------------------------------------------------------
  // B1 & B2: GST CLIENT PROFILE EXCEL & GST DATA IMPORT / BACKGROUND JOBS
  // --------------------------------------------------------------------------

  const gstMultiUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024, files: 10 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (['.xlsx', '.xls', '.csv', '.json'].includes(ext)) {
        cb(null, true);
      } else {
        cb(new Error(`Unsupported GST file format "${ext}". Upload Excel (.xlsx), CSV (.csv), or GSTN JSON (.json).`));
      }
    },
  });

  const VALID_GST_DATASETS = new Set<ServerGstDatasetType>([
    'gstr_2b',
    'gstr_2a',
    'purchase_register',
    'sales_register',
    'gstr_1',
    'gstr_3b',
    'cdn_notes',
    'e_invoice',
    'other_export',
  ]);

  app.get('/api/gst/clients/excel-template', requireAuth, async (_req: AuthedRequest, res: Response) => {
    try {
      const buf = await buildGstClientExcelTemplateBuffer();
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="LedgerAxis_GST_Clients_Template.xlsx"');
      res.send(buf);
    } catch (err) {
      console.error('GST client template error:', err);
      res.status(500).json({ error: 'Failed to generate GST client Excel template.' });
    }
  });

  app.post('/api/gst/clients/import-excel', requireAuth, (req: AuthedRequest, res: Response) => {
    gstMultiUpload.single('file')(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message || 'Excel upload failed.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No Excel file uploaded.' });
        return;
      }
      try {
        const rows = await parseGstClientExcelBuffer(req.file.buffer);
        res.json({ totalRows: rows.length, rows });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to parse GST client Excel file.',
        });
      }
    });
  });

  app.get('/api/gst/sample-file/:datasetType', requireAuth, async (req: AuthedRequest, res: Response) => {
    const rawType = String(req.params.datasetType || 'purchase_register') as ServerGstDatasetType;
    const safeType: ServerGstDatasetType = VALID_GST_DATASETS.has(rawType) ? rawType : 'purchase_register';
    try {
      const sample = await generateSampleGstFile(safeType);
      res.setHeader('Content-Type', sample.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${sample.fileName}"`);
      res.send(sample.buffer);
    } catch (err) {
      console.error('Sample GST file error:', err);
      res.status(500).json({ error: 'Failed to generate sample GST file.' });
    }
  });

  app.post('/api/gst/preview', requireAuth, (req: AuthedRequest, res: Response) => {
    gstMultiUpload.array('files', 10)(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message || 'File upload error.' });
        return;
      }
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Select at least one Excel, CSV, or GSTN JSON file.' });
        return;
      }

      const uid = req.user!.uid;
      const results = [];
      const errors: Array<{ fileName: string; error: string }> = [];

      for (const f of files) {
        try {
          const staged = await gstImportManager.stageUploadedFile(f.buffer, f.originalname, uid);
          results.push(staged);
        } catch (err) {
          errors.push({
            fileName: f.originalname,
            error: err instanceof Error ? err.message : 'Failed to parse file.',
          });
        }
      }

      res.json({ files: results, errors });
    });
  });

  app.post('/api/gst/revalidate', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const { stagedId, columnMapping, datasetType } = req.body as {
        stagedId?: string;
        columnMapping?: Record<string, string>;
        datasetType?: ServerGstDatasetType;
      };
      if (!stagedId || typeof stagedId !== 'string') {
        res.status(400).json({ error: 'stagedId is required.' });
        return;
      }
      const safeType: ServerGstDatasetType =
        datasetType && VALID_GST_DATASETS.has(datasetType) ? datasetType : 'other_export';
      const safeMapping: Record<string, string> = {};
      if (columnMapping && typeof columnMapping === 'object') {
        for (const [k, v] of Object.entries(columnMapping)) {
          if (typeof v === 'string' && v.trim()) safeMapping[k.slice(0, 40)] = v.slice(0, 120);
        }
      }
      const updated = await gstImportManager.revalidateStagedFile(
        stagedId,
        req.user!.uid,
        safeMapping,
        safeType
      );
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to revalidate file.',
      });
    }
  });

  app.post('/api/gst/jobs/start', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const {
        stagedId,
        clientId,
        clientName,
        gstin,
        financialYear,
        returnPeriod,
        datasetType,
        columnMapping,
        templateName,
      } = req.body as {
        stagedId?: string;
        clientId?: string;
        clientName?: string;
        gstin?: string;
        financialYear?: string;
        returnPeriod?: string;
        datasetType?: ServerGstDatasetType;
        columnMapping?: Record<string, string>;
        templateName?: string;
      };

      if (!stagedId || !clientId || !clientName || !financialYear || !returnPeriod) {
        res.status(400).json({ error: 'Missing required job parameters.' });
        return;
      }
      const safeType: ServerGstDatasetType =
        datasetType && VALID_GST_DATASETS.has(datasetType) ? datasetType : 'other_export';
      const safeMapping: Record<string, string> = {};
      if (columnMapping && typeof columnMapping === 'object') {
        for (const [k, v] of Object.entries(columnMapping)) {
          if (typeof v === 'string' && v.trim()) safeMapping[k.slice(0, 40)] = v.slice(0, 120);
        }
      }

      const job = gstImportManager.startBackgroundJob({
        stagedId,
        clientId: String(clientId).slice(0, 128),
        clientName: String(clientName).slice(0, 160),
        gstin: String(gstin || '').slice(0, 20),
        financialYear: String(financialYear).slice(0, 16),
        returnPeriod: String(returnPeriod).slice(0, 32),
        datasetType: safeType,
        columnMapping: safeMapping,
        templateName: String(templateName || '').slice(0, 160),
        uid: req.user!.uid,
      });

      res.status(202).json(job);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to start background GST import job.',
      });
    }
  });

  app.get('/api/gst/jobs', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ jobs: gstImportManager.listJobs(req.user!.uid) });
  });

  app.get('/api/gst/jobs/:jobId', requireAuth, (req: AuthedRequest, res: Response) => {
    const job = gstImportManager.getJob(String(req.params.jobId || ''), req.user!.uid);
    if (!job) {
      res.status(404).json({ error: 'Background import job not found.' });
      return;
    }
    res.json(job);
  });

  app.get('/api/gst/jobs/:jobId/failed-csv', requireAuth, (req: AuthedRequest, res: Response) => {
    const job = gstImportManager.getJob(String(req.params.jobId || ''), req.user!.uid);
    if (!job || !job.failedCsvPath) {
      res.status(404).json({ error: 'No failed-rows report available for this job.' });
      return;
    }
    const resolved = gstImportManager.resolveConfinedPath('jobs', job.failedCsvPath);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Failed-rows CSV file not found.' });
      return;
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="FailedRows_${job.jobId}.csv"`);
    res.sendFile(resolved);
  });

  app.get('/api/gst/jobs/:jobId/normalized-json', requireAuth, (req: AuthedRequest, res: Response) => {
    const job = gstImportManager.getJob(String(req.params.jobId || ''), req.user!.uid);
    if (!job || !job.normalizedJsonPath) {
      res.status(404).json({ error: 'No normalized dataset available for this job.' });
      return;
    }
    const resolved = gstImportManager.resolveConfinedPath('jobs', job.normalizedJsonPath);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Normalized dataset file not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="Normalized_${job.datasetType}_${job.jobId}.json"`);
    res.sendFile(resolved);
  });

  // --------------------------------------------------------------------------
  // B3 & B4: GSTR-2B VS PURCHASE REGISTER INTELLIGENT RECONCILIATION
  // --------------------------------------------------------------------------
  app.post('/api/gst/reconcile', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as {
        clientId?: string;
        gstin?: string;
        financialYear?: string;
        returnPeriod?: string;
        portalBatchIds?: string[];
        booksBatchIds?: string[];
        portalJobIds?: string[];
        booksJobIds?: string[];
        portalFallbackRows?: GstNormalizedRowPreview[];
        booksFallbackRows?: GstNormalizedRowPreview[];
        useSampleDataset?: boolean;
        rules?: Partial<GstReconciliationRules>;
        savedCorrections?: GstMatchCorrection[];
      };

      const loadRowsFromJobs = (jobIds: string[], fallback: GstNormalizedRowPreview[]): GstNormalizedRowPreview[] => {
        const loaded: GstNormalizedRowPreview[] = [];
        for (const rawId of (jobIds || []).slice(0, 10)) {
          const cleanId = String(rawId || '').trim();
          if (!cleanId) continue;
          const job = gstImportManager.getJob(cleanId, req.user!.uid);
          if (!job || !job.normalizedJsonPath) continue;
          const resolved = gstImportManager.resolveConfinedPath('jobs', job.normalizedJsonPath);
          if (!resolved || !fs.existsSync(resolved)) continue;
          try {
            const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
            if (Array.isArray(parsed)) {
              loaded.push(...(parsed as GstNormalizedRowPreview[]).slice(0, 20000));
            }
          } catch {
            // Skip unreadable file and rely on fallback
          }
        }
        if (loaded.length > 0) return loaded;
        return Array.isArray(fallback) ? fallback.slice(0, 5000) : [];
      };

      let portalInputRows: GstNormalizedRowPreview[] = [];
      let booksInputRows: GstNormalizedRowPreview[] = [];

      if (body.useSampleDataset) {
        const sample = buildSampleReconciliationPair();
        portalInputRows = sample.portalRows;
        booksInputRows = sample.booksRows;
      } else {
        portalInputRows = loadRowsFromJobs(body.portalJobIds || [], body.portalFallbackRows || []);
        booksInputRows = loadRowsFromJobs(body.booksJobIds || [], body.booksFallbackRows || []);
      }

      if (portalInputRows.length === 0 && booksInputRows.length === 0) {
        res.status(400).json({
          error:
            'No GSTR-2B or Purchase Register rows available to reconcile. Import files in GST Data Import or run the sample reconciliation dataset.',
        });
        return;
      }

      const result = runGstReconciliationEngine({
        clientId: String(body.clientId || '').slice(0, 128),
        gstin: String(body.gstin || '').slice(0, 20).toUpperCase(),
        financialYear: String(body.financialYear || '2026-27').slice(0, 16),
        returnPeriod: String(body.returnPeriod || 'April').slice(0, 32),
        portalBatchIds: Array.isArray(body.portalBatchIds) ? body.portalBatchIds.slice(0, 10) : [],
        booksBatchIds: Array.isArray(body.booksBatchIds) ? body.booksBatchIds.slice(0, 10) : [],
        portalInputRows,
        booksInputRows,
        rules: body.rules,
        savedCorrections: Array.isArray(body.savedCorrections)
          ? body.savedCorrections.slice(0, 500)
          : [],
      });

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to run GST reconciliation.',
      });
    }
  });

  app.post('/api/gst/reconcile/manual-match', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as {
        portalRows?: GstInvoiceRecord[];
        booksRows?: GstInvoiceRecord[];
        rules?: Partial<GstReconciliationRules>;
        note?: string;
      };
      const portalRows = Array.isArray(body.portalRows) ? body.portalRows.slice(0, 10) : [];
      const booksRows = Array.isArray(body.booksRows) ? body.booksRows.slice(0, 10) : [];
      if (portalRows.length === 0 || booksRows.length === 0) {
        res.status(400).json({ error: 'Select at least one GSTR-2B invoice and one Purchase Register invoice.' });
        return;
      }

      const relationType =
        portalRows.length === 1 && booksRows.length === 1
          ? '1:1'
          : portalRows.length === 1 && booksRows.length > 1
          ? '1:N'
          : 'N:1';

      const item = buildReconciledPair({
        id: `man_${crypto.randomBytes(4).toString('hex')}`,
        portalRows,
        booksRows,
        strategy: 'manual_match',
        relationType,
        rules: { ...DEFAULT_ENGINE_RULES, ...(body.rules || {}) },
        customNote: String(body.note || '').slice(0, 300),
      });

      res.json({ item });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to link selected invoices.',
      });
    }
  });

  app.post('/api/gst/reconcile/export-excel', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as {
        result?: GstReconciliationResult;
        clientName?: string;
      };
      if (!body.result || !Array.isArray(body.result.items)) {
        res.status(400).json({ error: 'Reconciliation result payload is required.' });
        return;
      }
      const safeName = String(body.clientName || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
      const buf = await buildReconciliationExcelBuffer(
        body.result,
        String(body.clientName || 'GST Client').slice(0, 160)
      );
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="GSTR2B_Recon_${safeName}_${body.result.returnPeriod || 'Period'}.xlsx"`
      );
      res.send(buf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate Excel reconciliation report.',
      });
    }
  });

  app.post('/api/gst/exceptions/export-excel', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Partial<ExceptionExportPayload>;
      if (!Array.isArray(body.classificationSummary)) {
        res.status(400).json({ error: 'Exception analysis payload is required.' });
        return;
      }
      const safeName = String(body.clientName || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
      const safePeriod = String(body.returnPeriod || 'Period').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
      const buf = await buildExceptionAnalysisExcelBuffer({
        clientName: String(body.clientName || 'GST Client').slice(0, 160),
        gstin: String(body.gstin || '').slice(0, 20),
        financialYear: String(body.financialYear || '2026-27').slice(0, 16),
        returnPeriod: safePeriod,
        classificationSummary: body.classificationSummary.slice(0, 20),
        supplierSummary: Array.isArray(body.supplierSummary) ? body.supplierSummary.slice(0, 2000) : [],
        invoiceExceptions: Array.isArray(body.invoiceExceptions) ? body.invoiceExceptions.slice(0, 5000) : [],
        monthSummary: Array.isArray(body.monthSummary) ? body.monthSummary.slice(0, 120) : [],
        taxRateSummary: Array.isArray(body.taxRateSummary) ? body.taxRateSummary.slice(0, 30) : [],
        taxHeadSummary: Array.isArray(body.taxHeadSummary) ? body.taxHeadSummary.slice(0, 10) : [],
        followUps: Array.isArray(body.followUps) ? body.followUps.slice(0, 2000) : [],
      });
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="GSTR2B_Exceptions_${safeName}_${safePeriod}.xlsx"`
      );
      res.send(buf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export exception analysis report.',
      });
    }
  });

  app.post('/api/gst/itc/export-excel', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Partial<ItcExportPayload>;
      if (!Array.isArray(body.categorizedRows)) {
        res.status(400).json({ error: 'ITC analysis payload is required.' });
        return;
      }
      const safeName = String(body.clientName || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
      const safePeriod = String(body.returnPeriod || 'Period').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
      const buf = await buildItcAnalysisExcelBuffer({
        clientName: String(body.clientName || 'GST Client').slice(0, 160),
        gstin: String(body.gstin || '').slice(0, 20),
        financialYear: String(body.financialYear || '2026-27').slice(0, 16),
        returnPeriod: safePeriod,
        totals: body.totals && typeof body.totals === 'object' ? body.totals : {},
        categorizedRows: body.categorizedRows.slice(0, 5000),
        supplierItcSummary: Array.isArray(body.supplierItcSummary) ? body.supplierItcSummary.slice(0, 2000) : [],
        monthlyMovement: Array.isArray(body.monthlyMovement) ? body.monthlyMovement.slice(0, 120) : [],
        adjustments: Array.isArray(body.adjustments) ? body.adjustments.slice(0, 2000) : [],
        clarifications: Array.isArray(body.clarifications) ? body.clarifications.slice(0, 2000) : [],
      });
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="GST_ITC_Analysis_${safeName}_${safePeriod}.xlsx"`
      );
      res.send(buf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export ITC analysis report.',
      });
    }
  });

  app.post('/api/gst/gstr1/reconcile', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as {
        clientId?: string;
        gstin?: string;
        financialYear?: string;
        returnPeriod?: string;
        gstr1BatchIds?: string[];
        salesBatchIds?: string[];
        gstr1JobIds?: string[];
        salesJobIds?: string[];
        gstr1FallbackRows?: GstNormalizedRowPreview[];
        salesFallbackRows?: GstNormalizedRowPreview[];
        useSampleDataset?: boolean;
        rules?: Partial<Gstr1ReconciliationRules>;
      };

      let gstr1Rows: GstNormalizedRowPreview[] = [];
      let salesRows: GstNormalizedRowPreview[] = [];

      const loadRowsFromJobs = (
        jobIds: string[],
        fallback: GstNormalizedRowPreview[]
      ): GstNormalizedRowPreview[] => {
        const loaded: GstNormalizedRowPreview[] = [];
        for (const rawId of (jobIds || []).slice(0, 20)) {
          const cleanId = String(rawId || '').trim();
          if (!cleanId) continue;
          const job = gstImportManager.getJob(cleanId, req.user!.uid);
          if (!job || !job.normalizedJsonPath) continue;
          const resolved = gstImportManager.resolveConfinedPath('jobs', job.normalizedJsonPath);
          if (!resolved || !fs.existsSync(resolved)) continue;
          try {
            const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
            if (Array.isArray(parsed)) {
              loaded.push(...(parsed as GstNormalizedRowPreview[]).slice(0, 20000));
            }
          } catch {
            // Skip unreadable file and rely on fallback rows
          }
        }
        if (loaded.length > 0) return loaded;
        return Array.isArray(fallback) ? fallback.slice(0, 5000) : [];
      };

      if (body.useSampleDataset) {
        const sample = buildSampleGstr1Pair();
        gstr1Rows = sample.gstr1Rows;
        salesRows = sample.salesRows;
      } else {
        gstr1Rows = loadRowsFromJobs(body.gstr1JobIds || [], body.gstr1FallbackRows || []);
        salesRows = loadRowsFromJobs(body.salesJobIds || [], body.salesFallbackRows || []);
      }

      if (gstr1Rows.length === 0 && salesRows.length === 0) {
        res.status(400).json({
          error:
            'No GSTR-1 or Sales Register rows found. Upload datasets in GST Data Import or run with the sample dataset.',
        });
        return;
      }

      const result = runGstr1ReconciliationEngine({
        clientId: String(body.clientId || 'sample').slice(0, 128),
        gstin: String(body.gstin || '').slice(0, 20),
        financialYear: String(body.financialYear || '2026-27').slice(0, 16),
        returnPeriod: String(body.returnPeriod || '2026-04').slice(0, 32),
        gstr1BatchIds: Array.isArray(body.gstr1BatchIds) ? body.gstr1BatchIds.slice(0, 20) : [],
        salesBatchIds: Array.isArray(body.salesBatchIds) ? body.salesBatchIds.slice(0, 20) : [],
        gstr1InputRows: gstr1Rows.slice(0, 5000),
        salesInputRows: salesRows.slice(0, 5000),
        rules: body.rules,
      });

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'GSTR-1 reconciliation failed.',
      });
    }
  });

  app.post('/api/gst/gstr1/export-excel', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as {
        clientName?: string;
        result?: Gstr1ReconciliationResult;
      };
      if (!body.result || !Array.isArray(body.result.items)) {
        res.status(400).json({ error: 'GSTR-1 reconciliation result is required.' });
        return;
      }
      const safeName = String(body.clientName || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
      const safePeriod = String(body.result.returnPeriod || 'Period').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
      const buf = await buildGstr1ReconciliationExcelBuffer({
        clientName: String(body.clientName || 'GST Client').slice(0, 160),
        result: {
          ...body.result,
          items: body.result.items.slice(0, 5000),
          b2cSummary: Array.isArray(body.result.b2cSummary) ? body.result.b2cSummary.slice(0, 500) : [],
          hsnSummary: Array.isArray(body.result.hsnSummary) ? body.result.hsnSummary.slice(0, 2000) : [],
          monthSummary: Array.isArray(body.result.monthSummary) ? body.result.monthSummary.slice(0, 60) : [],
          taxHeadSummary: Array.isArray(body.result.taxHeadSummary) ? body.result.taxHeadSummary.slice(0, 10) : [],
        },
      });
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="GSTR1_Sales_Recon_${safeName}_${safePeriod}.xlsx"`
      );
      res.send(buf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export GSTR-1 reconciliation workbook.',
      });
    }
  });

  app.post('/api/gst/gstr3b/export-excel', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Partial<Gstr3bExportPayload>;
      if (!Array.isArray(body.outwardComparisonRows) || !Array.isArray(body.itcComparisonRows)) {
        res.status(400).json({ error: 'GSTR-3B comparison payload is required.' });
        return;
      }
      const safeName = String(body.clientName || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
      const safePeriod = String(body.returnPeriod || 'Period').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
      const buf = await buildGstr3bComparisonExcelBuffer({
        clientName: String(body.clientName || 'GST Client').slice(0, 160),
        gstin: String(body.gstin || '').slice(0, 20),
        financialYear: String(body.financialYear || '2026-27').slice(0, 16),
        returnPeriod: safePeriod,
        outwardComparisonRows: body.outwardComparisonRows.slice(0, 20),
        itcComparisonRows: body.itcComparisonRows.slice(0, 20),
        utilizationRows: Array.isArray(body.utilizationRows) ? body.utilizationRows.slice(0, 20) : [],
        previousMonthRows: Array.isArray(body.previousMonthRows) ? body.previousMonthRows.slice(0, 30) : [],
        exceptions: Array.isArray(body.exceptions) ? body.exceptions.slice(0, 500) : [],
      });
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="GSTR3B_Comparison_${safeName}_${safePeriod}.xlsx"`
      );
      res.send(buf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export GSTR-3B comparison workbook.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // FEATURE 9 & 10: BRANDED GST REPORTS (PDF/EXCEL) & SUPPLIER MISMATCH PACKS
  // --------------------------------------------------------------------------
  const resolveSafeBrandingImage = (storagePath: string): ResolvedImageAsset | null => {
    const raw = String(storagePath || '').trim();
    if (!raw || raw.length > 260) return null;
    const resolved = resolveConfinedPath(raw);
    if (!resolved || !fs.existsSync(resolved)) return null;
    try {
      const stat = fs.statSync(resolved);
      if (!stat.isFile() || stat.size < 16 || stat.size > 2 * 1024 * 1024) return null;
      const buf = fs.readFileSync(resolved);
      const ext = detectSafeImageBuffer(buf);
      if (!ext) return null;
      return { buffer: buf, ext };
    } catch {
      return null;
    }
  };

  app.post('/api/gst/reports/export-pdf', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const payload = (req.body || {}) as Partial<GstReportExportPayload>;
      if (!payload.reportKind || !ALLOWED_GST_REPORT_KINDS.has(payload.reportKind)) {
        res.status(400).json({ error: 'Invalid or missing GST report type.' });
        return;
      }
      if (!Array.isArray(payload.sections)) {
        res.status(400).json({ error: 'Report sections payload is required.' });
        return;
      }

      const safeClient = String(payload.client?.name || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
      const safeKind = String(payload.reportKind).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 36);
      const safePeriod = String(payload.returnPeriod || 'Period').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 20);

      const buf = await buildBrandedGstReportPdfBuffer(
        payload as GstReportExportPayload,
        resolveSafeBrandingImage
      );

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="GST_${safeKind}_${safeClient}_${safePeriod}.pdf"`
      );
      res.send(buf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate branded GST PDF report.',
      });
    }
  });

  app.post('/api/gst/reports/export-excel', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const payload = (req.body || {}) as Partial<GstReportExportPayload>;
      if (!payload.reportKind || !ALLOWED_GST_REPORT_KINDS.has(payload.reportKind)) {
        res.status(400).json({ error: 'Invalid or missing GST report type.' });
        return;
      }
      if (!Array.isArray(payload.sections)) {
        res.status(400).json({ error: 'Report sections payload is required.' });
        return;
      }

      const safeClient = String(payload.client?.name || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
      const safeKind = String(payload.reportKind).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 36);
      const safePeriod = String(payload.returnPeriod || 'Period').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 20);

      const buf = await buildBrandedGstReportExcelBuffer(
        payload as GstReportExportPayload,
        resolveSafeBrandingImage
      );

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="GST_${safeKind}_${safeClient}_${safePeriod}.xlsx"`
      );
      res.send(buf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate branded GST Excel report.',
      });
    }
  });

  app.post('/api/gst/supplier-followup/export-pack', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as {
        format?: 'pdf' | 'excel';
        supplierName?: string;
        payload?: Partial<GstReportExportPayload>;
      };
      const format = body.format === 'excel' ? 'excel' : 'pdf';
      const payload = body.payload;
      if (!payload || !Array.isArray(payload.sections)) {
        res.status(400).json({ error: 'Supplier mismatch pack payload is required.' });
        return;
      }

      const normalizedPayload: GstReportExportPayload = {
        ...(payload as GstReportExportPayload),
        reportKind: 'supplier_mismatch',
      };

      const safeSupplier = String(body.supplierName || 'Supplier').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
      const safePeriod = String(payload.returnPeriod || 'Period').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 20);

      if (format === 'excel') {
        const buf = await buildBrandedGstReportExcelBuffer(normalizedPayload, resolveSafeBrandingImage);
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="Supplier_Mismatch_Pack_${safeSupplier}_${safePeriod}.xlsx"`
        );
        res.send(buf);
      } else {
        const buf = await buildBrandedGstReportPdfBuffer(normalizedPayload, resolveSafeBrandingImage);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="Supplier_Mismatch_Pack_${safeSupplier}_${safePeriod}.pdf"`
        );
        res.send(buf);
      }
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export supplier mismatch pack.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // FEATURE 11: AI-POWERED GST ASSISTANT (SERVER-SIDE GEMINI PROXY)
  // --------------------------------------------------------------------------
  app.post('/api/gst/ai-assistant', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as {
        question?: string;
        conversationHistory?: Array<{ role: 'user' | 'assistant'; text: string }>;
        contextSnapshot?: Record<string, unknown>;
      };

      const question = typeof body.question === 'string' ? body.question.trim() : '';
      if (!question || question.length > 1500) {
        res.status(400).json({
          error: 'Please enter a valid GST question (1 to 1,500 characters).',
        });
        return;
      }

      const ai = getGeminiClient();
      const result = await runGstAiAssistant({
        ai,
        question,
        conversationHistory: body.conversationHistory,
        contextSnapshot: body.contextSnapshot,
      });

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'GST AI assistant failed.';
      const status =
        message.includes('Settings > Secrets')
          ? 503
          : message.includes('rate limit')
          ? 429
          : 500;
      res.status(status).json({ error: message });
    }
  });

  // --------------------------------------------------------------------------
  // FRONTEND SERVING (VITE DEV MIDDLEWARE OR BUILT DIST)
  // --------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LedgerAxis CA Portal server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
