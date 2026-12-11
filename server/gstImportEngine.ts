import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import ExcelJS from 'exceljs';

export type ServerGstDatasetType =
  | 'gstr_2b'
  | 'gstr_2a'
  | 'purchase_register'
  | 'sales_register'
  | 'gstr_1'
  | 'gstr_3b'
  | 'cdn_notes'
  | 'e_invoice'
  | 'other_export';

export interface ParsedStagedFile {
  stagedId: string;
  fileName: string;
  fileFormat: 'xlsx' | 'csv' | 'json';
  fileSize: number;
  fileSha256: string;
  storagePath: string;
  detectedDatasetType: ServerGstDatasetType;
  detectedGstin: string;
  detectedPeriod: string;
  headers: string[];
  autoColumnMapping: Record<string, string>;
  totalRows: number;
  validRows: number;
  failedRowsCount: number;
  duplicateRowsCount: number;
  totals: {
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
    totalValue: number;
  };
  sampleRawRows: Array<Record<string, string>>;
  previewValidRows: NormalizedGstRow[];
  previewFailedRows: FailedGstRow[];
  createdByUid: string;
  createdAt: string;
}

export interface NormalizedGstRow {
  rowNumber: number;
  counterpartyGstin: string;
  partyName: string;
  documentNumber: string;
  documentDate: string;
  documentType: string;
  placeOfSupply: string;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalValue: number;
  reverseCharge: string;
  irn: string;
  itcEligible: string;
  hsnCode: string;
}

export interface FailedGstRow {
  rowNumber: number;
  invoiceNumber: string;
  counterpartyGstin: string;
  errors: string[];
  rawSnippet: string;
}

export interface GstBackgroundJob {
  jobId: string;
  stagedId: string;
  clientId: string;
  clientName: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  datasetType: ServerGstDatasetType;
  fileName: string;
  fileFormat: 'xlsx' | 'csv' | 'json';
  fileSize: number;
  fileSha256: string;
  storagePath: string;
  templateName: string;
  columnMapping: Record<string, string>;
  stage: 'queued' | 'parsing' | 'validating' | 'finalizing' | 'completed' | 'completed_with_errors' | 'failed';
  progressPct: number;
  processedRows: number;
  totalRows: number;
  validRows: number;
  failedRowsCount: number;
  duplicateRowsCount: number;
  totals: {
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
    totalValue: number;
  };
  validRowSamples: NormalizedGstRow[];
  failedRowSamples: FailedGstRow[];
  failedCsvPath: string;
  normalizedJsonPath: string;
  errorMessage: string;
  createdByUid: string;
  createdAt: string;
  completedAt: string;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const STATE_CODE_MAP: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
};

const CANONICAL_SYNONYMS: Record<string, string[]> = {
  counterpartyGstin: [
    'gstin', 'ctin', 'supplier gstin', 'gstin of supplier', 'vendor gstin', 'party gstin',
    'customer gstin', 'recipient gstin', 'buyer gstin', 'seller gstin', 'gstin/uin',
    'gstin/uin of recipient', 'gstin of receiver', 'counterparty gstin', 'gst number', 'gst no',
  ],
  partyName: [
    'trade/legal name', 'legal name', 'trade name', 'supplier name', 'party name', 'vendor name',
    'customer name', 'receiver name', 'buyer name', 'seller name', 'trdnm', 'lgnm', 'particulars', 'ledger name',
  ],
  documentNumber: [
    'invoice number', 'invoice no', 'invoice no.', 'inv no', 'inum', 'document number', 'doc no',
    'doc number', 'voucher no', 'voucher number', 'bill no', 'bill number', 'note number', 'note no', 'nt_num',
  ],
  documentDate: [
    'invoice date', 'inv date', 'idt', 'dt', 'document date', 'doc date', 'voucher date',
    'bill date', 'note date', 'nt_dt', 'date', 'ack date',
  ],
  documentType: [
    'document type', 'doc type', 'invoice type', 'inv typ', 'typ', 'note type', 'ntty', 'voucher type', 'supply type',
  ],
  placeOfSupply: [
    'place of supply', 'pos', 'state', 'state name', 'state code', 'supply state',
  ],
  taxableValue: [
    'taxable value', 'taxable amount', 'txval', 'assessable value', 'basic value', 'net taxable',
    'taxable val', 'taxable', 'base amount',
  ],
  igst: [
    'igst', 'integrated tax', 'iamt', 'igst amount', 'integrated tax(₹)', 'igst (₹)', 'igst tax',
  ],
  cgst: [
    'cgst', 'central tax', 'camt', 'cgst amount', 'central tax(₹)', 'cgst (₹)', 'cgst tax',
  ],
  sgst: [
    'sgst', 'state/ut tax', 'state tax', 'utgst', 'samt', 'sgst amount', 'sgst/utgst', 'sgst (₹)', 'sgst tax',
  ],
  cess: [
    'cess', 'cess amount', 'csamt', 'cess(₹)', 'cess (₹)',
  ],
  totalValue: [
    'invoice value', 'total value', 'total invoice value', 'val', 'gross total', 'bill amount',
    'total amount', 'note value', 'invoice amount', 'grand total',
  ],
  reverseCharge: [
    'reverse charge', 'rcm', 'rchrg', 'rev', 'supply attract reverse charge', 'reverse charge applicable',
  ],
  irn: [
    'irn', 'invoice reference number', 'e-invoice irn', 'irn no', 'irn number',
  ],
  itcEligible: [
    'itc availability', 'itc eligible', 'itcavl', 'itc eligibility', 'eligibility', 'input tax credit',
  ],
  hsnCode: [
    'hsn', 'hsn/sac', 'hsn code', 'sac', 'sac code', 'hsn_sc',
  ],
};

function cleanSafeKey(raw: string): string {
  const s = String(raw || '').trim();
  if (!s || FORBIDDEN_KEYS.has(s)) return '';
  return s.slice(0, 120);
}

