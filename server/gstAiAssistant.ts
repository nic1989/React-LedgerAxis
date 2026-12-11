import { GoogleGenAI, Type } from '@google/genai';
import type {
  GstAiAssistantResponse,
  GstAiChatTurn,
  GstAiContextSnapshot,
} from '../src/types';

export const GST_AI_ASSISTANT_MODEL = 'gemini-4-hydrogen';

const GST_AI_SYSTEM_INSTRUCTION = `You are an analytical GST Reconciliation & Evidence Assistant built for Chartered Accountants in India.

STRICT OPERATING RULES:
1. EVIDENCE & CALCULATIONS ONLY: Ground every figure, invoice number, GSTIN, supplier name, date, and comparison strictly in the provided GST_WORKSPACE_DATA JSON. Never invent or hallucinate invoice numbers, GSTINs, amounts, or periods that are not in the data.
2. NO UNSUPPORTED LEGAL CONCLUSIONS: You must NOT make binding legal determinations about whether Input Tax Credit (ITC) is legally claimable, disallowed, or recoverable. Always distinguish data reconciliation / arithmetic differences from statutory eligibility under Sections 16 & 17 of the CGST Act, 2017, Rule 36(4), or Rule 37, and defer final legal judgment to the Chartered Accountant.
3. SHOW YOUR ARITHMETIC: Whenever comparing amounts (Books vs GSTR-2B, tax head differences, effective GST rate = Tax / Taxable Value * 100, or Current Month vs Previous Month deltas), provide explicit formula, inputs, and exact INR results in the "calculations" array.
4. HANDLE ALL CA QUERIES CLEANLY:
   - "Why is this invoice unmatched?": Inspect the focused invoice (or unmatched invoices), cite exact fieldComparisons, exceptionCategories, matchHeadline, date differences, GSTIN or tax variances.
   - "Show suppliers with the highest ITC mismatch": Rank suppliers from supplierSummaries by totalItcAtRisk descending and populate "table" with Supplier, GSTIN, Open Invoices, Missing in 2B, and ITC at Risk (INR).
   - "Which invoices are missing from GSTR-2B?": Filter invoices where exceptionCategories includes "missing_in_2b" or relationType is "ONLY_PR", cite each invoice in "table", and total the Books ITC at risk in "calculations".
   - "Compare this month with the previous month": Compare the two latest periods in monthlySnapshots or savedReconHistory; compute exact deltas and percentage changes for Outward Tax, Net ITC, GSTR-2B ITC, and variance. If fewer than 2 monthly snapshots exist, clearly state that only one period is loaded and show the available period's figures without fabricating a prior month.
   - "Summarize all exceptions for [Party/Client]": Match supplierName / supplierGstin / client name case-insensitively (partial match allowed). If the named party is not found in the loaded dataset, explicitly state that no records were found for that name and list the actual suppliers/clients currently loaded so the CA can pick one.
   - "Generate a supplier follow-up email": Populate the "draftEmail" object with a professional CA-firm-toned email (subject, recipientHint, body) referencing exact invoice numbers, dates, taxable values, Books tax vs 2B tax, and specific discrepancy actions without asserting legal liability.
   - "Explain the difference between these two tax amounts": Use taxComparisonPair (or the focused invoice's Books Tax vs GSTR-2B Tax), break down the exact rupee difference, percentage difference, tax-head split (IGST vs CGST+SGST+Cess), and likely rate-slab difference (e.g., 5% vs 12% vs 18% vs 28%) if taxableBase is provided.
5. CONCISE, STRUCTURED OUTPUT: Keep "headline" under 120 characters, "answerSummary" clear and direct (2-4 sentences), populate "table" ONLY when tabular data helps (otherwise omit/empty), populate "draftEmail" ONLY when drafting an email is requested (otherwise leave subject and body empty), and always include a crisp "limitationsAndCaveat" note.`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    headline: {
      type: Type.STRING,
      description: 'Concise 1-line summary of the factual finding.',
    },
    answerSummary: {
      type: Type.STRING,
      description: 'Clear 2-4 sentence explanation citing exact evidence and calculations without making unsupported legal conclusions.',
    },
    evidencePoints: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          value: { type: Type.STRING },
          source: { type: Type.STRING },
        },
        required: ['label', 'value', 'source'],
      },
      description: 'Key factual records cited directly from the GST workspace data.',
    },
    calculations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          formula: { type: Type.STRING },
          inputs: { type: Type.STRING },
          result: { type: Type.STRING },
          note: { type: Type.STRING },
        },
        required: ['formula', 'inputs', 'result', 'note'],
      },
      description: 'Explicit arithmetic steps showing exact inputs and computed values.',
    },
    tableTitle: {
      type: Type.STRING,
      description: 'Optional title for a supporting evidence table; empty string if no table is needed.',
    },
    tableColumns: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Column headers if tableTitle is non-empty.',
    },
    tableRows: {
      type: Type.ARRAY,
      items: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      description: 'Rows of string cell values matching tableColumns length.',
    },
    draftEmailSubject: {
      type: Type.STRING,
      description: 'Email subject line ONLY when user asks to generate/draft a supplier follow-up email; otherwise empty string.',
    },
    draftEmailRecipientHint: {
      type: Type.STRING,
      description: 'Target supplier name / email hint when drafting an email; otherwise empty string.',
    },
    draftEmailBody: {
      type: Type.STRING,
      description: 'Complete ready-to-send supplier follow-up email body ONLY when requested; otherwise empty string.',
    },
    limitationsAndCaveat: {
      type: Type.STRING,
      description: 'Brief note stating data scope inspected, any missing records, and confirming this is an evidence/calculation summary rather than a legal opinion on ITC eligibility.',
    },
    suggestedFollowUps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 to 3 concise follow-up questions relevant to this GST workspace.',
    },
  },
  required: [
    'headline',
    'answerSummary',
    'evidencePoints',
    'calculations',
    'limitationsAndCaveat',
    'suggestedFollowUps',
  ],
};

