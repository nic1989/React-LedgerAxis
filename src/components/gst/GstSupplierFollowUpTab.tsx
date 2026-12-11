import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  History,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  Client,
  FirmSettings,
  GstReconciliationResult,
  GstReportBrandingProfile,
  GstSupplierFollowUpCase,
  SupplierFollowUpCaseStatus,
  SupplierFollowUpChannel,
  SupplierFollowUpHistoryEntry,
  SupplierFollowUpInvoice,
  SupplierInvoiceResolutionAction,
  SupplierRevisedDocument,
} from '../../types';
import {
  downloadStoredFile,
  exportSupplierMismatchPack,
  uploadFileToServer,
} from '../../lib/api';
import {
  buildDefaultBrandingState,
  buildSupplierMismatchPackPayload,
  extractSupplierGroupsFromRecon,
  fmtInr,
  type SupplierExtractedGroup,
} from '../../lib/gstReportBuilder';
import { generateSafeId } from '../../lib/formatters';

interface GstSupplierFollowUpTabProps {
  clients: Client[];
  firmSettings: FirmSettings | null;
  reportProfile: GstReportBrandingProfile | null;
  selectedClientId: string;
  onSelectClientId: (clientId: string) => void;
  selectedFy: string;
  recon2b: GstReconciliationResult | null;
  runningQuickRecon: boolean;
  onRunQuickReconciliation: (forceSample: boolean) => Promise<void>;
  supplierCases: GstSupplierFollowUpCase[];
  onCreateCase: (
    client: Client,
    input: Omit<
      GstSupplierFollowUpCase,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<string>;
  onUpdateCase: (
    caseId: string,
    updates: Partial<
      Pick<
        GstSupplierFollowUpCase,
        | 'supplierName'
        | 'supplierEmail'
        | 'supplierPhone'
        | 'supplierContactPerson'
        | 'whatsappOptIn'
        | 'status'
        | 'priority'
        | 'expectedResolutionPeriod'
        | 'totalTaxableAmount'
        | 'totalItcAtRisk'
        | 'recoveredItcAmount'
        | 'invoiceCount'
        | 'reconciledInvoiceCount'
        | 'lastContactedAt'
        | 'lastChannel'
        | 'supplierResponseSummary'
        | 'invoices'
        | 'revisedDocuments'
        | 'history'
      >
    >
  ) => Promise<void>;
  onDeleteCase: (caseId: string) => Promise<void>;
  onMarkReconInvoiceResolved?: (invoiceId: string, note: string) => void;
  currentActorName: string;
}

const CASE_STATUS_META: Record<
  SupplierFollowUpCaseStatus,
  { label: string; textClass: string }
> = {
  pending: { label: 'Pending Follow-Up', textClass: 'text-amber-700' },
  contacted: { label: 'Supplier Contacted', textClass: 'text-sky-700' },
  awaiting_response: { label: 'Awaiting Reply', textClass: 'text-amber-700' },
  committed_amendment: { label: 'Committed Next GSTR-1', textClass: 'text-indigo-700' },
  revised_doc_received: { label: 'Revised Doc Received', textClass: 'text-teal-700' },
  reconciled: { label: 'Reconciled & Closed', textClass: 'text-emerald-700' },
  disputed: { label: 'Disputed', textClass: 'text-rose-700' },
};

const RESOLUTION_LABELS: Record<SupplierInvoiceResolutionAction, string> = {
  pending: 'Pending Action',
  amended_in_gstr1: 'Verified in Amended GSTR-1 / 2B',
  revised_invoice_books_adjusted: 'Revised Invoice Received & Books Adjusted',
  credit_note_received: 'Credit Note Received & Adjusted',
  itc_reversed_written_off: 'ITC Reversed / Written Off',
};

const DOC_CATEGORY_LABELS: Record<SupplierRevisedDocument['category'], string> = {
  revised_invoice: 'Revised Tax Invoice',
  amended_cdn: 'Amended Credit / Debit Note',
  gstr1_filing_proof: 'GSTR-1 Filing Proof / ARN',
  supplier_statement: 'Supplier Ledger / Confirmation',
  other: 'Other Supporting Evidence',
};

type CaseDetailSubTab = 'invoices' | 'email' | 'whatsapp' | 'responses' | 'documents' | 'history';

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

function formatInvoiceLinesText(invoices: SupplierFollowUpInvoice[]): string {
  const open = invoices.filter((i) => !i.reconciled);
  const target = open.length > 0 ? open : invoices;
  return target
    .map(
      (inv, idx) =>
        `${idx + 1}. Inv ${inv.invoiceNumber} (${inv.invoiceDate}) | Taxable: ${fmtInr(inv.booksTaxable)} | Books Tax: ${fmtInr(inv.booksTax)} | 2B Tax: ${fmtInr(inv.portalTax)} | Gap: ${fmtInr(inv.itcAtRisk)} [${inv.issueType}]`
    )
    .join('\n');
}

function buildEmailDraft(
  c: GstSupplierFollowUpCase,
  firmName: string,
  lang: 'en' | 'hi' | 'gu'
): { subject: string; body: string } {
  const openInvs = c.invoices.filter((i) => !i.reconciled);
  const pendingRisk = round2(openInvs.reduce((a, i) => a + (i.itcAtRisk || 0), 0));
  const lines = formatInvoiceLinesText(c.invoices);

  if (lang === 'hi') {
    return {
      subject: `GSTR-2B मिलान विसंगति (Mismatch) — ${c.clientName} (${c.returnPeriod}) | ITC प्रभाव ${fmtInr(pendingRisk)}`,
      body: `नमस्ते ${c.supplierContactPerson || c.supplierName},\n\nहम ${c.clientName} (GSTIN: ${c.clientGstin || 'N/A'}) के चार्टर्ड एकाउंटेंट्स (${firmName}) की ओर से लिख रहे हैं।\n\nअवधि ${c.returnPeriod} (FY ${c.financialYear}) के GSTR-2B और खरीद रजिस्टर मिलान में निम्नलिखित चालान (Invoices) नहीं दिख रहे हैं या कर राशि में अंतर है (कुल संभावित ITC प्रभाव: ${fmtInr(pendingRisk)}):\n\n${lines}\n\nकृपया आगामी GSTR-1 / IFF में इन चालानों को सही रूप से दर्ज/संशोधित करें और संशोधित चालान / फाइलिंग पुष्टि इस ईमेल के उत्तर में साझा करें।\n\nसादर,\n${firmName}`,
    };
  }
  if (lang === 'gu') {
    return {
      subject: `GSTR-2B મેચિંગ તફાવત — ${c.clientName} (${c.returnPeriod}) | ITC અસર ${fmtInr(pendingRisk)}`,
      body: `નમસ્તે ${c.supplierContactPerson || c.supplierName},\n\nઅમે ${c.clientName} (GSTIN: ${c.clientGstin || 'N/A'}) વતી (${firmName}) સંપર્ક કરી રહ્યા છીએ.\n\nસમયગાળા ${c.returnPeriod} (FY ${c.financialYear}) માટે GSTR-2B અને પરચેઝ રજિસ્ટરના રિકન્સિલિએશનમાં નીચે મુજબના બિલમાં તફાવત / ગેરહાજરી જોવા મળી છે (કુલ ITC અસર: ${fmtInr(pendingRisk)}):\n\n${lines}\n\nકૃપા કરીને આગામી GSTR-1 / IFF માં જરૂરી સુધારો કરો અને સુધારેલ બિલ અથવા ફાઇલિંગ પ્રૂફ શેર કરો.\n\nઆભાર,\n${firmName}`,
    };
  }

  return {
    subject: `Action Required: GSTR-2B Missing / Mismatched Invoices — ${c.clientName} (${c.returnPeriod}) | ITC Impact ${fmtInr(pendingRisk)}`,
    body: `Dear ${c.supplierContactPerson || c.supplierName} Accounts Team,\n\nWe are writing on behalf of our client, ${c.clientName} (GSTIN: ${c.clientGstin || 'N/A'}), regarding GSTR-2B vs Purchase Register reconciliation for ${c.returnPeriod} (FY ${c.financialYear}).\n\nThe following ${openInvs.length || c.invoices.length} invoice(s) recorded in our client's books are either absent in GSTR-2B or carry tax/GSTIN discrepancies, resulting in an Input Tax Credit exposure of ${fmtInr(pendingRisk)}:\n\n${lines}\n\nRequested Action:\n1. Please verify your GSTR-1 / IFF filing for the above invoice(s).\n2. Report missing invoices or submit necessary GSTR-1 amendments in the upcoming return period.\n3. Reply with the revised tax invoice / amended GSTR-1 acknowledgment PDF so we can reconcile and close this item.\n\nThank you for your prompt cooperation.\n\nWarm regards,\n${firmName}\nOn behalf of ${c.clientName}`,
  };
}

function buildWhatsAppDraft(
  c: GstSupplierFollowUpCase,
  firmName: string,
  lang: 'en' | 'hi' | 'gu'
): string {
  const openInvs = c.invoices.filter((i) => !i.reconciled);
  const pendingRisk = round2(openInvs.reduce((a, i) => a + (i.itcAtRisk || 0), 0));
  const shortLines = (openInvs.length > 0 ? openInvs : c.invoices)
    .slice(0, 8)
    .map(
      (inv, idx) =>
        `${idx + 1}. *${inv.invoiceNumber}* (${inv.invoiceDate}) — Gap: ${fmtInr(inv.itcAtRisk)} (${inv.issueType})`
    )
    .join('\n');
  const moreNote =
    (openInvs.length || c.invoices.length) > 8
      ? `\n...and ${(openInvs.length || c.invoices.length) - 8} more invoice(s) in attached statement.`
      : '';

  if (lang === 'hi') {
    return `*GSTR-2B मिलान अनुस्मारक (${c.returnPeriod})*\nनमस्ते ${c.supplierName},\n*${c.clientName}* (GSTIN: ${c.clientGstin || 'N/A'}) के GSTR-2B में निम्न चालान लंबित/असमान हैं (कुल ITC: *${fmtInr(pendingRisk)}*):\n\n${shortLines}${moreNote}\n\nकृपया आगामी GSTR-1 में अपडेट करें और संशोधित दस्तावेज़ साझा करें।\n— ${firmName}`;
  }
  if (lang === 'gu') {
    return `*GSTR-2B મેચિંગ રિમાઇન્ડર (${c.returnPeriod})*\nનમસ્તે ${c.supplierName},\n*${c.clientName}* (GSTIN: ${c.clientGstin || 'N/A'}) ના GSTR-2B માં નીચેના બિલ પેન્ડિંગ/તફાવતમાં છે (કુલ ITC: *${fmtInr(pendingRisk)}*):\n\n${shortLines}${moreNote}\n\nકૃપા કરીને આગામી GSTR-1 માં અપડેટ કરી પ્રૂફ મોકલશો.\n— ${firmName}`;
  }
  return `*GSTR-2B Mismatch Follow-Up (${c.returnPeriod})*\nHello ${c.supplierName},\nOn behalf of *${c.clientName}* (GSTIN: ${c.clientGstin || 'N/A'}), the following invoice(s) are missing or mismatched in GSTR-2B (Total ITC Impact: *${fmtInr(pendingRisk)}*):\n\n${shortLines}${moreNote}\n\nKindly file/amend in your upcoming GSTR-1 and reply with the revised invoice or filing proof.\n— ${firmName}`;
}

export const GstSupplierFollowUpTab: React.FC<GstSupplierFollowUpTabProps> = ({
  clients,
  firmSettings,
  reportProfile,
  selectedClientId,
  onSelectClientId,
  selectedFy,
  recon2b,
  runningQuickRecon,
  onRunQuickReconciliation,
  supplierCases,
  onCreateCase,
  onUpdateCase,
  onDeleteCase,
  onMarkReconInvoiceResolved,
  currentActorName,
}) => {
  const activeClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || clients[0] || null,
    [clients, selectedClientId]
  );