function normalizeHeaderToken(h: string): string {
  return String(h || '')
    .toLowerCase()
    .replace(/[₹$(),._\-/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function autoDetectColumnMapping(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  const usedHeaders = new Set<string>();
  const normalizedPairs = headers.map((h) => ({ raw: h, norm: normalizeHeaderToken(h) }));

  // Pass 1: exact normalized match
  for (const [canonical, synonyms] of Object.entries(CANONICAL_SYNONYMS)) {
    const synSet = new Set(synonyms.map(normalizeHeaderToken));
    const exact = normalizedPairs.find((p) => !usedHeaders.has(p.raw) && synSet.has(p.norm));
    if (exact) {
      mapping[canonical] = exact.raw;
      usedHeaders.add(exact.raw);
    }
  }

  // Pass 2: contains match for unmapped canonical keys
  for (const [canonical, synonyms] of Object.entries(CANONICAL_SYNONYMS)) {
    if (mapping[canonical]) continue;
    const normSyns = synonyms.map(normalizeHeaderToken).filter((s) => s.length >= 3);
    const partial = normalizedPairs.find(
      (p) => !usedHeaders.has(p.raw) && normSyns.some((syn) => p.norm.includes(syn) || syn.includes(p.norm))
    );
    if (partial) {
      mapping[canonical] = partial.raw;
      usedHeaders.add(partial.raw);
    }
  }

  return mapping;
}

export function detectDatasetType(
  fileName: string,
  headers: string[],
  rawJson?: unknown
): ServerGstDatasetType {
  const lower = fileName.toLowerCase();
  if (lower.includes('2b') || lower.includes('gstr2b') || lower.includes('gstr-2b')) return 'gstr_2b';
  if (lower.includes('2a') || lower.includes('gstr2a') || lower.includes('gstr-2a')) return 'gstr_2a';
  if (lower.includes('3b') || lower.includes('gstr3b') || lower.includes('gstr-3b')) return 'gstr_3b';
  if (lower.includes('gstr1') || lower.includes('gstr-1') || lower.includes('gstr_1')) return 'gstr_1';
  if (lower.includes('einvoice') || lower.includes('e-invoice') || lower.includes('e_invoice') || lower.includes('irn')) {
    return 'e_invoice';
  }
  if (lower.includes('cdnr') || lower.includes('cdn') || lower.includes('credit') || lower.includes('debit')) {
    return 'cdn_notes';
  }
  if (lower.includes('purchase') || lower.includes('inward')) return 'purchase_register';
  if (lower.includes('sales') || lower.includes('outward')) return 'sales_register';

  if (rawJson && typeof rawJson === 'object') {
    const obj = rawJson as Record<string, unknown>;
    if (obj.data && typeof obj.data === 'object' && 'docdata' in (obj.data as Record<string, unknown>)) {
      return 'gstr_2b';
    }
    if ('sup_details' in obj || 'itc_elg' in obj) return 'gstr_3b';
    if ('Irn' in obj || (Array.isArray(rawJson) && rawJson[0] && typeof rawJson[0] === 'object' && 'Irn' in (rawJson[0] as Record<string, unknown>))) {
      return 'e_invoice';
    }
    if ('b2b' in obj && 'gt' in obj) return 'gstr_1';
    if ('b2b' in obj) return 'gstr_2a';
  }

  const joined = headers.map((h) => h.toLowerCase()).join(' ');
  if (joined.includes('irn')) return 'e_invoice';
  if (joined.includes('itc availability') || joined.includes('itcavl')) return 'gstr_2b';
  if (joined.includes('supplier gstin') || joined.includes('vendor gstin')) return 'purchase_register';
  if (joined.includes('customer gstin') || joined.includes('buyer gstin')) return 'sales_register';
  if (joined.includes('note number') || joined.includes('note type')) return 'cdn_notes';
  return 'other_export';
}

function parseNumeric(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const s = String(val ?? '').trim();
  if (!s) return 0;
  const isNegParen = s.startsWith('(') && s.endsWith(')');
  const cleaned = s.replace(/[₹$,\s()]/g, '');
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return NaN;
  return isNegParen ? -n : n;
}

function parseFlexibleDate(val: unknown): string {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  const s = String(val ?? '').trim();
  if (!s) return '';
  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    const yyyy = dmy[3];
    const mNum = Number(mm);
    const dNum = Number(dd);
    if (mNum >= 1 && mNum <= 12 && dNum >= 1 && dNum <= 31) {
      return `${yyyy}-${mm}-${dd}`;
    }
    return '';
  }
  // DD-Mon-YYYY
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime()) && dt.getFullYear() >= 2000 && dt.getFullYear() <= 2100) {
    return dt.toISOString().slice(0, 10);
  }
  return '';
}

function parseCsvText(csvText: string): { headers: string[]; rows: Array<Record<string, string>> } {
  const clean = csvText.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) records.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) records.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
    if (records.length >= 50001) break;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) records.push(row);
  }

  if (records.length === 0) return { headers: [], rows: [] };
  // Find first row with >= 2 non-empty cells as header
  let headerIdx = 0;
  for (let i = 0; i < Math.min(8, records.length); i++) {
    const nonEmpty = records[i].filter((c) => c.trim().length > 0).length;
    if (nonEmpty >= 2) {
      headerIdx = i;
      break;
    }
  }
  const rawHeaders = records[headerIdx].map((h, idx) => cleanSafeKey(h) || `Column_${idx + 1}`);
  const rows: Array<Record<string, string>> = [];
  for (let r = headerIdx + 1; r < records.length; r++) {
    const rec = records[r];
    const obj: Record<string, string> = Object.create(null);
    for (let c = 0; c < rawHeaders.length; c++) {
      obj[rawHeaders[c]] = String(rec[c] ?? '').trim();
    }
    rows.push(obj);
  }
  return { headers: rawHeaders, rows };
}

