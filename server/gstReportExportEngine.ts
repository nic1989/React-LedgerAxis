import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import type { GstReportExportPayload, GstReportKind } from '../src/types';

export interface ResolvedImageAsset {
  buffer: Buffer;
  ext: 'png' | 'jpeg';
}

export type ResolveImageFn = (storagePath: string) => ResolvedImageAsset | null;

export const ALLOWED_GST_REPORT_KINDS = new Set<GstReportKind>([
  'complete_reconciliation',
  'matched_invoices',
  'unmatched_invoices',
  'partial_matches',
  'supplier_mismatch',
  'itc_difference',
  'gstr1_comparison',
  'gstr3b_comparison',
  'credit_note_report',
  'tax_summary',
  'monthly_working_paper',
  'management_summary',
]);

function sanitizeHexColor(input: string | undefined, fallback = '#0F766E'): string {
  const s = String(input || '').trim();
  return /^#[0-9A-Fa-f]{6}$/.test(s) ? s : fallback;
}

function hexToArgb(hex: string): string {
  return `FF${sanitizeHexColor(hex).slice(1).toUpperCase()}`;
}

function fmtInrPdf(val: number): string {
  const n = Number(val || 0);
  const abs = Math.abs(n).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return n < 0 ? `-Rs. ${abs}` : `Rs. ${abs}`;
}

