import type {
  GstNormalizedRowPreview,
  Gstr1B2cSummaryRow,
  Gstr1ExceptionCode,
  Gstr1HsnSummaryRow,
  Gstr1InvoiceRow,
  Gstr1MonthSummaryRow,
  Gstr1ReconciledItem,
  Gstr1ReconciliationResult,
  Gstr1ReconciliationRules,
  Gstr1SupplyBucket,
  Gstr1TaxHeadComparisonRow,
} from '../src/types';

const DEFAULT_RULES: Gstr1ReconciliationRules = {
  taxableTolerance: 10,
  taxTolerance: 5,
  dateToleranceDays: 5,
  ignoreSpecialCharsAndSpaces: true,
  ignoreLeadingZeros: true,
  enableDuplicateDetection: true,
};

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizeDocNo(raw: string, rules: Gstr1ReconciliationRules): string {
  let s = String(raw || '').trim().toUpperCase();
  if (rules.ignoreSpecialCharsAndSpaces) {
    s = s.replace(/[^A-Z0-9]/g, '');
  }
  if (rules.ignoreLeadingZeros) {
    s = s.replace(/^0+/, '');
  }
  return s;
}

function normalizeDocType(raw: string): 'INV' | 'CN' | 'DN' {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'CN' || s === 'CR' || s.includes('CREDIT')) return 'CN';
  if (s === 'DN' || s === 'DR' || s.includes('DEBIT')) return 'DN';
  return 'INV';
}

function parseDateToUtcMs(raw: string): number | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const dt = Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(dt) ? null : dt;
  }
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (dmy) {
    const yr = Number(dmy[3]) < 100 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    const dt = Date.UTC(yr, Number(dmy[2]) - 1, Number(dmy[1]));
    return Number.isNaN(dt) ? null : dt;
  }
  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? null : parsed;
}

function dateDiffDays(a: string, b: string): number | null {
  const msA = parseDateToUtcMs(a);
  const msB = parseDateToUtcMs(b);
  if (msA === null || msB === null) return null;
  return Math.round(Math.abs(msA - msB) / (1000 * 60 * 60 * 24));
}