function flattenOfficialGstJson(parsed: unknown): {
  headers: string[];
  rows: Array<Record<string, string>>;
  detectedGstin: string;
  detectedPeriod: string;
} {
  const rows: Array<Record<string, string>> = [];
  let detectedGstin = '';
  let detectedPeriod = '';

  const pushRow = (r: Record<string, unknown>) => {
    const obj: Record<string, string> = Object.create(null);
    for (const [k, v] of Object.entries(r)) {
      const sk = cleanSafeKey(k);
      if (sk) obj[sk] = v === null || v === undefined ? '' : String(v).trim();
    }
    rows.push(obj);
  };

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const root = parsed as Record<string, unknown>;
    if (typeof root.gstin === 'string') detectedGstin = root.gstin.toUpperCase();
    if (typeof root.fp === 'string') detectedPeriod = root.fp;
    if (typeof root.ret_period === 'string') detectedPeriod = root.ret_period;

    // 1. Official GSTR-2B JSON: { data: { gstin, rtnprd, docdata: { b2b: [...], cdnr: [...] } } }
    if (root.data && typeof root.data === 'object') {
      const dataObj = root.data as Record<string, unknown>;
      if (typeof dataObj.gstin === 'string') detectedGstin = dataObj.gstin.toUpperCase();
      if (typeof dataObj.rtnprd === 'string') detectedPeriod = dataObj.rtnprd;
      const docdata = dataObj.docdata as Record<string, unknown> | undefined;
      if (docdata && typeof docdata === 'object') {
        const b2bList = Array.isArray(docdata.b2b) ? docdata.b2b : [];
        for (const sup of b2bList) {
          const s = sup as Record<string, unknown>;
          const invs = Array.isArray(s.inv) ? s.inv : [];
          for (const invRaw of invs) {
            const inv = invRaw as Record<string, unknown>;
            const items = Array.isArray(inv.items) ? inv.items : [];
            const txval = items.length > 0
              ? items.reduce((acc: number, it: unknown) => acc + (Number((it as Record<string, unknown>).txval) || 0), 0)
              : Number(inv.txval) || 0;
            const igst = items.length > 0
              ? items.reduce((acc: number, it: unknown) => acc + (Number((it as Record<string, unknown>).igst) || 0), 0)
              : Number(inv.igst) || 0;
            const cgst = items.length > 0
              ? items.reduce((acc: number, it: unknown) => acc + (Number((it as Record<string, unknown>).cgst) || 0), 0)
              : Number(inv.cgst) || 0;
            const sgst = items.length > 0
              ? items.reduce((acc: number, it: unknown) => acc + (Number((it as Record<string, unknown>).sgst) || 0), 0)
              : Number(inv.sgst) || 0;
            const cess = items.length > 0
              ? items.reduce((acc: number, it: unknown) => acc + (Number((it as Record<string, unknown>).cess) || 0), 0)
              : Number(inv.cess) || 0;
            pushRow({
              'Supplier GSTIN': s.ctin || '',
              'Trade/Legal Name': s.trdnm || '',
              'Invoice Number': inv.inum || '',
              'Invoice Date': inv.dt || '',
              'Document Type': inv.typ || 'B2B',
              'Place of Supply': inv.pos || '',
              'Taxable Value': txval,
              IGST: igst,
              CGST: cgst,
              SGST: sgst,
              Cess: cess,
              'Invoice Value': inv.val ?? txval + igst + cgst + sgst + cess,
              'Reverse Charge': inv.rev || 'N',
              'ITC Availability': inv.itcavl || 'Y',
              IRN: inv.irn || '',
            });
          }
        }
        const cdnrList = Array.isArray(docdata.cdnr) ? docdata.cdnr : [];
        for (const sup of cdnrList) {
          const s = sup as Record<string, unknown>;
          const nts = Array.isArray(s.nt) ? s.nt : [];
          for (const ntRaw of nts) {
            const nt = ntRaw as Record<string, unknown>;
            const items = Array.isArray(nt.items) ? nt.items : [];
            const txval = items.reduce((acc: number, it: unknown) => acc + (Number((it as Record<string, unknown>).txval) || 0), 0) || Number(nt.txval) || 0;
            const igst = items.reduce((acc: number, it: unknown) => acc + (Number((it as Record<string, unknown>).igst) || 0), 0) || Number(nt.igst) || 0;
            const cgst = items.reduce((acc: number, it: unknown) => acc + (Number((it as Record<string, unknown>).cgst) || 0), 0) || Number(nt.cgst) || 0;
            const sgst = items.reduce((acc: number, it: unknown) => acc + (Number((it as Record<string, unknown>).sgst) || 0), 0) || Number(nt.sgst) || 0;
            const cess = items.reduce((acc: number, it: unknown) => acc + (Number((it as Record<string, unknown>).cess) || 0), 0) || Number(nt.cess) || 0;
            pushRow({
              'Supplier GSTIN': s.ctin || '',
              'Trade/Legal Name': s.trdnm || '',
              'Invoice Number': nt.ntnum || '',
              'Invoice Date': nt.dt || '',
              'Document Type': nt.typ === 'D' ? 'DN' : 'CN',
              'Place of Supply': nt.pos || '',
              'Taxable Value': txval,
              IGST: igst,
              CGST: cgst,
              SGST: sgst,
              Cess: cess,
              'Invoice Value': nt.val ?? txval + igst + cgst + sgst + cess,
              'Reverse Charge': nt.rev || 'N',
              'ITC Availability': nt.itcavl || 'Y',
              IRN: nt.irn || '',
            });
          }
        }
      }
    }

    // 2. Official GSTR-1 / GSTR-2A JSON: { b2b: [{ ctin, inv: [...] }], cdnr: [...] }
    if (rows.length === 0 && (Array.isArray(root.b2b) || Array.isArray(root.cdnr))) {
      const b2bList = Array.isArray(root.b2b) ? root.b2b : [];
      for (const sup of b2bList) {
        const s = sup as Record<string, unknown>;
        const invs = Array.isArray(s.inv) ? s.inv : [];
        for (const invRaw of invs) {
          const inv = invRaw as Record<string, unknown>;
          const itms = Array.isArray(inv.itms) ? inv.itms : [];
          let txval = 0;
          let igst = 0;
          let cgst = 0;
          let sgst = 0;
          let cess = 0;
          for (const it of itms) {
            const det = ((it as Record<string, unknown>).itm_det || it) as Record<string, unknown>;
            txval += Number(det.txval) || 0;
            igst += Number(det.iamt ?? det.igst) || 0;
            cgst += Number(det.camt ?? det.cgst) || 0;
            sgst += Number(det.samt ?? det.sgst) || 0;
            cess += Number(det.csamt ?? det.cess) || 0;
          }
          pushRow({
            'Counterparty GSTIN': s.ctin || '',
            'Trade/Legal Name': s.trdnm || s.cname || '',
            'Invoice Number': inv.inum || '',
            'Invoice Date': inv.idt || inv.dt || '',
            'Document Type': inv.inv_typ || 'B2B',
            'Place of Supply': inv.pos || '',
            'Taxable Value': txval || Number(inv.txval) || 0,
            IGST: igst,
            CGST: cgst,
            SGST: sgst,
            Cess: cess,
            'Invoice Value': inv.val ?? txval + igst + cgst + sgst + cess,
            'Reverse Charge': inv.rchrg || 'N',
            IRN: inv.irn || '',
          });
        }
      }
      const cdnrList = Array.isArray(root.cdnr) ? root.cdnr : [];
      for (const sup of cdnrList) {
        const s = sup as Record<string, unknown>;
        const nts = Array.isArray(s.nt) ? s.nt : [];
        for (const ntRaw of nts) {
          const nt = ntRaw as Record<string, unknown>;
          const itms = Array.isArray(nt.itms) ? nt.itms : [];
          let txval = 0;
          let igst = 0;
          let cgst = 0;
          let sgst = 0;
          let cess = 0;
          for (const it of itms) {
            const det = ((it as Record<string, unknown>).itm_det || it) as Record<string, unknown>;
            txval += Number(det.txval) || 0;
            igst += Number(det.iamt ?? det.igst) || 0;
            cgst += Number(det.camt ?? det.cgst) || 0;
            sgst += Number(det.samt ?? det.sgst) || 0;
            cess += Number(det.csamt ?? det.cess) || 0;
          }
          pushRow({
            'Counterparty GSTIN': s.ctin || '',
            'Trade/Legal Name': s.trdnm || '',
            'Invoice Number': nt.nt_num || nt.ntnum || '',
            'Invoice Date': nt.nt_dt || nt.dt || '',
            'Document Type': nt.ntty === 'D' ? 'DN' : 'CN',
            'Place of Supply': nt.pos || '',
            'Taxable Value': txval,
            IGST: igst,
            CGST: cgst,
            SGST: sgst,
            Cess: cess,
            'Invoice Value': nt.val ?? txval + igst + cgst + sgst + cess,
            'Reverse Charge': nt.rchrg || 'N',
          });
        }
      }
    }

    // 3. Official GSTR-3B JSON: { sup_details: {...}, itc_elg: {...} }
    if (rows.length === 0 && (root.sup_details || root.itc_elg)) {
      const periodDate = new Date().toISOString().slice(0, 10);
      const sup = (root.sup_details || {}) as Record<string, Record<string, unknown>>;
      const map3b = (code: string, label: string, sec?: Record<string, unknown>) => {
        if (!sec) return;
        const txval = Number(sec.txval) || 0;
        const igst = Number(sec.iamt) || 0;
        const cgst = Number(sec.camt) || 0;
        const sgst = Number(sec.samt) || 0;
        const cess = Number(sec.csamt) || 0;
        pushRow({
          'Counterparty GSTIN': detectedGstin,
          'Trade/Legal Name': label,
          'Invoice Number': code,
          'Invoice Date': periodDate,
          'Document Type': 'GSTR-3B',
          'Taxable Value': txval,
          IGST: igst,
          CGST: cgst,
          SGST: sgst,
          Cess: cess,
          'Invoice Value': txval + igst + cgst + sgst + cess,
        });
      };
      map3b('3.1(a)', 'Outward taxable supplies (other than zero rated/nil/exempt)', sup.osup_det);
      map3b('3.1(b)', 'Outward taxable supplies (zero rated)', sup.osup_zero);
      map3b('3.1(c)', 'Other outward supplies (Nil rated, exempted)', sup.osup_nil_exmp);
      map3b('3.1(d)', 'Inward supplies liable to reverse charge', sup.isup_rev);
      const itc = (root.itc_elg || {}) as Record<string, unknown>;
      const avl = Array.isArray(itc.itc_avl) ? itc.itc_avl : [];
      avl.forEach((entry: unknown, idx: number) => {
        const e = entry as Record<string, unknown>;
        map3b(`4(A)(${idx + 1})`, `ITC Available — ${String(e.ty || 'OTH')}`, e);
      });
    }

    // 4. Single NIC E-Invoice JSON object
    if (rows.length === 0 && ('Irn' in root || 'DocDtls' in root)) {
      const docD = (root.DocDtls || {}) as Record<string, unknown>;
      const seller = (root.SellerDtls || {}) as Record<string, unknown>;
      const buyer = (root.BuyerDtls || {}) as Record<string, unknown>;
      const valD = (root.ValDtls || {}) as Record<string, unknown>;
      pushRow({
        'Counterparty GSTIN': buyer.Gstin || seller.Gstin || '',
        'Trade/Legal Name': buyer.LglNm || seller.LglNm || '',
        'Invoice Number': docD.No || '',
        'Invoice Date': docD.Dt || '',
        'Document Type': docD.Typ || 'INV',
        'Place of Supply': buyer.Pos || buyer.Stcd || '',
        'Taxable Value': valD.AssVal ?? 0,
        IGST: valD.IgstVal ?? 0,
        CGST: valD.CgstVal ?? 0,
        SGST: valD.SgstVal ?? 0,
        Cess: valD.CesVal ?? 0,
        'Invoice Value': valD.TotInvVal ?? 0,
        IRN: root.Irn || '',
      });
    }

    // 5. Generic wrapper { rows: [...] } or { invoices: [...] }
    if (rows.length === 0) {
      const arr = Array.isArray(root.rows)
        ? root.rows
        : Array.isArray(root.invoices)
          ? root.invoices
          : Array.isArray(root.records)
            ? root.records
            : null;
      if (arr) {
        for (const item of arr.slice(0, 50000)) {
          if (item && typeof item === 'object') pushRow(item as Record<string, unknown>);
        }
      }
    }
  } else if (Array.isArray(parsed)) {
    for (const item of parsed.slice(0, 50000)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      if ('Irn' in obj && 'DocDtls' in obj) {
        const docD = (obj.DocDtls || {}) as Record<string, unknown>;
        const buyer = (obj.BuyerDtls || {}) as Record<string, unknown>;
        const seller = (obj.SellerDtls || {}) as Record<string, unknown>;
        const valD = (obj.ValDtls || {}) as Record<string, unknown>;
        if (!detectedGstin && typeof seller.Gstin === 'string') detectedGstin = seller.Gstin.toUpperCase();
        pushRow({
          'Counterparty GSTIN': buyer.Gstin || seller.Gstin || '',
          'Trade/Legal Name': buyer.LglNm || seller.LglNm || '',
          'Invoice Number': docD.No || '',
          'Invoice Date': docD.Dt || '',
          'Document Type': docD.Typ || 'INV',
          'Place of Supply': buyer.Pos || buyer.Stcd || '',
          'Taxable Value': valD.AssVal ?? 0,
          IGST: valD.IgstVal ?? 0,
          CGST: valD.CgstVal ?? 0,
          SGST: valD.SgstVal ?? 0,
          Cess: valD.CesVal ?? 0,
          'Invoice Value': valD.TotInvVal ?? 0,
          IRN: obj.Irn || '',
        });
      } else {
        pushRow(obj);
      }
    }
  }

  const headerSet = new Set<string>();
  for (const r of rows.slice(0, 50)) {
    for (const k of Object.keys(r)) headerSet.add(k);
  }
  return { headers: Array.from(headerSet), rows, detectedGstin, detectedPeriod };
}

