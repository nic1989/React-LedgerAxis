import ExcelJS from 'exceljs';
import type {
  GstExceptionCategory,
  GstFieldComparison,
  GstInvoiceRecord,
  GstMatchCorrection,
  GstMatchExplanation,
  GstMatchOutcome,
  GstMatchStrategy,
  GstNormalizedRowPreview,
  GstReconciledItem,
  GstReconciliationResult,
  GstReconciliationRules,
  GstReconciliationSummaryStats,
} from '../src/types/index.js';

export const DEFAULT_ENGINE_RULES: GstReconciliationRules = {
  taxableTolerance: 10,
  taxTolerance: 5,
  dateToleranceDays: 5,
  ignoreSpecialCharsAndSpaces: true,
  ignoreLeadingZeros: true,
  enableSupplierGstinFallback: true,
  enableOneToMany: true,
  enableManyToOne: true,
  enableCreditDebitNoteAdjustment: true,
  enableDuplicateDetection: true,
  applyLearnedCorrections: true,
};

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function formatInr(n: number): string {
  const sign = n < 0 ? '-' : '';
  return `${sign}₹${Math.abs(round2(n)).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function normalizeDocType(raw: string | undefined): 'INV' | 'CN' | 'DN' {
  const s = (raw || '').trim().toUpperCase();
  if (s === 'CN' || s === 'CR' || s.includes('CREDIT') || s === 'CDNR' || s === 'C') {
    return 'CN';
  }
  if (s === 'DN' || s === 'DR' || s.includes('DEBIT') || s === 'D') {
    return 'DN';
  }
  return 'INV';
}

export function normalizeInvoiceNo(
  raw: string,
  rules: Pick<GstReconciliationRules, 'ignoreSpecialCharsAndSpaces' | 'ignoreLeadingZeros'>
): string {
  let s = (raw || '').trim().toUpperCase();
  if (rules.ignoreSpecialCharsAndSpaces) {
    s = s.replace(/[^A-Z0-9]/g, '');
  } else {
    s = s.replace(/\s+/g, '');
  }
  if (rules.ignoreLeadingZeros) {
    // Strip leading zeros on the whole string AND on every numeric token inside it
    s = s.replace(/([A-Z]*)0+([1-9][0-9]*)/g, '$1$2');
    s = s.replace(/^0+([0-9]+)$/, '$1');
  }
  return s;
}

function extractNumericSuffix(raw: string): string {
  const match = (raw || '').trim().match(/([0-9]+)\s*$/);
  if (!match) return '';
  return match[1].replace(/^0+/, '') || '0';
}

function parseDateMs(dateStr: string): number | null {
  const s = (dateStr || '').trim();
  if (!s) return null;
  // YYYY-MM-DD
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) {
    const dt = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(dt) ? null : dt;
  }
  // DD-MM-YYYY or DD/MM/YYYY
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) {
    const dt = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    return Number.isNaN(dt) ? null : dt;
  }
  const fallback = Date.parse(s);
  return Number.isNaN(fallback) ? null : fallback;
}

function dateDiffDays(d1: string, d2: string): number | null {
  const m1 = parseDateMs(d1);
  const m2 = parseDateMs(d2);
  if (m1 === null || m2 === null) return null;
  return Math.round((m2 - m1) / 86400000);
}

function extractPan(gstin: string): string {
  const clean = (gstin || '').trim().toUpperCase();
  return clean.length === 15 ? clean.slice(2, 12) : '';
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] =
        a[i - 1] === b[j - 1]
          ? prev
          : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[b.length];
}

export function toInvoiceRecord(
  row: GstNormalizedRowPreview,
  source: 'gstr_2b' | 'purchase_register',
  idx: number
): GstInvoiceRecord {
  const docType = normalizeDocType(row.documentType);
  // Keep magnitudes positive for consistent comparison; signed sign is derived from docType during CN/DN adjustments
  const taxable = Math.abs(round2(row.taxableValue));
  const igst = Math.abs(round2(row.igst));
  const cgst = Math.abs(round2(row.cgst));
  const sgst = Math.abs(round2(row.sgst));
  const cess = Math.abs(round2(row.cess));
  const totalValue =
    Math.abs(round2(row.totalValue)) || round2(taxable + igst + cgst + sgst + cess);

  return {
    uid: `${source}_${row.rowNumber || idx + 1}_${idx}`,
    source,
    rowNumber: row.rowNumber || idx + 1,
    counterpartyGstin: (row.counterpartyGstin || '').trim().toUpperCase(),
    partyName: (row.partyName || '').trim(),
    documentNumber: (row.documentNumber || '').trim(),
    documentDate: (row.documentDate || '').trim(),
    documentType: docType,
    placeOfSupply: (row.placeOfSupply || '').trim(),
    taxableValue: taxable,
    igst,
    cgst,
    sgst,
    cess,
    totalValue,
    reverseCharge: (row.reverseCharge || 'N').trim(),
    irn: (row.irn || '').trim(),
    itcEligible: (row.itcEligible || 'Y').trim(),
    hsnCode: (row.hsnCode || '').trim(),
  };
}

function flagPossibleDuplicates(
  rows: GstInvoiceRecord[],
  rules: GstReconciliationRules
): void {
  if (!rules.enableDuplicateDetection) return;
  const byInvKey = new Map<string, GstInvoiceRecord>();
  const byValKey = new Map<string, GstInvoiceRecord>();

  for (const r of rows) {
    const normInv = normalizeInvoiceNo(r.documentNumber, rules);
    const invKey = `${r.counterpartyGstin}|${r.documentType}|${normInv}`;
    const valKey = `${r.counterpartyGstin}|${r.documentType}|${r.documentDate}|${Math.round(r.taxableValue)}`;

    const firstByInv = byInvKey.get(invKey);
    if (normInv && firstByInv) {
      r.possibleDuplicateOf = firstByInv.documentNumber;
      if (!firstByInv.possibleDuplicateOf) {
        firstByInv.possibleDuplicateOf = r.documentNumber;
      }
      continue;
    }
    if (normInv) byInvKey.set(invKey, r);

    const firstByVal = byValKey.get(valKey);
    if (r.documentDate && r.taxableValue > 0 && firstByVal) {
      // Only flag value-date duplicate if invoice numbers are also somewhat similar or same day
      const n1 = normalizeInvoiceNo(firstByVal.documentNumber, rules);
      if (n1 === normInv || levenshtein(n1, normInv) <= 2) {
        r.possibleDuplicateOf = firstByVal.documentNumber;
        if (!firstByVal.possibleDuplicateOf) {
          firstByVal.possibleDuplicateOf = r.documentNumber;
        }
      }
    } else if (r.documentDate && r.taxableValue > 0) {
      byValKey.set(valKey, r);
    }
  }
}

function signedMultiplier(docType: 'INV' | 'CN' | 'DN', isAdjustedGroup: boolean): number {
  if (!isAdjustedGroup) return 1;
  return docType === 'CN' ? -1 : 1;
}

function sumRows(rows: GstInvoiceRecord[], isAdjustedGroup = false) {
  let taxable = 0;
  let igst = 0;
  let cgst = 0;
  let sgst = 0;
  let cess = 0;
  for (const r of rows) {
    const mult = signedMultiplier(r.documentType, isAdjustedGroup);
    taxable += r.taxableValue * mult;
    igst += r.igst * mult;
    cgst += r.cgst * mult;
    sgst += r.sgst * mult;
    cess += r.cess * mult;
  }
  const totalTax = round2(igst + cgst + sgst + cess);
  return {
    taxable: round2(taxable),
    igst: round2(igst),
    cgst: round2(cgst),
    sgst: round2(sgst),
    cess: round2(cess),
    totalTax,
  };
}

export function buildReconciledPair(params: {
  id: string;
  portalRows: GstInvoiceRecord[];
  booksRows: GstInvoiceRecord[];
  strategy: GstMatchStrategy;
  relationType: GstReconciledItem['relationType'];
  rules: GstReconciliationRules;
  appliedCorrection?: GstMatchCorrection;
  customNote?: string;
}): GstReconciledItem {
  const { id, portalRows, booksRows, strategy, relationType, rules, appliedCorrection, customNote } =
    params;

  const isAdjusted = relationType === 'CN_ADJ';
  const pSum = sumRows(portalRows, isAdjusted);
  const bSum = sumRows(booksRows, isAdjusted);

  const pPrimary = portalRows[0];
  const bPrimary = booksRows[0];

  const taxableDiff = round2(bSum.taxable - pSum.taxable);
  const igstDiff = round2(bSum.igst - pSum.igst);
  const cgstDiff = round2(bSum.cgst - pSum.cgst);
  const sgstDiff = round2(bSum.sgst - pSum.sgst);
  const cessDiff = round2(bSum.cess - pSum.cess);
  const taxDiff = round2(bSum.totalTax - pSum.totalTax);

  const dDiff =
    pPrimary && bPrimary ? dateDiffDays(pPrimary.documentDate, bPrimary.documentDate) : null;
  const absDateDiff = dDiff === null ? null : Math.abs(dDiff);

  const matchedFields: GstFieldComparison[] = [];
  const toleratedDifferences: string[] = [];
  const exceptions = new Set<GstExceptionCategory>();

  const hasDuplicateWarning =
    portalRows.some((r) => Boolean(r.possibleDuplicateOf)) ||
    booksRows.some((r) => Boolean(r.possibleDuplicateOf));
  if (hasDuplicateWarning) {
    exceptions.add('duplicate_invoice');
  }

  // 1. GSTIN Comparison
  const pGstin = pPrimary?.counterpartyGstin || '';
  const bGstin = bPrimary?.counterpartyGstin || '';
  if (pGstin && bGstin && pGstin === bGstin) {
    matchedFields.push({
      field: 'GSTIN',
      portalValue: pGstin,
      booksValue: bGstin,
      status: 'exact',
      reason: 'Supplier GSTIN matches exactly',
    });
  } else if (appliedCorrection?.ruleScope === 'branch_gstin_alias') {
    matchedFields.push({
      field: 'GSTIN',
      portalValue: pGstin || '—',
      booksValue: bGstin || '—',
      status: 'tolerated',
      deltaLabel: 'Branch alias',
      reason: `Mapped via saved branch GSTIN rule (${pGstin} ↔ ${bGstin})`,
    });
    toleratedDifferences.push(`Branch GSTIN alias applied (${pGstin} ↔ ${bGstin})`);
  } else {
    const samePan = extractPan(pGstin) && extractPan(pGstin) === extractPan(bGstin);
    exceptions.add('gstin_mismatch');
    matchedFields.push({
      field: 'GSTIN',
      portalValue: pGstin || '—',
      booksValue: bGstin || '—',
      status: 'mismatch',
      deltaLabel: samePan ? 'Same PAN (branch)' : 'Different GSTIN',
      reason: samePan
        ? `Different state branch GSTIN under the same PAN (${extractPan(pGstin)})`
        : 'Supplier GSTIN does not match between GSTR-2B and Purchase Register',
    });
  }

  // 2. Invoice Number Comparison
  const pInvLabel = portalRows.map((r) => r.documentNumber).join(' + ');
  const bInvLabel = booksRows.map((r) => r.documentNumber).join(' + ');
  if (relationType === '1:N' || relationType === 'N:1' || relationType === 'CN_ADJ') {
    matchedFields.push({
      field: 'Invoice Number',
      portalValue: pInvLabel,
      booksValue: bInvLabel,
      status: 'tolerated',
      deltaLabel: relationType,
      reason:
        relationType === '1:N'
          ? `1 GSTR-2B invoice matched against ${booksRows.length} split Purchase Register rows`
          : relationType === 'N:1'
          ? `${portalRows.length} GSTR-2B invoices consolidated into 1 Purchase Register entry`
          : 'Gross invoice and Credit/Debit Note reconciled on net value',
    });
    toleratedDifferences.push(
      relationType === '1:N'
        ? `One-to-many split: 1 portal invoice ↔ ${booksRows.length} purchase rows`
        : relationType === 'N:1'
        ? `Many-to-one consolidation: ${portalRows.length} portal invoices ↔ 1 purchase entry`
        : `Credit/Debit note adjustment applied (${pInvLabel} ↔ ${bInvLabel})`
    );
  } else if (pPrimary.documentNumber.toUpperCase() === bPrimary.documentNumber.toUpperCase()) {
    matchedFields.push({
      field: 'Invoice Number',
      portalValue: pPrimary.documentNumber,
      booksValue: bPrimary.documentNumber,
      status: 'exact',
      reason: 'Exact invoice number match',
    });
  } else {
    const pNorm = normalizeInvoiceNo(pPrimary.documentNumber, rules);
    const bNorm = normalizeInvoiceNo(bPrimary.documentNumber, rules);
    if (pNorm && pNorm === bNorm) {
      matchedFields.push({
        field: 'Invoice Number',
        portalValue: pPrimary.documentNumber,
        booksValue: bPrimary.documentNumber,
        status: 'normalized',
        deltaLabel: `→ ${pNorm}`,
        reason: `Matched after normalizing spaces/punctuation & leading zeros ("${pNorm}")`,
      });
      toleratedDifferences.push(
        `Invoice number normalized (${pPrimary.documentNumber} ↔ ${bPrimary.documentNumber} → ${pNorm})`
      );
    } else if (strategy === 'learned_correction' || strategy === 'manual_match') {
      matchedFields.push({
        field: 'Invoice Number',
        portalValue: pPrimary.documentNumber,
        booksValue: bPrimary.documentNumber,
        status: 'tolerated',
        deltaLabel: strategy === 'manual_match' ? 'Manual' : 'Learned',
        reason:
          strategy === 'manual_match'
            ? 'Linked manually by CA reviewer'
            : `Matched via saved user correction (${appliedCorrection?.ruleScope.replace(/_/g, ' ')})`,
      });
      toleratedDifferences.push(
        `Invoice alias accepted (${pPrimary.documentNumber} ↔ ${bPrimary.documentNumber})`
      );
    } else {
      matchedFields.push({
        field: 'Invoice Number',
        portalValue: pPrimary.documentNumber,
        booksValue: bPrimary.documentNumber,
        status: 'tolerated',
        deltaLabel: 'Fuzzy/Vendor Ref',
        reason: 'Invoice number format differs; paired via supplier GSTIN, date & value proximity',
      });
      toleratedDifferences.push(
        `Invoice number format variance (${pPrimary.documentNumber} vs ${bPrimary.documentNumber})`
      );
    }
  }

  // 3. Document Type Comparison
  const pTypes = Array.from(new Set(portalRows.map((r) => r.documentType))).join('+');
  const bTypes = Array.from(new Set(booksRows.map((r) => r.documentType))).join('+');
  matchedFields.push({
    field: 'Document Type',
    portalValue: pTypes,
    booksValue: bTypes,
    status: pTypes === bTypes ? 'exact' : 'tolerated',
    reason:
      pTypes === bTypes
        ? `Both records are ${pTypes}`
        : `Reconciled across document types (${pTypes} vs ${bTypes})`,
  });

  // 4. Invoice Date Comparison
  if (absDateDiff === 0) {
    matchedFields.push({
      field: 'Invoice Date',
      portalValue: pPrimary.documentDate,
      booksValue: bPrimary.documentDate,
      status: 'exact',
      reason: 'Invoice date matches exactly',
    });
  } else if (absDateDiff !== null && absDateDiff <= rules.dateToleranceDays) {
    const sign = dDiff! > 0 ? '+' : '';
    matchedFields.push({
      field: 'Invoice Date',
      portalValue: pPrimary.documentDate,
      booksValue: bPrimary.documentDate,
      status: 'tolerated',
      deltaLabel: `${sign}${dDiff}d`,
      reason: `${absDateDiff}-day difference is within configured ±${rules.dateToleranceDays} day tolerance`,
    });
    toleratedDifferences.push(
      `Invoice date delta ${sign}${dDiff} day(s) (within ±${rules.dateToleranceDays}d tolerance)`
    );
  } else {
    exceptions.add('date_mismatch');
    const sign = dDiff !== null && dDiff > 0 ? '+' : '';
    matchedFields.push({
      field: 'Invoice Date',
      portalValue: pPrimary.documentDate || '—',
      booksValue: bPrimary.documentDate || '—',
      status: 'mismatch',
      deltaLabel: dDiff !== null ? `${sign}${dDiff}d` : 'Invalid date',
      reason:
        dDiff !== null
          ? `${absDateDiff}-day gap exceeds configured ±${rules.dateToleranceDays} day tolerance`
          : 'Missing or unparseable invoice date',
    });
  }

  // Helper for monetary comparisons (5–10)
  const pushMoneyField = (
    field: GstFieldComparison['field'],
    pVal: number,
    bVal: number,
    tolerance: number,
    isTaxField: boolean
  ) => {
    const diff = round2(bVal - pVal);
    const absDiff = Math.abs(diff);
    const sign = diff > 0 ? '+' : '';
    if (absDiff <= 0.01) {
      matchedFields.push({
        field,
        portalValue: formatInr(pVal),
        booksValue: formatInr(bVal),
        status: 'exact',
        reason: `${field} matches exactly`,
      });
    } else if (absDiff <= tolerance) {
      matchedFields.push({
        field,
        portalValue: formatInr(pVal),
        booksValue: formatInr(bVal),
        status: 'tolerated',
        deltaLabel: `${sign}${formatInr(diff)}`,
        reason: `Difference of ${sign}${formatInr(diff)} is within configured ±₹${tolerance} tolerance`,
      });
      toleratedDifferences.push(
        `${field} delta ${sign}${formatInr(diff)} (within ±₹${tolerance} tolerance)`
      );
    } else {
      exceptions.add('tax_mismatch');
      matchedFields.push({
        field,
        portalValue: formatInr(pVal),
        booksValue: formatInr(bVal),
        status: 'mismatch',
        deltaLabel: `${sign}${formatInr(diff)}`,
        reason: isTaxField
          ? `${field} differs by ${sign}${formatInr(diff)}, exceeding ±₹${tolerance} tax tolerance`
          : `${field} differs by ${sign}${formatInr(diff)}, exceeding ±₹${tolerance} taxable tolerance`,
      });
    }
  };

  pushMoneyField('Taxable Value', pSum.taxable, bSum.taxable, rules.taxableTolerance, false);
  pushMoneyField('IGST', pSum.igst, bSum.igst, rules.taxTolerance, true);
  pushMoneyField('CGST', pSum.cgst, bSum.cgst, rules.taxTolerance, true);
  pushMoneyField('SGST', pSum.sgst, bSum.sgst, rules.taxTolerance, true);
  pushMoneyField('Cess', pSum.cess, bSum.cess, rules.taxTolerance, true);
  pushMoneyField('Total Tax', pSum.totalTax, bSum.totalTax, rules.taxTolerance, true);

  // Outcome determination:
  // 'matched' if no hard mismatches (tax_mismatch, gstin_mismatch, date_mismatch) — unless strategy is manual_match with zero mismatches
  const hasHardMismatch =
    exceptions.has('tax_mismatch') ||
    exceptions.has('gstin_mismatch') ||
    exceptions.has('date_mismatch');

  const outcome: GstMatchOutcome =
    hasHardMismatch || strategy === 'gstin_mismatch_fallback' ? 'partial' : 'matched';

  const strategyMeta: Record<GstMatchStrategy, { label: string; baseConfidence: number }> = {
    exact: { label: 'Exact Match', baseConfidence: 100 },
    normalized_invoice: { label: 'Normalized Invoice Match', baseConfidence: 96 },
    tolerance_match: { label: 'Tolerance-Adjusted Match', baseConfidence: 95 },
    one_to_many: { label: 'One-to-Many Split Match', baseConfidence: 93 },
    many_to_one: { label: 'Many-to-One Consolidated Match', baseConfidence: 93 },
    cn_dn_adjusted: { label: 'Credit / Debit Note Adjusted', baseConfidence: 92 },
    gstin_mismatch_fallback: { label: 'Supplier / Value Fallback Match', baseConfidence: 82 },
    learned_correction: { label: 'Saved User Correction Rule', baseConfidence: 98 },
    manual_match: { label: 'Manual CA Match', baseConfidence: 100 },
    unmatched_2b: { label: 'Unmatched (GSTR-2B Only)', baseConfidence: 0 },
    unmatched_pr: { label: 'Unmatched (Purchase Reg Only)', baseConfidence: 0 },
  };

  const meta = strategyMeta[strategy];
  const confidencePct = Math.max(
    55,
    meta.baseConfidence - (hasHardMismatch ? 12 : 0) - (hasDuplicateWarning ? 5 : 0)
  );

  // Build concise, transparent headline explaining WHY they matched & what was tolerated
  const exactCount = matchedFields.filter((f) => f.status === 'exact').length;
  const mismatchNames = matchedFields.filter((f) => f.status === 'mismatch').map((f) => f.field);

  let headline = '';
  if (strategy === 'manual_match') {
    headline =
      customNote ||
      `Manually linked by reviewer (${exactCount}/10 fields exact${
        toleratedDifferences.length > 0 ? `, ${toleratedDifferences.length} tolerated` : ''
      }${mismatchNames.length > 0 ? `, mismatches in ${mismatchNames.join(', ')}` : ''}).`;
  } else if (strategy === 'learned_correction') {
    headline = `Auto-matched using your saved correction rule (${appliedCorrection?.ruleScope.replace(/_/g, ' ') || 'alias'}); ${exactCount}/10 fields exact${
      toleratedDifferences.length > 0 ? ` with ${toleratedDifferences.length} tolerated difference(s)` : ''
    }.`;
  } else if (outcome === 'matched') {
    headline =
      toleratedDifferences.length === 0
        ? `All 10 GST fields (GSTIN, invoice no., date, taxable value, IGST, CGST, SGST, Cess) match exactly.`
        : `Matched via ${meta.label} (${exactCount}/10 exact); accepted ${toleratedDifferences.length} minor difference(s) within configured rules.`;
  } else {
    headline = `Partial match via ${meta.label} — review required for ${mismatchNames.join(', ')}${
      hasDuplicateWarning ? ' (possible duplicate flagged)' : ''
    }.`;
  }

  const explanation: GstMatchExplanation = {
    strategy,
    strategyLabel: meta.label,
    confidencePct,
    headline,
    matchedFields,
    toleratedDifferences,
    appliedCorrectionId: appliedCorrection?.id,
  };

  return {
    id,
    outcome,
    relationType,
    portalRows,
    booksRows,
    supplierGstin: pGstin || bGstin,
    supplierName: pPrimary?.partyName || bPrimary?.partyName || 'Unknown Supplier',
    portalInvoiceLabel: pInvLabel,
    booksInvoiceLabel: bInvLabel,
    docTypes: pTypes === bTypes ? pTypes : `${pTypes} / ${bTypes}`,
    portalTaxable: pSum.taxable,
    booksTaxable: bSum.taxable,
    taxableDiff,
    portalIgst: pSum.igst,
    booksIgst: bSum.igst,
    portalCgst: pSum.cgst,
    booksCgst: bSum.cgst,
    portalSgst: pSum.sgst,
    booksSgst: bSum.sgst,
    portalCess: pSum.cess,
    booksCess: bSum.cess,
    portalTotalTax: pSum.totalTax,
    booksTotalTax: bSum.totalTax,
    taxDiff,
    dateDiffDays: dDiff,
    exceptionCategories: Array.from(exceptions),
    hasDuplicateWarning,
    explanation,
  };
}

function buildUnmatchedItem(
  id: string,
  row: GstInvoiceRecord,
  side: 'ONLY_2B' | 'ONLY_PR'
): GstReconciledItem {
  const isPortal = side === 'ONLY_2B';
  const totalTax = round2(row.igst + row.cgst + row.sgst + row.cess);
  const exceptions: GstExceptionCategory[] = [isPortal ? 'missing_in_pr' : 'missing_in_2b'];
  if (row.possibleDuplicateOf) {
    exceptions.push('duplicate_invoice');
  }

  return {
    id,
    outcome: 'unmatched',
    relationType: side,
    portalRows: isPortal ? [row] : [],
    booksRows: isPortal ? [] : [row],
    supplierGstin: row.counterpartyGstin,
    supplierName: row.partyName || 'Unknown Supplier',
    portalInvoiceLabel: isPortal ? row.documentNumber : '—',
    booksInvoiceLabel: isPortal ? '—' : row.documentNumber,
    docTypes: row.documentType,
    portalTaxable: isPortal ? row.taxableValue : 0,
    booksTaxable: isPortal ? 0 : row.taxableValue,
    taxableDiff: isPortal ? -row.taxableValue : row.taxableValue,
    portalIgst: isPortal ? row.igst : 0,
    booksIgst: isPortal ? 0 : row.igst,
    portalCgst: isPortal ? row.cgst : 0,
    booksCgst: isPortal ? 0 : row.cgst,
    portalSgst: isPortal ? row.sgst : 0,
    booksSgst: isPortal ? 0 : row.sgst,
    portalCess: isPortal ? row.cess : 0,
    booksCess: isPortal ? 0 : row.cess,
    portalTotalTax: isPortal ? totalTax : 0,
    booksTotalTax: isPortal ? 0 : totalTax,
    taxDiff: isPortal ? -totalTax : totalTax,
    dateDiffDays: null,
    exceptionCategories: exceptions,
    hasDuplicateWarning: Boolean(row.possibleDuplicateOf),
    explanation: {
      strategy: isPortal ? 'unmatched_2b' : 'unmatched_pr',
      strategyLabel: isPortal ? 'Missing in Purchase Register' : 'Missing in GSTR-2B',
      confidencePct: 0,
      headline: isPortal
        ? `Invoice ${row.documentNumber} appears in GSTR-2B (${formatInr(totalTax)} ITC) but has no matching Purchase Register entry.`
        : `Invoice ${row.documentNumber} is booked in Purchase Register (${formatInr(totalTax)} ITC) but has not been reported by supplier in GSTR-2B.`,
      matchedFields: [],
      toleratedDifferences: [],
    },
  };
}

function findMatchingSubset(
  target: GstInvoiceRecord,
  candidates: GstInvoiceRecord[],
  rules: GstReconciliationRules,
  maxGroupSize = 4
): GstInvoiceRecord[] | null {
  // Filter to same GSTIN, same docType, date reasonably close (<= max(30, dateToleranceDays * 4))
  const maxDateWindow = Math.max(30, rules.dateToleranceDays * 4);
  const eligible = candidates
    .filter((c) => {
      if (c.counterpartyGstin !== target.counterpartyGstin) return false;
      if (c.documentType !== target.documentType) return false;
      if (c.taxableValue > target.taxableValue + rules.taxableTolerance + 1) return false;
      const d = dateDiffDays(target.documentDate, c.documentDate);
      if (d !== null && Math.abs(d) > maxDateWindow) return false;
      return true;
    })
    .slice(0, 14); // Keep combinatorial search bounded & sub-millisecond

  if (eligible.length < 2) return null;

  const targetTax = round2(target.igst + target.cgst + target.sgst + target.cess);

  const checkCombo = (combo: GstInvoiceRecord[]): boolean => {
    const sum = sumRows(combo, false);
    if (Math.abs(sum.taxable - target.taxableValue) > rules.taxableTolerance) return false;
    if (Math.abs(sum.igst - target.igst) > rules.taxTolerance) return false;
    if (Math.abs(sum.cgst - target.cgst) > rules.taxTolerance) return false;
    if (Math.abs(sum.sgst - target.sgst) > rules.taxTolerance) return false;
    if (Math.abs(sum.cess - target.cess) > rules.taxTolerance) return false;
    if (Math.abs(sum.totalTax - targetTax) > rules.taxTolerance) return false;
    return true;
  };

  // Try pairs first (most common 1:2 split), then triples, then quads
  for (let size = 2; size <= Math.min(maxGroupSize, eligible.length); size++) {
    const stack: GstInvoiceRecord[] = [];
    const search = (start: number): GstInvoiceRecord[] | null => {
      if (stack.length === size) {
        return checkCombo(stack) ? [...stack] : null;
      }
      for (let i = start; i <= eligible.length - (size - stack.length); i++) {
        stack.push(eligible[i]);
        const found = search(i + 1);
        if (found) return found;
        stack.pop();
      }
      return null;
    };
    const res = search(0);
    if (res) return res;
  }

  return null;
}

export function runGstReconciliationEngine(params: {
  clientId: string;
  gstin: string;
  financialYear: string;
  returnPeriod: string;
  portalBatchIds: string[];
  booksBatchIds: string[];
  portalInputRows: GstNormalizedRowPreview[];
  booksInputRows: GstNormalizedRowPreview[];
  rules?: Partial<GstReconciliationRules>;
  savedCorrections?: GstMatchCorrection[];
}): GstReconciliationResult {
  const rules: GstReconciliationRules = {
    ...DEFAULT_ENGINE_RULES,
    ...(params.rules || {}),
    taxableTolerance: Math.max(0, Number(params.rules?.taxableTolerance ?? DEFAULT_ENGINE_RULES.taxableTolerance)),
    taxTolerance: Math.max(0, Number(params.rules?.taxTolerance ?? DEFAULT_ENGINE_RULES.taxTolerance)),
    dateToleranceDays: Math.max(0, Number(params.rules?.dateToleranceDays ?? DEFAULT_ENGINE_RULES.dateToleranceDays)),
  };

  const portalRows = params.portalInputRows.map((r, i) => toInvoiceRecord(r, 'gstr_2b', i));
  const booksRows = params.booksInputRows.map((r, i) => toInvoiceRecord(r, 'purchase_register', i));

  flagPossibleDuplicates(portalRows, rules);
  flagPossibleDuplicates(booksRows, rules);

  const matchedPortalUids = new Set<string>();
  const matchedBooksUids = new Set<string>();
  const items: GstReconciledItem[] = [];
  let seq = 1;
  let learnedCorrectionsApplied = 0;

  const nextId = () => `rec_${seq++}`;
  const isPortalFree = (r: GstInvoiceRecord) => !matchedPortalUids.has(r.uid);
  const isBooksFree = (r: GstInvoiceRecord) => !matchedBooksUids.has(r.uid);

  const markMatched = (pList: GstInvoiceRecord[], bList: GstInvoiceRecord[]) => {
    for (const p of pList) matchedPortalUids.add(p.uid);
    for (const b of bList) matchedBooksUids.add(b.uid);
  };

  const corrections = (params.savedCorrections || []).filter(
    (c) => !params.clientId || c.clientId === params.clientId
  );

  // =========================================================================
  // PASS 0: APPLY SAVED USER CORRECTIONS (LEARNED ALIASES & PAIR RULES)
  // =========================================================================
  if (rules.applyLearnedCorrections && corrections.length > 0) {
    for (const corr of corrections) {
      for (const p of portalRows) {
        if (!isPortalFree(p)) continue;
        const pNorm = normalizeInvoiceNo(p.documentNumber, rules);

        let matchedB: GstInvoiceRecord | undefined;

        if (corr.ruleScope === 'invoice_pair') {
          if (
            p.counterpartyGstin === corr.supplierGstin &&
            (p.documentNumber.toUpperCase() === corr.portalInvoiceNo.toUpperCase() ||
              pNorm === corr.normalizedPortalNo)
          ) {
            matchedB = booksRows.find(
              (b) =>
                isBooksFree(b) &&
                (b.counterpartyGstin === corr.booksGstin || b.counterpartyGstin === corr.supplierGstin) &&
                (b.documentNumber.toUpperCase() === corr.booksInvoiceNo.toUpperCase() ||
                  normalizeInvoiceNo(b.documentNumber, rules) === corr.normalizedBooksNo)
            );
          }
        } else if (corr.ruleScope === 'supplier_prefix_alias' && p.counterpartyGstin === corr.supplierGstin) {
          const pStripped = corr.portalPrefix
            ? p.documentNumber.toUpperCase().replace(corr.portalPrefix.toUpperCase(), '')
            : p.documentNumber.toUpperCase();
          const pCore = normalizeInvoiceNo(pStripped, rules);
          if (pCore) {
            matchedB = booksRows.find((b) => {
              if (!isBooksFree(b) || b.counterpartyGstin !== corr.supplierGstin) return false;
              const bStripped = corr.booksPrefix
                ? b.documentNumber.toUpperCase().replace(corr.booksPrefix.toUpperCase(), '')
                : b.documentNumber.toUpperCase();
              return normalizeInvoiceNo(bStripped, rules) === pCore;
            });
          }
        } else if (corr.ruleScope === 'branch_gstin_alias' && p.counterpartyGstin === corr.supplierGstin) {
          matchedB = booksRows.find(
            (b) =>
              isBooksFree(b) &&
              b.counterpartyGstin === corr.booksGstin &&
              b.documentType === p.documentType &&
              normalizeInvoiceNo(b.documentNumber, rules) === pNorm
          );
        }

        if (matchedB) {
          markMatched([p], [matchedB]);
          learnedCorrectionsApplied += 1;
          items.push(
            buildReconciledPair({
              id: nextId(),
              portalRows: [p],
              booksRows: [matchedB],
              strategy: 'learned_correction',
              relationType: '1:1',
              rules,
              appliedCorrection: corr,
            })
          );
        }
      }
    }
  }

  // =========================================================================
  // PASS 1: EXACT MATCH (GSTIN + EXACT INVOICE NO + DOC TYPE + EXACT DATE & TAX)
  // =========================================================================
  for (const p of portalRows) {
    if (!isPortalFree(p)) continue;
    const pTax = round2(p.igst + p.cgst + p.sgst + p.cess);
    const exactB = booksRows.find((b) => {
      if (!isBooksFree(b)) return false;
      if (b.counterpartyGstin !== p.counterpartyGstin) return false;
      if (b.documentType !== p.documentType) return false;
      if (b.documentNumber.toUpperCase() !== p.documentNumber.toUpperCase()) return false;
      const d = dateDiffDays(p.documentDate, b.documentDate);
      if (d !== 0) return false;
      const bTax = round2(b.igst + b.cgst + b.sgst + b.cess);
      return (
        Math.abs(b.taxableValue - p.taxableValue) <= 0.01 &&
        Math.abs(b.igst - p.igst) <= 0.01 &&
        Math.abs(b.cgst - p.cgst) <= 0.01 &&
        Math.abs(b.sgst - p.sgst) <= 0.01 &&
        Math.abs(b.cess - p.cess) <= 0.01 &&
        Math.abs(bTax - pTax) <= 0.01
      );
    });
    if (exactB) {
      markMatched([p], [exactB]);
      items.push(
        buildReconciledPair({
          id: nextId(),
          portalRows: [p],
          booksRows: [exactB],
          strategy: 'exact',
          relationType: '1:1',
          rules,
        })
      );
    }
  }

  // =========================================================================
  // PASS 2: EXACT INVOICE NO + SAME GSTIN (TOLERANCE OR PARTIAL MISMATCH)
  // =========================================================================
  for (const p of portalRows) {
    if (!isPortalFree(p)) continue;
    const candidates = booksRows.filter(
      (b) =>
        isBooksFree(b) &&
        b.counterpartyGstin === p.counterpartyGstin &&
        b.documentType === p.documentType &&
        b.documentNumber.toUpperCase() === p.documentNumber.toUpperCase()
    );
    if (candidates.length === 0) continue;
    // Pick closest by taxable value
    candidates.sort(
      (a, b) => Math.abs(a.taxableValue - p.taxableValue) - Math.abs(b.taxableValue - p.taxableValue)
    );
    const best = candidates[0];
    markMatched([p], [best]);
    items.push(
      buildReconciledPair({
        id: nextId(),
        portalRows: [p],
        booksRows: [best],
        strategy: 'tolerance_match',
        relationType: '1:1',
        rules,
      })
    );
  }

  // =========================================================================
  // PASS 3: NORMALIZED INVOICE NUMBER MATCHING (STRIP SPACES/HYPHENS/LEADING ZEROS)
  // =========================================================================
  for (const p of portalRows) {
    if (!isPortalFree(p)) continue;
    const pNorm = normalizeInvoiceNo(p.documentNumber, rules);
    const pSuffix = extractNumericSuffix(p.documentNumber);
    if (!pNorm) continue;

    let candidates = booksRows.filter(
      (b) =>
        isBooksFree(b) &&
        b.counterpartyGstin === p.counterpartyGstin &&
        b.documentType === p.documentType &&
        normalizeInvoiceNo(b.documentNumber, rules) === pNorm
    );

    // Secondary suffix match (e.g., 'FY26/INV/0042' vs 'INV-42') when same GSTIN + numeric suffix + close taxable
    if (candidates.length === 0 && pSuffix.length >= 2) {
      candidates = booksRows.filter((b) => {
        if (!isBooksFree(b)) return false;
        if (b.counterpartyGstin !== p.counterpartyGstin) return false;
        if (b.documentType !== p.documentType) return false;
        if (extractNumericSuffix(b.documentNumber) !== pSuffix) return false;
        return Math.abs(b.taxableValue - p.taxableValue) <= Math.max(rules.taxableTolerance * 2, 100);
      });
    }

    if (candidates.length === 0) continue;
    candidates.sort(
      (a, b) => Math.abs(a.taxableValue - p.taxableValue) - Math.abs(b.taxableValue - p.taxableValue)
    );
    const best = candidates[0];
    markMatched([p], [best]);
    items.push(
      buildReconciledPair({
        id: nextId(),
        portalRows: [p],
        booksRows: [best],
        strategy: 'normalized_invoice',
        relationType: '1:1',
        rules,
      })
    );
  }

  // =========================================================================
  // PASS 4: CREDIT NOTE & DEBIT NOTE NET ADJUSTMENTS
  // =========================================================================
  if (rules.enableCreditDebitNoteAdjustment) {
    // 4A: Portal has INV + CN (or DN) while Books booked 1 net INV
    for (const pInv of portalRows) {
      if (!isPortalFree(pInv) || pInv.documentType !== 'INV') continue;
      const supplierNotes = portalRows.filter(
        (n) =>
          isPortalFree(n) &&
          n.uid !== pInv.uid &&
          n.counterpartyGstin === pInv.counterpartyGstin &&
          (n.documentType === 'CN' || n.documentType === 'DN')
      );
      if (supplierNotes.length === 0) continue;

      let matched = false;
      for (const note of supplierNotes) {
        const net = sumRows([pInv, note], true);
        const bookMatch = booksRows.find((b) => {
          if (!isBooksFree(b) || b.counterpartyGstin !== pInv.counterpartyGstin || b.documentType !== 'INV') {
            return false;
          }
          const bTax = round2(b.igst + b.cgst + b.sgst + b.cess);
          return (
            Math.abs(b.taxableValue - net.taxable) <= rules.taxableTolerance &&
            Math.abs(bTax - net.totalTax) <= rules.taxTolerance
          );
        });
        if (bookMatch) {
          markMatched([pInv, note], [bookMatch]);
          items.push(
            buildReconciledPair({
              id: nextId(),
              portalRows: [pInv, note],
              booksRows: [bookMatch],
              strategy: 'cn_dn_adjusted',
              relationType: 'CN_ADJ',
              rules,
            })
          );
          matched = true;
          break;
        }
      }
      if (matched) continue;
    }

    // 4B: Books has INV + CN (or DN) while Portal has 1 net INV
    for (const bInv of booksRows) {
      if (!isBooksFree(bInv) || bInv.documentType !== 'INV') continue;
      const bookNotes = booksRows.filter(
        (n) =>
          isBooksFree(n) &&
          n.uid !== bInv.uid &&
          n.counterpartyGstin === bInv.counterpartyGstin &&
          (n.documentType === 'CN' || n.documentType === 'DN')
      );
      if (bookNotes.length === 0) continue;

      for (const note of bookNotes) {
        const net = sumRows([bInv, note], true);
        const portalMatch = portalRows.find((p) => {
          if (!isPortalFree(p) || p.counterpartyGstin !== bInv.counterpartyGstin || p.documentType !== 'INV') {
            return false;
          }
          const pTax = round2(p.igst + p.cgst + p.sgst + p.cess);
          return (
            Math.abs(p.taxableValue - net.taxable) <= rules.taxableTolerance &&
            Math.abs(pTax - net.totalTax) <= rules.taxTolerance
          );
        });
        if (portalMatch) {
          markMatched([portalMatch], [bInv, note]);
          items.push(
            buildReconciledPair({
              id: nextId(),
              portalRows: [portalMatch],
              booksRows: [bInv, note],
              strategy: 'cn_dn_adjusted',
              relationType: 'CN_ADJ',
              rules,
            })
          );
          break;
        }
      }
    }
  }

  // =========================================================================
  // PASS 5: ONE-TO-MANY MATCHING (1 GSTR-2B INVOICE ↔ 2..4 PURCHASE ROWS)
  // =========================================================================
  if (rules.enableOneToMany) {
    for (const p of portalRows) {
      if (!isPortalFree(p)) continue;
      const freeBooks = booksRows.filter(isBooksFree);
      const subset = findMatchingSubset(p, freeBooks, rules, 4);
      if (subset) {
        markMatched([p], subset);
        items.push(
          buildReconciledPair({
            id: nextId(),
            portalRows: [p],
            booksRows: subset,
            strategy: 'one_to_many',
            relationType: '1:N',
            rules,
          })
        );
      }
    }
  }

  // =========================================================================
  // PASS 6: MANY-TO-ONE MATCHING (2..4 GSTR-2B INVOICES ↔ 1 PURCHASE ROW)
  // =========================================================================
  if (rules.enableManyToOne) {
    for (const b of booksRows) {
      if (!isBooksFree(b)) continue;
      const freePortal = portalRows.filter(isPortalFree);
      const subset = findMatchingSubset(b, freePortal, rules, 4);
      if (subset) {
        markMatched(subset, [b]);
        items.push(
          buildReconciledPair({
            id: nextId(),
            portalRows: subset,
            booksRows: [b],
            strategy: 'many_to_one',
            relationType: 'N:1',
            rules,
          })
        );
      }
    }
  }

  // =========================================================================
  // PASS 7: GSTIN-BASED SUPPLIER FALLBACK & BRANCH/TYPO GSTIN MISMATCH DETECTION
  // =========================================================================
  if (rules.enableSupplierGstinFallback) {
    // 7A: Different GSTIN (same PAN branch OR 1–2 char typo) + exact/normalized invoice no + close taxable
    for (const p of portalRows) {
      if (!isPortalFree(p)) continue;
      const pNorm = normalizeInvoiceNo(p.documentNumber, rules);
      const pPan = extractPan(p.counterpartyGstin);
      const bMatch = booksRows.find((b) => {
        if (!isBooksFree(b)) return false;
        if (b.documentType !== p.documentType) return false;
        if (b.counterpartyGstin === p.counterpartyGstin) return false;
        const bNorm = normalizeInvoiceNo(b.documentNumber, rules);
        if (!pNorm || bNorm !== pNorm) return false;
        const samePan = pPan && pPan === extractPan(b.counterpartyGstin);
        const gstinTypo =
          p.counterpartyGstin &&
          b.counterpartyGstin &&
          levenshtein(p.counterpartyGstin, b.counterpartyGstin) <= 2;
        const closeTaxable =
          Math.abs(b.taxableValue - p.taxableValue) <= Math.max(rules.taxableTolerance * 5, 100);
        return (samePan || gstinTypo || closeTaxable) && closeTaxable;
      });
      if (bMatch) {
        markMatched([p], [bMatch]);
        items.push(
          buildReconciledPair({
            id: nextId(),
            portalRows: [p],
            booksRows: [bMatch],
            strategy: 'gstin_mismatch_fallback',
            relationType: '1:1',
            rules,
          })
        );
      }
    }

    // 7B: Same Supplier GSTIN + same docType + taxable & tax within tolerance + date within tolerance
    // (Catches vendor internal bill no vs supplier tax invoice no)
    for (const p of portalRows) {
      if (!isPortalFree(p)) continue;
      const pTax = round2(p.igst + p.cgst + p.sgst + p.cess);
      const bMatch = booksRows.find((b) => {
        if (!isBooksFree(b)) return false;
        if (b.counterpartyGstin !== p.counterpartyGstin) return false;
        if (b.documentType !== p.documentType) return false;
        const d = dateDiffDays(p.documentDate, b.documentDate);
        if (d === null || Math.abs(d) > rules.dateToleranceDays) return false;
        const bTax = round2(b.igst + b.cgst + b.sgst + b.cess);
        return (
          Math.abs(b.taxableValue - p.taxableValue) <= rules.taxableTolerance &&
          Math.abs(bTax - pTax) <= rules.taxTolerance
        );
      });
      if (bMatch) {
        markMatched([p], [bMatch]);
        items.push(
          buildReconciledPair({
            id: nextId(),
            portalRows: [p],
            booksRows: [bMatch],
            strategy: 'gstin_mismatch_fallback',
            relationType: '1:1',
            rules,
          })
        );
      }
    }
  }

  // =========================================================================
  // PASS 8: REMAINING UNMATCHED ROWS (MISSING IN PR / MISSING IN GSTR-2B)
  // =========================================================================
  for (const p of portalRows) {
    if (!isPortalFree(p)) continue;
    items.push(buildUnmatchedItem(nextId(), p, 'ONLY_2B'));
  }

  for (const b of booksRows) {
    if (!isBooksFree(b)) continue;
    items.push(buildUnmatchedItem(nextId(), b, 'ONLY_PR'));
  }

  const summary = computeReconciliationSummary(items, portalRows, booksRows, learnedCorrectionsApplied);

  return {
    clientId: params.clientId,
    gstin: params.gstin,
    financialYear: params.financialYear,
    returnPeriod: params.returnPeriod,
    portalBatchIds: params.portalBatchIds,
    booksBatchIds: params.booksBatchIds,
    rulesUsed: rules,
    summary,
    items,
    generatedAt: new Date().toISOString(),
  };
}

export function computeReconciliationSummary(
  items: GstReconciledItem[],
  portalRows: GstInvoiceRecord[],
  booksRows: GstInvoiceRecord[],
  learnedCorrectionsApplied: number
): GstReconciliationSummaryStats {
  const exceptionCounts: Record<GstExceptionCategory, number> = {
    missing_in_2b: 0,
    missing_in_pr: 0,
    tax_mismatch: 0,
    gstin_mismatch: 0,
    duplicate_invoice: 0,
    date_mismatch: 0,
  };
  const strategyCounts: Record<string, number> = {};

  let matchedCount = 0;
  let partialCount = 0;
  let unmatchedCount = 0;

  for (const item of items) {
    if (item.outcome === 'matched') matchedCount += 1;
    else if (item.outcome === 'partial') partialCount += 1;
    else unmatchedCount += 1;

    for (const ex of item.exceptionCategories) {
      exceptionCounts[ex] = (exceptionCounts[ex] || 0) + 1;
    }
    const strat = item.explanation.strategy;
    strategyCounts[strat] = (strategyCounts[strat] || 0) + 1;
  }

  const portalTotals = sumRows(portalRows, true);
  const booksTotals = sumRows(booksRows, true);

  return {
    totalInvoices: items.length,
    matchedCount,
    partialCount,
    unmatchedCount,
    portalTotalCount: portalRows.length,
    booksTotalCount: booksRows.length,
    portalTaxableTotal: portalTotals.taxable,
    booksTaxableTotal: booksTotals.taxable,
    taxableVariance: round2(booksTotals.taxable - portalTotals.taxable),
    portalItcTotal: portalTotals.totalTax,
    booksItcTotal: booksTotals.totalTax,
    itcVariance: round2(booksTotals.totalTax - portalTotals.totalTax),
    exceptionCounts,
    strategyCounts,
    learnedCorrectionsApplied,
  };
}

/**
 * Generates a realistic Indian GST month sample (GSTR-2B + Purchase Register)
 * exercising all 10 field matchers & every intelligent matching strategy.
 */
export function buildSampleReconciliationPair(): {
  portalRows: GstNormalizedRowPreview[];
  booksRows: GstNormalizedRowPreview[];
} {
  const portalRows: GstNormalizedRowPreview[] = [
    // 1. Exact CGST+SGST match
    { rowNumber: 1, counterpartyGstin: '27AAACR5055K1Z8', partyName: 'Reliance Industrial Supplies Ltd', documentNumber: 'RIS/26-27/1001', documentDate: '2026-04-04', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 185000, igst: 0, cgst: 16650, sgst: 16650, cess: 0, totalValue: 218300, reverseCharge: 'N', irn: 'IRN-9811A', itcEligible: 'Y', hsnCode: '8481' },
    // 2. Exact IGST + Cess match
    { rowNumber: 2, counterpartyGstin: '24AABCT3518Q1ZY', partyName: 'Tata Autocomp Gujarat Pvt Ltd', documentNumber: 'TAG-2026-441', documentDate: '2026-04-06', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 240000, igst: 43200, cgst: 0, sgst: 0, cess: 2400, totalValue: 285600, reverseCharge: 'N', irn: 'IRN-9812B', itcEligible: 'Y', hsnCode: '8708' },
    // 3. Normalized invoice number (spaces, hyphens & leading zeros) + 2-day date tolerance + ₹1.50 tax rounding
    { rowNumber: 3, counterpartyGstin: '29AABCI1234L1Z2', partyName: 'Infosys Cloud & ERP Services', documentNumber: 'INV-00042', documentDate: '2026-04-08', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 92000, igst: 16560, cgst: 0, sgst: 0, cess: 0, totalValue: 108560, reverseCharge: 'N', irn: 'IRN-9813C', itcEligible: 'Y', hsnCode: '998314' },
    // 4. Normalized invoice number (prefix / slashes / leading zeros)
    { rowNumber: 4, counterpartyGstin: '27AAACS8577K1Z3', partyName: 'Siemens Automation India Ltd', documentNumber: 'SIEM / 26-27 / 0089', documentDate: '2026-04-10', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 150000, igst: 0, cgst: 13500, sgst: 13500, cess: 0, totalValue: 177000, reverseCharge: 'N', irn: 'IRN-9814D', itcEligible: 'Y', hsnCode: '8537' },
    // 5. Credit Note exact match
    { rowNumber: 5, counterpartyGstin: '27AAACR5055K1Z8', partyName: 'Reliance Industrial Supplies Ltd', documentNumber: 'CN/26-27/014', documentDate: '2026-04-12', documentType: 'CN', placeOfSupply: '27-Maharashtra', taxableValue: 15000, igst: 0, cgst: 1350, sgst: 1350, cess: 0, totalValue: 17700, reverseCharge: 'N', irn: 'IRN-9815E', itcEligible: 'Y', hsnCode: '8481' },
    // 6. Debit Note normalized match
    { rowNumber: 6, counterpartyGstin: '24AABCT3518Q1ZY', partyName: 'Tata Autocomp Gujarat Pvt Ltd', documentNumber: 'DN-0009', documentDate: '2026-04-13', documentType: 'DN', placeOfSupply: '27-Maharashtra', taxableValue: 12000, igst: 2160, cgst: 0, sgst: 0, cess: 0, totalValue: 14160, reverseCharge: 'N', irn: 'IRN-9816F', itcEligible: 'Y', hsnCode: '8708' },
    // 7. One-to-Many (1 Portal Invoice split into 2 Purchase Register cost-center lines!)
    { rowNumber: 7, counterpartyGstin: '27AAACG1111M1Z5', partyName: 'Godrej Precision Tooling Ltd', documentNumber: 'GPT/2026/710', documentDate: '2026-04-14', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 120000, igst: 0, cgst: 10800, sgst: 10800, cess: 0, totalValue: 141600, reverseCharge: 'N', irn: 'IRN-9817G', itcEligible: 'Y', hsnCode: '8207' },
    // 8 & 9. Many-to-One (2 Portal Invoices consolidated into 1 Purchase Register voucher!)
    { rowNumber: 8, counterpartyGstin: '27AADCB2222N1Z1', partyName: 'BlueDart Express Logistics Ltd', documentNumber: 'BD-APR-101', documentDate: '2026-04-15', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 18500, igst: 0, cgst: 1665, sgst: 1665, cess: 0, totalValue: 21830, reverseCharge: 'N', irn: 'IRN-9818H', itcEligible: 'Y', hsnCode: '996812' },
    { rowNumber: 9, counterpartyGstin: '27AADCB2222N1Z1', partyName: 'BlueDart Express Logistics Ltd', documentNumber: 'BD-APR-102', documentDate: '2026-04-16', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 21500, igst: 0, cgst: 1935, sgst: 1935, cess: 0, totalValue: 25370, reverseCharge: 'N', irn: 'IRN-9819I', itcEligible: 'Y', hsnCode: '996812' },
    // 10 & 11. Credit Note Adjustment (Portal has Gross INV + separate CN; Books recorded 1 Net INV!)
    { rowNumber: 10, counterpartyGstin: '33AAACM3333P1Z9', partyName: 'Murugappa Packaging Solutions', documentNumber: 'MPS/26/550', documentDate: '2026-04-17', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 80000, igst: 14400, cgst: 0, sgst: 0, cess: 0, totalValue: 94400, reverseCharge: 'N', irn: 'IRN-9820J', itcEligible: 'Y', hsnCode: '4819' },
    { rowNumber: 11, counterpartyGstin: '33AAACM3333P1Z9', partyName: 'Murugappa Packaging Solutions', documentNumber: 'MPS/CN/550', documentDate: '2026-04-18', documentType: 'CN', placeOfSupply: '27-Maharashtra', taxableValue: 10000, igst: 1800, cgst: 0, sgst: 0, cess: 0, totalValue: 11800, reverseCharge: 'N', irn: 'IRN-9821K', itcEligible: 'Y', hsnCode: '4819' },
    // 12. Tax Amount Mismatch (₹1,800 ITC variance — Partial match)
    { rowNumber: 12, counterpartyGstin: '27AAACP4444Q1Z4', partyName: 'Pidilite Industrial Adhesives', documentNumber: 'PIA/26-27/309', documentDate: '2026-04-19', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 60000, igst: 0, cgst: 5400, sgst: 5400, cess: 0, totalValue: 70800, reverseCharge: 'N', irn: 'IRN-9822L', itcEligible: 'Y', hsnCode: '3506' },
    // 13. Invoice Date Mismatch (18 days apart — Partial match)
    { rowNumber: 13, counterpartyGstin: '07AAACK5555R1Z7', partyName: 'Kajaria Commercial Interiors', documentNumber: 'KCI-2026-88', documentDate: '2026-04-02', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 74000, igst: 13320, cgst: 0, sgst: 0, cess: 0, totalValue: 87320, reverseCharge: 'N', irn: 'IRN-9823M', itcEligible: 'Y', hsnCode: '6907' },
    // 14. GSTIN Mismatch (Same PAN Gujarat branch 24... vs Maharashtra 27... booked in PR)
    { rowNumber: 14, counterpartyGstin: '24AAACL6666S1Z2', partyName: 'Larsen & Toubro Switchgear (Gujarat)', documentNumber: 'LT-SW-904', documentDate: '2026-04-21', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 110000, igst: 19800, cgst: 0, sgst: 0, cess: 0, totalValue: 129800, reverseCharge: 'N', irn: 'IRN-9824N', itcEligible: 'Y', hsnCode: '8536' },
    // 15. Missing in Purchase Register (Unaccounted supplier bill in 2B)
    { rowNumber: 15, counterpartyGstin: '27AAACA7777T1Z6', partyName: 'Airtel Enterprise Fiber India', documentNumber: 'AEF/MH/26-8891', documentDate: '2026-04-22', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 14500, igst: 0, cgst: 1305, sgst: 1305, cess: 0, totalValue: 17110, reverseCharge: 'N', irn: 'IRN-9825O', itcEligible: 'Y', hsnCode: '998422' },
    // 16. Missing in Purchase Register (Candidate for Manual Match with Books internal voucher ref!)
    { rowNumber: 16, counterpartyGstin: '27AAACH8888U1Z3', partyName: 'Hindustan Hydraulics & Valves', documentNumber: 'HHV/TAX/2026/19', documentDate: '2026-04-24', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 45000, igst: 0, cgst: 4050, sgst: 4050, cess: 0, totalValue: 53100, reverseCharge: 'N', irn: 'IRN-9826P', itcEligible: 'Y', hsnCode: '8481' },
  ];

  const booksRows: GstNormalizedRowPreview[] = [
    // 1. Exact match
    { rowNumber: 1, counterpartyGstin: '27AAACR5055K1Z8', partyName: 'Reliance Industrial Supplies Ltd', documentNumber: 'RIS/26-27/1001', documentDate: '2026-04-04', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 185000, igst: 0, cgst: 16650, sgst: 16650, cess: 0, totalValue: 218300, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '8481' },
    // 2. Exact IGST + Cess match
    { rowNumber: 2, counterpartyGstin: '24AABCT3518Q1ZY', partyName: 'Tata Autocomp Gujarat Pvt Ltd', documentNumber: 'TAG-2026-441', documentDate: '2026-04-06', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 240000, igst: 43200, cgst: 0, sgst: 0, cess: 2400, totalValue: 285600, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '8708' },
    // 3. Normalized invoice ('INV/42' vs 'INV-00042') + 2-day date diff + ₹1.50 IGST rounding
    { rowNumber: 3, counterpartyGstin: '29AABCI1234L1Z2', partyName: 'Infosys Cloud & ERP Services', documentNumber: 'INV/42', documentDate: '2026-04-10', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 92004, igst: 16561.5, cgst: 0, sgst: 0, cess: 0, totalValue: 108565.5, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '998314' },
    // 4. Normalized invoice ('SIEM2627-89' vs 'SIEM / 26-27 / 0089')
    { rowNumber: 4, counterpartyGstin: '27AAACS8577K1Z3', partyName: 'Siemens Automation India Ltd', documentNumber: 'SIEM2627-89', documentDate: '2026-04-11', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 150000, igst: 0, cgst: 13500, sgst: 13500, cess: 0, totalValue: 177000, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '8537' },
    // 5. Credit Note exact match
    { rowNumber: 5, counterpartyGstin: '27AAACR5055K1Z8', partyName: 'Reliance Industrial Supplies Ltd', documentNumber: 'CN/26-27/014', documentDate: '2026-04-12', documentType: 'CN', placeOfSupply: '27-Maharashtra', taxableValue: 15000, igst: 0, cgst: 1350, sgst: 1350, cess: 0, totalValue: 17700, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '8481' },
    // 6. Debit Note normalized match ('DN/9' vs 'DN-0009')
    { rowNumber: 6, counterpartyGstin: '24AABCT3518Q1ZY', partyName: 'Tata Autocomp Gujarat Pvt Ltd', documentNumber: 'DN/9', documentDate: '2026-04-13', documentType: 'DN', placeOfSupply: '27-Maharashtra', taxableValue: 12000, igst: 2160, cgst: 0, sgst: 0, cess: 0, totalValue: 14160, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '8708' },
    // 7A & 7B. One-to-Many split lines in Purchase Register (70,000 + 50,000 = 120,000)
    { rowNumber: 7, counterpartyGstin: '27AAACG1111M1Z5', partyName: 'Godrej Precision Tooling Ltd', documentNumber: 'GPT/2026/710-A', documentDate: '2026-04-14', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 70000, igst: 0, cgst: 6300, sgst: 6300, cess: 0, totalValue: 82600, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '8207' },
    { rowNumber: 8, counterpartyGstin: '27AAACG1111M1Z5', partyName: 'Godrej Precision Tooling Ltd', documentNumber: 'GPT/2026/710-B', documentDate: '2026-04-14', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 50000, igst: 0, cgst: 4500, sgst: 4500, cess: 0, totalValue: 59000, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '8207' },
    // 8+9 Consolidated entry in Purchase Register (18,500 + 21,500 = 40,000)
    { rowNumber: 9, counterpartyGstin: '27AADCB2222N1Z1', partyName: 'BlueDart Express Logistics Ltd', documentNumber: 'BD-APR-CONSOL', documentDate: '2026-04-16', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 40000, igst: 0, cgst: 3600, sgst: 3600, cess: 0, totalValue: 47200, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '996812' },
    // 10-11 Net Invoice booked after Credit Note (80,000 - 10,000 = 70,000)
    { rowNumber: 10, counterpartyGstin: '33AAACM3333P1Z9', partyName: 'Murugappa Packaging Solutions', documentNumber: 'MPS/26/550-NET', documentDate: '2026-04-18', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 70000, igst: 12600, cgst: 0, sgst: 0, cess: 0, totalValue: 82600, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '4819' },
    // 12. Tax Amount Mismatch (booked ₹12,600 tax vs ₹10,800 in 2B)
    { rowNumber: 11, counterpartyGstin: '27AAACP4444Q1Z4', partyName: 'Pidilite Industrial Adhesives', documentNumber: 'PIA/26-27/309', documentDate: '2026-04-19', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 70000, igst: 0, cgst: 6300, sgst: 6300, cess: 0, totalValue: 82600, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '3506' },
    // 13. Invoice Date Mismatch (booked 2026-04-20 vs 2026-04-02 in 2B = 18 days)
    { rowNumber: 12, counterpartyGstin: '07AAACK5555R1Z7', partyName: 'Kajaria Commercial Interiors', documentNumber: 'KCI-2026-88', documentDate: '2026-04-20', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 74000, igst: 13320, cgst: 0, sgst: 0, cess: 0, totalValue: 87320, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '6907' },
    // 14. GSTIN Mismatch (booked Maharashtra 27... branch GSTIN instead of Gujarat 24...)
    { rowNumber: 13, counterpartyGstin: '27AAACL6666S1Z9', partyName: 'Larsen & Toubro Switchgear (Mumbai)', documentNumber: 'LT-SW-904', documentDate: '2026-04-21', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 110000, igst: 19800, cgst: 0, sgst: 0, cess: 0, totalValue: 129800, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '8536' },
    // 15. Duplicate invoice booked twice in Purchase Register!
    { rowNumber: 14, counterpartyGstin: '27AAACR5055K1Z8', partyName: 'Reliance Industrial Supplies Ltd', documentNumber: 'RIS-2627-1001', documentDate: '2026-04-04', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 185000, igst: 0, cgst: 16650, sgst: 16650, cess: 0, totalValue: 218300, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '8481' },
    // 16. Missing in GSTR-2B (Supplier hasn't filed GSTR-1 yet)
    { rowNumber: 15, counterpartyGstin: '27AAACN9999V1Z5', partyName: 'Navkar Steel Traders', documentNumber: 'NST/26/402', documentDate: '2026-04-23', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 55000, igst: 0, cgst: 4950, sgst: 4950, cess: 0, totalValue: 64900, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '7208' },
    // 17. Missing in GSTR-2B — actually matches Portal #16 with different voucher ref & 12-day gap (great Manual Match / Saved Correction demo!)
    { rowNumber: 16, counterpartyGstin: '27AAACH8888U1Z3', partyName: 'Hindustan Hydraulics & Valves', documentNumber: 'PUR-VCH-7712', documentDate: '2026-05-06', documentType: 'INV', placeOfSupply: '27-Maharashtra', taxableValue: 45250, igst: 0, cgst: 4072.5, sgst: 4072.5, cess: 0, totalValue: 53395, reverseCharge: 'N', irn: '', itcEligible: 'Y', hsnCode: '8481' },
  ];

  return { portalRows, booksRows };
}

export async function buildReconciliationExcelBuffer(
  result: GstReconciliationResult,
  clientName: string
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LedgerAxis CA Practice Management';
  wb.created = new Date();

  // Sheet 1: Summary
  const summarySheet = wb.addWorksheet('Reconciliation Summary');
  summarySheet.columns = [
    { header: 'Metric', key: 'metric', width: 34 },
    { header: 'Value', key: 'value', width: 26 },
  ];
  summarySheet.getRow(1).font = { bold: true };
  const s = result.summary;
  summarySheet.addRows([
    { metric: 'Client', value: clientName },
    { metric: 'Client GSTIN', value: result.gstin || 'All GSTINs' },
    { metric: 'Financial Year / Period', value: `FY ${result.financialYear} · ${result.returnPeriod}` },
    { metric: 'Total Invoices Reconciled', value: s.totalInvoices },
    { metric: 'Matched', value: s.matchedCount },
    { metric: 'Partial Matches', value: s.partialCount },
    { metric: 'Unmatched', value: s.unmatchedCount },
    { metric: 'GSTR-2B Taxable Total (₹)', value: s.portalTaxableTotal },
    { metric: 'Purchase Register Taxable Total (₹)', value: s.booksTaxableTotal },
    { metric: 'Taxable Variance (Books - 2B) (₹)', value: s.taxableVariance },
    { metric: 'GSTR-2B ITC Total (₹)', value: s.portalItcTotal },
    { metric: 'Purchase Register ITC Total (₹)', value: s.booksItcTotal },
    { metric: 'ITC Variance (Books - 2B) (₹)', value: s.itcVariance },
    { metric: 'Missing in GSTR-2B', value: s.exceptionCounts.missing_in_2b },
    { metric: 'Missing in Purchase Register', value: s.exceptionCounts.missing_in_pr },
    { metric: 'Tax Amount Mismatch', value: s.exceptionCounts.tax_mismatch },
    { metric: 'GSTIN Mismatch', value: s.exceptionCounts.gstin_mismatch },
    { metric: 'Duplicate Invoices', value: s.exceptionCounts.duplicate_invoice },
    { metric: 'Invoice Date Mismatch', value: s.exceptionCounts.date_mismatch },
    { metric: 'Configured Taxable Tolerance (₹)', value: result.rulesUsed.taxableTolerance },
    { metric: 'Configured Tax Tolerance (₹)', value: result.rulesUsed.taxTolerance },
    { metric: 'Configured Date Tolerance (Days)', value: result.rulesUsed.dateToleranceDays },
  ]);

  // Sheet 2: Detailed Reconciliation Ledger
  const detailSheet = wb.addWorksheet('Detailed Reconciliation');
  detailSheet.columns = [
    { header: 'Outcome', key: 'outcome', width: 14 },
    { header: 'Relation', key: 'relation', width: 10 },
    { header: 'Strategy', key: 'strategy', width: 26 },
    { header: 'Supplier GSTIN', key: 'gstin', width: 20 },
    { header: 'Supplier Name', key: 'supplier', width: 28 },
    { header: 'GSTR-2B Invoice(s)', key: 'pInv', width: 22 },
    { header: 'Books Invoice(s)', key: 'bInv', width: 22 },
    { header: 'Doc Type', key: 'docType', width: 10 },
    { header: '2B Taxable', key: 'pTaxable', width: 14 },
    { header: 'Books Taxable', key: 'bTaxable', width: 14 },
    { header: 'Taxable Diff', key: 'taxableDiff', width: 14 },
    { header: '2B Total Tax', key: 'pTax', width: 14 },
    { header: 'Books Total Tax', key: 'bTax', width: 14 },
    { header: 'ITC Diff', key: 'taxDiff', width: 14 },
    { header: 'Date Diff (d)', key: 'dateDiff', width: 12 },
    { header: 'Exceptions', key: 'exceptions', width: 30 },
    { header: 'Match Explanation', key: 'explanation', width: 56 },
    { header: 'Tolerated Differences', key: 'tolerated', width: 48 },
  ];
  detailSheet.getRow(1).font = { bold: true };

  for (const item of result.items) {
    detailSheet.addRow({
      outcome: item.outcome.toUpperCase(),
      relation: item.relationType,
      strategy: item.explanation.strategyLabel,
      gstin: item.supplierGstin,
      supplier: item.supplierName,
      pInv: item.portalInvoiceLabel,
      bInv: item.booksInvoiceLabel,
      docType: item.docTypes,
      pTaxable: item.portalTaxable,
      bTaxable: item.booksTaxable,
      taxableDiff: item.taxableDiff,
      pTax: item.portalTotalTax,
      bTax: item.booksTotalTax,
      taxDiff: item.taxDiff,
      dateDiff: item.dateDiffDays ?? '',
      exceptions: item.exceptionCategories.join(', '),
      explanation: item.explanation.headline,
      tolerated: item.explanation.toleratedDifferences.join(' | '),
    });
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}