function extractMonthKey(dateStr: string, fallbackPeriod: string): string {
  const s = String(dateStr || '').trim();
  const iso = s.match(/^(\d{4})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}`;
  return fallbackPeriod || '2026-04';
}

function inferRateSlab(taxable: number, totalTax: number): number {
  const base = Math.abs(taxable);
  if (base < 1) return 0;
  const pct = (Math.abs(totalTax) / base) * 100;
  const slabs = [0, 3, 5, 12, 18, 28];
  let best = slabs[0];
  let bestDist = Infinity;
  for (const s of slabs) {
    const dist = Math.abs(pct - s);
    if (dist < bestDist) {
      bestDist = dist;
      best = s;
    }
  }
  return bestDist <= 1.25 ? best : round2(pct);
}

function classifySupplyBucket(row: GstNormalizedRowPreview): {
  bucket: Gstr1SupplyBucket;
  exportType: 'WPAY' | 'WOPAY' | '';
} {
  const docType = normalizeDocType(row.documentType);
  const pos = String(row.placeOfSupply || '').trim().toUpperCase();
  const docNo = String(row.documentNumber || '').trim().toUpperCase();
  const gstin = String(row.counterpartyGstin || '').trim().toUpperCase();
  const party = String(row.partyName || '').trim().toUpperCase();
  const totalTax = round2((row.igst || 0) + (row.cgst || 0) + (row.sgst || 0));

  if (docType === 'CN') return { bucket: 'CREDIT_NOTE', exportType: '' };
  if (docType === 'DN') return { bucket: 'DEBIT_NOTE', exportType: '' };

  const isExport =
    pos.includes('EXPORT') ||
    pos.includes('FOREIGN') ||
    pos.startsWith('96') ||
    pos.startsWith('97') ||
    docNo.startsWith('EXP') ||
    party.includes('OVERSEAS') ||
    party.includes('EXPORT') ||
    party.includes('LLC') ||
    party.includes('GMBH');
  if (isExport) {
    return {
      bucket: 'EXPORT',
      exportType: totalTax > 0 ? 'WPAY' : 'WOPAY',
    };
  }

  if (GSTIN_REGEX.test(gstin)) {
    return { bucket: 'B2B', exportType: '' };
  }

  return { bucket: 'B2C', exportType: '' };
}

function toGstr1InvoiceRow(
  raw: GstNormalizedRowPreview,
  source: 'gstr_1' | 'sales_register',
  idx: number
): Gstr1InvoiceRow {
  const docType = normalizeDocType(raw.documentType);
  const sign = docType === 'CN' ? -1 : 1;
  const taxableValue = round2(Math.abs(Number(raw.taxableValue) || 0) * sign);
  const igst = round2(Math.abs(Number(raw.igst) || 0) * sign);
  const cgst = round2(Math.abs(Number(raw.cgst) || 0) * sign);
  const sgst = round2(Math.abs(Number(raw.sgst) || 0) * sign);
  const cess = round2(Math.abs(Number(raw.cess) || 0) * sign);
  const totalTax = round2(igst + cgst + sgst + cess);
  const totalValue = round2(
    Number(raw.totalValue) ? Math.abs(Number(raw.totalValue)) * sign : taxableValue + totalTax
  );
  const { bucket, exportType } = classifySupplyBucket(raw);

  return {
    uid: `${source === 'gstr_1' ? 'g1' : 'sr'}_${idx + 1}`,
    source,
    rowNumber: raw.rowNumber || idx + 1,
    bucket,
    counterpartyGstin: String(raw.counterpartyGstin || '').trim().toUpperCase(),
    partyName: String(raw.partyName || (bucket === 'B2C' ? 'Unregistered B2C Retail' : 'Customer')).trim(),
    documentNumber: String(raw.documentNumber || '').trim(),
    documentDate: String(raw.documentDate || '').trim(),
    documentType: docType,
    placeOfSupply: String(raw.placeOfSupply || '24-Gujarat').trim(),
    hsnCode: String(raw.hsnCode || '9983').trim(),
    taxableValue,
    igst,
    cgst,
    sgst,
    cess,
    totalTax,
    totalValue,
    inferredRate: inferRateSlab(taxableValue, igst + cgst + sgst),
    exportType,
    irn: String(raw.irn || '').trim(),
  };
}

function flagDuplicates(rows: Gstr1InvoiceRow[], rules: Gstr1ReconciliationRules): void {
  if (!rules.enableDuplicateDetection) return;
  const seen = new Map<string, Gstr1InvoiceRow>();
  for (const r of rows) {
    if (r.bucket === 'B2C' && !r.documentNumber) continue;
    const norm = normalizeDocNo(r.documentNumber, rules);
    if (!norm) continue;
    const key = `${r.bucket}|${r.counterpartyGstin}|${norm}`;
    const prev = seen.get(key);
    if (prev) {
      r.possibleDuplicateOf = prev.documentNumber;
      if (!prev.possibleDuplicateOf) prev.possibleDuplicateOf = r.documentNumber;
    } else {
      seen.set(key, r);
    }
  }
}

function suggestedActionForExceptions(exceptions: Gstr1ExceptionCode[], bucket: Gstr1SupplyBucket): string {
  if (exceptions.length === 0) return 'No action required — reconciled';
  if (exceptions.includes('duplicate_invoice')) return 'Investigate duplicate outward invoice entry';
  if (exceptions.includes('missing_in_gstr1')) {
    return bucket === 'CREDIT_NOTE'
      ? 'Report missing credit note in GSTR-1 Table 9B to reduce liability'
      : 'Include missing outward supply in GSTR-1 or amendment table';
  }
  if (exceptions.includes('missing_in_sales_register')) {
    return 'Verify extra GSTR-1 entry against accounting sales ledger';
  }
  if (exceptions.includes('tax_rate_mismatch')) return 'Verify GST rate slab and HSN classification; amend if needed';
  if (exceptions.includes('gstin_mismatch')) return 'Verify buyer GSTIN and file B2B amendment (Table 9A)';
  if (exceptions.includes('tax_liability_mismatch')) return 'Reconcile IGST/CGST/SGST tax breakup with invoice copy';
  if (exceptions.includes('taxable_value_mismatch')) return 'Check discount/freight treatment in taxable value';
  if (exceptions.includes('date_mismatch')) return 'Verify invoice date for return period cut-off';
  return 'Review invoice discrepancy';
}

export function runGstr1ReconciliationEngine(params: {
  clientId: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  gstr1BatchIds: string[];
  salesBatchIds: string[];
  gstr1InputRows: GstNormalizedRowPreview[];
  salesInputRows: GstNormalizedRowPreview[];
  rules?: Partial<Gstr1ReconciliationRules>;
}): Gstr1ReconciliationResult {
  const rules: Gstr1ReconciliationRules = {
    ...DEFAULT_RULES,
    ...(params.rules || {}),
    taxableTolerance: Math.max(0, Number(params.rules?.taxableTolerance ?? DEFAULT_RULES.taxableTolerance)),
    taxTolerance: Math.max(0, Number(params.rules?.taxTolerance ?? DEFAULT_RULES.taxTolerance)),
    dateToleranceDays: Math.max(0, Number(params.rules?.dateToleranceDays ?? DEFAULT_RULES.dateToleranceDays)),
  };

  const gstr1Rows = params.gstr1InputRows.map((r, i) => toGstr1InvoiceRow(r, 'gstr_1', i));
  const salesRows = params.salesInputRows.map((r, i) => toGstr1InvoiceRow(r, 'sales_register', i));

  flagDuplicates(gstr1Rows, rules);
  flagDuplicates(salesRows, rules);

  const matchedG1 = new Set<string>();
  const matchedSr = new Set<string>();
  const items: Gstr1ReconciledItem[] = [];
  let seq = 1;

  const buildPair = (g1: Gstr1InvoiceRow | null, sr: Gstr1InvoiceRow | null): Gstr1ReconciledItem => {
    const bucket = (sr || g1)!.bucket;
    const g1Taxable = g1 ? g1.taxableValue : 0;
    const srTaxable = sr ? sr.taxableValue : 0;
    const taxableDiff = round2(srTaxable - g1Taxable);

    const g1Igst = g1 ? g1.igst : 0;
    const srIgst = sr ? sr.igst : 0;
    const g1Cgst = g1 ? g1.cgst : 0;
    const srCgst = sr ? sr.cgst : 0;
    const g1Sgst = g1 ? g1.sgst : 0;
    const srSgst = sr ? sr.sgst : 0;
    const g1Cess = g1 ? g1.cess : 0;
    const srCess = sr ? sr.cess : 0;
    const g1TotalTax = g1 ? g1.totalTax : 0;
    const srTotalTax = sr ? sr.totalTax : 0;
    const taxDiff = round2(srTotalTax - g1TotalTax);

    const exceptions: Gstr1ExceptionCode[] = [];
    const hasDuplicateWarning = Boolean(g1?.possibleDuplicateOf || sr?.possibleDuplicateOf);
    if (hasDuplicateWarning) exceptions.push('duplicate_invoice');

    if (g1 && !sr) {
      exceptions.push('missing_in_sales_register');
    } else if (!g1 && sr) {
      exceptions.push('missing_in_gstr1');
    } else if (g1 && sr) {
      if (
        bucket === 'B2B' &&
        g1.counterpartyGstin &&
        sr.counterpartyGstin &&
        g1.counterpartyGstin !== sr.counterpartyGstin
      ) {
        exceptions.push('gstin_mismatch');
      }
      if (Math.abs(g1.inferredRate - sr.inferredRate) >= 1 && Math.abs(taxDiff) > rules.taxTolerance) {
        exceptions.push('tax_rate_mismatch');
      }
      if (Math.abs(taxableDiff) > rules.taxableTolerance) {
        exceptions.push('taxable_value_mismatch');
      }
      if (
        Math.abs(taxDiff) > rules.taxTolerance ||
        Math.abs(srIgst - g1Igst) > rules.taxTolerance ||
        Math.abs(srCgst - g1Cgst) > rules.taxTolerance ||
        Math.abs(srSgst - g1Sgst) > rules.taxTolerance ||
        Math.abs(srCess - g1Cess) > rules.taxTolerance
      ) {
        exceptions.push('tax_liability_mismatch');
      }
      const dDiff = dateDiffDays(g1.documentDate, sr.documentDate);
      if (dDiff !== null && dDiff > rules.dateToleranceDays) {
        exceptions.push('date_mismatch');
      }
    }

    let outcome: 'matched' | 'partial' | 'unmatched' = 'matched';
    if (!g1 || !sr) outcome = 'unmatched';
    else if (exceptions.length > 0) outcome = 'partial';

    const invDate = sr?.documentDate || g1?.documentDate || '';
    return {
      id: `g1rec_${seq++}`,
      bucket,
      outcome,
      gstr1Row: g1,
      salesRow: sr,
      customerGstin: sr?.counterpartyGstin || g1?.counterpartyGstin || 'UNREGISTERED',
      customerName: sr?.partyName || g1?.partyName || 'Customer',
      gstr1InvoiceNo: g1?.documentNumber || '—',
      salesInvoiceNo: sr?.documentNumber || '—',
      invoiceDate: invDate,
      monthKey: extractMonthKey(invDate, params.returnPeriod),
      placeOfSupply: sr?.placeOfSupply || g1?.placeOfSupply || '24-Gujarat',
      hsnCode: sr?.hsnCode || g1?.hsnCode || '9983',
      gstr1Rate: g1 ? g1.inferredRate : 0,
      salesRate: sr ? sr.inferredRate : 0,
      gstr1Taxable: g1Taxable,
      salesTaxable: srTaxable,
      taxableDiff,
      gstr1Igst: g1Igst,
      salesIgst: srIgst,
      gstr1Cgst: g1Cgst,
      salesCgst: srCgst,
      gstr1Sgst: g1Sgst,
      salesSgst: srSgst,
      gstr1Cess: g1Cess,
      salesCess: srCess,
      gstr1TotalTax: g1TotalTax,
      salesTotalTax: srTotalTax,
      taxDiff,
      exceptions,
      suggestedAction: suggestedActionForExceptions(exceptions, bucket),
      hasDuplicateWarning,
    };
  };

  // Pass 1: Exact bucket + GSTIN + normalized invoice number
  const srByExactKey = new Map<string, Gstr1InvoiceRow[]>();
  for (const sr of salesRows) {
    const norm = normalizeDocNo(sr.documentNumber, rules);
    const key = `${sr.bucket}|${sr.counterpartyGstin}|${norm}`;
    const list = srByExactKey.get(key) || [];
    list.push(sr);
    srByExactKey.set(key, list);
  }

  for (const g1 of gstr1Rows) {
    const norm = normalizeDocNo(g1.documentNumber, rules);
    const key = `${g1.bucket}|${g1.counterpartyGstin}|${norm}`;
    const candidates = (srByExactKey.get(key) || []).filter((c) => !matchedSr.has(c.uid));
    if (candidates.length === 0) continue;
    // Choose closest taxable value candidate
    candidates.sort((a, b) => Math.abs(a.taxableValue - g1.taxableValue) - Math.abs(b.taxableValue - g1.taxableValue));
    const best = candidates[0];
    matchedG1.add(g1.uid);
    matchedSr.add(best.uid);
    items.push(buildPair(g1, best));
  }

  // Pass 2: Fallback match by bucket + normalized invoice number (catches GSTIN mismatch)
  const srByNormDoc = new Map<string, Gstr1InvoiceRow[]>();
  for (const sr of salesRows) {
    if (matchedSr.has(sr.uid)) continue;
    const norm = normalizeDocNo(sr.documentNumber, rules);
    if (!norm) continue;
    const key = `${sr.bucket}|${norm}`;
    const list = srByNormDoc.get(key) || [];
    list.push(sr);
    srByNormDoc.set(key, list);
  }

  for (const g1 of gstr1Rows) {
    if (matchedG1.has(g1.uid)) continue;
    const norm = normalizeDocNo(g1.documentNumber, rules);
    if (!norm) continue;
    const key = `${g1.bucket}|${norm}`;
    const candidates = (srByNormDoc.get(key) || []).filter((c) => !matchedSr.has(c.uid));
    if (candidates.length === 0) continue;
    candidates.sort((a, b) => Math.abs(a.taxableValue - g1.taxableValue) - Math.abs(b.taxableValue - g1.taxableValue));
    const best = candidates[0];
    matchedG1.add(g1.uid);
    matchedSr.add(best.uid);
    items.push(buildPair(g1, best));
  }

  // Remaining unmatched rows
  for (const g1 of gstr1Rows) {
    if (!matchedG1.has(g1.uid)) items.push(buildPair(g1, null));
  }
  for (const sr of salesRows) {
    if (!matchedSr.has(sr.uid)) items.push(buildPair(null, sr));
  }

  // 1. B2C Summary Comparison (Place of Supply × Rate Slab)
  const b2cMap = new Map<string, Gstr1B2cSummaryRow>();
  const addB2c = (row: Gstr1InvoiceRow) => {
    if (row.bucket !== 'B2C') return;
    const key = `${row.placeOfSupply}||${row.inferredRate}`;
    const cur = b2cMap.get(key) || {
      key,
      placeOfSupply: row.placeOfSupply,
      rateSlab: row.inferredRate,
      gstr1Count: 0,
      salesCount: 0,
      gstr1Taxable: 0,
      salesTaxable: 0,
      taxableDiff: 0,
      gstr1Tax: 0,
      salesTax: 0,
      taxDiff: 0,
      status: 'matched' as const,
    };
    if (row.source === 'gstr_1') {
      cur.gstr1Count += 1;
      cur.gstr1Taxable = round2(cur.gstr1Taxable + row.taxableValue);
      cur.gstr1Tax = round2(cur.gstr1Tax + row.totalTax);
    } else {
      cur.salesCount += 1;
      cur.salesTaxable = round2(cur.salesTaxable + row.taxableValue);
      cur.salesTax = round2(cur.salesTax + row.totalTax);
    }
    b2cMap.set(key, cur);
  };
  for (const r of gstr1Rows) addB2c(r);
  for (const r of salesRows) addB2c(r);
  const b2cSummary: Gstr1B2cSummaryRow[] = Array.from(b2cMap.values())
    .map((row) => {
      const taxableDiff = round2(row.salesTaxable - row.gstr1Taxable);
      const taxDiff = round2(row.salesTax - row.gstr1Tax);
      return {
        ...row,
        taxableDiff,
        taxDiff,
        status:
          Math.abs(taxableDiff) <= rules.taxableTolerance && Math.abs(taxDiff) <= rules.taxTolerance
            ? ('matched' as const)
            : ('variance' as const),
      };
    })
    .sort((a, b) => Math.abs(b.taxDiff) - Math.abs(a.taxDiff));

  // 2. HSN Summary Comparison
  const hsnMap = new Map<string, Gstr1HsnSummaryRow>();
  const addHsn = (row: Gstr1InvoiceRow) => {
    const code = row.hsnCode || 'UNSPECIFIED';
    const cur = hsnMap.get(code) || {
      hsnCode: code,
      gstr1Count: 0,
      salesCount: 0,
      gstr1Taxable: 0,
      salesTaxable: 0,
      taxableDiff: 0,
      gstr1Igst: 0,
      salesIgst: 0,
      gstr1Cgst: 0,
      salesCgst: 0,
      gstr1Sgst: 0,
      salesSgst: 0,
      gstr1Cess: 0,
      salesCess: 0,
      gstr1TotalTax: 0,
      salesTotalTax: 0,
      taxDiff: 0,
      status: 'matched' as const,
    };
    if (row.source === 'gstr_1') {
      cur.gstr1Count += 1;
      cur.gstr1Taxable = round2(cur.gstr1Taxable + row.taxableValue);
      cur.gstr1Igst = round2(cur.gstr1Igst + row.igst);
      cur.gstr1Cgst = round2(cur.gstr1Cgst + row.cgst);
      cur.gstr1Sgst = round2(cur.gstr1Sgst + row.sgst);
      cur.gstr1Cess = round2(cur.gstr1Cess + row.cess);
      cur.gstr1TotalTax = round2(cur.gstr1TotalTax + row.totalTax);
    } else {
      cur.salesCount += 1;
      cur.salesTaxable = round2(cur.salesTaxable + row.taxableValue);
      cur.salesIgst = round2(cur.salesIgst + row.igst);
      cur.salesCgst = round2(cur.salesCgst + row.cgst);
      cur.salesSgst = round2(cur.salesSgst + row.sgst);
      cur.salesCess = round2(cur.salesCess + row.cess);
      cur.salesTotalTax = round2(cur.salesTotalTax + row.totalTax);
    }
    hsnMap.set(code, cur);
  };
  for (const r of gstr1Rows) addHsn(r);
  for (const r of salesRows) addHsn(r);
  const hsnSummary: Gstr1HsnSummaryRow[] = Array.from(hsnMap.values())
    .map((row) => {
      const taxableDiff = round2(row.salesTaxable - row.gstr1Taxable);
      const taxDiff = round2(row.salesTotalTax - row.gstr1TotalTax);
      return {
        ...row,
        taxableDiff,
        taxDiff,
        status:
          Math.abs(taxableDiff) <= rules.taxableTolerance && Math.abs(taxDiff) <= rules.taxTolerance
            ? ('matched' as const)
            : ('variance' as const),
      };
    })
    .sort((a, b) => Math.abs(b.taxDiff) - Math.abs(a.taxDiff));

  // 3. Month-wise Sales Comparison
  const monthMap = new Map<string, Gstr1MonthSummaryRow>();
  for (const item of items) {
    const mk = item.monthKey;
    const cur = monthMap.get(mk) || {
      monthKey: mk,
      gstr1Count: 0,
      salesCount: 0,
      gstr1Taxable: 0,
      salesTaxable: 0,
      taxableDiff: 0,
      gstr1Tax: 0,
      salesTax: 0,
      taxDiff: 0,
      missingCount: 0,
      rateMismatchCount: 0,
    };
    if (item.gstr1Row) cur.gstr1Count += 1;
    if (item.salesRow) cur.salesCount += 1;
    cur.gstr1Taxable = round2(cur.gstr1Taxable + item.gstr1Taxable);
    cur.salesTaxable = round2(cur.salesTaxable + item.salesTaxable);
    cur.taxableDiff = round2(cur.salesTaxable - cur.gstr1Taxable);
    cur.gstr1Tax = round2(cur.gstr1Tax + item.gstr1TotalTax);
    cur.salesTax = round2(cur.salesTax + item.salesTotalTax);
    cur.taxDiff = round2(cur.salesTax - cur.gstr1Tax);
    if (
      item.exceptions.includes('missing_in_gstr1') ||
      item.exceptions.includes('missing_in_sales_register')
    ) {
      cur.missingCount += 1;
    }
    if (item.exceptions.includes('tax_rate_mismatch')) {
      cur.rateMismatchCount += 1;
    }
    monthMap.set(mk, cur);
  }
  const monthSummary = Array.from(monthMap.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey));

  // 4. Tax Liability Head-wise Summary & Overall Totals
  let g1Taxable = 0, srTaxable = 0;
  let g1Igst = 0, srIgst = 0;
  let g1Cgst = 0, srCgst = 0;
  let g1Sgst = 0, srSgst = 0;
  let g1Cess = 0, srCess = 0;
  let matchedCount = 0, partialCount = 0, unmatchedCount = 0;

  const bucketCounts: Gstr1ReconciliationResult['summary']['bucketCounts'] = {
    B2B: { gstr1Count: 0, salesCount: 0, gstr1Tax: 0, salesTax: 0, variance: 0 },
    B2C: { gstr1Count: 0, salesCount: 0, gstr1Tax: 0, salesTax: 0, variance: 0 },
    CREDIT_NOTE: { gstr1Count: 0, salesCount: 0, gstr1Tax: 0, salesTax: 0, variance: 0 },
    DEBIT_NOTE: { gstr1Count: 0, salesCount: 0, gstr1Tax: 0, salesTax: 0, variance: 0 },
    EXPORT: { gstr1Count: 0, salesCount: 0, gstr1Tax: 0, salesTax: 0, variance: 0 },
  };
  const exceptionCounts: Record<Gstr1ExceptionCode, number> = {
    missing_in_gstr1: 0,
    missing_in_sales_register: 0,
    tax_rate_mismatch: 0,
    tax_liability_mismatch: 0,
    taxable_value_mismatch: 0,
    gstin_mismatch: 0,
    duplicate_invoice: 0,
    date_mismatch: 0,
  };

  for (const item of items) {
    if (item.outcome === 'matched') matchedCount += 1;
    else if (item.outcome === 'partial') partialCount += 1;
    else unmatchedCount += 1;

    g1Taxable = round2(g1Taxable + item.gstr1Taxable);
    srTaxable = round2(srTaxable + item.salesTaxable);
    g1Igst = round2(g1Igst + item.gstr1Igst);
    srIgst = round2(srIgst + item.salesIgst);
    g1Cgst = round2(g1Cgst + item.gstr1Cgst);
    srCgst = round2(srCgst + item.salesCgst);
    g1Sgst = round2(g1Sgst + item.gstr1Sgst);
    srSgst = round2(srSgst + item.salesSgst);
    g1Cess = round2(g1Cess + item.gstr1Cess);
    srCess = round2(srCess + item.salesCess);

    const bStat = bucketCounts[item.bucket];
    if (item.gstr1Row) bStat.gstr1Count += 1;
    if (item.salesRow) bStat.salesCount += 1;
    bStat.gstr1Tax = round2(bStat.gstr1Tax + item.gstr1TotalTax);
    bStat.salesTax = round2(bStat.salesTax + item.salesTotalTax);
    bStat.variance = round2(bStat.salesTax - bStat.gstr1Tax);

    for (const ex of item.exceptions) {
      exceptionCounts[ex] += 1;
    }
  }

  const g1TotalTax = round2(g1Igst + g1Cgst + g1Sgst + g1Cess);
  const srTotalTax = round2(srIgst + srCgst + srSgst + srCess);

  const headStatus = (v: number): Gstr1TaxHeadComparisonRow['status'] =>
    Math.abs(v) <= rules.taxTolerance ? 'matched' : v > 0 ? 'excess_in_books' : 'excess_in_gstr1';

  const taxHeadSummary: Gstr1TaxHeadComparisonRow[] = [
    { head: 'IGST', salesRegister: srIgst, gstr1: g1Igst, variance: round2(srIgst - g1Igst), status: headStatus(srIgst - g1Igst) },
    { head: 'CGST', salesRegister: srCgst, gstr1: g1Cgst, variance: round2(srCgst - g1Cgst), status: headStatus(srCgst - g1Cgst) },
    { head: 'SGST', salesRegister: srSgst, gstr1: g1Sgst, variance: round2(srSgst - g1Sgst), status: headStatus(srSgst - g1Sgst) },
    { head: 'Cess', salesRegister: srCess, gstr1: g1Cess, variance: round2(srCess - g1Cess), status: headStatus(srCess - g1Cess) },
    { head: 'Total Tax', salesRegister: srTotalTax, gstr1: g1TotalTax, variance: round2(srTotalTax - g1TotalTax), status: headStatus(srTotalTax - g1TotalTax) },
  ];

  return {
    clientId: params.clientId,
    gstin: params.gstin,
    financialYear: params.financialYear,
    returnPeriod: params.returnPeriod,
    gstr1BatchIds: params.gstr1BatchIds,
    salesBatchIds: params.salesBatchIds,
    rulesUsed: rules,
    summary: {
      totalRecords: items.length,
      matchedCount,
      partialCount,
      unmatchedCount,
      gstr1TotalTaxable: g1Taxable,
      salesTotalTaxable: srTaxable,
      taxableVariance: round2(srTaxable - g1Taxable),
      gstr1TotalTax: g1TotalTax,
      salesTotalTax: srTotalTax,
      taxVariance: round2(srTotalTax - g1TotalTax),
      bucketCounts,
      exceptionCounts,
    },
    items,
    b2cSummary,
    hsnSummary,
    monthSummary,
    taxHeadSummary,
    generatedAt: new Date().toISOString(),
  };
}

export function buildSampleGstr1Pair(): {
  gstr1Rows: GstNormalizedRowPreview[];
  salesRows: GstNormalizedRowPreview[];
} {
  const gstr1Rows: GstNormalizedRowPreview[] = [
    // B2B Exact match
    { rowNumber: 1, counterpartyGstin: '27AADCB2230M1Z2', partyName: 'Bharat Industrial Valves Ltd', documentNumber: 'SAL/26-27/001', documentDate: '2026-04-04', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 350000, igst: 63000, cgst: 0, sgst: 0, cess: 0, totalValue: 413000, reverseCharge: 'N', irn: 'IRN9001', itcEligible: '', hsnCode: '8481' },
    // B2B Normalized match (hyphen / leading zero)
    { rowNumber: 2, counterpartyGstin: '24AAECS8120K1Z8', partyName: 'Saurashtra Precision Tools', documentNumber: 'SAL-2627-0002', documentDate: '2026-04-07', documentType: 'INV', placeOfSupply: '24-Gujarat', taxableValue: 220000, igst: 0, cgst: 19800, sgst: 19800, cess: 0, totalValue: 259600, reverseCharge: 'N', irn: 'IRN9002', itcEligible: '', hsnCode: '7318' },
    // B2B Tax rate mismatch (GSTR-1 filed at 12%, Sales Register booked 18%)
    { rowNumber: 3, counterpartyGstin: '29AABCM4419P1Z4', partyName: 'Mysore Automation Systems', documentNumber: 'SAL/26-27/003', documentDate: '2026-04-10', documentType: 'INV', placeOfSupply: '29-Karnataka', taxableValue: 180000, igst: 21600, cgst: 0, sgst: 0, cess: 0, totalValue: 201600, reverseCharge: 'N', irn: 'IRN9003', itcEligible: '', hsnCode: '8504' },
    // B2B Extra in GSTR-1 (missing in Sales Register)
    { rowNumber: 4, counterpartyGstin: '07AAACG3312E1Z1', partyName: 'Capital Grid Infra Pvt Ltd', documentNumber: 'SAL/26-27/009', documentDate: '2026-04-16', documentType: 'INV', placeOfSupply: '07-Delhi', taxableValue: 95000, igst: 17100, cgst: 0, sgst: 0, cess: 0, totalValue: 112100, reverseCharge: 'N', irn: 'IRN9009', itcEligible: '', hsnCode: '8481' },
    // B2B Prior month matched
    { rowNumber: 5, counterpartyGstin: '24AABCT9981G1Z7', partyName: 'Kutch Packaging Co', documentNumber: 'SAL/25-26/988', documentDate: '2026-03-26', documentType: 'INV', placeOfSupply: '24-Gujarat', taxableValue: 140000, igst: 0, cgst: 12600, sgst: 12600, cess: 0, totalValue: 165200, reverseCharge: 'N', irn: 'IRN8988', itcEligible: '', hsnCode: '3923' },
    // B2C Gujarat 18% (slightly lower in GSTR-1 than Sales Register)
    { rowNumber: 6, counterpartyGstin: '', partyName: 'B2C Retail Counter - GJ', documentNumber: 'B2C-GJ-0401', documentDate: '2026-04-14', documentType: 'INV', placeOfSupply: '24-Gujarat', taxableValue: 112000, igst: 0, cgst: 10080, sgst: 10080, cess: 0, totalValue: 132160, reverseCharge: 'N', irn: '', itcEligible: '', hsnCode: '3923' },
    // B2C Maharashtra 12% matched
    { rowNumber: 7, counterpartyGstin: '', partyName: 'B2C E-Commerce - MH', documentNumber: 'B2C-MH-0402', documentDate: '2026-04-19', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 64000, igst: 7680, cgst: 0, sgst: 0, cess: 0, totalValue: 71680, reverseCharge: 'N', irn: '', itcEligible: '', hsnCode: '7318' },
    // Credit Note matched
    { rowNumber: 8, counterpartyGstin: '27AADCB2230M1Z2', partyName: 'Bharat Industrial Valves Ltd', documentNumber: 'CN/26-27/011', documentDate: '2026-04-21', documentType: 'CN', placeOfSupply: '27-Maharashtra', taxableValue: 35000, igst: 6300, cgst: 0, sgst: 0, cess: 0, totalValue: 41300, reverseCharge: 'N', irn: 'IRNCN01', itcEligible: '', hsnCode: '8481' },
    // Credit Note amount mismatch
    { rowNumber: 9, counterpartyGstin: '24AAECS8120K1Z8', partyName: 'Saurashtra Precision Tools', documentNumber: 'CN/26-27/012', documentDate: '2026-04-22', documentType: 'CN', placeOfSupply: '24-Gujarat', taxableValue: 15000, igst: 0, cgst: 1350, sgst: 1350, cess: 0, totalValue: 17700, reverseCharge: 'N', irn: 'IRNCN02', itcEligible: '', hsnCode: '7318' },
    // Debit Note matched
    { rowNumber: 10, counterpartyGstin: '29AABCM4419P1Z4', partyName: 'Mysore Automation Systems', documentNumber: 'DN/26-27/005', documentDate: '2026-04-24', documentType: 'DN', placeOfSupply: '29-Karnataka', taxableValue: 25000, igst: 4500, cgst: 0, sgst: 0, cess: 0, totalValue: 29500, reverseCharge: 'N', irn: 'IRNDN05', itcEligible: '', hsnCode: '8504' },
    // Export WPAY (with IGST) matched
    { rowNumber: 11, counterpartyGstin: '', partyName: 'RheinMetall Overseas GmbH', documentNumber: 'EXP/26-27/001', documentDate: '2026-04-12', documentType: 'INV', placeOfSupply: '96-Foreign Country', taxableValue: 420000, igst: 75600, cgst: 0, sgst: 0, cess: 0, totalValue: 495600, reverseCharge: 'N', irn: 'IRNEXP1', itcEligible: '', hsnCode: '8481' },
    // Export WOPAY (under LUT, 0% IGST) matched
    { rowNumber: 12, counterpartyGstin: '', partyName: 'Atlas Pacific Trading LLC', documentNumber: 'EXP/26-27/002', documentDate: '2026-04-18', documentType: 'INV', placeOfSupply: '96-Foreign Country', taxableValue: 280000, igst: 0, cgst: 0, sgst: 0, cess: 0, totalValue: 280000, reverseCharge: 'N', irn: 'IRNEXP2', itcEligible: '', hsnCode: '9983' },
  ];

  const salesRows: GstNormalizedRowPreview[] = [
    // Exact match
    { rowNumber: 1, counterpartyGstin: '27AADCB2230M1Z2', partyName: 'Bharat Industrial Valves Ltd', documentNumber: 'SAL/26-27/001', documentDate: '2026-04-04', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 350000, igst: 63000, cgst: 0, sgst: 0, cess: 0, totalValue: 413000, reverseCharge: 'N', irn: 'IRN9001', itcEligible: '', hsnCode: '8481' },
    // Normalized match
    { rowNumber: 2, counterpartyGstin: '24AAECS8120K1Z8', partyName: 'Saurashtra Precision Tools', documentNumber: 'SAL/2627/02', documentDate: '2026-04-07', documentType: 'INV', placeOfSupply: '24-Gujarat', taxableValue: 220000, igst: 0, cgst: 19800, sgst: 19800, cess: 0, totalValue: 259600, reverseCharge: 'N', irn: 'IRN9002', itcEligible: '', hsnCode: '7318' },
    // Tax rate mismatch (Sales Register 18% = 32,400 vs GSTR-1 12% = 21,600)
    { rowNumber: 3, counterpartyGstin: '29AABCM4419P1Z4', partyName: 'Mysore Automation Systems', documentNumber: 'SAL/26-27/003', documentDate: '2026-04-10', documentType: 'INV', placeOfSupply: '29-Karnataka', taxableValue: 180000, igst: 32400, cgst: 0, sgst: 0, cess: 0, totalValue: 212400, reverseCharge: 'N', irn: 'IRN9003', itcEligible: '', hsnCode: '8504' },
    // Missing in GSTR-1 (present in Sales Register)
    { rowNumber: 4, counterpartyGstin: '33AAACP6120R1Z9', partyName: 'Chennai Hydraulic Works', documentNumber: 'SAL/26-27/004', documentDate: '2026-04-15', documentType: 'INV', placeOfSupply: '33-Tamil Nadu', taxableValue: 165000, igst: 29700, cgst: 0, sgst: 0, cess: 0, totalValue: 194700, reverseCharge: 'N', irn: '', itcEligible: '', hsnCode: '8481' },
    // Duplicate invoice in Sales Register
    { rowNumber: 5, counterpartyGstin: '27AADCB2230M1Z2', partyName: 'Bharat Industrial Valves Ltd', documentNumber: 'SAL/26-27/001', documentDate: '2026-04-04', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 350000, igst: 63000, cgst: 0, sgst: 0, cess: 0, totalValue: 413000, reverseCharge: 'N', irn: 'IRN9001', itcEligible: '', hsnCode: '8481' },
    // Prior month matched
    { rowNumber: 6, counterpartyGstin: '24AABCT9981G1Z7', partyName: 'Kutch Packaging Co', documentNumber: 'SAL/25-26/988', documentDate: '2026-03-26', documentType: 'INV', placeOfSupply: '24-Gujarat', taxableValue: 140000, igst: 0, cgst: 12600, sgst: 12600, cess: 0, totalValue: 165200, reverseCharge: 'N', irn: 'IRN8988', itcEligible: '', hsnCode: '3923' },
    // B2C Gujarat 18% (₹1,28,000 in books vs ₹1,12,000 in GSTR-1)
    { rowNumber: 7, counterpartyGstin: '', partyName: 'B2C Retail Counter - GJ', documentNumber: 'B2C-GJ-0401', documentDate: '2026-04-14', documentType: 'INV', placeOfSupply: '24-Gujarat', taxableValue: 128000, igst: 0, cgst: 11520, sgst: 11520, cess: 0, totalValue: 151040, reverseCharge: 'N', irn: '', itcEligible: '', hsnCode: '3923' },
    // B2C Maharashtra 12% matched
    { rowNumber: 8, counterpartyGstin: '', partyName: 'B2C E-Commerce - MH', documentNumber: 'B2C-MH-0402', documentDate: '2026-04-19', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 64000, igst: 7680, cgst: 0, sgst: 0, cess: 0, totalValue: 71680, reverseCharge: 'N', irn: '', itcEligible: '', hsnCode: '7318' },
    // Credit Note matched
    { rowNumber: 9, counterpartyGstin: '27AADCB2230M1Z2', partyName: 'Bharat Industrial Valves Ltd', documentNumber: 'CN/26-27/011', documentDate: '2026-04-21', documentType: 'CN', placeOfSupply: '27-Maharashtra', taxableValue: 35000, igst: 6300, cgst: 0, sgst: 0, cess: 0, totalValue: 41300, reverseCharge: 'N', irn: 'IRNCN01', itcEligible: '', hsnCode: '8481' },
    // Credit Note mismatch (₹22,000 in books vs ₹15,000 in GSTR-1)
    { rowNumber: 10, counterpartyGstin: '24AAECS8120K1Z8', partyName: 'Saurashtra Precision Tools', documentNumber: 'CN/26-27/012', documentDate: '2026-04-22', documentType: 'CN', placeOfSupply: '24-Gujarat', taxableValue: 22000, igst: 0, cgst: 1980, sgst: 1980, cess: 0, totalValue: 25960, reverseCharge: 'N', irn: 'IRNCN02', itcEligible: '', hsnCode: '7318' },
    // Debit Note matched
    { rowNumber: 11, counterpartyGstin: '29AABCM4419P1Z4', partyName: 'Mysore Automation Systems', documentNumber: 'DN/26-27/005', documentDate: '2026-04-24', documentType: 'DN', placeOfSupply: '29-Karnataka', taxableValue: 25000, igst: 4500, cgst: 0, sgst: 0, cess: 0, totalValue: 29500, reverseCharge: 'N', irn: 'IRNDN05', itcEligible: '', hsnCode: '8504' },
    // Debit Note missing in GSTR-1
    { rowNumber: 12, counterpartyGstin: '24AABCT9981G1Z7', partyName: 'Kutch Packaging Co', documentNumber: 'DN/26-27/006', documentDate: '2026-04-26', documentType: 'DN', placeOfSupply: '24-Gujarat', taxableValue: 18000, igst: 0, cgst: 1620, sgst: 1620, cess: 0, totalValue: 21240, reverseCharge: 'N', irn: '', itcEligible: '', hsnCode: '3923' },
    // Export WPAY matched
    { rowNumber: 13, counterpartyGstin: '', partyName: 'RheinMetall Overseas GmbH', documentNumber: 'EXP/26-27/001', documentDate: '2026-04-12', documentType: 'INV', placeOfSupply: '96-Foreign Country', taxableValue: 420000, igst: 75600, cgst: 0, sgst: 0, cess: 0, totalValue: 495600, reverseCharge: 'N', irn: 'IRNEXP1', itcEligible: '', hsnCode: '8481' },
    // Export WOPAY matched
    { rowNumber: 14, counterpartyGstin: '', partyName: 'Atlas Pacific Trading LLC', documentNumber: 'EXP/26-27/002', documentDate: '2026-04-18', documentType: 'INV', placeOfSupply: '96-Foreign Country', taxableValue: 280000, igst: 0, cgst: 0, sgst: 0, cess: 0, totalValue: 280000, reverseCharge: 'N', irn: 'IRNEXP2', itcEligible: '', hsnCode: '9983' },
  ];

  return { gstr1Rows, salesRows };
}