export async function parseGstFileBuffer(
  buffer: Buffer,
  fileName: string
): Promise<{
  fileFormat: 'xlsx' | 'csv' | 'json';
  headers: string[];
  rows: Array<Record<string, string>>;
  detectedDatasetType: ServerGstDatasetType;
  detectedGstin: string;
  detectedPeriod: string;
}> {
  const ext = path.extname(fileName).toLowerCase();
  let detectedGstin = '';
  let detectedPeriod = '';

  if (ext === '.json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(buffer.toString('utf-8'));
    } catch {
      throw new Error(`Invalid JSON syntax in ${fileName}.`);
    }
    const flat = flattenOfficialGstJson(parsed);
    const datasetType = detectDatasetType(fileName, flat.headers, parsed);
    return {
      fileFormat: 'json',
      headers: flat.headers,
      rows: flat.rows,
      detectedDatasetType: datasetType,
      detectedGstin: flat.detectedGstin,
      detectedPeriod: flat.detectedPeriod,
    };
  }

  if (ext === '.csv') {
    const csv = parseCsvText(buffer.toString('utf-8'));
    const datasetType = detectDatasetType(fileName, csv.headers);
    return {
      fileFormat: 'csv',
      headers: csv.headers,
      rows: csv.rows,
      detectedDatasetType: datasetType,
      detectedGstin,
      detectedPeriod,
    };
  }

  // Excel (.xlsx / .xls)
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const ws = wb.worksheets.find((sheet) => sheet.rowCount > 0);
  if (!ws) {
    throw new Error(`No populated worksheet found in ${fileName}.`);
  }

  // Find header row within first 10 rows
  let headerRowNum = 1;
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    let nonEmpty = 0;
    ws.getRow(r).eachCell((cell) => {
      if (String(cell.text || cell.value || '').trim()) nonEmpty++;
    });
    if (nonEmpty >= 2) {
      headerRowNum = r;
      break;
    }
  }

  const colToHeader = new Map<number, string>();
  const headers: string[] = [];
  ws.getRow(headerRowNum).eachCell((cell, colNum) => {
    const label = cleanSafeKey(String(cell.text || cell.value || '').trim()) || `Column_${colNum}`;
    colToHeader.set(colNum, label);
    headers.push(label);
  });

  const rows: Array<Record<string, string>> = [];
  const maxRow = Math.min(ws.rowCount, headerRowNum + 50000);
  for (let r = headerRowNum + 1; r <= maxRow; r++) {
    const excelRow = ws.getRow(r);
    const obj: Record<string, string> = Object.create(null);
    let hasValue = false;
    colToHeader.forEach((hName, colNum) => {
      const cell = excelRow.getCell(colNum);
      let val = '';
      if (cell.value instanceof Date) {
        val = cell.value.toISOString().slice(0, 10);
      } else if (cell.value && typeof cell.value === 'object' && 'result' in cell.value) {
        val = String((cell.value as { result?: unknown }).result ?? '').trim();
      } else {
        val = String(cell.text || cell.value || '').trim();
      }
      if (val) hasValue = true;
      obj[hName] = val;
    });
    if (hasValue) rows.push(obj);
  }

  const datasetType = detectDatasetType(fileName, headers);
  return {
    fileFormat: 'xlsx',
    headers,
    rows,
    detectedDatasetType: datasetType,
    detectedGstin,
    detectedPeriod,
  };
}

export function validateGstRow(
  rawRow: Record<string, string>,
  rowNumber: number,
  columnMapping: Record<string, string>,
  datasetType: ServerGstDatasetType,
  seenInvoiceKeys: Set<string>
): { normalized: NormalizedGstRow; errors: string[]; isDuplicateRow: boolean } {
  const getVal = (canonical: string): string => {
    const col = columnMapping[canonical];
    if (!col) return '';
    return String(rawRow[col] ?? '').trim();
  };

  const errors: string[] = [];
  const counterpartyGstin = getVal('counterpartyGstin').toUpperCase();
  const partyName = getVal('partyName');
  const documentNumber = getVal('documentNumber');
  const rawDate = getVal('documentDate');
  const documentDate = parseFlexibleDate(rawDate);
  const documentType = getVal('documentType') || (datasetType === 'cdn_notes' ? 'CN' : datasetType === 'gstr_3b' ? 'GSTR-3B' : 'INV');
  const placeOfSupply = getVal('placeOfSupply');
  const reverseCharge = getVal('reverseCharge') || 'N';
  const irn = getVal('irn');
  const itcEligible = getVal('itcEligible') || 'Y';
  const hsnCode = getVal('hsnCode');

  const taxableValue = parseNumeric(getVal('taxableValue'));
  const igst = parseNumeric(getVal('igst'));
  const cgst = parseNumeric(getVal('cgst'));
  const sgst = parseNumeric(getVal('sgst'));
  const cess = parseNumeric(getVal('cess'));
  const rawTotal = getVal('totalValue') ? parseNumeric(getVal('totalValue')) : NaN;

  if (!documentNumber) {
    errors.push('Missing Invoice / Document Number');
  }
  if (!documentDate) {
    errors.push(rawDate ? `Invalid date format "${rawDate}"` : 'Missing Document Date');
  }
  if (counterpartyGstin && counterpartyGstin !== 'URP' && counterpartyGstin !== 'UNREGISTERED') {
    if (!GSTIN_REGEX.test(counterpartyGstin)) {
      errors.push(`Invalid 15-character GSTIN "${counterpartyGstin}"`);
    } else if (!STATE_CODE_MAP[counterpartyGstin.slice(0, 2)]) {
      errors.push(`Invalid GST state code "${counterpartyGstin.slice(0, 2)}"`);
    }
  } else if (
    (datasetType === 'gstr_2b' || datasetType === 'gstr_2a') &&
    !counterpartyGstin
  ) {
    errors.push('Supplier GSTIN is required for GSTR-2B / 2A rows');
  }

  if (Number.isNaN(taxableValue)) errors.push('Taxable Value is not a valid number');
  if (Number.isNaN(igst)) errors.push('IGST is not a valid number');
  if (Number.isNaN(cgst)) errors.push('CGST is not a valid number');
  if (Number.isNaN(sgst)) errors.push('SGST is not a valid number');
  if (Number.isNaN(cess)) errors.push('Cess is not a valid number');

  const safeTaxable = Number.isNaN(taxableValue) ? 0 : Math.round(taxableValue * 100) / 100;
  const safeIgst = Number.isNaN(igst) ? 0 : Math.round(igst * 100) / 100;
  const safeCgst = Number.isNaN(cgst) ? 0 : Math.round(cgst * 100) / 100;
  const safeSgst = Number.isNaN(sgst) ? 0 : Math.round(sgst * 100) / 100;
  const safeCess = Number.isNaN(cess) ? 0 : Math.round(cess * 100) / 100;

  if (datasetType !== 'gstr_3b' && safeIgst > 0 && (safeCgst > 0 || safeSgst > 0)) {
    errors.push('Row has both IGST and CGST/SGST populated simultaneously');
  }
  if (datasetType === 'e_invoice' && irn && !/^[a-fA-F0-9]{64}$/.test(irn)) {
    errors.push('E-Invoice IRN must be a 64-character hexadecimal hash');
  }

  const computedTotal = Math.round((safeTaxable + safeIgst + safeCgst + safeSgst + safeCess) * 100) / 100;
  const totalValue = Number.isNaN(rawTotal) ? computedTotal : Math.round(rawTotal * 100) / 100;

  let isDuplicateRow = false;
  if (documentNumber && datasetType !== 'gstr_3b') {
    const dupKey = `${counterpartyGstin}|${documentNumber.toUpperCase()}|${documentDate}`;
    if (seenInvoiceKeys.has(dupKey)) {
      isDuplicateRow = true;
      errors.push(`Duplicate invoice entry within file (${documentNumber})`);
    } else {
      seenInvoiceKeys.add(dupKey);
    }
  }

  return {
    normalized: {
      rowNumber,
      counterpartyGstin,
      partyName,
      documentNumber,
      documentDate,
      documentType,
      placeOfSupply,
      taxableValue: safeTaxable,
      igst: safeIgst,
      cgst: safeCgst,
      sgst: safeSgst,
      cess: safeCess,
      totalValue,
      reverseCharge,
      irn,
      itcEligible,
      hsnCode,
    },
    errors,
    isDuplicateRow,
  };
}

