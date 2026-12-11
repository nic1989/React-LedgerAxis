import type {
  GstImportBatch,
  Gstr1ReconciliationResult,
  Gstr3bExceptionItem,
  Gstr3bSnapshotRecord,
  GstReconciliationResult,
  GstTaxHeads,
  GstValueProvenance,
} from '../types';

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export interface Gstr3bSourceFigure {
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalTax: number;
  provenance: GstValueProvenance;
  sourceLabel: string;
}

export interface Gstr3bEditableInputs {
  outwardTaxable3b: number;
  outwardIgst3b: number;
  outwardCgst3b: number;
  outwardSgst3b: number;
  outwardCess3b: number;
  rcmTaxable3b: number;
  rcmTax3b: number;
  itcGrossIgst3b: number;
  itcGrossCgst3b: number;
  itcGrossSgst3b: number;
  itcGrossCess3b: number;
  itcReversedIgst3b: number;
  itcReversedCgst3b: number;
  itcReversedSgst3b: number;
  itcReversedCess3b: number;
  openingCreditIgst: number;
  openingCreditCgst: number;
  openingCreditSgst: number;
  openingCreditCess: number;
  interestPaid: number;
  lateFeePaid: number;
  manualCashIgst: number;
  manualCashCgst: number;
  manualCashSgst: number;
  manualCashCess: number;
  useManualCashPayment: boolean;
  fieldProvenance: Record<string, GstValueProvenance>;
  notes: string;
  status: 'draft' | 'reviewed' | 'filed';
}

export interface Gstr3bOutwardRow {
  head: 'Taxable Value' | 'IGST' | 'CGST' | 'SGST' | 'Cess' | 'Total Outward Tax';
  salesBooks: number;
  salesBooksProv: GstValueProvenance;
  gstr1: number;
  gstr1Prov: GstValueProvenance;
  gstr3b: number;
  gstr3bProv: GstValueProvenance;
  diff1vs3b: number;
  diffBooksVs3b: number;
  diffBooksVs1: number;
}

export interface Gstr3bItcRow {
  head: 'IGST' | 'CGST' | 'SGST' | 'Cess' | 'Total ITC';
  purchaseBooks: number;
  purchaseBooksProv: GstValueProvenance;
  gstr2b: number;
  gstr2bProv: GstValueProvenance;
  gstr3bGross: number;
  gstr3bReversed: number;
  gstr3bNet: number;
  gstr3bProv: GstValueProvenance;
  diff3bVs2b: number;
  diffBooksVs3b: number;
}

export interface Gstr3bUtilizationRow {
  head: 'IGST' | 'CGST' | 'SGST' | 'Cess' | 'Total';
  liability: number;
  availableCredit: number;
  paidByIgstItc: number;
  paidByCgstItc: number;
  paidBySgstItc: number;
  paidByCessItc: number;
  totalItcUtilized: number;
  cashTaxPayable: number;
  interestAndLateFee: number;
  totalCashOutflow: number;
  closingCreditBalance: number;
  provenance: GstValueProvenance;
}

export interface Gstr3bPreviousMonthRow {
  metric: string;
  previousPeriod: string;
  previousValue: number;
  previousProv: GstValueProvenance;
  currentValue: number;
  currentProv: GstValueProvenance;
  deltaAmount: number;
  deltaPct: string;
  deltaPctNumeric: number | null;
}

export interface Gstr3bComparisonAnalytics {
  outwardRows: Gstr3bOutwardRow[];
  itcRows: Gstr3bItcRow[];
  utilizationRows: Gstr3bUtilizationRow[];
  previousMonthRows: Gstr3bPreviousMonthRow[];
  exceptions: Gstr3bExceptionItem[];
  provenanceCounts: Record<GstValueProvenance, number>;
  kpis: {
    outwardTax3b: number;
    outwardTax1: number;
    outwardTaxBooks: number;
    netItc3b: number;
    itc2b: number;
    itcBooks: number;
    totalItcUtilized: number;
    totalCashPayable: number;
    totalCashOutflow: number;
    closingCreditTotal: number;
    diff1vs3b: number;
    diff3bVs2b: number;
    booksVsReturnOutwardDiff: number;
    booksVsReturnItcDiff: number;
  };
}

function sumBatches(batches: GstImportBatch[]): {
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalTax: number;
} {
  let taxable = 0;
  let igst = 0;
  let cgst = 0;
  let sgst = 0;
  let cess = 0;
  for (const b of batches) {
    taxable += Number(b.totalTaxableValue) || 0;
    igst += Number(b.totalIgst) || 0;
    cgst += Number(b.totalCgst) || 0;
    sgst += Number(b.totalSgst) || 0;
    cess += Number(b.totalCess) || 0;
  }
  return {
    taxable: round2(taxable),
    igst: round2(igst),
    cgst: round2(cgst),
    sgst: round2(sgst),
    cess: round2(cess),
    totalTax: round2(igst + cgst + sgst + cess),
  };
}