  const clientCases = useMemo(
    () =>
      supplierCases.filter((c) => !activeClient || c.clientId === activeClient.id),
    [supplierCases, activeClient]
  );

  const detectedGroups = useMemo(
    () => extractSupplierGroupsFromRecon(recon2b),
    [recon2b]
  );

  const [selectedCaseId, setSelectedCaseId] = useState<string>(clientCases[0]?.id || '');
  const [detailTab, setDetailTab] = useState<CaseDetailSubTab>('invoices');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [messageLang, setMessageLang] = useState<'en' | 'hi' | 'gu'>('en');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showManualForm, setShowManualForm] = useState<boolean>(false);

  // Manual case creation form state
  const [manualSupplierName, setManualSupplierName] = useState('');
  const [manualSupplierGstin, setManualSupplierGstin] = useState('');
  const [manualSupplierEmail, setManualSupplierEmail] = useState('');
  const [manualSupplierPhone, setManualSupplierPhone] = useState('');
  const [manualInvNo, setManualInvNo] = useState('');
  const [manualInvDate, setManualInvDate] = useState(new Date().toISOString().slice(0, 10));
  const [manualTaxable, setManualTaxable] = useState('');
  const [manualTax, setManualTax] = useState('');

  useEffect(() => {
    if (clientCases.length > 0 && !clientCases.some((c) => c.id === selectedCaseId)) {
      setSelectedCaseId(clientCases[0].id);
    } else if (clientCases.length === 0) {
      setSelectedCaseId('');
    }
  }, [clientCases, selectedCaseId]);

  const activeCase = useMemo(
    () => clientCases.find((c) => c.id === selectedCaseId) || null,
    [clientCases, selectedCaseId]
  );

  const branding = useMemo(
    () => buildDefaultBrandingState(reportProfile, firmSettings),
    [reportProfile, firmSettings]
  );

  // Editable Email & WhatsApp drafts synced when activeCase or language changes
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [waPhone, setWaPhone] = useState('');
  const [waOptIn, setWaOptIn] = useState(false);
  const [waMessage, setWaMessage] = useState('');

  // Response tracker form
  const [respChannel, setRespChannel] = useState<SupplierFollowUpChannel>('email');
  const [respStatus, setRespStatus] = useState<SupplierFollowUpCaseStatus>('committed_amendment');
  const [respExpectedPeriod, setRespExpectedPeriod] = useState('2026-05');
  const [respSummary, setRespSummary] = useState('');
  const [contactPersonInput, setContactPersonInput] = useState('');

  // Revised document upload form
  const revisedDocInputRef = useRef<HTMLInputElement>(null);
  const [docCategory, setDocCategory] = useState<SupplierRevisedDocument['category']>('revised_invoice');
  const [docLinkedInvoices, setDocLinkedInvoices] = useState('');
  const [docNote, setDocNote] = useState('');

  // Per-invoice reconciliation inline editor
  const [reconcilingInvoiceId, setReconcilingInvoiceId] = useState<string | null>(null);
  const [recAction, setRecAction] = useState<SupplierInvoiceResolutionAction>('amended_in_gstr1');
  const [recRevisedInvNo, setRecRevisedInvNo] = useState('');
  const [recRevisedTax, setRecRevisedTax] = useState('');
  const [recNote, setRecNote] = useState('');

  useEffect(() => {
    if (!activeCase) return;
    const emailDraft = buildEmailDraft(activeCase, branding.firmName, messageLang);
    setEmailTo(activeCase.supplierEmail || '');
    setEmailSubject(emailDraft.subject);
    setEmailBody(emailDraft.body);
    setWaPhone(activeCase.supplierPhone || '');
    setWaOptIn(Boolean(activeCase.whatsappOptIn));
    setWaMessage(buildWhatsAppDraft(activeCase, branding.firmName, messageLang));
    setRespStatus(activeCase.status === 'pending' ? 'committed_amendment' : activeCase.status);
    setRespExpectedPeriod(activeCase.expectedResolutionPeriod || '2026-05');
    setContactPersonInput(activeCase.supplierContactPerson || '');
    setReconcilingInvoiceId(null);
  }, [activeCase?.id, messageLang, branding.firmName]);

  const filteredCases = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return clientCases.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.supplierName.toLowerCase().includes(q) ||
        c.supplierGstin.toLowerCase().includes(q) ||
        c.invoices.some((i) => i.invoiceNumber.toLowerCase().includes(q))
      );
    });
  }, [clientCases, searchTerm, statusFilter]);

  const kpis = useMemo(() => {
    const totalRisk = round2(clientCases.reduce((a, c) => a + (c.totalItcAtRisk || 0), 0));
    const recovered = round2(clientCases.reduce((a, c) => a + (c.recoveredItcAmount || 0), 0));
    const openCases = clientCases.filter((c) => c.status !== 'reconciled').length;
    const docsCount = clientCases.reduce((a, c) => a + (c.revisedDocuments?.length || 0), 0);
    const responded = clientCases.filter((c) =>
      ['committed_amendment', 'revised_doc_received', 'reconciled', 'disputed'].includes(c.status)
    ).length;
    return { totalRisk, recovered, openCases, docsCount, responded };
  }, [clientCases]);

  const createCaseFromGroup = async (group: SupplierExtractedGroup) => {
    if (!activeClient) {
      setFeedback({ type: 'error', text: 'Please select a client first.' });
      return;
    }
    const existing = clientCases.find(
      (c) =>
        c.supplierGstin.toUpperCase() === group.supplierGstin.toUpperCase() &&
        c.returnPeriod === (recon2b?.returnPeriod || '2026-04')
    );
    if (existing) {
      setSelectedCaseId(existing.id);
      setFeedback({
        type: 'success',
        text: `Opened existing follow-up case for ${group.supplierName}.`,
      });
      return;
    }

    setBusyAction(`create_${group.supplierGstin}`);
    setFeedback(null);
    try {
      const nowIso = new Date().toISOString();
      const firstHistory: SupplierFollowUpHistoryEntry = {
        id: generateSafeId('hist'),
        timestamp: nowIso,
        actionType: 'case_created',
        channel: 'none',
        summary: `Generated missing/mismatch invoice list (${group.invoiceCount} invoice(s), ${fmtInr(group.totalItcAtRisk)} ITC at risk).`,
        details: `Auto-generated from GSTR-2B reconciliation for ${recon2b?.returnPeriod || '2026-04'}.`,
        actorName: currentActorName,
      };

      const newId = await onCreateCase(activeClient, {
        clientGstin: recon2b?.gstin || activeClient.gstRegistrations?.[0]?.gstin || '',
        financialYear: recon2b?.financialYear || selectedFy,
        returnPeriod: recon2b?.returnPeriod || '2026-04',
        supplierGstin: group.supplierGstin,
        supplierName: group.supplierName,
        supplierEmail: '',
        supplierPhone: '',
        supplierContactPerson: '',
        whatsappOptIn: false,
        status: 'pending',
        priority: group.priority,
        expectedResolutionPeriod: '',
        totalTaxableAmount: group.totalTaxableAmount,
        totalItcAtRisk: group.totalItcAtRisk,
        recoveredItcAmount: 0,
        invoiceCount: group.invoices.length,
        reconciledInvoiceCount: 0,
        lastContactedAt: '',
        lastChannel: 'none',
        supplierResponseSummary: '',
        invoices: group.invoices,
        revisedDocuments: [],
        history: [firstHistory],
      });
      setSelectedCaseId(newId);
      setFeedback({
        type: 'success',
        text: `Created supplier follow-up case for ${group.supplierName} with ${group.invoiceCount} invoice(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to create supplier follow-up case.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleBulkGenerateAll = async () => {
    if (!activeClient || detectedGroups.length === 0) return;
    setBusyAction('bulk_generate');
    setFeedback(null);
    let created = 0;
    try {
      const targetPeriod = recon2b?.returnPeriod || '2026-04';
      for (const group of detectedGroups) {
        const exists = clientCases.some(
          (c) =>
            c.supplierGstin.toUpperCase() === group.supplierGstin.toUpperCase() &&
            c.returnPeriod === targetPeriod
        );
        if (exists) continue;
        const firstHistory: SupplierFollowUpHistoryEntry = {
          id: generateSafeId('hist'),
          timestamp: new Date().toISOString(),
          actionType: 'case_created',
          channel: 'none',
          summary: `Bulk-generated supplier follow-up (${group.invoiceCount} invoice(s), ${fmtInr(group.totalItcAtRisk)} ITC at risk).`,
          details: `Auto-extracted from GSTR-2B reconciliation for ${targetPeriod}.`,
          actorName: currentActorName,
        };
        await onCreateCase(activeClient, {
          clientGstin: recon2b?.gstin || activeClient.gstRegistrations?.[0]?.gstin || '',
          financialYear: recon2b?.financialYear || selectedFy,
          returnPeriod: targetPeriod,
          supplierGstin: group.supplierGstin,
          supplierName: group.supplierName,
          supplierEmail: '',
          supplierPhone: '',
          supplierContactPerson: '',
          whatsappOptIn: false,
          status: 'pending',
          priority: group.priority,
          expectedResolutionPeriod: '',
          totalTaxableAmount: group.totalTaxableAmount,
          totalItcAtRisk: group.totalItcAtRisk,
          recoveredItcAmount: 0,
          invoiceCount: group.invoices.length,
          reconciledInvoiceCount: 0,
          lastContactedAt: '',
          lastChannel: 'none',
          supplierResponseSummary: '',
          invoices: group.invoices,
          revisedDocuments: [],
          history: [firstHistory],
        });
        created += 1;
      }
      setFeedback({
        type: 'success',
        text:
          created > 0
            ? `Created ${created} supplier follow-up case(s) from GSTR-2B mismatches.`
            : 'All detected suppliers already have active follow-up cases for this period.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Bulk generation failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateManualCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient) {
      setFeedback({ type: 'error', text: 'Select a client before creating a supplier case.' });
      return;
    }
    if (!manualSupplierName.trim() || !manualInvNo.trim()) {
      setFeedback({ type: 'error', text: 'Supplier Name and Invoice Number are required.' });
      return;
    }
    const taxable = round2(Number(manualTaxable) || 0);
    const tax = round2(Number(manualTax) || 0);
    setBusyAction('manual_create');
    setFeedback(null);
    try {
      const inv: SupplierFollowUpInvoice = {
        id: generateSafeId('inv'),
        invoiceNumber: manualInvNo.trim(),
        invoiceDate: manualInvDate,
        documentType: 'INV',
        booksTaxable: taxable,
        booksTax: tax,
        portalTax: 0,
        itcAtRisk: tax,
        issueType: 'Missing in GSTR-2B',
        issueDescription: 'Manually logged missing invoice for supplier follow-up.',
        reconciled: false,
        resolutionAction: 'pending',
        revisedInvoiceNumber: '',
        revisedTaxAmount: 0,
        reconciledAt: '',
        reconciledNote: '',
      };
      const hist: SupplierFollowUpHistoryEntry = {
        id: generateSafeId('hist'),
        timestamp: new Date().toISOString(),
        actionType: 'case_created',
        channel: 'none',
        summary: `Manual supplier follow-up created for invoice ${inv.invoiceNumber} (${fmtInr(tax)} ITC).`,
        details: 'Added directly via Supplier Follow-Up Hub.',
        actorName: currentActorName,
      };
      const newId = await onCreateCase(activeClient, {
        clientGstin: activeClient.gstRegistrations?.[0]?.gstin || '',
        financialYear: selectedFy,
        returnPeriod: recon2b?.returnPeriod || '2026-04',
        supplierGstin: manualSupplierGstin.trim().toUpperCase(),
        supplierName: manualSupplierName.trim(),
        supplierEmail: manualSupplierEmail.trim(),
        supplierPhone: manualSupplierPhone.trim(),
        supplierContactPerson: '',
        whatsappOptIn: false,
        status: 'pending',
        priority: tax >= 25000 ? 'high' : 'medium',
        expectedResolutionPeriod: '',
        totalTaxableAmount: taxable,
        totalItcAtRisk: tax,
        recoveredItcAmount: 0,
        invoiceCount: 1,
        reconciledInvoiceCount: 0,
        lastContactedAt: '',
        lastChannel: 'none',
        supplierResponseSummary: '',
        invoices: [inv],
        revisedDocuments: [],
        history: [hist],
      });
      setSelectedCaseId(newId);
      setShowManualForm(false);
      setManualSupplierName('');
      setManualSupplierGstin('');
      setManualSupplierEmail('');
      setManualSupplierPhone('');
      setManualInvNo('');
      setManualTaxable('');
      setManualTax('');
      setFeedback({ type: 'success', text: 'Manual supplier follow-up case created.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to create manual case.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ type: 'success', text: `${label} copied to clipboard.` });
    } catch {
      setFeedback({ type: 'error', text: 'Clipboard access was blocked by the browser.' });
    }
  };

  const handleLogEmail = async () => {
    if (!activeCase) return;
    setBusyAction('log_email');
    setFeedback(null);
    try {
      const nowIso = new Date().toISOString();
      const entry: SupplierFollowUpHistoryEntry = {
        id: generateSafeId('hist'),
        timestamp: nowIso,
        actionType: 'email_prepared',
        channel: 'email',
        summary: `Follow-up email logged for ${emailTo || activeCase.supplierName}.`,
        details: emailSubject.slice(0, 200),
        actorName: currentActorName,
      };
      const nextStatus: SupplierFollowUpCaseStatus =
        activeCase.status === 'pending' ? 'contacted' : activeCase.status;
      await onUpdateCase(activeCase.id, {
        supplierEmail: emailTo.trim(),
        status: nextStatus,
        lastContactedAt: nowIso,
        lastChannel: 'email',
        history: [entry, ...(activeCase.history || [])].slice(0, 60),
      });
      setFeedback({
        type: 'success',
        text: `Email follow-up logged in ${activeCase.supplierName}'s history.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to log email follow-up.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogWhatsApp = async () => {
    if (!activeCase) return;
    setBusyAction('log_wa');
    setFeedback(null);
    try {
      const nowIso = new Date().toISOString();
      const entry: SupplierFollowUpHistoryEntry = {
        id: generateSafeId('hist'),
        timestamp: nowIso,
        actionType: 'whatsapp_prepared',
        channel: 'whatsapp',
        summary: `WhatsApp mismatch reminder logged for ${waPhone || activeCase.supplierName}.`,
        details: waMessage.slice(0, 220),
        actorName: currentActorName,
      };
      const nextStatus: SupplierFollowUpCaseStatus =
        activeCase.status === 'pending' ? 'contacted' : activeCase.status;
      await onUpdateCase(activeCase.id, {
        supplierPhone: waPhone.trim(),
        whatsappOptIn: waOptIn,
        status: nextStatus,
        lastContactedAt: nowIso,
        lastChannel: 'whatsapp',
        history: [entry, ...(activeCase.history || [])].slice(0, 60),
      });
      setFeedback({
        type: 'success',
        text: `WhatsApp follow-up logged in ${activeCase.supplierName}'s history.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to log WhatsApp follow-up.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecordSupplierResponse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCase) return;
    if (!respSummary.trim()) {
      setFeedback({ type: 'error', text: 'Enter the supplier response or commitment details.' });
      return;
    }
    setBusyAction('log_response');
    setFeedback(null);
    try {
      const nowIso = new Date().toISOString();
      const entry: SupplierFollowUpHistoryEntry = {
        id: generateSafeId('hist'),
        timestamp: nowIso,
        actionType: 'response_logged',
        channel: respChannel,
        summary: `Supplier response (${CASE_STATUS_META[respStatus].label}) via ${respChannel.toUpperCase()}.`,
        details: respSummary.trim().slice(0, 400),
        actorName: currentActorName,
      };
      await onUpdateCase(activeCase.id, {
        supplierContactPerson: contactPersonInput.trim(),
        status: respStatus,
        expectedResolutionPeriod: respExpectedPeriod.trim(),
        lastContactedAt: nowIso,
        lastChannel: respChannel,
        supplierResponseSummary: respSummary.trim(),
        history: [entry, ...(activeCase.history || [])].slice(0, 60),
      });
      setRespSummary('');
      setFeedback({ type: 'success', text: 'Supplier response tracked and added to follow-up history.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save supplier response.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadRevisedDoc = async (file: File | undefined) => {
    if (!file || !activeCase || !activeClient) return;
    setBusyAction('upload_doc');
    setFeedback(null);
    try {
      const uploaded = await uploadFileToServer(file, activeClient.id);
      const nowIso = new Date().toISOString();
      const newDoc: SupplierRevisedDocument = {
        id: generateSafeId('sdoc'),
        storagePath: uploaded.storagePath,
        fileName: uploaded.originalName,
        mimeType: uploaded.mimeType,
        fileSize: uploaded.fileSize,
        category: docCategory,
        linkedInvoiceNumbers: docLinkedInvoices.trim(),
        note: docNote.trim(),
        uploadedAt: nowIso,
        uploadedByName: currentActorName,
      };
      const entry: SupplierFollowUpHistoryEntry = {
        id: generateSafeId('hist'),
        timestamp: nowIso,
        actionType: 'document_uploaded',
        channel: 'portal',
        summary: `Uploaded ${DOC_CATEGORY_LABELS[docCategory]}: ${uploaded.originalName}`,
        details: docLinkedInvoices.trim()
          ? `Linked invoice(s): ${docLinkedInvoices.trim()}. ${docNote.trim()}`
          : docNote.trim() || 'Attached to supplier follow-up case.',
        actorName: currentActorName,
      };
      const nextStatus: SupplierFollowUpCaseStatus =
        activeCase.status === 'reconciled' ? 'reconciled' : 'revised_doc_received';

      await onUpdateCase(activeCase.id, {
        status: nextStatus,
        revisedDocuments: [newDoc, ...(activeCase.revisedDocuments || [])].slice(0, 25),
        history: [entry, ...(activeCase.history || [])].slice(0, 60),
      });
      setDocLinkedInvoices('');
      setDocNote('');
      setFeedback({
        type: 'success',
        text: `Revised document "${uploaded.originalName}" uploaded and linked to ${activeCase.supplierName}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to upload revised document.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveRevisedDoc = async (docId: string) => {
    if (!activeCase) return;
    setBusyAction(`rm_doc_${docId}`);
    try {
      const remaining = (activeCase.revisedDocuments || []).filter((d) => d.id !== docId);
      await onUpdateCase(activeCase.id, { revisedDocuments: remaining });
      setFeedback({ type: 'success', text: 'Revised document removed from follow-up case.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove document.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const startReconcilingInvoice = (inv: SupplierFollowUpInvoice) => {
    setReconcilingInvoiceId(inv.id);
    setRecAction(inv.reconciled ? inv.resolutionAction : 'amended_in_gstr1');
    setRecRevisedInvNo(inv.revisedInvoiceNumber || inv.invoiceNumber);
    setRecRevisedTax(String(inv.revisedTaxAmount || inv.booksTax));
    setRecNote(inv.reconciledNote || '');
  };

  const handleSaveInvoiceReconciliation = async (inv: SupplierFollowUpInvoice) => {
    if (!activeCase) return;
    setBusyAction(`rec_${inv.id}`);
    setFeedback(null);
    try {
      const nowIso = new Date().toISOString();
      const revisedTaxNum = round2(Number(recRevisedTax) || 0);
      const isClosedAction = recAction !== 'pending';

      const updatedInvoices: SupplierFollowUpInvoice[] = activeCase.invoices.map((row) =>
        row.id === inv.id
          ? {
              ...row,
              reconciled: isClosedAction,
              resolutionAction: recAction,
              revisedInvoiceNumber: recRevisedInvNo.trim() || row.invoiceNumber,
              revisedTaxAmount: revisedTaxNum,
              reconciledAt: isClosedAction ? nowIso : '',
              reconciledNote: recNote.trim(),
            }
          : row
      );

      const reconciledCount = updatedInvoices.filter((i) => i.reconciled).length;
      const recoveredItc = round2(
        updatedInvoices
          .filter((i) => i.reconciled && i.resolutionAction !== 'itc_reversed_written_off')
          .reduce((a, i) => a + (i.itcAtRisk || 0), 0)
      );
      const allReconciled = updatedInvoices.length > 0 && reconciledCount === updatedInvoices.length;
      const nextStatus: SupplierFollowUpCaseStatus = allReconciled
        ? 'reconciled'
        : activeCase.status === 'reconciled'
        ? 'revised_doc_received'
        : activeCase.status;

      const entry: SupplierFollowUpHistoryEntry = {
        id: generateSafeId('hist'),
        timestamp: nowIso,
        actionType: 'record_reconciled',
        channel: 'portal',
        summary: `Invoice ${inv.invoiceNumber} marked ${RESOLUTION_LABELS[recAction]}.`,
        details: `Revised Ref: ${recRevisedInvNo.trim() || inv.invoiceNumber} · Tax: ${fmtInr(revisedTaxNum)}${recNote.trim() ? ` · ${recNote.trim()}` : ''}`,
        actorName: currentActorName,
      };

      await onUpdateCase(activeCase.id, {
        status: nextStatus,
        reconciledInvoiceCount: reconciledCount,
        recoveredItcAmount: recoveredItc,
        invoices: updatedInvoices,
        history: [entry, ...(activeCase.history || [])].slice(0, 60),
      });

      if (isClosedAction && onMarkReconInvoiceResolved) {
        onMarkReconInvoiceResolved(inv.id, `${RESOLUTION_LABELS[recAction]} (${recRevisedInvNo.trim() || inv.invoiceNumber})`);
      }

      setReconcilingInvoiceId(null);
      setFeedback({
        type: 'success',
        text: allReconciled
          ? `All invoices for ${activeCase.supplierName} are reconciled — case closed with ${fmtInr(recoveredItc)} ITC recovered.`
          : `Updated reconciliation status for invoice ${inv.invoiceNumber}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to reconcile updated invoice record.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportSupplierPack = async (format: 'pdf' | 'excel') => {
    if (!activeCase) return;
    setBusyAction(`pack_${format}`);
    setFeedback(null);
    try {
      const payload = buildSupplierMismatchPackPayload({
        followUpCase: activeCase,
        client: activeClient,
        branding,
      });
      await exportSupplierMismatchPack(format, activeCase.supplierName, payload);
      setFeedback({
        type: 'success',
        text: `Downloaded ${format.toUpperCase()} mismatch pack for ${activeCase.supplierName}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to export supplier mismatch pack.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const cleanWaDigits = waPhone.replace(/[^\d]/g, '');
  const mailtoHref = `mailto:${encodeURIComponent(emailTo.trim())}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
  const waHref =
    cleanWaDigits.length >= 10
      ? `https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(waMessage)}`
      : '';

  return (
    <div className="space-y-5">
      {/* Header & Client Selector */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Supplier Follow-Up System &amp; Mismatch Resolution
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Generate supplier-wise missing invoice lists, prepare Email &amp; WhatsApp reminders, track replies, attach revised documents, and reconcile updated records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeClient?.id || ''}
              onChange={(e) => onSelectClientId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {clients.length === 0 ? (
                <option value="">No Clients</option>
              ) : (
                clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={runningQuickRecon}
              onClick={() => onRunQuickReconciliation(false)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${runningQuickRecon ? 'animate-spin' : ''}`} />
              {runningQuickRecon ? 'Syncing GSTR-2B...' : 'Sync GSTR-2B Exceptions'}
            </button>
            <button
              type="button"
              onClick={() => setShowManualForm((p) => !p)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Supplier Case
            </button>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t border-slate-100">
          <div className="rounded-lg border border-slate-200 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500">Tracked Suppliers</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {clientCases.length}
            </div>
            <div className="text-[11px] text-slate-400">{kpis.openCases} open</div>
          </div>
          <div className="rounded-lg border border-slate-200 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500">Total ITC at Risk</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-rose-700 mt-0.5">
              {fmtInr(kpis.totalRisk)}
            </div>
            <div className="text-[11px] text-slate-400">Across tracked cases</div>
          </div>
          <div className="rounded-lg border border-slate-200 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500">ITC Recovered</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-emerald-700 mt-0.5">
              {fmtInr(kpis.recovered)}
            </div>
            <div className="text-[11px] text-slate-400">Reconciled invoices</div>
          </div>
          <div className="rounded-lg border border-slate-200 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500">Supplier Responses</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {kpis.responded} / {clientCases.length}
            </div>
            <div className="text-[11px] text-slate-400">Replied / committed</div>
          </div>
          <div className="rounded-lg border border-slate-200 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500">Revised Documents</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {kpis.docsCount}
            </div>
            <div className="text-[11px] text-slate-400">Uploaded proofs</div>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="font-medium underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Manual Supplier Case Form */}
      {showManualForm && (
        <form
          onSubmit={handleCreateManualCase}
          className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Create Manual Supplier Follow-Up Case</h3>
            <button
              type="button"
              onClick={() => setShowManualForm(false)}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              required
              placeholder="Supplier Legal Name *"
              value={manualSupplierName}
              onChange={(e) => setManualSupplierName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
            <input
              type="text"
              placeholder="Supplier GSTIN (15 chars)"
              value={manualSupplierGstin}
              onChange={(e) => setManualSupplierGstin(e.target.value.toUpperCase())}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
            />
            <input
              type="email"
              placeholder="Supplier Email"
              value={manualSupplierEmail}
              onChange={(e) => setManualSupplierEmail(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
            <input
              type="text"
              placeholder="WhatsApp / Phone (+91...)"
              value={manualSupplierPhone}
              onChange={(e) => setManualSupplierPhone(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
            />
            <input
              type="text"
              required
              placeholder="Missing Invoice No. *"
              value={manualInvNo}
              onChange={(e) => setManualInvNo(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
            />
            <input
              type="date"
              value={manualInvDate}
              onChange={(e) => setManualInvDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
            />
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Taxable Value (₹)"
              value={manualTaxable}
              onChange={(e) => setManualTaxable(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
            />
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="ITC at Risk / Tax (₹)"
              value={manualTax}
              onChange={(e) => setManualTax(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busyAction === 'manual_create'}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {busyAction === 'manual_create' ? 'Creating...' : 'Save Supplier Case'}
            </button>
          </div>
        </form>
      )}

      {/* Detected Supplier-Wise Missing Invoice Lists (Auto-Extracted from GSTR-2B Recon) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Supplier-Wise Missing &amp; Mismatched Invoice Lists
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {detectedGroups.length > 0
                ? `${detectedGroups.length} supplier(s) detected from GSTR-2B reconciliation (${recon2b?.returnPeriod || 'current run'}). Convert into tracked follow-up cases in one click.`
                : 'Sync GSTR-2B reconciliation to auto-generate supplier-wise missing invoice lists.'}
            </p>
          </div>
          {detectedGroups.length > 0 && (
            <button
              type="button"
              disabled={busyAction === 'bulk_generate' || !activeClient}
              onClick={handleBulkGenerateAll}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-teal-700 text-teal-800 bg-teal-50/50 hover:bg-teal-50 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {busyAction === 'bulk_generate'
                ? 'Generating Cases...'
                : `Generate All (${detectedGroups.length}) Follow-Up Cases`}
            </button>
          )}
        </div>

        {detectedGroups.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-4 py-6 text-center space-y-2">
            <p className="text-xs text-slate-600">
              No active GSTR-2B reconciliation loaded in this session yet.
            </p>
            <button
              type="button"
              disabled={runningQuickRecon}
              onClick={() => onRunQuickReconciliation(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${runningQuickRecon ? 'animate-spin' : ''}`} />
              {runningQuickRecon ? 'Running GSTR-2B Reconciliation...' : 'Load GSTR-2B Reconciliation'}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">Supplier</th>
                  <th className="text-left px-3 py-2 font-medium">GSTIN</th>
                  <th className="text-right px-3 py-2 font-medium">Missing in 2B</th>
                  <th className="text-right px-3 py-2 font-medium">Other Mismatches</th>
                  <th className="text-right px-3 py-2 font-medium">Taxable Value</th>
                  <th className="text-right px-3 py-2 font-medium">ITC at Risk</th>
                  <th className="text-left px-3 py-2 font-medium">Priority</th>
                  <th className="text-right px-3 py-2 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {detectedGroups.map((g) => {
                  const alreadyTracked = clientCases.find(
                    (c) =>
                      c.supplierGstin.toUpperCase() === g.supplierGstin.toUpperCase() &&
                      c.returnPeriod === (recon2b?.returnPeriod || '2026-04')
                  );
                  return (
                    <tr key={g.supplierGstin + g.supplierName} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-medium text-slate-900">{g.supplierName}</td>
                      <td className="px-3 py-2 font-mono text-slate-600">{g.supplierGstin}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-rose-700">
                        {g.missingIn2bCount}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700">
                        {g.mismatchCount}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {fmtInr(g.totalTaxableAmount)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-rose-700">
                        {fmtInr(g.totalItcAtRisk)}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`font-medium ${
                            g.priority === 'high'
                              ? 'text-rose-700'
                              : g.priority === 'medium'
                              ? 'text-amber-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {g.priority.toUpperCase()}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          disabled={busyAction === `create_${g.supplierGstin}`}
                          onClick={() => createCaseFromGroup(g)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                            alreadyTracked
                              ? 'text-teal-800 bg-teal-50 hover:bg-teal-100'
                              : 'text-white bg-slate-900 hover:bg-slate-800'
                          }`}
                        >
                          {alreadyTracked ? 'Open Case' : 'Start Follow-Up'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Main 2-Zone Follow-Up Workbench: Left Tracked Supplier Queue + Right Case Detail */}
      <div className="flex flex-col lg:flex-row items-start gap-5">
        {/* Left Supplier Case List */}
        <aside className="w-full lg:w-80 shrink-0 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="p-3 border-b border-slate-100 space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search supplier, GSTIN, invoice..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="all">All Case Statuses ({clientCases.length})</option>
              {(Object.keys(CASE_STATUS_META) as SupplierFollowUpCaseStatus[]).map((st) => (
                <option key={st} value={st}>
                  {CASE_STATUS_META[st].label}
                </option>
              ))}
            </select>
          </div>

          <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
            {filteredCases.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No tracked supplier follow-up cases yet. Click "Start Follow-Up" above or add a manual case.
              </div>
            ) : (
              filteredCases.map((c) => {
                const selected = c.id === activeCase?.id;
                const statusMeta = CASE_STATUS_META[c.status] || CASE_STATUS_META.pending;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCaseId(c.id)}
                    className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                      selected ? 'bg-teal-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {c.supplierName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                          {c.supplierGstin || 'Unregistered'} · {c.returnPeriod}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xs font-semibold font-mono tabular-nums text-rose-700">
                          {fmtInr(c.totalItcAtRisk)}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {c.reconciledInvoiceCount}/{c.invoiceCount} rec.
                        </div>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px]">
                      <span className={`font-medium ${statusMeta.textClass}`}>
                        {statusMeta.label}
                      </span>
                      <span className="text-slate-400">
                        {c.revisedDocuments.length} doc · {c.history.length} events
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Active Supplier Case Workspace */}
        <div className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-white">
          {!activeCase ? (
            <div className="p-12 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">Select a Supplier Follow-Up Case</p>
              <p className="text-xs text-slate-500">
                Choose a supplier on the left or click "Start Follow-Up" on any detected GSTR-2B mismatch above to prepare emails, WhatsApp reminders, upload revised documents, and reconcile updated records.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {/* Case Header & Share Mismatch Pack Controls */}
              <div className="p-5 flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900">
                      {activeCase.supplierName}
                    </h3>
                    <span className="text-xs text-slate-400">·</span>
                    <span
                      className={`text-xs font-semibold ${
                        (CASE_STATUS_META[activeCase.status] || CASE_STATUS_META.pending).textClass
                      }`}
                    >
                      {(CASE_STATUS_META[activeCase.status] || CASE_STATUS_META.pending).label}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                    GSTIN: {activeCase.supplierGstin || 'N/A'} · Period: {activeCase.returnPeriod} · Reconciled: {activeCase.reconciledInvoiceCount}/{activeCase.invoiceCount} · Recovered: {fmtInr(activeCase.recoveredItcAmount)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleExportSupplierPack('pdf')}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <FileText className="w-3.5 h-3.5 text-rose-700" />
                    {busyAction === 'pack_pdf' ? 'Exporting...' : 'Share PDF Pack'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleExportSupplierPack('excel')}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                    {busyAction === 'pack_excel' ? 'Exporting...' : 'Share Excel Pack'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        formatInvoiceLinesText(activeCase.invoices),
                        'Invoice mismatch list'
                      )
                    }
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy Details
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteCase(activeCase.id);
                      setFeedback({ type: 'success', text: 'Follow-up case deleted.' });
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                    title="Delete follow-up case"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Detail Sub-Tabs */}
              <div className="px-5 flex items-center gap-5 overflow-x-auto">
                {(
                  [
                    { id: 'invoices', label: `Invoices & Reconcile (${activeCase.invoices.length})`, icon: ClipboardCheck },
                    { id: 'email', label: 'Email Draft', icon: Mail },
                    { id: 'whatsapp', label: 'WhatsApp Message', icon: MessageSquare },
                    { id: 'responses', label: 'Supplier Response', icon: Send },
                    { id: 'documents', label: `Revised Docs (${activeCase.revisedDocuments.length})`, icon: Upload },
                    { id: 'history', label: `History (${activeCase.history.length})`, icon: History },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = detailTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDetailTab(tab.id)}
                      className={`py-3 text-xs font-medium border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        active
                          ? 'border-teal-700 text-teal-900'
                          : 'border-transparent text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* SUB-TAB 1: INVOICE-LEVEL MISMATCH DETAILS & RECONCILE UPDATED RECORDS */}
              {detailTab === 'invoices' && (
                <div className="p-5 space-y-4">
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="text-left px-3 py-2 font-medium">Invoice No. &amp; Date</th>
                          <th className="text-left px-3 py-2 font-medium">Issue</th>
                          <th className="text-right px-3 py-2 font-medium">Books Tax</th>
                          <th className="text-right px-3 py-2 font-medium">2B Tax</th>
                          <th className="text-right px-3 py-2 font-medium">ITC Gap</th>
                          <th className="text-left px-3 py-2 font-medium">Resolution Status</th>
                          <th className="text-right px-3 py-2 font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeCase.invoices.map((inv) => (
                          <React.Fragment key={inv.id}>
                            <tr className="hover:bg-slate-50/70">
                              <td className="px-3 py-2.5">
                                <div className="font-mono font-medium text-slate-900">
                                  {inv.invoiceNumber}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono">
                                  {inv.invoiceDate} · {inv.documentType}
                                </div>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="font-medium text-slate-800">{inv.issueType}</div>
                                <div className="text-[11px] text-slate-500 max-w-xs truncate">
                                  {inv.issueDescription}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                                {fmtInr(inv.booksTax)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                                {fmtInr(inv.portalTax)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-rose-700">
                                {fmtInr(inv.itcAtRisk)}
                              </td>
                              <td className="px-3 py-2.5">
                                {inv.reconciled ? (
                                  <div>
                                    <span className="font-medium text-emerald-700 inline-flex items-center gap-1">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      {RESOLUTION_LABELS[inv.resolutionAction]}
                                    </span>
                                    {inv.revisedInvoiceNumber && (
                                      <div className="text-[11px] font-mono text-slate-500">
                                        Ref: {inv.revisedInvoiceNumber} ({fmtInr(inv.revisedTaxAmount)})
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-amber-700 font-medium">Pending</span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => startReconcilingInvoice(inv)}
                                  className="px-2.5 py-1 rounded-md border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                                >
                                  {inv.reconciled ? 'Update' : 'Reconcile Record'}
                                </button>
                              </td>
                            </tr>

                            {reconcilingInvoiceId === inv.id && (
                              <tr className="bg-slate-50/90">
                                <td colSpan={7} className="px-4 py-3">
                                  <div className="space-y-3">
                                    <div className="text-xs font-semibold text-slate-900">
                                      Reconcile Updated Record — Invoice {inv.invoiceNumber}
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                                      <div>
                                        <label className="block text-[11px] text-slate-600 mb-1">
                                          Resolution Action
                                        </label>
                                        <select
                                          value={recAction}
                                          onChange={(e) =>
                                            setRecAction(e.target.value as SupplierInvoiceResolutionAction)
                                          }
                                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                                        >
                                          {(Object.keys(RESOLUTION_LABELS) as SupplierInvoiceResolutionAction[]).map(
                                            (k) => (
                                              <option key={k} value={k}>
                                                {RESOLUTION_LABELS[k]}
                                              </option>
                                            )
                                          )}
                                        </select>
                                      </div>
                                      <div>
                                        <label className="block text-[11px] text-slate-600 mb-1">
                                          Revised / Amended Invoice No.
                                        </label>
                                        <input
                                          type="text"
                                          value={recRevisedInvNo}
                                          onChange={(e) => setRecRevisedInvNo(e.target.value)}
                                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-[11px] text-slate-600 mb-1">
                                          Verified Tax Amount (₹)
                                        </label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          value={recRevisedTax}
                                          onChange={(e) => setRecRevisedTax(e.target.value)}
                                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-[11px] text-slate-600 mb-1">
                                          Verification / Audit Note
                                        </label>
                                        <input
                                          type="text"
                                          value={recNote}
                                          onChange={(e) => setRecNote(e.target.value)}
                                          placeholder="e.g. Reflected in May 2026 GSTR-2B"
                                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                                        />
                                      </div>
                                    </div>
                                    <div className="flex items-center justify-end gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setReconcilingInvoiceId(null)}
                                        className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busyAction === `rec_${inv.id}`}
                                        onClick={() => handleSaveInvoiceReconciliation(inv)}
                                        className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                      >
                                        {busyAction === `rec_${inv.id}` ? 'Saving...' : 'Save Reconciliation Update'}
                                      </button>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* SUB-TAB 2: PREPARE SUPPLIER FOLLOW-UP EMAIL */}
              {detailTab === 'email' && (
                <div className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs font-semibold text-slate-800">
                      Supplier Follow-Up Email Composer
                    </div>
                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      {(
                        [
                          { id: 'en', label: 'English' },
                          { id: 'hi', label: 'Hindi' },
                          { id: 'gu', label: 'Gujarati' },
                        ] as const
                      ).map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => setMessageLang(l.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                            messageLang === l.id
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {l.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Supplier Email Address
                      </label>
                      <input
                        type="email"
                        value={emailTo}
                        onChange={(e) => setEmailTo(e.target.value)}
                        placeholder="accounts@supplier.com"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Email Subject
                      </label>
                      <input
                        type="text"
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Email Body (Includes Invoice-Level Mismatch List)
                    </label>
                    <textarea
                      rows={11}
                      value={emailBody}
                      onChange={(e) => setEmailBody(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-800 leading-relaxed"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          copyToClipboard(`Subject: ${emailSubject}\n\n${emailBody}`, 'Email draft')
                        }
                        className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy Email
                      </button>
                      <a
                        href={mailtoHref}
                        className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open in Mail Client
                      </a>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction === 'log_email'}
                      onClick={handleLogEmail}
                      className="px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      {busyAction === 'log_email' ? 'Logging...' : 'Log Email Follow-Up in History'}
                    </button>
                  </div>
                </div>
              )}

              {/* SUB-TAB 3: PREPARE WHATSAPP MESSAGE */}
              {detailTab === 'whatsapp' && (
                <div className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs font-semibold text-slate-800">
                      WhatsApp Reminder Composer
                    </div>
                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      {(
                        [
                          { id: 'en', label: 'English' },
                          { id: 'hi', label: 'Hindi' },
                          { id: 'gu', label: 'Gujarati' },
                        ] as const
                      ).map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => setMessageLang(l.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                            messageLang === l.id
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {l.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Supplier WhatsApp Number (with country code)
                      </label>
                      <input
                        type="text"
                        value={waPhone}
                        onChange={(e) => setWaPhone(e.target.value)}
                        placeholder="+91 98200 12345"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-700 pb-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={waOptIn}
                        onChange={(e) => setWaOptIn(e.target.checked)}
                        className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                      />
                      Supplier business contact opted-in / authorized for WhatsApp follow-up
                    </label>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      WhatsApp Message Preview (Formatted with Invoice Mismatches)
                    </label>
                    <textarea
                      rows={9}
                      value={waMessage}
                      onChange={(e) => setWaMessage(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-800 leading-relaxed"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => copyToClipboard(waMessage, 'WhatsApp message')}
                        className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy WhatsApp Text
                      </button>
                      {waHref && waOptIn ? (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-2 text-xs font-medium rounded-lg border border-emerald-700 text-emerald-800 bg-emerald-50 hover:bg-emerald-100 inline-flex items-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open WhatsApp Web
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50 text-slate-400 inline-flex items-center gap-1.5 disabled:cursor-not-allowed"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Enter Phone &amp; Consent to Open WhatsApp
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busyAction === 'log_wa'}
                      onClick={handleLogWhatsApp}
                      className="px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      {busyAction === 'log_wa' ? 'Logging...' : 'Log WhatsApp Follow-Up'}
                    </button>
                  </div>
                </div>
              )}

              {/* SUB-TAB 4: TRACK SUPPLIER RESPONSES */}
              {detailTab === 'responses' && (
                <form onSubmit={handleRecordSupplierResponse} className="p-5 space-y-4">
                  {activeCase.supplierResponseSummary && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                      <div className="text-[11px] font-medium text-slate-500">
                        Latest Recorded Supplier Response ({activeCase.lastChannel.toUpperCase()} · {activeCase.expectedResolutionPeriod ? `Expected Amendment: ${activeCase.expectedResolutionPeriod}` : 'No target period set'})
                      </div>
                      <p className="text-xs text-slate-800">{activeCase.supplierResponseSummary}</p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Updated Case Status
                      </label>
                      <select
                        value={respStatus}
                        onChange={(e) => setRespStatus(e.target.value as SupplierFollowUpCaseStatus)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      >
                        {(Object.keys(CASE_STATUS_META) as SupplierFollowUpCaseStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {CASE_STATUS_META[st].label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Response Channel
                      </label>
                      <select
                        value={respChannel}
                        onChange={(e) => setRespChannel(e.target.value as SupplierFollowUpChannel)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                      >
                        <option value="email">Email</option>
                        <option value="whatsapp">WhatsApp</option>
                        <option value="phone">Phone Call</option>
                        <option value="portal">Portal / Direct</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Expected Amendment Period
                      </label>
                      <input
                        type="text"
                        value={respExpectedPeriod}
                        onChange={(e) => setRespExpectedPeriod(e.target.value)}
                        placeholder="e.g. 2026-05"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Supplier Contact Person
                      </label>
                      <input
                        type="text"
                        value={contactPersonInput}
                        onChange={(e) => setContactPersonInput(e.target.value)}
                        placeholder="e.g. Mr. Anil Mehta (Accounts)"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Supplier Response &amp; Commitment Notes
                    </label>
                    <textarea
                      rows={4}
                      required
                      value={respSummary}
                      onChange={(e) => setRespSummary(e.target.value)}
                      placeholder="Record supplier's reply, promised GSTR-1 amendment date, dispute reason, or ARN reference..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busyAction === 'log_response'}
                      className="px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {busyAction === 'log_response' ? 'Saving...' : 'Record Supplier Response'}
                    </button>
                  </div>
                </form>
              )}

              {/* SUB-TAB 5: UPLOAD REVISED DOCUMENTS */}
              {detailTab === 'documents' && (
                <div className="p-5 space-y-4">
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="text-xs font-semibold text-slate-900">
                      Upload Revised Invoice, Amended Credit Note, or GSTR-1 Filing Proof
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Document Category
                        </label>
                        <select
                          value={docCategory}
                          onChange={(e) =>
                            setDocCategory(e.target.value as SupplierRevisedDocument['category'])
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                        >
                          {(
                            Object.keys(DOC_CATEGORY_LABELS) as SupplierRevisedDocument['category'][]
                          ).map((cat) => (
                            <option key={cat} value={cat}>
                              {DOC_CATEGORY_LABELS[cat]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Linked Invoice No(s)
                        </label>
                        <input
                          type="text"
                          value={docLinkedInvoices}
                          onChange={(e) => setDocLinkedInvoices(e.target.value)}
                          placeholder="e.g. INV-2026-104, INV-2026-109"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Remarks / ARN Reference
                        </label>
                        <input
                          type="text"
                          value={docNote}
                          onChange={(e) => setDocNote(e.target.value)}
                          placeholder="Optional verification remark"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-slate-500">
                        Accepts PDF, Excel, CSV, PNG, or JPEG (stored in client document storage).
                      </span>
                      <div>
                        <input
                          ref={revisedDocInputRef}
                          type="file"
                          accept=".pdf,.xlsx,.xls,.csv,.png,.jpg,.jpeg"
                          className="hidden"
                          onChange={(e) => {
                            handleUploadRevisedDoc(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          disabled={busyAction === 'upload_doc'}
                          onClick={() => revisedDocInputRef.current?.click()}
                          className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {busyAction === 'upload_doc' ? 'Uploading...' : 'Select & Upload Document'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {activeCase.revisedDocuments.length === 0 ? (
                    <div className="text-center py-8 text-xs text-slate-500">
                      No revised documents uploaded for {activeCase.supplierName} yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                      {activeCase.revisedDocuments.map((d) => (
                        <div
                          key={d.id}
                          className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {d.fileName}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {DOC_CATEGORY_LABELS[d.category]}
                              {d.linkedInvoiceNumbers ? ` · Invoices: ${d.linkedInvoiceNumbers}` : ''}
                              {' · '}
                              {Math.max(1, Math.round((d.fileSize || 0) / 1024))} KB · Uploaded by {d.uploadedByName} on {d.uploadedAt.slice(0, 10)}
                            </div>
                            {d.note && <div className="text-[11px] text-slate-600 mt-0.5">{d.note}</div>}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => downloadStoredFile(d.storagePath, d.fileName)}
                              className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Download
                            </button>
                            <button
                              type="button"
                              disabled={busyAction === `rm_doc_${d.id}`}
                              onClick={() => handleRemoveRevisedDoc(d.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-700 cursor-pointer disabled:opacity-50"
                              title="Remove document"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* SUB-TAB 6: SUPPLIER-WISE FOLLOW-UP HISTORY */}
              {detailTab === 'history' && (
                <div className="p-5 space-y-3">
                  <div className="text-xs font-semibold text-slate-800">
                    Chronological Supplier Follow-Up Audit Trail
                  </div>
                  {activeCase.history.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      No follow-up events recorded yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {activeCase.history.map((h) => (
                        <div key={h.id} className="px-4 py-3 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-900">{h.summary}</span>
                            <span className="text-[11px] font-mono text-slate-400">
                              {h.timestamp.replace('T', ' ').slice(0, 16)} · {h.actorName}
                            </span>
                          </div>
                          {h.details && (
                            <p className="text-xs text-slate-600">{h.details}</p>
                          )}
                          <div className="text-[11px] text-slate-400">
                            Action: {h.actionType.replace(/_/g, ' ')}
                            {h.channel !== 'none' ? ` · Channel: ${h.channel.toUpperCase()}` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