export function runQuickPreviewValidation(
  rows: Array<Record<string, string>>,
  columnMapping: Record<string, string>,
  datasetType: ServerGstDatasetType
) {
  const seen = new Set<string>();
  let validRows = 0;
  let failedRowsCount = 0;
  let duplicateRowsCount = 0;
  const totals = { taxableValue: 0, igst: 0, cgst: 0, sgst: 0, cess: 0, totalValue: 0 };
  const previewValidRows: NormalizedGstRow[] = [];
  const previewFailedRows: FailedGstRow[] = [];

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    const { normalized, errors, isDuplicateRow } = validateGstRow(raw, i + 1, columnMapping, datasetType, seen);
    if (isDuplicateRow) duplicateRowsCount++;
    if (errors.length === 0) {
      validRows++;
      totals.taxableValue += normalized.taxableValue;
      totals.igst += normalized.igst;
      totals.cgst += normalized.cgst;
      totals.sgst += normalized.sgst;
      totals.cess += normalized.cess;
      totals.totalValue += normalized.totalValue;
      if (previewValidRows.length < 25) previewValidRows.push(normalized);
    } else {
      failedRowsCount++;
      if (previewFailedRows.length < 40) {
        const snippet = Object.entries(raw)
          .slice(0, 5)
          .map(([k, v]) => `${k}: ${v}`)
          .join(' | ')
          .slice(0, 220);
        previewFailedRows.push({
          rowNumber: i + 1,
          invoiceNumber: normalized.documentNumber,
          counterpartyGstin: normalized.counterpartyGstin,
          errors,
          rawSnippet: snippet,
        });
      }
    }
  }

  return {
    totalRows: rows.length,
    validRows,
    failedRowsCount,
    duplicateRowsCount,
    totals: {
      taxableValue: Math.round(totals.taxableValue * 100) / 100,
      igst: Math.round(totals.igst * 100) / 100,
      cgst: Math.round(totals.cgst * 100) / 100,
      sgst: Math.round(totals.sgst * 100) / 100,
      cess: Math.round(totals.cess * 100) / 100,
      totalValue: Math.round(totals.totalValue * 100) / 100,
    },
    previewValidRows,
    previewFailedRows,
  };
}

// ============================================================================
// STAGED FILES & ASYNC BACKGROUND JOB MANAGER
// ============================================================================

export class GstImportManager {
  private readonly baseDir: string;
  private readonly stagedDir: string;
  private readonly jobsDir: string;
  private readonly stagedMeta = new Map<string, ParsedStagedFile>();
  private readonly jobs = new Map<string, GstBackgroundJob>();

  constructor(dataDir: string) {
    this.baseDir = path.resolve(dataDir, 'gst_imports');
    this.stagedDir = path.resolve(this.baseDir, 'staged');
    this.jobsDir = path.resolve(this.baseDir, 'jobs');
    fs.mkdirSync(this.stagedDir, { recursive: true });
    fs.mkdirSync(this.jobsDir, { recursive: true });
  }

  resolveConfinedPath(subDir: 'staged' | 'jobs', fileName: string): string | null {
    const root = subDir === 'staged' ? this.stagedDir : this.jobsDir;
    const safeName = path.basename(fileName);
    if (!safeName || safeName !== fileName || !/^[a-zA-Z0-9._-]+$/.test(safeName)) return null;
    const resolved = path.resolve(root, safeName);
    if (!resolved.startsWith(root + path.sep)) return null;
    return resolved;
  }