function sanitizeSheetName(raw: string, fallback: string, used: Set<string>): string {
  const cleaned = String(raw || fallback)
    .replace(/[\\/*?:[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 28);
  let candidate = cleaned || fallback;
  let idx = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` ${idx++}`;
    candidate = `${(cleaned || fallback).slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

export function detectSafeImageBuffer(buf: Buffer): 'png' | 'jpeg' | null {
  if (!buf || buf.length < 16 || buf.length > 2 * 1024 * 1024) return null;
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  // JPEG signature: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpeg';
  }
  return null;
}

/**
 * Generates an executive, client-branded & CA-signed A4 PDF report using PDFKit.
 */
export async function buildBrandedGstReportPdfBuffer(
  payload: GstReportExportPayload,
  resolveImage: ResolveImageFn
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    try {
      const accent = sanitizeHexColor(payload.branding?.accentColor, '#0F766E');
      const doc = new PDFDocument({
        size: 'A4',
        margin: 36,
        bufferPages: true,
        info: {
          Title: payload.reportTitle || 'GST Compliance Report',
          Author: payload.branding?.firmName || 'Chartered Accountants',
          Subject: `${payload.client?.name || 'Client'} - ${payload.returnPeriod || ''}`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const pageWidth = doc.page.width; // 595.28
      const pageHeight = doc.page.height; // 841.89
      const marginX = 36;
      const contentWidth = pageWidth - marginX * 2; // ~523

      const logoAsset = payload.branding?.logoStoragePath
        ? resolveImage(payload.branding.logoStoragePath)
        : null;
      const signatureAsset = payload.branding?.signatureStoragePath
        ? resolveImage(payload.branding.signatureStoragePath)
        : null;

      // Top Branded Accent Bar
      doc.rect(0, 0, pageWidth, 8).fill(accent);

      // CA Firm Header (Left: Optional Logo + Firm Info; Right: Report Title & Period)
      let headerLeftX = marginX;
      if (logoAsset) {
        try {
          doc.image(logoAsset.buffer, marginX, 22, { fit: [54, 46] });
          headerLeftX = marginX + 64;
        } catch {
          headerLeftX = marginX;
        }
      }

      const firmName = String(payload.branding?.firmName || 'LedgerAxis Chartered Accountants').slice(0, 140);
      const firmTagline = String(payload.branding?.firmTagline || 'Chartered Accountants').slice(0, 140);
      const firmFrn = String(payload.branding?.firmFrn || '').slice(0, 40);
      const firmAddr = String(payload.branding?.firmAddress || '').slice(0, 220);
      const firmContact = [payload.branding?.firmEmail, payload.branding?.firmPhone]
        .filter(Boolean)
        .join('  |  ')
        .slice(0, 140);

      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(14)
        .text(firmName, headerLeftX, 22, { width: 270 });
      let leftCursor = doc.y + 1;
      doc.fillColor('#475569').font('Helvetica').fontSize(8.2);
      const subLine = [firmTagline, firmFrn ? `FRN: ${firmFrn}` : ''].filter(Boolean).join('  |  ');
      if (subLine) {
        doc.text(subLine, headerLeftX, leftCursor, { width: 270 });
        leftCursor = doc.y + 1;
      }
      if (firmAddr) {
        doc.text(firmAddr, headerLeftX, leftCursor, { width: 270 });
        leftCursor = doc.y + 1;
      }
      if (firmContact) {
        doc.text(firmContact, headerLeftX, leftCursor, { width: 270 });
        leftCursor = doc.y + 1;
      }

      // Right Block: Report Title & Period
      const rightX = marginX + 305;
      const rightW = contentWidth - 305;
      doc.fillColor(accent).font('Helvetica-Bold').fontSize(12)
        .text(String(payload.reportTitle || 'GST Report').slice(0, 90), rightX, 22, {
          width: rightW,
          align: 'right',
        });
      let rightCursor = doc.y + 2;
      doc.fillColor('#334155').font('Helvetica').fontSize(8.2);
      doc.text(`Financial Year: ${payload.financialYear || '2026-27'}`, rightX, rightCursor, {
        width: rightW,
        align: 'right',
      });
      rightCursor = doc.y + 1;
      doc.text(`Return Period: ${payload.returnPeriod || 'All'}`, rightX, rightCursor, {
        width: rightW,
        align: 'right',
      });
      rightCursor = doc.y + 1;
      doc.fillColor('#64748B').text(
        `Generated: ${String(payload.generatedAt || new Date().toISOString().slice(0, 10)).slice(0, 24)}`,
        rightX,
        rightCursor,
        { width: rightW, align: 'right' }
      );
      rightCursor = doc.y + 4;

      let y = Math.max(leftCursor, rightCursor, 76) + 6;
      doc.moveTo(marginX, y).lineTo(pageWidth - marginX, y).strokeColor('#CBD5E1').lineWidth(0.75).stroke();
      y += 10;

      // Client-Branded Info Strip
      if (payload.branding?.showClientBrandHeader !== false) {
        const clientBoxH = payload.branding?.clientBannerNote ? 60 : 48;
        doc.roundedRect(marginX, y, contentWidth, clientBoxH, 4)
          .fillAndStroke('#F8FAFC', '#E2E8F0');

        doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(7.5)
          .text('PREPARED FOR CLIENT', marginX + 10, y + 7);
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5)
          .text(String(payload.client?.legalName || payload.client?.name || 'Client').slice(0, 90), marginX + 10, y + 18, {
            width: 280,
          });
        doc.fillColor('#475569').font('Helvetica').fontSize(8)
          .text(
            [
              payload.client?.address,
              payload.client?.state,
              payload.client?.email,
            ]
              .filter(Boolean)
              .join('  |  ')
              .slice(0, 140),
            marginX + 10,
            y + 32,
            { width: 310 }
          );

        const cRightX = marginX + 325;
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5)
          .text(`GSTIN: ${payload.client?.gstin || 'N/A'}`, cRightX, y + 14, {
            width: contentWidth - 335,
            align: 'right',
          });
        doc.fillColor('#475569').font('Helvetica').fontSize(8)
          .text(`PAN: ${payload.client?.pan || 'N/A'}`, cRightX, y + 27, {
            width: contentWidth - 335,
            align: 'right',
          });

        if (payload.branding?.clientBannerNote) {
          doc.fillColor(accent).font('Helvetica').fontSize(7.8)
            .text(String(payload.branding.clientBannerNote).slice(0, 150), marginX + 10, y + 45, {
              width: contentWidth - 20,
            });
        }
        y += clientBoxH + 10;
      }

      // Report Subtitle
      if (payload.reportSubtitle) {
        doc.fillColor('#334155').font('Helvetica').fontSize(8.5)
          .text(String(payload.reportSubtitle).slice(0, 260), marginX, y, { width: contentWidth });
        y = doc.y + 8;
      }

      // KPI Strip
      const kpis = (payload.kpis || []).slice(0, 5);
      if (kpis.length > 0) {
        const gap = 8;
        const boxW = (contentWidth - gap * (kpis.length - 1)) / kpis.length;
        const boxH = 44;
        kpis.forEach((kpi, idx) => {
          const bx = marginX + idx * (boxW + gap);
          doc.roundedRect(bx, y, boxW, boxH, 4).fillAndStroke('#FFFFFF', '#E2E8F0');
          doc.fillColor('#64748B').font('Helvetica').fontSize(7)
            .text(String(kpi.label || '').slice(0, 32), bx + 7, y + 6, { width: boxW - 14 });
          doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5)
            .text(String(kpi.value || '-').slice(0, 24), bx + 7, y + 18, { width: boxW - 14 });
          if (kpi.hint) {
            doc.fillColor('#64748B').font('Helvetica').fontSize(6.8)
              .text(String(kpi.hint).slice(0, 36), bx + 7, y + 32, { width: boxW - 14 });
          }
        });
        y += boxH + 12;
      }

      // Executive Notes
      const notes = (payload.executiveNotes || []).slice(0, 8);
      if (notes.length > 0) {
        doc.fillColor(accent).font('Helvetica-Bold').fontSize(9).text('Key Observations & Audit Notes', marginX, y);
        y = doc.y + 4;
        doc.fillColor('#334155').font('Helvetica').fontSize(8);
        for (const note of notes) {
          if (y > pageHeight - 90) {
            doc.addPage();
            y = 40;
          }
          doc.text(`•  ${String(note).slice(0, 260)}`, marginX + 6, y, { width: contentWidth - 12 });
          y = doc.y + 2.5;
        }
        y += 8;
      }

      // Helper to ensure page room
      const ensureSpace = (needed: number) => {
        if (y + needed > pageHeight - 54) {
          doc.addPage();
          y = 40;
        }
      };

      // Render Each Table Section
      for (const section of (payload.sections || []).slice(0, 12)) {
        ensureSpace(70);

        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10)
          .text(String(section.title || 'Schedule').slice(0, 100), marginX, y, { width: contentWidth });
        y = doc.y + 2;
        if (section.subtitle) {
          doc.fillColor('#64748B').font('Helvetica').fontSize(7.8)
            .text(String(section.subtitle).slice(0, 200), marginX, y, { width: contentWidth });
          y = doc.y + 4;
        } else {
          y += 3;
        }

        const cols = (section.columns || []).slice(0, 9);
        if (cols.length === 0) continue;

        // Compute balanced column widths
        const totalWeight = cols.reduce((acc, c) => acc + (c.isCurrency ? 1.05 : c.label.length > 14 ? 1.45 : 1.1), 0);
        const colWidths = cols.map((c) =>
          Math.floor(((c.isCurrency ? 1.05 : c.label.length > 14 ? 1.45 : 1.1) / totalWeight) * contentWidth)
        );
        // Adjust last col to match contentWidth exactly
        const sumW = colWidths.reduce((a, b) => a + b, 0);
        colWidths[colWidths.length - 1] += contentWidth - sumW;

        const drawTableHeader = () => {
          const headerH = 20;
          doc.rect(marginX, y, contentWidth, headerH).fill(accent);
          let cx = marginX;
          doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.3);
          cols.forEach((col, i) => {
            doc.text(String(col.label || '').slice(0, 28), cx + 4, y + 6, {
              width: colWidths[i] - 8,
              align: col.align || (col.isCurrency ? 'right' : 'left'),
              ellipsis: true,
              lineBreak: false,
            });
            cx += colWidths[i];
          });
          y += headerH;
        };

        drawTableHeader();

        const rows = (section.rows || []).slice(0, 500);
        if (rows.length === 0) {
          doc.rect(marginX, y, contentWidth, 22).fillAndStroke('#F8FAFC', '#E2E8F0');
          doc.fillColor('#64748B').font('Helvetica').fontSize(8)
            .text('No records in this section for the selected period.', marginX + 8, y + 6);
          y += 28;
          continue;
        }

        rows.forEach((row, rIdx) => {
          const rowH = 18;
          if (y + rowH > pageHeight - 52) {
            doc.addPage();
            y = 40;
            drawTableHeader();
          }

          if (rIdx % 2 === 1) {
            doc.rect(marginX, y, contentWidth, rowH).fill('#F8FAFC');
          }
          doc.moveTo(marginX, y + rowH).lineTo(marginX + contentWidth, y + rowH)
            .strokeColor('#E2E8F0').lineWidth(0.4).stroke();

          let cx = marginX;
          cols.forEach((col, i) => {
            const rawVal = row[col.key];
            const textVal =
              col.isCurrency && typeof rawVal === 'number'
                ? fmtInrPdf(rawVal)
                : rawVal === undefined || rawVal === null
                ? '-'
                : String(rawVal);

            const isTotalRow =
              String(row[cols[0].key] || '').toLowerCase().startsWith('total');
            doc
              .fillColor(isTotalRow ? '#0F172A' : '#334155')
              .font(isTotalRow ? 'Helvetica-Bold' : 'Helvetica')
              .fontSize(7.2)
              .text(textVal.slice(0, 48), cx + 4, y + 5, {
                width: colWidths[i] - 8,
                align: col.align || (col.isCurrency ? 'right' : 'left'),
                ellipsis: true,
                lineBreak: false,
              });
            cx += colWidths[i];
          });
          y += rowH;
        });

        y += 14;
      }

      // Formal CA Firm Signature & Certification Block
      ensureSpace(125);
      doc.moveTo(marginX, y).lineTo(pageWidth - marginX, y).strokeColor('#CBD5E1').lineWidth(0.75).stroke();
      y += 12;

      const sigBlockTop = y;
      // Left: Verification & Disclaimer
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5)
        .text('Verification & Scope Note', marginX, sigBlockTop, { width: 280 });
      const disclaimer = String(
        payload.branding?.footerDisclaimer ||
          'Prepared from client-supplied accounting registers and GST portal returns. Data matching in GST reconciliation does not by itself establish legal eligibility to claim Input Tax Credit under Sections 16 & 17 of the CGST Act, 2017.'
      ).slice(0, 500);
      doc.fillColor('#475569').font('Helvetica').fontSize(7.5)
        .text(disclaimer, marginX, sigBlockTop + 13, { width: 280 });

      const metaY = Math.max(doc.y + 8, sigBlockTop + 62);
      doc.fillColor('#334155').font('Helvetica').fontSize(7.8)
        .text(`Place: ${payload.branding?.signingPlace || 'Mumbai'}`, marginX, metaY);
      doc.text(
        `Date: ${payload.branding?.signingDate || new Date().toISOString().slice(0, 10)}`,
        marginX,
        metaY + 12
      );
      if (payload.branding?.udin) {
        doc.font('Helvetica-Bold').text(`UDIN: ${payload.branding.udin}`, marginX, metaY + 24);
      }

      // Right: CA Signatory Block + Uploaded Signature Image
      const sigX = marginX + 310;
      const sigW = contentWidth - 310;
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5)
        .text(`For ${firmName}`, sigX, sigBlockTop, { width: sigW, align: 'right' });
      if (firmFrn) {
        doc.fillColor('#64748B').font('Helvetica').fontSize(7.5)
          .text(`Chartered Accountants  |  FRN: ${firmFrn}`, sigX, sigBlockTop + 12, {
            width: sigW,
            align: 'right',
          });
      }

      let sigImageBottom = sigBlockTop + 60;
      if (signatureAsset) {
        try {
          doc.image(signatureAsset.buffer, sigX + sigW - 120, sigBlockTop + 24, {
            fit: [120, 38],
            align: 'right',
          });
          sigImageBottom = sigBlockTop + 66;
        } catch {
          sigImageBottom = sigBlockTop + 56;
        }
      } else {
        doc.moveTo(sigX + 60, sigBlockTop + 54).lineTo(sigX + sigW, sigBlockTop + 54)
          .strokeColor('#94A3B8').lineWidth(0.7).stroke();
      }

      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5)
        .text(
          String(payload.branding?.signatoryName || 'Authorized Signatory').slice(0, 80),
          sigX,
          sigImageBottom,
          { width: sigW, align: 'right' }
        );
      doc.fillColor('#475569').font('Helvetica').fontSize(7.8)
        .text(
          [
            payload.branding?.signatoryDesignation || 'Partner, FCA',
            payload.branding?.membershipNumber ? `M. No. ${payload.branding.membershipNumber}` : '',
          ]
            .filter(Boolean)
            .join('  |  '),
          sigX,
          sigImageBottom + 12,
          { width: sigW, align: 'right' }
        );

      // Page Numbers & Running Footer on every page
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        const footerY = pageHeight - 26;
        doc.moveTo(marginX, footerY - 4).lineTo(pageWidth - marginX, footerY - 4)
          .strokeColor('#E2E8F0').lineWidth(0.5).stroke();
        doc.fillColor('#64748B').font('Helvetica').fontSize(7.2)
          .text(
            `${firmName}  ·  ${payload.client?.name || 'Client'}  ·  ${payload.returnPeriod || ''}`,
            marginX,
            footerY,
            { width: 360 }
          );
        doc.text(`Page ${i + 1} of ${range.count}`, pageWidth - marginX - 90, footerY, {
          width: 90,
          align: 'right',
        });
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Generates an executive, client-branded & CA-signed multi-sheet Excel workbook using ExcelJS.
 */