function sanitizeContextSnapshot(raw: Partial<GstAiContextSnapshot> | undefined): GstAiContextSnapshot {
  const invoices = Array.isArray(raw?.invoices) ? raw!.invoices.slice(0, 120) : [];
  const supplierSummaries = Array.isArray(raw?.supplierSummaries)
    ? raw!.supplierSummaries.slice(0, 60)
    : [];
  const monthlySnapshots = Array.isArray(raw?.monthlySnapshots)
    ? raw!.monthlySnapshots.slice(0, 12)
    : [];
  const savedReconHistory = Array.isArray(raw?.savedReconHistory)
    ? raw!.savedReconHistory.slice(0, 20)
    : [];

  return {
    client: {
      id: String(raw?.client?.id || '').slice(0, 80),
      name: String(raw?.client?.name || 'Selected Client').slice(0, 160),
      legalName: String(raw?.client?.legalName || raw?.client?.name || 'Selected Client').slice(0, 160),
      gstin: String(raw?.client?.gstin || '').slice(0, 20),
      state: String(raw?.client?.state || '').slice(0, 80),
      financialYear: String(raw?.client?.financialYear || '2026-27').slice(0, 16),
      returnPeriod: String(raw?.client?.returnPeriod || '2026-04').slice(0, 20),
    },
    firm: {
      firmName: String(raw?.firm?.firmName || 'CA Firm').slice(0, 160),
      signatoryName: String(raw?.firm?.signatoryName || 'Chartered Accountant').slice(0, 120),
      firmEmail: String(raw?.firm?.firmEmail || '').slice(0, 120),
      firmPhone: String(raw?.firm?.firmPhone || '').slice(0, 40),
    },
    recon2bSummary: {
      hasLiveRun: Boolean(raw?.recon2bSummary?.hasLiveRun),
      returnPeriod: String(raw?.recon2bSummary?.returnPeriod || '').slice(0, 20),
      totalInvoices: Number(raw?.recon2bSummary?.totalInvoices || 0),
      matchedCount: Number(raw?.recon2bSummary?.matchedCount || 0),
      partialCount: Number(raw?.recon2bSummary?.partialCount || 0),
      unmatchedCount: Number(raw?.recon2bSummary?.unmatchedCount || 0),
      booksTaxableTotal: Number(raw?.recon2bSummary?.booksTaxableTotal || 0),
      portalTaxableTotal: Number(raw?.recon2bSummary?.portalTaxableTotal || 0),
      booksItcTotal: Number(raw?.recon2bSummary?.booksItcTotal || 0),
      portalItcTotal: Number(raw?.recon2bSummary?.portalItcTotal || 0),
      itcVariance: Number(raw?.recon2bSummary?.itcVariance || 0),
      exceptionCounts: raw?.recon2bSummary?.exceptionCounts || {},
    },
    invoices,
    supplierSummaries,
    gstr1Summary: {
      hasLiveRun: Boolean(raw?.gstr1Summary?.hasLiveRun),
      returnPeriod: String(raw?.gstr1Summary?.returnPeriod || '').slice(0, 20),
      totalRecords: Number(raw?.gstr1Summary?.totalRecords || 0),
      matchedCount: Number(raw?.gstr1Summary?.matchedCount || 0),
      unmatchedCount: Number(raw?.gstr1Summary?.unmatchedCount || 0),
      salesTotalTax: Number(raw?.gstr1Summary?.salesTotalTax || 0),
      gstr1TotalTax: Number(raw?.gstr1Summary?.gstr1TotalTax || 0),
      taxVariance: Number(raw?.gstr1Summary?.taxVariance || 0),
    },
    monthlySnapshots,
    savedReconHistory,
    itcHighlights: {
      pendingAdjustmentsCount: Number(raw?.itcHighlights?.pendingAdjustmentsCount || 0),
      pendingAdjustmentsAmount: Number(raw?.itcHighlights?.pendingAdjustmentsAmount || 0),
      blockedReviewsCount: Number(raw?.itcHighlights?.blockedReviewsCount || 0),
      blockedReviewsAmount: Number(raw?.itcHighlights?.blockedReviewsAmount || 0),
      openClarificationsCount: Number(raw?.itcHighlights?.openClarificationsCount || 0),
      openClarificationsAmount: Number(raw?.itcHighlights?.openClarificationsAmount || 0),
    },
    focusedInvoiceId: raw?.focusedInvoiceId ? String(raw.focusedInvoiceId).slice(0, 100) : undefined,
    focusedSupplierName: raw?.focusedSupplierName
      ? String(raw.focusedSupplierName).slice(0, 160)
      : undefined,
    taxComparisonPair: raw?.taxComparisonPair
      ? {
          labelA: String(raw.taxComparisonPair.labelA || 'Amount A').slice(0, 80),
          amountA: Number(raw.taxComparisonPair.amountA || 0),
          labelB: String(raw.taxComparisonPair.labelB || 'Amount B').slice(0, 80),
          amountB: Number(raw.taxComparisonPair.amountB || 0),
          taxableBase:
            raw.taxComparisonPair.taxableBase !== undefined
              ? Number(raw.taxComparisonPair.taxableBase || 0)
              : undefined,
        }
      : null,
  };
}