  async stageUploadedFile(buffer: Buffer, originalName: string, uid: string): Promise<ParsedStagedFile> {
    const stagedId = `stg_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
    const ext = path.extname(originalName).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.csv';
    const storedFileName = `${stagedId}${ext}`;
    const fullPath = this.resolveConfinedPath('staged', storedFileName);
    if (!fullPath) throw new Error('Failed to create safe storage path.');

    fs.writeFileSync(fullPath, buffer);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

    const parsed = await parseGstFileBuffer(buffer, originalName);
    const autoMapping = autoDetectColumnMapping(parsed.headers);
    const quick = runQuickPreviewValidation(parsed.rows, autoMapping, parsed.detectedDatasetType);

    const meta: ParsedStagedFile = {
      stagedId,
      fileName: originalName.slice(0, 240),
      fileFormat: parsed.fileFormat,
      fileSize: buffer.length,
      fileSha256: sha256,
      storagePath: storedFileName,
      detectedDatasetType: parsed.detectedDatasetType,
      detectedGstin: parsed.detectedGstin,
      detectedPeriod: parsed.detectedPeriod,
      headers: parsed.headers,
      autoColumnMapping: autoMapping,
      totalRows: quick.totalRows,
      validRows: quick.validRows,
      failedRowsCount: quick.failedRowsCount,
      duplicateRowsCount: quick.duplicateRowsCount,
      totals: quick.totals,
      sampleRawRows: parsed.rows.slice(0, 12),
      previewValidRows: quick.previewValidRows,
      previewFailedRows: quick.previewFailedRows,
      createdByUid: uid,
      createdAt: new Date().toISOString(),
    };

    this.stagedMeta.set(stagedId, meta);
    // Keep memory bounded to last 100 staged uploads
    if (this.stagedMeta.size > 100) {
      const oldestKey = this.stagedMeta.keys().next().value;
      if (oldestKey) this.stagedMeta.delete(oldestKey);
    }
    return meta;
  }

  async revalidateStagedFile(
    stagedId: string,
    uid: string,
    columnMapping: Record<string, string>,
    datasetType: ServerGstDatasetType
  ): Promise<ParsedStagedFile> {
    const meta = this.stagedMeta.get(stagedId);
    if (!meta || meta.createdByUid !== uid) {
      throw new Error('Staged file not found or expired. Please re-upload the file.');
    }
    const fullPath = this.resolveConfinedPath('staged', meta.storagePath);
    if (!fullPath || !fs.existsSync(fullPath)) {
      throw new Error('Staged file payload no longer exists on server.');
    }
    const buffer = fs.readFileSync(fullPath);
    const parsed = await parseGstFileBuffer(buffer, meta.fileName);
    const quick = runQuickPreviewValidation(parsed.rows, columnMapping, datasetType);

    const updated: ParsedStagedFile = {
      ...meta,
      detectedDatasetType: datasetType,
      autoColumnMapping: columnMapping,
      totalRows: quick.totalRows,
      validRows: quick.validRows,
      failedRowsCount: quick.failedRowsCount,
      duplicateRowsCount: quick.duplicateRowsCount,
      totals: quick.totals,
      previewValidRows: quick.previewValidRows,
      previewFailedRows: quick.previewFailedRows,
    };
    this.stagedMeta.set(stagedId, updated);
    return updated;
  }

  startBackgroundJob(params: {
    stagedId: string;
    clientId: string;
    clientName: string;
    gstin: string;
    financialYear: string;
    returnPeriod: string;
    datasetType: ServerGstDatasetType;
    columnMapping: Record<string, string>;
    templateName: string;
    uid: string;
  }): GstBackgroundJob {
    const meta = this.stagedMeta.get(params.stagedId);
    if (!meta || meta.createdByUid !== params.uid) {
      throw new Error('Staged file not found. Please upload the file again before processing.');
    }

    const jobId = `gstjob_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const job: GstBackgroundJob = {
      jobId,
      stagedId: params.stagedId,
      clientId: params.clientId,
      clientName: params.clientName,
      gstin: params.gstin.toUpperCase(),
      financialYear: params.financialYear,
      returnPeriod: params.returnPeriod,
      datasetType: params.datasetType,
      fileName: meta.fileName,
      fileFormat: meta.fileFormat,
      fileSize: meta.fileSize,
      fileSha256: meta.fileSha256,
      storagePath: meta.storagePath,
      templateName: params.templateName || '',
      columnMapping: params.columnMapping,
      stage: 'queued',
      progressPct: 5,
      processedRows: 0,
      totalRows: meta.totalRows,
      validRows: 0,
      failedRowsCount: 0,
      duplicateRowsCount: 0,
      totals: { taxableValue: 0, igst: 0, cgst: 0, sgst: 0, cess: 0, totalValue: 0 },
      validRowSamples: [],
      failedRowSamples: [],
      failedCsvPath: '',
      normalizedJsonPath: '',
      errorMessage: '',
      createdByUid: params.uid,
      createdAt: new Date().toISOString(),
      completedAt: '',
    };

    this.jobs.set(jobId, job);
    if (this.jobs.size > 150) {
      const oldest = this.jobs.keys().next().value;
      if (oldest) this.jobs.delete(oldest);
    }

    // Launch non-blocking asynchronous chunked processing
    setImmediate(() => {
      void this.executeJobAsync(job);
    });

    return job;
  }

  private async executeJobAsync(job: GstBackgroundJob): Promise<void> {
    try {
      job.stage = 'parsing';
      job.progressPct = 15;
      const stagedPath = this.resolveConfinedPath('staged', job.storagePath);
      if (!stagedPath || !fs.existsSync(stagedPath)) {
        throw new Error('Uploaded file missing from staging storage.');
      }

      const buffer = fs.readFileSync(stagedPath);
      const parsed = await parseGstFileBuffer(buffer, job.fileName);
      job.totalRows = parsed.rows.length;
      job.stage = 'validating';
      job.progressPct = 25;

      const seen = new Set<string>();
      const validAll: NormalizedGstRow[] = [];
      const failedAll: FailedGstRow[] = [];
      const totals = { taxableValue: 0, igst: 0, cgst: 0, sgst: 0, cess: 0, totalValue: 0 };
      let dupCount = 0;

      const CHUNK_SIZE = 250;
      const total = parsed.rows.length;

      for (let start = 0; start < total; start += CHUNK_SIZE) {
        const end = Math.min(start + CHUNK_SIZE, total);
        for (let i = start; i < end; i++) {
          const raw = parsed.rows[i];
          const { normalized, errors, isDuplicateRow } = validateGstRow(
            raw,
            i + 1,
            job.columnMapping,
            job.datasetType,
            seen
          );
          if (isDuplicateRow) dupCount++;
          if (errors.length === 0) {
            validAll.push(normalized);
            totals.taxableValue += normalized.taxableValue;
            totals.igst += normalized.igst;
            totals.cgst += normalized.cgst;
            totals.sgst += normalized.sgst;
            totals.cess += normalized.cess;
            totals.totalValue += normalized.totalValue;
          } else {
            const snippet = Object.entries(raw)
              .slice(0, 5)
              .map(([k, v]) => `${k}: ${v}`)
              .join(' | ')
              .slice(0, 220);
            failedAll.push({
              rowNumber: i + 1,
              invoiceNumber: normalized.documentNumber,
              counterpartyGstin: normalized.counterpartyGstin,
              errors,
              rawSnippet: snippet,
            });
          }
        }
        job.processedRows = end;
        job.validRows = validAll.length;
        job.failedRowsCount = failedAll.length;
        job.duplicateRowsCount = dupCount;
        job.progressPct = total > 0 ? Math.min(90, 25 + Math.round((end / total) * 65)) : 90;

        // Yield to event loop between chunks for true background large-file processing
        await new Promise<void>((resolve) => setImmediate(resolve));
      }

      job.stage = 'finalizing';
      job.progressPct = 95;

      // Save normalized output JSON and failed rows CSV
      const normFile = `${job.jobId}_normalized.json`;
      const normFull = this.resolveConfinedPath('jobs', normFile);
      if (normFull) {
        fs.writeFileSync(
          normFull,
          JSON.stringify(
            {
              jobId: job.jobId,
              clientId: job.clientId,
              gstin: job.gstin,
              financialYear: job.financialYear,
              returnPeriod: job.returnPeriod,
              datasetType: job.datasetType,
              totals,
              rows: validAll,
            },
            null,
            2
          ),
          'utf-8'
        );
        job.normalizedJsonPath = normFile;
      }

      if (failedAll.length > 0) {
        const failFile = `${job.jobId}_failed.csv`;
        const failFull = this.resolveConfinedPath('jobs', failFile);
        if (failFull) {
          const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
          const csvLines = [
            ['Row Number', 'Invoice / Doc No', 'Counterparty GSTIN', 'Validation Errors', 'Raw Data'].map(esc).join(','),
            ...failedAll.map((f) =>
              [f.rowNumber, f.invoiceNumber, f.counterpartyGstin, f.errors.join('; '), f.rawSnippet].map(esc).join(',')
            ),
          ];
          fs.writeFileSync(failFull, csvLines.join('\n'), 'utf-8');
          job.failedCsvPath = failFile;
        }
      }

      job.totals = {
        taxableValue: Math.round(totals.taxableValue * 100) / 100,
        igst: Math.round(totals.igst * 100) / 100,
        cgst: Math.round(totals.cgst * 100) / 100,
        sgst: Math.round(totals.sgst * 100) / 100,
        cess: Math.round(totals.cess * 100) / 100,
        totalValue: Math.round(totals.totalValue * 100) / 100,
      };
      job.validRowSamples = validAll.slice(0, 25);
      job.failedRowSamples = failedAll.slice(0, 50);
      job.progressPct = 100;
      job.stage = failedAll.length > 0 ? 'completed_with_errors' : 'completed';
      job.completedAt = new Date().toISOString();
    } catch (err) {
      job.stage = 'failed';
      job.progressPct = 100;
      job.errorMessage = err instanceof Error ? err.message : 'Background import processing failed.';
      job.completedAt = new Date().toISOString();
    }
  }

  getJob(jobId: string, uid: string): GstBackgroundJob | null {
    const job = this.jobs.get(jobId);
    if (!job || job.createdByUid !== uid) return null;
    return job;
  }

  listJobs(uid: string): GstBackgroundJob[] {
    return Array.from(this.jobs.values())
      .filter((j) => j.createdByUid === uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 50);
  }
}