export async function buildBrandedGstReportExcelBuffer(
  payload: GstReportExportPayload,
  resolveImage: ResolveImageFn
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = payload.branding?.firmName || 'LedgerAxis CA Practice Suite';
  wb.created = new Date();

  const accentArgb = hexToArgb(payload.branding?.accentColor || '#0F766E');
  const usedNames = new Set<string>();

  const logoAsset = payload.branding?.logoStoragePath
    ? resolveImage(payload.branding.logoStoragePath)
    : null;
  const signatureAsset = payload.branding?.signatureStoragePath
    ? resolveImage(payload.branding.signatureStoragePath)
    : null;

  // Sheet 1: Branded Executive Summary & Sign-Off
  const summarySheet = wb.addWorksheet(sanitizeSheetName('Summary & Sign-Off', 'Summary', usedNames));
  summarySheet.views = [{ state: 'frozen', ySplit: 0 }];

  const firmName = String(payload.branding?.firmName || 'LedgerAxis Chartered Accountants');
  const startRowForText = logoAsset ? 5 : 1;

  if (logoAsset) {
    try {
      const logoId = wb.addImage({
        buffer: logoAsset.buffer as unknown as ExcelJS.Buffer,
        extension: logoAsset.ext,
      });
      summarySheet.addImage(logoId, {
        tl: { col: 0, row: 0 },
        ext: { width: 120, height: 64 },
      });
      summarySheet.getRow(1).height = 20;
      summarySheet.getRow(2).height = 20;
      summarySheet.getRow(3).height = 20;
      summarySheet.getRow(4).height = 12;
    } catch {
      // Skip malformed image gracefully
    }
  }

  const titleRow = summarySheet.getRow(startRowForText);
  titleRow.getCell(1).value = firmName;
  titleRow.getCell(1).font = { bold: true, size: 15, color: { argb: 'FF0F172A' } };

  summarySheet.getRow(startRowForText + 1).getCell(1).value = [
    payload.branding?.firmTagline,
    payload.branding?.firmFrn ? `FRN: ${payload.branding.firmFrn}` : '',
    payload.branding?.firmAddress,
  ]
    .filter(Boolean)
    .join('  |  ');
  summarySheet.getRow(startRowForText + 1).getCell(1).font = { size: 9.5, color: { argb: 'FF475569' } };

  const repTitleRow = summarySheet.getRow(startRowForText + 3);
  repTitleRow.getCell(1).value = payload.reportTitle || 'GST Compliance Report';
  repTitleRow.getCell(1).font = { bold: true, size: 13, color: { argb: accentArgb } };

  summarySheet.getRow(startRowForText + 4).getCell(1).value = payload.reportSubtitle || '';
  summarySheet.getRow(startRowForText + 4).getCell(1).font = { size: 9.5, color: { argb: 'FF64748B' } };

  let cursor = startRowForText + 6;

  // Client Branding Block
  const clientHeader = summarySheet.getRow(cursor++);
  clientHeader.values = ['Client & Engagement Details', '', 'Statutory Identifiers', ''];
  clientHeader.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  for (let c = 1; c <= 4; c++) {
    clientHeader.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accentArgb } };
  }
  clientHeader.height = 22;

  const clientMetaRows: Array<[string, string, string, string]> = [
    ['Client Legal Name', payload.client?.legalName || payload.client?.name || '-', 'Client GSTIN', payload.client?.gstin || 'N/A'],
    ['State / Address', [payload.client?.address, payload.client?.state].filter(Boolean).join(', ') || '-', 'Client PAN', payload.client?.pan || 'N/A'],
    ['Financial Year', payload.financialYear || '2026-27', 'Return Period', payload.returnPeriod || '-'],
    ['Generated At', payload.generatedAt || new Date().toISOString().slice(0, 10), 'Contact Email', payload.client?.email || '-'],
  ];
  for (const r of clientMetaRows) {
    const row = summarySheet.getRow(cursor++);
    row.values = r;
    row.getCell(1).font = { bold: true, size: 9.5, color: { argb: 'FF334155' } };
    row.getCell(3).font = { bold: true, size: 9.5, color: { argb: 'FF334155' } };
  }
  cursor += 1;

  // KPI Table
  if ((payload.kpis || []).length > 0) {
    const kpiHeader = summarySheet.getRow(cursor++);
    kpiHeader.values = ['Key Metric', 'Value', 'Context / Notes'];
    kpiHeader.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    for (let c = 1; c <= 3; c++) {
      kpiHeader.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accentArgb } };
    }
    kpiHeader.height = 22;

    for (const kpi of payload.kpis.slice(0, 10)) {
      const row = summarySheet.getRow(cursor++);
      row.values = [kpi.label, kpi.value, kpi.hint || ''];
      row.getCell(2).font = { bold: true, color: { argb: 'FF0F172A' } };
    }
    cursor += 1;
  }

  // Executive Notes
  if ((payload.executiveNotes || []).length > 0) {
    const noteHeader = summarySheet.getRow(cursor++);
    noteHeader.getCell(1).value = 'Key Observations & Statutory Notes';
    noteHeader.getCell(1).font = { bold: true, size: 10.5, color: { argb: accentArgb } };
    for (const note of payload.executiveNotes.slice(0, 10)) {
      const row = summarySheet.getRow(cursor++);
      row.getCell(1).value = `• ${note}`;
    }
    cursor += 1;
  }

  // CA Signatory Block
  const sigHeader = summarySheet.getRow(cursor++);
  sigHeader.values = ['CA Firm Sign-Off & Certification', '', ''];
  sigHeader.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  for (let c = 1; c <= 3; c++) {
    sigHeader.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  }
  sigHeader.height = 22;

  const sigRows: Array<[string, string]> = [
    ['CA Firm', `${firmName}${payload.branding?.firmFrn ? ` (FRN: ${payload.branding.firmFrn})` : ''}`],
    ['Signatory Name', payload.branding?.signatoryName || 'Authorized Signatory'],
    ['Designation & Membership', [payload.branding?.signatoryDesignation, payload.branding?.membershipNumber ? `M. No. ${payload.branding.membershipNumber}` : ''].filter(Boolean).join(' | ')],
    ['UDIN', payload.branding?.udin || 'Not Applicable / Draft'],
    ['Place & Date', `${payload.branding?.signingPlace || 'Mumbai'} | ${payload.branding?.signingDate || new Date().toISOString().slice(0, 10)}`],
    ['Disclaimer', payload.branding?.footerDisclaimer || ''],
  ];
  const sigImageAnchorRow = cursor;
  for (const sr of sigRows) {
    const row = summarySheet.getRow(cursor++);
    row.values = [sr[0], sr[1]];
    row.getCell(1).font = { bold: true, size: 9.5 };
  }

  if (signatureAsset) {
    try {
      const sigId = wb.addImage({
        buffer: signatureAsset.buffer as unknown as ExcelJS.Buffer,
        extension: signatureAsset.ext,
      });
      summarySheet.addImage(sigId, {
        tl: { col: 2.2, row: sigImageAnchorRow - 1 },
        ext: { width: 150, height: 55 },
      });
    } catch {
      // Skip malformed image gracefully
    }
  }

  summarySheet.columns = [
    { width: 28 },
    { width: 38 },
    { width: 24 },
    { width: 32 },
  ];

  // Dedicated Worksheets for Each Report Section
  for (const section of (payload.sections || []).slice(0, 12)) {
    const sheet = wb.addWorksheet(sanitizeSheetName(section.title, 'Schedule', usedNames));
    sheet.addRow([`${payload.reportTitle} — ${section.title}`]).font = {
      bold: true,
      size: 12,
      color: { argb: accentArgb },
    };
    sheet.addRow([
      `Client: ${payload.client?.name || '-'} (${payload.client?.gstin || 'N/A'}) | FY ${payload.financialYear} | Period: ${payload.returnPeriod}`,
    ]).font = { size: 9.5, color: { argb: 'FF475569' } };
    if (section.subtitle) {
      sheet.addRow([section.subtitle]).font = { size: 9, italic: true, color: { argb: 'FF64748B' } };
    }
    sheet.addRow([]);

    const cols = (section.columns || []).slice(0, 14);
    const headerRow = sheet.addRow(cols.map((c) => c.label));
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    headerRow.height = 24;
    headerRow.eachCell((cell, colIdx) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accentArgb } };
      const colDef = cols[colIdx - 1];
      cell.alignment = {
        vertical: 'middle',
        horizontal: colDef?.align || (colDef?.isCurrency ? 'right' : 'left'),
        wrapText: true,
      };
    });

    sheet.views = [{ state: 'frozen', ySplit: headerRow.number }];

    for (const row of (section.rows || []).slice(0, 2000)) {
      const values = cols.map((c) => {
        const val = row[c.key];
        if (val === undefined || val === null) return '';
        return val;
      });
      const added = sheet.addRow(values);
      const isTotal = String(values[0] || '').toLowerCase().startsWith('total');
      if (isTotal) {
        added.font = { bold: true };
      }
      added.eachCell((cell, colIdx) => {
        const colDef = cols[colIdx - 1];
        if (colDef?.isCurrency && typeof cell.value === 'number') {
          cell.numFmt = '₹#,##0.00';
          cell.alignment = { horizontal: 'right' };
        } else if (colDef?.align === 'right') {
          cell.alignment = { horizontal: 'right' };
        }
      });
    }

    sheet.columns.forEach((col) => {
      let maxLen = 14;
      col.eachCell?.({ includeEmpty: true }, (cell) => {
        const s = cell.value === null || cell.value === undefined ? '' : String(cell.value);
        maxLen = Math.max(maxLen, Math.min(44, s.length + 3));
      });
      col.width = maxLen;
    });
  }

  const rawBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(rawBuf);
}