export function getPreviousReturnPeriod(period: string): string {
  const m = String(period || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return '2026-03';
  let year = Number(m[1]);
  let month = Number(m[2]) - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function resolveBaselineSources(params: {
  clientId: string;
  returnPeriod: string;
  gstBatches: GstImportBatch[];
  gstr1Result: Gstr1ReconciliationResult | null;
  gstr2bResult: GstReconciliationResult | null;
  useSampleMode: boolean;
}): {
  gstr1: Gstr3bSourceFigure;
  salesBooks: Gstr3bSourceFigure;
  gstr2b: Gstr3bSourceFigure;
  purchaseBooks: Gstr3bSourceFigure;
  gstr3bImported: Gstr3bSourceFigure | null;
} {
  const clientBatches = params.gstBatches.filter(
    (b) => (!params.clientId || b.clientId === params.clientId) && b.returnPeriod === params.returnPeriod
  );
  const g1Batches = clientBatches.filter((b) => b.datasetType === 'gstr_1');
  const srBatches = clientBatches.filter((b) => b.datasetType === 'sales_register');
  const g2bBatches = clientBatches.filter((b) => b.datasetType === 'gstr_2b' || b.datasetType === 'gstr_2a');
  const prBatches = clientBatches.filter((b) => b.datasetType === 'purchase_register');
  const g3bBatches = clientBatches.filter((b) => b.datasetType === 'gstr_3b');

  // Realistic Indian GST sample defaults (used when sample mode is requested or no batches exist yet)
  const sampleG1: Gstr3bSourceFigure = {
    taxable: 1756000,
    igst: 183180,
    cgst: 41130,
    sgst: 41130,
    cess: 0,
    totalTax: 265440,
    provenance: 'calculated',
    sourceLabel: 'Sample GSTR-1 Baseline',
  };
  const sampleSr: Gstr3bSourceFigure = {
    taxable: 1933000,
    igst: 223680,
    cgst: 43560,
    sgst: 43560,
    cess: 0,
    totalTax: 310800,
    provenance: 'calculated',
    sourceLabel: 'Sample Sales Register',
  };
  const sample2b: Gstr3bSourceFigure = {
    taxable: 1120000,
    igst: 118400,
    cgst: 39200,
    sgst: 39200,
    cess: 0,
    totalTax: 196800,
    provenance: 'calculated',
    sourceLabel: 'Sample GSTR-2B Baseline',
  };
  const samplePr: Gstr3bSourceFigure = {
    taxable: 1215000,
    igst: 131500,
    cgst: 42100,
    sgst: 42100,
    cess: 0,
    totalTax: 215700,
    provenance: 'calculated',
    sourceLabel: 'Sample Purchase Register',
  };

  let gstr1: Gstr3bSourceFigure;
  if (!params.useSampleMode && g1Batches.length > 0) {
    const s = sumBatches(g1Batches);
    gstr1 = { ...s, provenance: 'imported', sourceLabel: `Imported GSTR-1 (${g1Batches.length} batch)` };
  } else if (params.gstr1Result) {
    const t = params.gstr1Result.taxHeadSummary;
    const igst = t.find((x) => x.head === 'IGST')?.gstr1 || 0;
    const cgst = t.find((x) => x.head === 'CGST')?.gstr1 || 0;
    const sgst = t.find((x) => x.head === 'SGST')?.gstr1 || 0;
    const cess = t.find((x) => x.head === 'Cess')?.gstr1 || 0;
    gstr1 = {
      taxable: params.gstr1Result.summary.gstr1TotalTaxable,
      igst,
      cgst,
      sgst,
      cess,
      totalTax: round2(igst + cgst + sgst + cess),
      provenance: params.gstr1Result.gstr1BatchIds.length > 0 ? 'imported' : 'calculated',
      sourceLabel:
        params.gstr1Result.gstr1BatchIds.length > 0
          ? 'Imported via GSTR-1 Reconciliation'
          : 'Calculated from GSTR-1 Sample',
    };
  } else {
    gstr1 = sampleG1;
  }

  let salesBooks: Gstr3bSourceFigure;
  if (!params.useSampleMode && srBatches.length > 0) {
    const s = sumBatches(srBatches);
    salesBooks = { ...s, provenance: 'imported', sourceLabel: `Imported Sales Register (${srBatches.length} batch)` };
  } else if (params.gstr1Result) {
    const t = params.gstr1Result.taxHeadSummary;
    const igst = t.find((x) => x.head === 'IGST')?.salesRegister || 0;
    const cgst = t.find((x) => x.head === 'CGST')?.salesRegister || 0;
    const sgst = t.find((x) => x.head === 'SGST')?.salesRegister || 0;
    const cess = t.find((x) => x.head === 'Cess')?.salesRegister || 0;
    salesBooks = {
      taxable: params.gstr1Result.summary.salesTotalTaxable,
      igst,
      cgst,
      sgst,
      cess,
      totalTax: round2(igst + cgst + sgst + cess),
      provenance: params.gstr1Result.salesBatchIds.length > 0 ? 'imported' : 'calculated',
      sourceLabel:
        params.gstr1Result.salesBatchIds.length > 0
          ? 'Imported via Sales Register'
          : 'Calculated from Sales Register Sample',
    };
  } else {
    salesBooks = sampleSr;
  }

  let gstr2b: Gstr3bSourceFigure;
  if (!params.useSampleMode && g2bBatches.length > 0) {
    const s = sumBatches(g2bBatches);
    gstr2b = { ...s, provenance: 'imported', sourceLabel: `Imported GSTR-2B (${g2bBatches.length} batch)` };
  } else if (params.gstr2bResult) {
    let igst = 0, cgst = 0, sgst = 0, cess = 0;
    for (const item of params.gstr2bResult.items) {
      igst += item.portalIgst;
      cgst += item.portalCgst;
      sgst += item.portalSgst;
      cess += item.portalCess;
    }
    gstr2b = {
      taxable: round2(params.gstr2bResult.summary.portalTaxableTotal),
      igst: round2(igst),
      cgst: round2(cgst),
      sgst: round2(sgst),
      cess: round2(cess),
      totalTax: round2(igst + cgst + sgst + cess),
      provenance: params.gstr2bResult.portalBatchIds.length > 0 ? 'imported' : 'calculated',
      sourceLabel:
        params.gstr2bResult.portalBatchIds.length > 0
          ? 'Imported via GSTR-2B Reconciliation'
          : 'Calculated from GSTR-2B Sample',
    };
  } else {
    gstr2b = sample2b;
  }

  let purchaseBooks: Gstr3bSourceFigure;
  if (!params.useSampleMode && prBatches.length > 0) {
    const s = sumBatches(prBatches);
    purchaseBooks = { ...s, provenance: 'imported', sourceLabel: `Imported Purchase Register (${prBatches.length} batch)` };
  } else if (params.gstr2bResult) {
    let igst = 0, cgst = 0, sgst = 0, cess = 0;
    for (const item of params.gstr2bResult.items) {
      igst += item.booksIgst;
      cgst += item.booksCgst;
      sgst += item.booksSgst;
      cess += item.booksCess;
    }
    purchaseBooks = {
      taxable: round2(params.gstr2bResult.summary.booksTaxableTotal),
      igst: round2(igst),
      cgst: round2(cgst),
      sgst: round2(sgst),
      cess: round2(cess),
      totalTax: round2(igst + cgst + sgst + cess),
      provenance: params.gstr2bResult.booksBatchIds.length > 0 ? 'imported' : 'calculated',
      sourceLabel:
        params.gstr2bResult.booksBatchIds.length > 0
          ? 'Imported via Purchase Register'
          : 'Calculated from Purchase Register Sample',
    };
  } else {
    purchaseBooks = samplePr;
  }

  const gstr3bImported: Gstr3bSourceFigure | null =
    !params.useSampleMode && g3bBatches.length > 0
      ? {
          ...sumBatches(g3bBatches),
          provenance: 'imported',
          sourceLabel: `Imported GSTR-3B (${g3bBatches.length} batch)`,
        }
      : null;

  return { gstr1, salesBooks, gstr2b, purchaseBooks, gstr3bImported };
}

export function buildDefault3bInputs(params: {
  savedSnapshot: Gstr3bSnapshotRecord | null;
  baselines: ReturnType<typeof resolveBaselineSources>;
  useSampleVariance: boolean;
}): Gstr3bEditableInputs {
  const { savedSnapshot, baselines, useSampleVariance } = params;
  if (savedSnapshot) {
    return {
      outwardTaxable3b: savedSnapshot.outwardTaxable3b,
      outwardIgst3b: savedSnapshot.outwardIgst3b,
      outwardCgst3b: savedSnapshot.outwardCgst3b,
      outwardSgst3b: savedSnapshot.outwardSgst3b,
      outwardCess3b: savedSnapshot.outwardCess3b,
      rcmTaxable3b: savedSnapshot.rcmTaxable3b,
      rcmTax3b: savedSnapshot.rcmTax3b,
      itcGrossIgst3b: savedSnapshot.itcGrossIgst3b,
      itcGrossCgst3b: savedSnapshot.itcGrossCgst3b,
      itcGrossSgst3b: savedSnapshot.itcGrossSgst3b,
      itcGrossCess3b: savedSnapshot.itcGrossCess3b,
      itcReversedIgst3b: savedSnapshot.itcReversedIgst3b,
      itcReversedCgst3b: savedSnapshot.itcReversedCgst3b,
      itcReversedSgst3b: savedSnapshot.itcReversedSgst3b,
      itcReversedCess3b: savedSnapshot.itcReversedCess3b,
      openingCreditIgst: savedSnapshot.openingCreditIgst,
      openingCreditCgst: savedSnapshot.openingCreditCgst,
      openingCreditSgst: savedSnapshot.openingCreditSgst,
      openingCreditCess: savedSnapshot.openingCreditCess,
      interestPaid: savedSnapshot.interestPaid,
      lateFeePaid: savedSnapshot.lateFeePaid,
      manualCashIgst: savedSnapshot.manualCashIgst,
      manualCashCgst: savedSnapshot.manualCashCgst,
      manualCashSgst: savedSnapshot.manualCashSgst,
      manualCashCess: savedSnapshot.manualCashCess,
      useManualCashPayment: savedSnapshot.useManualCashPayment,
      fieldProvenance: { ...(savedSnapshot.fieldProvenance || {}) },
      notes: savedSnapshot.notes || '',
      status: savedSnapshot.status || 'draft',
    };
  }

  const imported3b = baselines.gstr3bImported;
  const baseOutward = imported3b || baselines.gstr1;
  const baseOutProv: GstValueProvenance = imported3b ? 'imported' : 'calculated';

  // In sample comparison mode, introduce realistic realistic GSTR-3B filing variances (short-paid outward & slight excess ITC claim) so CA sees real exceptions immediately
  const outwardIgst3b = imported3b
    ? imported3b.igst
    : round2(useSampleVariance ? Math.max(0, baseOutward.igst - 12500) : baseOutward.igst);
  const outwardCgst3b = imported3b
    ? imported3b.cgst
    : round2(baseOutward.cgst);
  const outwardSgst3b = imported3b
    ? imported3b.sgst
    : round2(baseOutward.sgst);
  const outwardCess3b = imported3b ? imported3b.cess : round2(baseOutward.cess);
  const outwardTaxable3b = imported3b
    ? imported3b.taxable
    : round2(useSampleVariance ? Math.max(0, baseOutward.taxable - 69444) : baseOutward.taxable);

  const itcProv: GstValueProvenance = baselines.gstr2b.provenance;
  const itcGrossIgst3b = round2(
    useSampleVariance ? baselines.gstr2b.igst + 8600 : baselines.gstr2b.igst
  );
  const itcGrossCgst3b = round2(baselines.gstr2b.cgst);
  const itcGrossSgst3b = round2(baselines.gstr2b.sgst);
  const itcGrossCess3b = round2(baselines.gstr2b.cess);

  const itcReversedIgst3b = useSampleVariance ? 2400 : 0;
  const itcReversedCgst3b = useSampleVariance ? 900 : 0;
  const itcReversedSgst3b = useSampleVariance ? 900 : 0;
  const itcReversedCess3b = 0;

  return {
    outwardTaxable3b,
    outwardIgst3b,
    outwardCgst3b,
    outwardSgst3b,
    outwardCess3b,
    rcmTaxable3b: useSampleVariance ? 45000 : 0,
    rcmTax3b: useSampleVariance ? 2250 : 0,
    itcGrossIgst3b,
    itcGrossCgst3b,
    itcGrossSgst3b,
    itcGrossCess3b,
    itcReversedIgst3b,
    itcReversedCgst3b,
    itcReversedSgst3b,
    itcReversedCess3b,
    openingCreditIgst: useSampleVariance ? 18500 : 0,
    openingCreditCgst: useSampleVariance ? 6400 : 0,
    openingCreditSgst: useSampleVariance ? 6400 : 0,
    openingCreditCess: 0,
    interestPaid: useSampleVariance ? 420 : 0,
    lateFeePaid: 0,
    manualCashIgst: 0,
    manualCashCgst: 0,
    manualCashSgst: 0,
    manualCashCess: 0,
    useManualCashPayment: false,
    fieldProvenance: {
      outwardTaxable3b: baseOutProv,
      outwardIgst3b: baseOutProv,
      outwardCgst3b: baseOutProv,
      outwardSgst3b: baseOutProv,
      outwardCess3b: baseOutProv,
      rcmTaxable3b: useSampleVariance ? 'manual' : 'calculated',
      rcmTax3b: useSampleVariance ? 'manual' : 'calculated',
      itcGrossIgst3b: useSampleVariance ? 'manual' : itcProv,
      itcGrossCgst3b: itcProv,
      itcGrossSgst3b: itcProv,
      itcGrossCess3b: itcProv,
      itcReversedIgst3b: useSampleVariance ? 'manual' : 'calculated',
      itcReversedCgst3b: useSampleVariance ? 'manual' : 'calculated',
      itcReversedSgst3b: useSampleVariance ? 'manual' : 'calculated',
      itcReversedCess3b: 'calculated',
      openingCreditIgst: useSampleVariance ? 'manual' : 'calculated',
      openingCreditCgst: useSampleVariance ? 'manual' : 'calculated',
      openingCreditSgst: useSampleVariance ? 'manual' : 'calculated',
      openingCreditCess: 'calculated',
      interestPaid: useSampleVariance ? 'manual' : 'calculated',
      lateFeePaid: 'calculated',
    },
    notes: '',
    status: 'draft',
  };
}

/**
 * Computes Statutory Section 49 / Rule 88A ITC Utilization Waterfall:
 * 1. IGST credit MUST first offset IGST liability, then remaining IGST offsets CGST then SGST.
 * 2. Only after IGST credit is exhausted, CGST credit offsets CGST then IGST; SGST credit offsets SGST then IGST.
 * 3. Cess credit offsets only Cess liability.
 * 4. RCM tax is payable strictly in cash (Sec 49(4)).
 */
function computeStatutoryItcUtilization(params: {
  outwardLiability: GstTaxHeads;
  rcmTax: number;
  netItc: GstTaxHeads;
  openingCredit: GstTaxHeads;
  interestPaid: number;
  lateFeePaid: number;
  useManualCash: boolean;
  manualCash: GstTaxHeads;
}): Gstr3bUtilizationRow[] {
  const availIgst = round2(Math.max(0, params.openingCredit.igst) + Math.max(0, params.netItc.igst));
  const availCgst = round2(Math.max(0, params.openingCredit.cgst) + Math.max(0, params.netItc.cgst));
  const availSgst = round2(Math.max(0, params.openingCredit.sgst) + Math.max(0, params.netItc.sgst));
  const availCess = round2(Math.max(0, params.openingCredit.cess) + Math.max(0, params.netItc.cess));

  let remIgstCr = availIgst;
  let remCgstCr = availCgst;
  let remSgstCr = availSgst;
  let remCessCr = availCess;

  let liabIgst = Math.max(0, round2(params.outwardLiability.igst));
  let liabCgst = Math.max(0, round2(params.outwardLiability.cgst));
  let liabSgst = Math.max(0, round2(params.outwardLiability.sgst));
  let liabCess = Math.max(0, round2(params.outwardLiability.cess));

  // Step 1: IGST credit -> IGST liability
  const igstOnIgst = round2(Math.min(remIgstCr, liabIgst));
  remIgstCr = round2(remIgstCr - igstOnIgst);
  liabIgst = round2(liabIgst - igstOnIgst);

  // Step 2: Remaining IGST credit -> CGST liability, then SGST liability (Rule 88A)
  const igstOnCgst = round2(Math.min(remIgstCr, liabCgst));
  remIgstCr = round2(remIgstCr - igstOnCgst);
  liabCgst = round2(liabCgst - igstOnCgst);

  const igstOnSgst = round2(Math.min(remIgstCr, liabSgst));
  remIgstCr = round2(remIgstCr - igstOnSgst);
  liabSgst = round2(liabSgst - igstOnSgst);

  // Step 3: CGST credit -> CGST liability, then IGST liability
  const cgstOnCgst = round2(Math.min(remCgstCr, liabCgst));
  remCgstCr = round2(remCgstCr - cgstOnCgst);
  liabCgst = round2(liabCgst - cgstOnCgst);

  const cgstOnIgst = round2(Math.min(remCgstCr, liabIgst));
  remCgstCr = round2(remCgstCr - cgstOnIgst);
  liabIgst = round2(liabIgst - cgstOnIgst);

  // Step 4: SGST credit -> SGST liability, then IGST liability
  const sgstOnSgst = round2(Math.min(remSgstCr, liabSgst));
  remSgstCr = round2(remSgstCr - sgstOnSgst);
  liabSgst = round2(liabSgst - sgstOnSgst);

  const sgstOnIgst = round2(Math.min(remSgstCr, liabIgst));
  remSgstCr = round2(remSgstCr - sgstOnIgst);
  liabIgst = round2(liabIgst - sgstOnIgst);

  // Step 5: Cess credit -> Cess liability
  const cessOnCess = round2(Math.min(remCessCr, liabCess));
  remCessCr = round2(remCessCr - cessOnCess);
  liabCess = round2(liabCess - cessOnCess);

  // RCM cash liability allocated to IGST head for summary visibility
  const rcmCash = Math.max(0, round2(params.rcmTax));
  const calcCashIgst = round2(liabIgst + rcmCash);
  const calcCashCgst = round2(liabCgst);
  const calcCashSgst = round2(liabSgst);
  const calcCashCess = round2(liabCess);

  const cashIgst = params.useManualCash ? Math.max(0, round2(params.manualCash.igst)) : calcCashIgst;
  const cashCgst = params.useManualCash ? Math.max(0, round2(params.manualCash.cgst)) : calcCashCgst;
  const cashSgst = params.useManualCash ? Math.max(0, round2(params.manualCash.sgst)) : calcCashSgst;
  const cashCess = params.useManualCash ? Math.max(0, round2(params.manualCash.cess)) : calcCashCess;

  const prov: GstValueProvenance = params.useManualCash ? 'manual' : 'calculated';
  const halfLate = round2(Math.max(0, params.lateFeePaid) / 2);
  const interestIgst = round2(Math.max(0, params.interestPaid));

  const rows: Gstr3bUtilizationRow[] = [
    {
      head: 'IGST',
      liability: round2(params.outwardLiability.igst + rcmCash),
      availableCredit: availIgst,
      paidByIgstItc: igstOnIgst,
      paidByCgstItc: cgstOnIgst,
      paidBySgstItc: sgstOnIgst,
      paidByCessItc: 0,
      totalItcUtilized: round2(igstOnIgst + cgstOnIgst + sgstOnIgst),
      cashTaxPayable: cashIgst,
      interestAndLateFee: interestIgst,
      totalCashOutflow: round2(cashIgst + interestIgst),
      closingCreditBalance: remIgstCr,
      provenance: prov,
    },
    {
      head: 'CGST',
      liability: round2(params.outwardLiability.cgst),
      availableCredit: availCgst,
      paidByIgstItc: igstOnCgst,
      paidByCgstItc: cgstOnCgst,
      paidBySgstItc: 0,
      paidByCessItc: 0,
      totalItcUtilized: round2(igstOnCgst + cgstOnCgst),
      cashTaxPayable: cashCgst,
      interestAndLateFee: halfLate,
      totalCashOutflow: round2(cashCgst + halfLate),
      closingCreditBalance: remCgstCr,
      provenance: prov,
    },
    {
      head: 'SGST',
      liability: round2(params.outwardLiability.sgst),
      availableCredit: availSgst,
      paidByIgstItc: igstOnSgst,
      paidByCgstItc: 0,
      paidBySgstItc: sgstOnSgst,
      paidByCessItc: 0,
      totalItcUtilized: round2(igstOnSgst + sgstOnSgst),
      cashTaxPayable: cashSgst,
      interestAndLateFee: halfLate,
      totalCashOutflow: round2(cashSgst + halfLate),
      closingCreditBalance: remSgstCr,
      provenance: prov,
    },
    {
      head: 'Cess',
      liability: round2(params.outwardLiability.cess),
      availableCredit: availCess,
      paidByIgstItc: 0,
      paidByCgstItc: 0,
      paidBySgstItc: 0,
      paidByCessItc: cessOnCess,
      totalItcUtilized: cessOnCess,
      cashTaxPayable: cashCess,
      interestAndLateFee: 0,
      totalCashOutflow: cashCess,
      closingCreditBalance: remCessCr,
      provenance: prov,
    },
  ];

  const totalRow: Gstr3bUtilizationRow = {
    head: 'Total',
    liability: round2(rows.reduce((s, r) => s + r.liability, 0)),
    availableCredit: round2(rows.reduce((s, r) => s + r.availableCredit, 0)),
    paidByIgstItc: round2(rows.reduce((s, r) => s + r.paidByIgstItc, 0)),
    paidByCgstItc: round2(rows.reduce((s, r) => s + r.paidByCgstItc, 0)),
    paidBySgstItc: round2(rows.reduce((s, r) => s + r.paidBySgstItc, 0)),
    paidByCessItc: round2(rows.reduce((s, r) => s + r.paidByCessItc, 0)),
    totalItcUtilized: round2(rows.reduce((s, r) => s + r.totalItcUtilized, 0)),
    cashTaxPayable: round2(rows.reduce((s, r) => s + r.cashTaxPayable, 0)),
    interestAndLateFee: round2(rows.reduce((s, r) => s + r.interestAndLateFee, 0)),
    totalCashOutflow: round2(rows.reduce((s, r) => s + r.totalCashOutflow, 0)),
    closingCreditBalance: round2(rows.reduce((s, r) => s + r.closingCreditBalance, 0)),
    provenance: prov,
  };

  return [...rows, totalRow];
}

export function computeGstr3bComparison(params: {
  returnPeriod: string;
  inputs: Gstr3bEditableInputs;
  baselines: ReturnType<typeof resolveBaselineSources>;
  previousSnapshot: Gstr3bSnapshotRecord | null;
}): Gstr3bComparisonAnalytics {
  const { inputs, baselines, previousSnapshot, returnPeriod } = params;
  const provOf = (key: string, fallback: GstValueProvenance = 'calculated'): GstValueProvenance =>
    inputs.fieldProvenance[key] || fallback;

  const outwardTax3b = round2(
    inputs.outwardIgst3b + inputs.outwardCgst3b + inputs.outwardSgst3b + inputs.outwardCess3b
  );
  const netIgst3b = round2(inputs.itcGrossIgst3b - inputs.itcReversedIgst3b);
  const netCgst3b = round2(inputs.itcGrossCgst3b - inputs.itcReversedCgst3b);
  const netSgst3b = round2(inputs.itcGrossSgst3b - inputs.itcReversedSgst3b);
  const netCess3b = round2(inputs.itcGrossCess3b - inputs.itcReversedCess3b);
  const totalGrossItc3b = round2(
    inputs.itcGrossIgst3b + inputs.itcGrossCgst3b + inputs.itcGrossSgst3b + inputs.itcGrossCess3b
  );
  const totalRevItc3b = round2(
    inputs.itcReversedIgst3b + inputs.itcReversedCgst3b + inputs.itcReversedSgst3b + inputs.itcReversedCess3b
  );
  const netItc3b = round2(netIgst3b + netCgst3b + netSgst3b + netCess3b);

  const outwardRows: Gstr3bOutwardRow[] = [
    {
      head: 'Taxable Value',
      salesBooks: baselines.salesBooks.taxable,
      salesBooksProv: baselines.salesBooks.provenance,
      gstr1: baselines.gstr1.taxable,
      gstr1Prov: baselines.gstr1.provenance,
      gstr3b: round2(inputs.outwardTaxable3b),
      gstr3bProv: provOf('outwardTaxable3b'),
      diff1vs3b: round2(baselines.gstr1.taxable - inputs.outwardTaxable3b),
      diffBooksVs3b: round2(baselines.salesBooks.taxable - inputs.outwardTaxable3b),
      diffBooksVs1: round2(baselines.salesBooks.taxable - baselines.gstr1.taxable),
    },
    {
      head: 'IGST',
      salesBooks: baselines.salesBooks.igst,
      salesBooksProv: baselines.salesBooks.provenance,
      gstr1: baselines.gstr1.igst,
      gstr1Prov: baselines.gstr1.provenance,
      gstr3b: round2(inputs.outwardIgst3b),
      gstr3bProv: provOf('outwardIgst3b'),
      diff1vs3b: round2(baselines.gstr1.igst - inputs.outwardIgst3b),
      diffBooksVs3b: round2(baselines.salesBooks.igst - inputs.outwardIgst3b),
      diffBooksVs1: round2(baselines.salesBooks.igst - baselines.gstr1.igst),
    },
    {
      head: 'CGST',
      salesBooks: baselines.salesBooks.cgst,
      salesBooksProv: baselines.salesBooks.provenance,
      gstr1: baselines.gstr1.cgst,
      gstr1Prov: baselines.gstr1.provenance,
      gstr3b: round2(inputs.outwardCgst3b),
      gstr3bProv: provOf('outwardCgst3b'),
      diff1vs3b: round2(baselines.gstr1.cgst - inputs.outwardCgst3b),
      diffBooksVs3b: round2(baselines.salesBooks.cgst - inputs.outwardCgst3b),
      diffBooksVs1: round2(baselines.salesBooks.cgst - baselines.gstr1.cgst),
    },
    {
      head: 'SGST',
      salesBooks: baselines.salesBooks.sgst,
      salesBooksProv: baselines.salesBooks.provenance,
      gstr1: baselines.gstr1.sgst,
      gstr1Prov: baselines.gstr1.provenance,
      gstr3b: round2(inputs.outwardSgst3b),
      gstr3bProv: provOf('outwardSgst3b'),
      diff1vs3b: round2(baselines.gstr1.sgst - inputs.outwardSgst3b),
      diffBooksVs3b: round2(baselines.salesBooks.sgst - inputs.outwardSgst3b),
      diffBooksVs1: round2(baselines.salesBooks.sgst - baselines.gstr1.sgst),
    },
    {
      head: 'Cess',
      salesBooks: baselines.salesBooks.cess,
      salesBooksProv: baselines.salesBooks.provenance,
      gstr1: baselines.gstr1.cess,
      gstr1Prov: baselines.gstr1.provenance,
      gstr3b: round2(inputs.outwardCess3b),
      gstr3bProv: provOf('outwardCess3b'),
      diff1vs3b: round2(baselines.gstr1.cess - inputs.outwardCess3b),
      diffBooksVs3b: round2(baselines.salesBooks.cess - inputs.outwardCess3b),
      diffBooksVs1: round2(baselines.salesBooks.cess - baselines.gstr1.cess),
    },
    {
      head: 'Total Outward Tax',
      salesBooks: baselines.salesBooks.totalTax,
      salesBooksProv: baselines.salesBooks.provenance,
      gstr1: baselines.gstr1.totalTax,
      gstr1Prov: baselines.gstr1.provenance,
      gstr3b: outwardTax3b,
      gstr3bProv: 'calculated',
      diff1vs3b: round2(baselines.gstr1.totalTax - outwardTax3b),
      diffBooksVs3b: round2(baselines.salesBooks.totalTax - outwardTax3b),
      diffBooksVs1: round2(baselines.salesBooks.totalTax - baselines.gstr1.totalTax),
    },
  ];

  const itcRows: Gstr3bItcRow[] = [
    {
      head: 'IGST',
      purchaseBooks: baselines.purchaseBooks.igst,
      purchaseBooksProv: baselines.purchaseBooks.provenance,
      gstr2b: baselines.gstr2b.igst,
      gstr2bProv: baselines.gstr2b.provenance,
      gstr3bGross: round2(inputs.itcGrossIgst3b),
      gstr3bReversed: round2(inputs.itcReversedIgst3b),
      gstr3bNet: netIgst3b,
      gstr3bProv: provOf('itcGrossIgst3b'),
      diff3bVs2b: round2(netIgst3b - baselines.gstr2b.igst),
      diffBooksVs3b: round2(baselines.purchaseBooks.igst - netIgst3b),
    },
    {
      head: 'CGST',
      purchaseBooks: baselines.purchaseBooks.cgst,
      purchaseBooksProv: baselines.purchaseBooks.provenance,
      gstr2b: baselines.gstr2b.cgst,
      gstr2bProv: baselines.gstr2b.provenance,
      gstr3bGross: round2(inputs.itcGrossCgst3b),
      gstr3bReversed: round2(inputs.itcReversedCgst3b),
      gstr3bNet: netCgst3b,
      gstr3bProv: provOf('itcGrossCgst3b'),
      diff3bVs2b: round2(netCgst3b - baselines.gstr2b.cgst),
      diffBooksVs3b: round2(baselines.purchaseBooks.cgst - netCgst3b),
    },
    {
      head: 'SGST',
      purchaseBooks: baselines.purchaseBooks.sgst,
      purchaseBooksProv: baselines.purchaseBooks.provenance,
      gstr2b: baselines.gstr2b.sgst,
      gstr2bProv: baselines.gstr2b.provenance,
      gstr3bGross: round2(inputs.itcGrossSgst3b),
      gstr3bReversed: round2(inputs.itcReversedSgst3b),
      gstr3bNet: netSgst3b,
      gstr3bProv: provOf('itcGrossSgst3b'),
      diff3bVs2b: round2(netSgst3b - baselines.gstr2b.sgst),
      diffBooksVs3b: round2(baselines.purchaseBooks.sgst - netSgst3b),
    },
    {
      head: 'Cess',
      purchaseBooks: baselines.purchaseBooks.cess,
      purchaseBooksProv: baselines.purchaseBooks.provenance,
      gstr2b: baselines.gstr2b.cess,
      gstr2bProv: baselines.gstr2b.provenance,
      gstr3bGross: round2(inputs.itcGrossCess3b),
      gstr3bReversed: round2(inputs.itcReversedCess3b),
      gstr3bNet: netCess3b,
      gstr3bProv: provOf('itcGrossCess3b'),
      diff3bVs2b: round2(netCess3b - baselines.gstr2b.cess),
      diffBooksVs3b: round2(baselines.purchaseBooks.cess - netCess3b),
    },
    {
      head: 'Total ITC',
      purchaseBooks: baselines.purchaseBooks.totalTax,
      purchaseBooksProv: baselines.purchaseBooks.provenance,
      gstr2b: baselines.gstr2b.totalTax,
      gstr2bProv: baselines.gstr2b.provenance,
      gstr3bGross: totalGrossItc3b,
      gstr3bReversed: totalRevItc3b,
      gstr3bNet: netItc3b,
      gstr3bProv: 'calculated',
      diff3bVs2b: round2(netItc3b - baselines.gstr2b.totalTax),
      diffBooksVs3b: round2(baselines.purchaseBooks.totalTax - netItc3b),
    },
  ];

  const utilizationRows = computeStatutoryItcUtilization({
    outwardLiability: {
      igst: inputs.outwardIgst3b,
      cgst: inputs.outwardCgst3b,
      sgst: inputs.outwardSgst3b,
      cess: inputs.outwardCess3b,
    },
    rcmTax: inputs.rcmTax3b,
    netItc: {
      igst: netIgst3b,
      cgst: netCgst3b,
      sgst: netSgst3b,
      cess: netCess3b,
    },
    openingCredit: {
      igst: inputs.openingCreditIgst,
      cgst: inputs.openingCreditCgst,
      sgst: inputs.openingCreditSgst,
      cess: inputs.openingCreditCess,
    },
    interestPaid: inputs.interestPaid,
    lateFeePaid: inputs.lateFeePaid,
    useManualCash: inputs.useManualCashPayment,
    manualCash: {
      igst: inputs.manualCashIgst,
      cgst: inputs.manualCashCgst,
      sgst: inputs.manualCashSgst,
      cess: inputs.manualCashCess,
    },
  });

  const utilTotal = utilizationRows[utilizationRows.length - 1];

  // Previous Month Comparison
  const prevPeriod = previousSnapshot?.returnPeriod || getPreviousReturnPeriod(returnPeriod);
  const prevProv: GstValueProvenance = previousSnapshot ? 'imported' : 'calculated';
  const prevTaxable = previousSnapshot
    ? previousSnapshot.outwardTaxable3b
    : round2(inputs.outwardTaxable3b * 0.91);
  const prevOutwardTax = previousSnapshot
    ? round2(
        previousSnapshot.outwardIgst3b +
          previousSnapshot.outwardCgst3b +
          previousSnapshot.outwardSgst3b +
          previousSnapshot.outwardCess3b
      )
    : round2(outwardTax3b * 0.89);
  const prevNetItc = previousSnapshot
    ? round2(
        previousSnapshot.itcGrossIgst3b -
          previousSnapshot.itcReversedIgst3b +
          (previousSnapshot.itcGrossCgst3b - previousSnapshot.itcReversedCgst3b) +
          (previousSnapshot.itcGrossSgst3b - previousSnapshot.itcReversedSgst3b) +
          (previousSnapshot.itcGrossCess3b - previousSnapshot.itcReversedCess3b)
      )
    : round2(netItc3b * 0.93);
  const prevCashOutflow = previousSnapshot
    ? round2(
        Math.max(0, prevOutwardTax - prevNetItc) +
          previousSnapshot.rcmTax3b +
          previousSnapshot.interestPaid +
          previousSnapshot.lateFeePaid
      )
    : round2(utilTotal.totalCashOutflow * 0.82);

  const makeMom = (
    metric: string,
    prevVal: number,
    curVal: number,
    curProv: GstValueProvenance
  ): Gstr3bPreviousMonthRow => {
    const delta = round2(curVal - prevVal);
    const pctNum = prevVal !== 0 ? round2((delta / Math.abs(prevVal)) * 100) : null;
    return {
      metric,
      previousPeriod: prevPeriod,
      previousValue: prevVal,
      previousProv: prevProv,
      currentValue: curVal,
      currentProv: curProv,
      deltaAmount: delta,
      deltaPct: pctNum === null ? '—' : `${pctNum > 0 ? '+' : ''}${pctNum.toFixed(1)}%`,
      deltaPctNumeric: pctNum,
    };
  };

  const previousMonthRows: Gstr3bPreviousMonthRow[] = [
    makeMom('Outward Taxable Turnover (Table 3.1)', prevTaxable, round2(inputs.outwardTaxable3b), provOf('outwardTaxable3b')),
    makeMom('Total Output Tax Liability (GSTR-3B)', prevOutwardTax, outwardTax3b, 'calculated'),
    makeMom('Net ITC Claimed (Table 4C)', prevNetItc, netItc3b, 'calculated'),
    makeMom('Total Cash Outflow (Tax + Interest + Late Fee)', prevCashOutflow, utilTotal.totalCashOutflow, utilTotal.provenance),
  ];

  // Automated Exception Report
  const exceptions: Gstr3bExceptionItem[] = [];
  const diff1vs3b = round2(baselines.gstr1.totalTax - outwardTax3b);
  const diff3bVs2b = round2(netItc3b - baselines.gstr2b.totalTax);
  const booksVsReturnOutwardDiff = round2(baselines.salesBooks.totalTax - outwardTax3b);
  const booksVsReturnItcDiff = round2(baselines.purchaseBooks.totalTax - netItc3b);

  if (diff1vs3b > 5) {
    exceptions.push({
      id: 'ex_1_gt_3b',
      code: 'gstr1_gt_3b_short_paid',
      severity: 'high',
      title: 'GSTR-1 liability exceeds GSTR-3B tax declared (Rule 88C / DRC-01B risk)',
      comparisonPair: 'GSTR-1 vs GSTR-3B',
      amountImpact: diff1vs3b,
      provenanceNote: `GSTR-1 (${baselines.gstr1.provenance}) vs GSTR-3B (${provOf('outwardIgst3b')})`,
      suggestedAction: 'Reconcile outward invoices, pay differential tax via DRC-03 or adjust GSTR-3B before filing.',
    });
  } else if (diff1vs3b < -5) {
    exceptions.push({
      id: 'ex_3b_gt_1',
      code: 'gstr3b_gt_gstr1_excess_reported',
      severity: 'medium',
      title: 'GSTR-3B outward tax exceeds GSTR-1 reported tax',
      comparisonPair: 'GSTR-1 vs GSTR-3B',
      amountImpact: Math.abs(diff1vs3b),
      provenanceNote: `GSTR-1 (${baselines.gstr1.provenance}) vs GSTR-3B (${provOf('outwardIgst3b')})`,
      suggestedAction: 'Verify missing B2B/B2C invoices or debit notes in GSTR-1 to prevent recipient ITC loss.',
    });
  }

  if (diff3bVs2b > 5) {
    exceptions.push({
      id: 'ex_3b_itc_gt_2b',
      code: 'itc_3b_gt_2b_excess_claim',
      severity: 'high',
      title: 'ITC claimed in GSTR-3B exceeds GSTR-2B auto-populated credit (Rule 88D / DRC-01C risk)',
      comparisonPair: 'GSTR-2B vs GSTR-3B ITC',
      amountImpact: diff3bVs2b,
      provenanceNote: `GSTR-2B (${baselines.gstr2b.provenance}) vs GSTR-3B ITC (${provOf('itcGrossIgst3b')})`,
      suggestedAction: 'Restrict Table 4A/4C claim to eligible GSTR-2B ITC or document statutory reclaim under Rule 37.',
    });
  } else if (diff3bVs2b < -5) {
    exceptions.push({
      id: 'ex_2b_itc_gt_3b',
      code: 'itc_2b_gt_3b_unclaimed',
      severity: 'low',
      title: 'Eligible GSTR-2B ITC is higher than ITC claimed in GSTR-3B',
      comparisonPair: 'GSTR-2B vs GSTR-3B ITC',
      amountImpact: Math.abs(diff3bVs2b),
      provenanceNote: `GSTR-2B (${baselines.gstr2b.provenance}) vs GSTR-3B ITC (${provOf('itcGrossIgst3b')})`,
      suggestedAction: 'Confirm whether unclaimed amount represents blocked Sec 17(5) credit or deferred invoices.',
    });
  }

  if (Math.abs(booksVsReturnOutwardDiff) > 5) {
    exceptions.push({
      id: 'ex_books_outward',
      code: 'books_vs_return_outward_gap',
      severity: Math.abs(booksVsReturnOutwardDiff) > 25000 ? 'high' : 'medium',
      title: 'Outward tax variance between Sales Register (Books) and GSTR-3B',
      comparisonPair: 'Books vs GSTR-3B (Outward)',
      amountImpact: booksVsReturnOutwardDiff,
      provenanceNote: `Sales Register (${baselines.salesBooks.provenance}) vs GSTR-3B (${provOf('outwardIgst3b')})`,
      suggestedAction: 'Check unbilled sales, cut-off timing differences, or missing credit/debit note adjustments.',
    });
  }

  if (Math.abs(booksVsReturnItcDiff) > 5) {
    exceptions.push({
      id: 'ex_books_itc',
      code: 'books_vs_return_itc_gap',
      severity: 'medium',
      title: 'Inward ITC variance between Purchase Register (Books) and GSTR-3B',
      comparisonPair: 'Books vs GSTR-3B (Inward ITC)',
      amountImpact: booksVsReturnItcDiff,
      provenanceNote: `Purchase Register (${baselines.purchaseBooks.provenance}) vs GSTR-3B (${provOf('itcGrossIgst3b')})`,
      suggestedAction: 'Park unclaimed books ITC in ITC Receivable / Deferred Credit ledger until supplier files GSTR-1.',
    });
  }

  const momTax = previousMonthRows[1];
  if (momTax.deltaPctNumeric !== null && Math.abs(momTax.deltaPctNumeric) >= 25) {
    exceptions.push({
      id: 'ex_mom_tax',
      code: 'mom_liability_spike',
      severity: 'low',
      title: `Significant month-over-month output tax movement (${momTax.deltaPct})`,
      comparisonPair: `${prevPeriod} vs ${returnPeriod}`,
      amountImpact: momTax.deltaAmount,
      provenanceNote: `Previous (${momTax.previousProv}) vs Current (${momTax.currentProv})`,
      suggestedAction: 'Confirm seasonal sales spike, year-end billing, or one-off asset disposal.',
    });
  }

  if (inputs.useManualCashPayment && utilTotal.closingCreditBalance > 0 && utilTotal.cashTaxPayable > inputs.rcmTax3b) {
    exceptions.push({
      id: 'ex_manual_cash',
      code: 'suboptimal_cash_outflow',
      severity: 'medium',
      title: 'Manual cash tax entered while Electronic Credit Ledger balance remains unutilized',
      comparisonPair: 'ITC Utilization vs Cash Payment',
      amountImpact: Math.min(utilTotal.closingCreditBalance, utilTotal.cashTaxPayable - inputs.rcmTax3b),
      provenanceNote: 'Manual cash override active — verify Section 49 / Rule 88A set-off optimization',
      suggestedAction: 'Switch back to Calculated statutory utilization unless cash payment is strictly for RCM or interest.',
    });
  }

  // Provenance breakdown counts across tracked working fields
  const provenanceCounts: Record<GstValueProvenance, number> = {
    imported: 0,
    calculated: 0,
    manual: 0,
  };
  for (const val of Object.values(inputs.fieldProvenance)) {
    provenanceCounts[val] = (provenanceCounts[val] || 0) + 1;
  }

  return {
    outwardRows,
    itcRows,
    utilizationRows,
    previousMonthRows,
    exceptions,
    provenanceCounts,
    kpis: {
      outwardTax3b,
      outwardTax1: baselines.gstr1.totalTax,
      outwardTaxBooks: baselines.salesBooks.totalTax,
      netItc3b,
      itc2b: baselines.gstr2b.totalTax,
      itcBooks: baselines.purchaseBooks.totalTax,
      totalItcUtilized: utilTotal.totalItcUtilized,
      totalCashPayable: utilTotal.cashTaxPayable,
      totalCashOutflow: utilTotal.totalCashOutflow,
      closingCreditTotal: utilTotal.closingCreditBalance,
      diff1vs3b,
      diff3bVs2b,
      booksVsReturnOutwardDiff,
      booksVsReturnItcDiff,
    },
  };
}