// ============================================================================
// ENHANCED GST CLIENT EXCEL TEMPLATE & IMPORTER (B1)
// ============================================================================

export async function buildGstClientExcelTemplateBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('GST Clients');
  ws.columns = [
    { header: 'Legal Name', key: 'legalName', width: 28 },
    { header: 'Trade Name', key: 'tradeName', width: 24 },
    { header: 'Entity Type', key: 'entityType', width: 16 },
    { header: 'PAN', key: 'pan', width: 14 },
    { header: 'GSTINs (comma-separated)', key: 'gstins', width: 38 },
    { header: 'State', key: 'state', width: 18 },
    { header: 'Registration Type', key: 'regType', width: 18 },
    { header: 'Filing Frequency', key: 'frequency', width: 18 },
    { header: 'Nature of Business', key: 'nature', width: 24 },
    { header: 'Primary Email', key: 'email', width: 28 },
    { header: 'Phone', key: 'phone', width: 16 },
    { header: 'City', key: 'city', width: 16 },
    { header: 'Responsible CA', key: 'ca', width: 22 },
  ];

  ws.getRow(1).font = { bold: true };
  ws.addRow({
    legalName: 'Apex Precision Components Private Limited',
    tradeName: 'Apex Precision',
    entityType: 'Company',
    pan: 'AABCA4521K',
    gstins: '27AABCA4521K1Z5, 24AABCA4521K1Z2',
    state: 'Maharashtra',
    regType: 'Regular',
    frequency: 'Monthly',
    nature: 'Industrial Manufacturing',
    email: 'accounts@apexprecision.in',
    phone: '+91 9820112233',
    city: 'Mumbai',
    ca: 'CA Neeraj Sharma',
  });
  ws.addRow({
    legalName: 'Narmada Agro Traders LLP',
    tradeName: 'Narmada Agro',
    entityType: 'LLP',
    pan: 'AAJFN7812P',
    gstins: '24AAJFN7812P1Z8',
    state: 'Gujarat',
    regType: 'Regular',
    frequency: 'Quarterly (QRMP)',
    nature: 'Wholesale Trading',
    email: 'finance@narmadaagro.in',
    phone: '+91 9825099887',
    city: 'Ahmedabad',
    ca: 'CA Ritu Verma',
  });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export interface ImportedGstClientRow {
  rowNumber: number;
  legalName: string;
  tradeName: string;
  entityType: 'Individual' | 'Proprietorship' | 'Partnership' | 'LLP' | 'Company';
  pan: string;
  gstRegistrations: Array<{
    gstin: string;
    legalName: string;
    tradeName: string;
    state: string;
    stateCode: string;
    registrationType: 'Regular' | 'Composition' | 'ISD' | 'SEZ' | 'Casual' | 'Non-Resident' | 'TDS' | 'TCS';
    frequency: 'Monthly' | 'Quarterly (QRMP)';
    isPrimary: boolean;
    active: boolean;
  }>;
  state: string;
  natureOfBusiness: string;
  primaryEmail: string;
  phone: string;
  city: string;
  responsibleCaName: string;
  validationErrors: string[];
}

export async function parseGstClientExcelBuffer(buffer: Buffer): Promise<ImportedGstClientRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('Excel file has no worksheets.');

  const headerMap = new Map<string, number>();
  ws.getRow(1).eachCell((cell, colNumber) => {
    const key = String(cell.text || cell.value || '').trim().toLowerCase();
    if (key) headerMap.set(key, colNumber);
  });

  const pick = (row: ExcelJS.Row, candidates: string[]): string => {
    for (const c of candidates) {
      for (const [hdr, col] of headerMap.entries()) {
        if (hdr.includes(c)) {
          const val = String(row.getCell(col).text || row.getCell(col).value || '').trim();
          if (val) return val;
        }
      }
    }
    return '';
  };

  const validEntities = new Set(['Individual', 'Proprietorship', 'Partnership', 'LLP', 'Company']);
  const validRegTypes = new Set(['Regular', 'Composition', 'ISD', 'SEZ', 'Casual', 'Non-Resident', 'TDS', 'TCS']);

  const results: ImportedGstClientRow[] = [];
  for (let r = 2; r <= Math.min(ws.rowCount, 501); r++) {
    const row = ws.getRow(r);
    const legalName = pick(row, ['legal name', 'client name', 'name']);
    const gstinsRaw = pick(row, ['gstin']);
    if (!legalName && !gstinsRaw) continue;

    const tradeName = pick(row, ['trade name']);
    const rawEntity = pick(row, ['entity']);
    const entityType = (validEntities.has(rawEntity) ? rawEntity : 'Company') as ImportedGstClientRow['entityType'];
    const rawReg = pick(row, ['registration type', 'reg type']);
    const regType = (validRegTypes.has(rawReg) ? rawReg : 'Regular') as ImportedGstClientRow['gstRegistrations'][0]['registrationType'];
    const rawFreq = pick(row, ['frequency', 'filing']);
    const frequency: 'Monthly' | 'Quarterly (QRMP)' = rawFreq.toLowerCase().includes('quart') || rawFreq.toLowerCase().includes('qrmp')
      ? 'Quarterly (QRMP)'
      : 'Monthly';
    const fallbackState = pick(row, ['state']) || 'Maharashtra';
    const panRaw = pick(row, ['pan']).toUpperCase();
    const natureOfBusiness = pick(row, ['nature', 'business']);
    const primaryEmail = pick(row, ['email']).toLowerCase();
    const phone = pick(row, ['phone', 'mobile']);
    const city = pick(row, ['city']);
    const responsibleCaName = pick(row, ['responsible', 'ca']) || 'CA Neeraj Sharma';

    const validationErrors: string[] = [];
    if (!legalName) validationErrors.push('Legal Name is required');

    const gstinList = gstinsRaw
      .split(/[,;\n]+/)
      .map((g) => g.trim().toUpperCase())
      .filter(Boolean);

    const gstRegistrations = gstinList.map((gstin, idx) => {
      const code = gstin.slice(0, 2);
      const mappedState = STATE_CODE_MAP[code] || fallbackState;
      if (!GSTIN_REGEX.test(gstin)) {
        validationErrors.push(`Invalid GSTIN "${gstin}"`);
      }
      return {
        gstin,
        legalName,
        tradeName,
        state: mappedState,
        stateCode: STATE_CODE_MAP[code] ? code : '',
        registrationType: regType,
        frequency,
        isPrimary: idx === 0,
        active: true,
      };
    });

    const derivedPan = panRaw || (gstinList[0] && gstinList[0].length === 15 ? gstinList[0].slice(2, 12) : '');
    const emailResolved = primaryEmail || `${legalName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'client'}@example.in`;

    results.push({
      rowNumber: r,
      legalName: legalName || `Unnamed Client Row ${r}`,
      tradeName,
      entityType,
      pan: derivedPan,
      gstRegistrations,
      state: gstRegistrations[0]?.state || fallbackState,
      natureOfBusiness,
      primaryEmail: emailResolved,
      phone,
      city,
      responsibleCaName,
      validationErrors,
    });
  }

  return results;
}

// ============================================================================
// SAMPLE GST FILE GENERATOR (FOR QUICK TESTING OF B2 UPLOAD & MAPPING)
// ============================================================================