export async function runGstAiAssistant(params: {
  ai: GoogleGenAI;
  question: string;
  conversationHistory?: GstAiChatTurn[];
  contextSnapshot?: Partial<GstAiContextSnapshot>;
}): Promise<GstAiAssistantResponse> {
  const question = String(params.question || '').trim().slice(0, 1500);
  if (!question) {
    throw new Error('Please enter a GST question to analyze.');
  }

  const history = Array.isArray(params.conversationHistory)
    ? params.conversationHistory
        .slice(-8)
        .filter((t) => (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string')
        .map((t) => ({
          role: t.role,
          text: t.text.trim().slice(0, 1200),
        }))
    : [];

  const sanitizedContext = sanitizeContextSnapshot(params.contextSnapshot);
  const focusedInvoice = sanitizedContext.focusedInvoiceId
    ? sanitizedContext.invoices.find((i) => i.id === sanitizedContext.focusedInvoiceId) || null
    : null;

  const promptBlocks = [
    '=== GST_WORKSPACE_DATA (JSON) ===',
    JSON.stringify(sanitizedContext),
    focusedInvoice ? `\n=== FOCUSED_INVOICE ===\n${JSON.stringify(focusedInvoice)}` : '',
    history.length > 0
      ? `\n=== PRIOR_CONVERSATION ===\n${history
          .map((h) => `${h.role.toUpperCase()}: ${h.text}`)
          .join('\n')}`
      : '',
    `\n=== CA_QUESTION ===\n${question}`,
  ].filter(Boolean);

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await params.ai.models.generateContent({
        model: GST_AI_ASSISTANT_MODEL,
        contents: promptBlocks.join('\n'),
        config: {
          systemInstruction: GST_AI_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('The AI assistant returned an empty response. Please try again.');
      }

      const parsed = JSON.parse(rawText) as {
        headline?: string;
        answerSummary?: string;
        evidencePoints?: Array<{ label: string; value: string; source: string }>;
        calculations?: Array<{ formula: string; inputs: string; result: string; note: string }>;
        tableTitle?: string;
        tableColumns?: string[];
        tableRows?: string[][];
        draftEmailSubject?: string;
        draftEmailRecipientHint?: string;
        draftEmailBody?: string;
        limitationsAndCaveat?: string;
        suggestedFollowUps?: string[];
      };

      const hasTable =
        Boolean(parsed.tableTitle && parsed.tableTitle.trim()) &&
        Array.isArray(parsed.tableColumns) &&
        parsed.tableColumns.length > 0 &&
        Array.isArray(parsed.tableRows) &&
        parsed.tableRows.length > 0;

      const hasEmail =
        Boolean(parsed.draftEmailSubject && parsed.draftEmailSubject.trim()) &&
        Boolean(parsed.draftEmailBody && parsed.draftEmailBody.trim());

      return {
        headline: String(parsed.headline || 'GST Evidence Analysis'),
        answerSummary: String(parsed.answerSummary || ''),
        evidencePoints: Array.isArray(parsed.evidencePoints) ? parsed.evidencePoints.slice(0, 12) : [],
        calculations: Array.isArray(parsed.calculations) ? parsed.calculations.slice(0, 10) : [],
        table: hasTable
          ? {
              title: String(parsed.tableTitle),
              columns: parsed.tableColumns!.map((c) => String(c)),
              rows: parsed.tableRows!.slice(0, 50).map((r) => r.map((cell) => String(cell ?? ''))),
            }
          : null,
        draftEmail: hasEmail
          ? {
              subject: String(parsed.draftEmailSubject),
              recipientHint: String(parsed.draftEmailRecipientHint || ''),
              body: String(parsed.draftEmailBody),
            }
          : null,
        limitationsAndCaveat: String(
          parsed.limitationsAndCaveat ||
            'Summary reflects imported workspace records and arithmetic only; data matching does not establish statutory ITC eligibility under the CGST Act.'
        ),
        suggestedFollowUps: Array.isArray(parsed.suggestedFollowUps)
          ? parsed.suggestedFollowUps.slice(0, 4).map((q) => String(q))
          : [],
        modelUsed: GST_AI_ASSISTANT_MODEL,
        generatedAt: new Date().toISOString(),
      };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      // Do not retry auth/quota/bad-request errors
      if (
        msg.includes('API_KEY') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('400') ||
        msg.includes('403') ||
        msg.includes('429')
      ) {
        break;
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 600));
      }
    }
  }

  const msg = lastError instanceof Error ? lastError.message : 'AI GST assistant request failed.';
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('GEMINI_API_KEY')) {
    throw new Error(
      'Gemini API key is missing or invalid. Please check GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    throw new Error(
      'Gemini API rate limit reached. Please wait a moment and try again, or check your quota in Settings > Secrets.'
    );
  }
  throw new Error(msg);
}