export async function generateSampleGstFile(datasetType: ServerGstDatasetType): Promise<{
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}> {
  if (datasetType === 'gstr_2b') {
    const payload = {
      data: {
        gstin: '27AABCV1234F1Z5',
        rtnprd: '012026',
        docdata: {
          b2b: [
            {
              ctin: '27AAACR5055K1Z9',
              trdnm: 'Reliance Industrial Supplies Pvt Ltd',
              inv: [
                {
                  inum: 'RIS/25-26/0814',
                  dt: '14-01-2026',
                  val: 141600,
                  pos: '27',
                  rev: 'N',
                  typ: 'R',
                  itcavl: 'Y',
                  items: [{ txval: 120000, igst: 0, cgst: 10800, sgst: 10800, cess: 0 }],
                },
                {
                  inum: 'RIS/25-26/0892',
                  dt: '22-01-2026',
                  val: 88500,
                  pos: '27',
                  rev: 'N',
                  typ: 'R',
                  itcavl: 'Y',
                  items: [{ txval: 75000, igst: 0, cgst: 6750, sgst: 6750, cess: 0 }],
                },
              ],
            },
            {
              ctin: '24AADCT6611M1Z4',
              trdnm: 'Surat Polymers & Packaging LLP',
              inv: [
                {
                  inum: 'SPP/2026/0145',
                  dt: '18-01-2026',
                  val: 236000,
                  pos: '27',
                  rev: 'N',
                  typ: 'R',
                  itcavl: 'Y',
                  items: [{ txval: 200000, igst: 36000, cgst: 0, sgst: 0, cess: 0 }],
                },
              ],
            },
          ],
          cdnr: [
            {
              ctin: '24AADCT6611M1Z4',
              trdnm: 'Surat Polymers & Packaging LLP',
              nt: [
                {
                  ntnum: 'SPP/CN/2026/009',
                  dt: '25-01-2026',
                  typ: 'C',
                  val: 11800,
                  pos: '27',
                  rev: 'N',
                  itcavl: 'Y',
                  items: [{ txval: 10000, igst: 1800, cgst: 0, sgst: 0, cess: 0 }],
                },
              ],
            },
          ],
        },
      },
    };
    return {
      fileName: 'Sample_GSTR2B_Jan2026.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(payload, null, 2), 'utf-8'),
    };
  }

  if (datasetType === 'gstr_3b') {
    const payload = {
      gstin: '27AABCV1234F1Z5',
      ret_period: '012026',
      sup_details: {
        osup_det: { txval: 1850000, iamt: 144000, camt: 94500, samt: 94500, csamt: 0 },
        osup_zero: { txval: 320000, iamt: 0, camt: 0, samt: 0, csamt: 0 },
        isup_rev: { txval: 45000, iamt: 0, camt: 4050, samt: 4050, csamt: 0 },
      },
      itc_elg: {
        itc_avl: [{ ty: 'OTH', iamt: 112000, camt: 68400, samt: 68400, csamt: 0 }],
      },
    };
    return {
      fileName: 'Sample_GSTR3B_Summary_Jan2026.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(payload, null, 2), 'utf-8'),
    };
  }

  if (datasetType === 'e_invoice') {
    const payload = [
      {
        Irn: 'a1b2c3d4e5f6789012345678901234567890123456789012345678901234abcd',
        AckNo: '112610984512345',
        AckDt: '2026-01-12',
        DocDtls: { Typ: 'INV', No: 'VLS/25-26/1041', Dt: '12-01-2026' },
        SellerDtls: { Gstin: '27AABCV1234F1Z5', LglNm: 'Veritas Logistics Pvt Ltd' },
        BuyerDtls: { Gstin: '29AAFCM9876E1Z3', LglNm: 'Mysore Auto Assemblies Ltd', Pos: '29' },
        ValDtls: { AssVal: 450000, IgstVal: 81000, CgstVal: 0, SgstVal: 0, CesVal: 0, TotInvVal: 531000 },
      },
      {
        Irn: 'f9e8d7c6b5a4321098765432109876543210987654321098765432109876ef01',
        AckNo: '112610984599881',
        AckDt: '2026-01-21',
        DocDtls: { Typ: 'INV', No: 'VLS/25-26/1089', Dt: '21-01-2026' },
        SellerDtls: { Gstin: '27AABCV1234F1Z5', LglNm: 'Veritas Logistics Pvt Ltd' },
        BuyerDtls: { Gstin: '27AACCT2234R1Z1', LglNm: 'Pune Precision Tools Pvt Ltd', Pos: '27' },
        ValDtls: { AssVal: 280000, IgstVal: 0, CgstVal: 25200, SgstVal: 25200, CesVal: 0, TotInvVal: 330400 },
      },
    ];
    return {
      fileName: 'Sample_EInvoice_IRN_Jan2026.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(payload, null, 2), 'utf-8'),
    };
  }

  // Purchase Register Excel (.xlsx) with 1 intentional invalid GSTIN row & 1 IGST+CGST conflict row for demoing validation
  if (datasetType === 'purchase_register') {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Purchase Register');
    ws.columns = [
      { header: 'Vendor GSTIN', key: 'gstin', width: 20 },
      { header: 'Supplier Name', key: 'name', width: 30 },
      { header: 'Bill No', key: 'invNo', width: 18 },
      { header: 'Bill Date', key: 'invDate', width: 14 },
      { header: 'Place of Supply', key: 'pos', width: 16 },
      { header: 'Taxable Amount', key: 'taxable', width: 16 },
      { header: 'IGST Amount', key: 'igst', width: 14 },
      { header: 'CGST Amount', key: 'cgst', width: 14 },
      { header: 'SGST Amount', key: 'sgst', width: 14 },
      { header: 'Cess', key: 'cess', width: 10 },
      { header: 'Gross Total', key: 'total', width: 16 },
      { header: 'RCM', key: 'rcm', width: 8 },
    ];
    ws.getRow(1).font = { bold: true };
    ws.addRow({ gstin: '27AAACR5055K1Z9', name: 'Reliance Industrial Supplies Pvt Ltd', invNo: 'RIS/25-26/0814', invDate: '14-01-2026', pos: '27-Maharashtra', taxable: 120000, igst: 0, cgst: 10800, sgst: 10800, cess: 0, total: 141600, rcm: 'N' });
    ws.addRow({ gstin: '27AAACR5055K1Z9', name: 'Reliance Industrial Supplies Pvt Ltd', invNo: 'RIS/25-26/0892', invDate: '22-01-2026', pos: '27-Maharashtra', taxable: 75000, igst: 0, cgst: 6750, sgst: 6750, cess: 0, total: 88500, rcm: 'N' });
    ws.addRow({ gstin: '24AADCT6611M1Z4', name: 'Surat Polymers & Packaging LLP', invNo: 'SPP/2026/0145', invDate: '18-01-2026', pos: '27-Maharashtra', taxable: 200000, igst: 36000, cgst: 0, sgst: 0, cess: 0, total: 236000, rcm: 'N' });
    ws.addRow({ gstin: '27INVALIDGSTIN', name: 'Faulty Vendor Entry Ltd', invNo: 'FV/2026/001', invDate: '26-01-2026', pos: '27-Maharashtra', taxable: 50000, igst: 9000, cgst: 0, sgst: 0, cess: 0, total: 59000, rcm: 'N' });
    ws.addRow({ gstin: '29AABCM1122K1Z3', name: 'Bengaluru Logistics Corp', invNo: 'BLC/2026/092', invDate: '28-01-2026', pos: '27-Maharashtra', taxable: 30000, igst: 5400, cgst: 2700, sgst: 2700, cess: 0, total: 40800, rcm: 'N' });
    const buf = await wb.xlsx.writeBuffer();
    return {
      fileName: 'Sample_Purchase_Register_Jan2026.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(buf),
    };
  }

  // Sales Register / GSTR-1 / CDNR / GSTR-2A / Other CSV
  const csvLines = [
    'Customer GSTIN,Party Name,Invoice Number,Invoice Date,Doc Type,Place of Supply,Taxable Value,IGST,CGST,SGST,Cess,Total Invoice Value,Reverse Charge',
    '29AAFCM9876E1Z3,Mysore Auto Assemblies Ltd,INV/25-26/401,10-01-2026,INV,29-Karnataka,350000,63000,0,0,0,413000,N',
    '27AACCT2234R1Z1,Pune Precision Tools Pvt Ltd,INV/25-26/402,15-01-2026,INV,27-Maharashtra,180000,0,16200,16200,0,212400,N',
    '24AAJFN7812P1Z8,Narmada Agro Traders LLP,CN/25-26/018,24-01-2026,CN,24-Gujarat,-25000,-4500,0,0,0,-29500,N',
  ];
  return {
    fileName: `Sample_${datasetType.toUpperCase()}_Jan2026.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(csvLines.join('\n'), 'utf-8'),
  };
}
