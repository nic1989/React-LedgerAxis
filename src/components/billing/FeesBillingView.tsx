import React, { useMemo, useState } from 'react';
import {
  Plus,
  Download,
  BellRing,
  CreditCard,
  Repeat,
  FileMinus,
  BarChart3,
  ReceiptIndianRupee,
  Search,
  Trash2,
  X,
  CheckCircle2,
  Play,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../ui/DataTable';
import { downloadInvoicePdf } from '../../lib/api';
import {
  daysUntil,
  formatCurrencyINR,
  formatDateShort,
  formatStatusLabel,
  generateSafeId,
  getStatusTextClass,
} from '../../lib/formatters';
import {
  FINANCIAL_YEARS,
  type BillingCycle,
  type Client,
  type ClientFeeStructure,
  type CreditNote,
  type FirmSettings,
  type GstType,
  type Invoice,
  type InvoiceLineItem,
} from '../../types';

type BillingTab = 'dashboard' | 'invoices' | 'structures' | 'credit_notes' | 'reports';

interface FeesBillingViewProps {
  clients: Client[];
  invoices: Invoice[];
  feeStructures: ClientFeeStructure[];
  creditNotes: CreditNote[];
  firmSettings: FirmSettings | null;
  onCreateInvoice: (
    client: Client,
    payload: Omit<
      Invoice,
      'id' | 'clientId' | 'clientName' | 'portalUserEmails' | 'createdBy' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onRecordPayment: (
    invoice: Invoice,
    payment: { amount: number; date: string; method: string; referenceNo: string; note: string }
  ) => Promise<void>;
  onSendReminder: (invoice: Invoice, client?: Client | null) => Promise<void>;
  onDeleteInvoice: (invoiceId: string) => Promise<void>;
  onCreateFeeStructure: (
    client: Client,
    payload: Omit<
      ClientFeeStructure,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onUpdateFeeStructure: (
    structureId: string,
    updates: Partial<Omit<ClientFeeStructure, 'id' | 'clientId' | 'createdBy' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onDeleteFeeStructure: (structureId: string) => Promise<void>;
  onCreateCreditNote: (params: {
    client: Client;
    invoice?: Invoice | null;
    creditNoteNumber: string;
    financialYear: string;
    issueDate: string;
    reason: string;
    baseAmount: number;
    gstAmount: number;
    applyToInvoice: boolean;
  }) => Promise<void>;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

function addBillingCycle(isoDate: string, cycle: BillingCycle): string {
  const dt = new Date(isoDate || new Date().toISOString().slice(0, 10));
  if (Number.isNaN(dt.getTime())) return new Date().toISOString().slice(0, 10);
  if (cycle === 'monthly') dt.setMonth(dt.getMonth() + 1);
  else if (cycle === 'quarterly') dt.setMonth(dt.getMonth() + 3);
  else if (cycle === 'yearly') dt.setFullYear(dt.getFullYear() + 1);
  return dt.toISOString().slice(0, 10);
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const CYCLE_LABELS: Record<BillingCycle, string> = {
  one_time: 'One-time',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

export function FeesBillingView({
  clients,
  invoices,
  feeStructures,
  creditNotes,
  firmSettings,
  onCreateInvoice,
  onRecordPayment,
  onSendReminder,
  onDeleteInvoice,
  onCreateFeeStructure,
  onUpdateFeeStructure,
  onDeleteFeeStructure,
  onCreateCreditNote,
  onNotify,
}: FeesBillingViewProps) {
  const [tab, setTab] = useState<BillingTab>('dashboard');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [fyFilter, setFyFilter] = useState<string>('ALL');
  const [busyId, setBusyId] = useState<string>('');
  const [generatingRecurring, setGeneratingRecurring] = useState(false);

  // Modals
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [paymentModalInvoice, setPaymentModalInvoice] = useState<Invoice | null>(null);
  const [showStructureModal, setShowStructureModal] = useState(false);
  const [showCreditNoteModal, setShowCreditNoteModal] = useState(false);

  // Create Invoice Form State
  const todayIso = new Date().toISOString().slice(0, 10);
  const defaultDueIso = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);
  const nextInvoiceNum = `${firmSettings?.invoicePrefix || 'LA/26-27/'}${String(invoices.length + 101).padStart(3, '0')}`;

  const [invClientId, setInvClientId] = useState('');
  const [invNumber, setInvNumber] = useState(nextInvoiceNum);
  const [invFy, setInvFy] = useState<string>(FINANCIAL_YEARS[0]);
  const [invIssueDate, setInvIssueDate] = useState(todayIso);
  const [invDueDate, setInvDueDate] = useState(defaultDueIso);
  const [invCycle, setInvCycle] = useState<BillingCycle>('one_time');
  const [invGstEnabled, setInvGstEnabled] = useState(true);
  const [invGstType, setInvGstType] = useState<GstType>('CGST_SGST');
  const [invGstRate, setInvGstRate] = useState<number>(firmSettings?.defaultGstRate ?? 18);
  const [invPlaceOfSupply, setInvPlaceOfSupply] = useState('Maharashtra');
  const [invNotes, setInvNotes] = useState('');
  const [invLines, setInvLines] = useState<InvoiceLineItem[]>([
    {
      id: generateSafeId('ln'),
      description: 'Monthly GST Return Filing (GSTR-1 & GSTR-3B) & Reconciliation',
      sacCode: '998221',
      quantity: 1,
      rate: 15000,
      taxableAmount: 15000,
      gstRate: 18,
    },
  ]);
  const [invErrors, setInvErrors] = useState<Record<string, string>>({});
  const [invSaving, setInvSaving] = useState(false);

  // Record Payment Modal State
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayIso);
  const [payMethod, setPayMethod] = useState('NEFT / RTGS');
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState('');
  const [paySaving, setPaySaving] = useState(false);

  // Fee Structure Modal State
  const [fsClientId, setFsClientId] = useState('');
  const [fsTitle, setFsTitle] = useState('');
  const [fsCategory, setFsCategory] = useState<ClientFeeStructure['serviceCategory']>('Retainer');
  const [fsCycle, setFsCycle] = useState<BillingCycle>('monthly');
  const [fsBaseFee, setFsBaseFee] = useState('15000');
  const [fsGstEnabled, setFsGstEnabled] = useState(true);
  const [fsGstRate, setFsGstRate] = useState('18');
  const [fsGstType, setFsGstType] = useState<GstType>('CGST_SGST');
  const [fsSac, setFsSac] = useState('998221');
  const [fsNextDate, setFsNextDate] = useState(todayIso);
  const [fsNotes, setFsNotes] = useState('');
  const [fsError, setFsError] = useState('');
  const [fsSaving, setFsSaving] = useState(false);

  // Credit Note Modal State
  const [cnClientId, setCnClientId] = useState('');
  const [cnInvoiceId, setCnInvoiceId] = useState('');
  const [cnNumber, setCnNumber] = useState(`CN/26-27/${String(creditNotes.length + 1).padStart(3, '0')}`);
  const [cnFy, setCnFy] = useState<string>(FINANCIAL_YEARS[0]);
  const [cnDate, setCnDate] = useState(todayIso);
  const [cnBase, setCnBase] = useState('');
  const [cnGst, setCnGst] = useState('');
  const [cnReason, setCnReason] = useState('');
  const [cnApplyToInv, setCnApplyToInv] = useState(true);
  const [cnError, setCnError] = useState('');
  const [cnSaving, setCnSaving] = useState(false);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const enrichedInvoices = useMemo(
    () =>
      invoices.map((inv) => {
        const credit = inv.creditAdjusted || 0;
        const netPayable = Math.max(0, inv.totalAmount - credit);
        const balance = Math.max(0, netPayable - inv.paidAmount);
        const dLeft = inv.dueDate ? daysUntil(inv.dueDate) : 0;
        const computedStatus: Invoice['status'] =
          balance <= 0.01
            ? 'paid'
            : dLeft < 0 && inv.status !== 'draft'
              ? 'overdue'
              : inv.paidAmount > 0
                ? 'partially_paid'
                : inv.status;
        return { ...inv, netPayable, balance, dLeft, computedStatus };
      }),
    [invoices]
  );

  const fyFilteredInvoices = useMemo(
    () => (fyFilter === 'ALL' ? enrichedInvoices : enrichedInvoices.filter((i) => i.financialYear === fyFilter)),
    [enrichedInvoices, fyFilter]
  );

  // Collection Dashboard Metrics & Aging
  const metrics = useMemo(() => {
    const grossBilled = fyFilteredInvoices.reduce((s, i) => s + i.totalAmount, 0);
    const totalCredits = fyFilteredInvoices.reduce((s, i) => s + (i.creditAdjusted || 0), 0);
    const netBilled = Math.max(0, grossBilled - totalCredits);
    const collected = fyFilteredInvoices.reduce((s, i) => s + i.paidAmount, 0);
    const outstanding = fyFilteredInvoices.reduce((s, i) => s + i.balance, 0);
    const overdueInvoices = fyFilteredInvoices.filter((i) => i.balance > 0.01 && i.dLeft < 0);
    const overdueAmount = overdueInvoices.reduce((s, i) => s + i.balance, 0);
    const collectionRate = netBilled > 0 ? Math.round((collected / netBilled) * 100) : 0;

    // Aging buckets
    let current = 0;
    let d1to30 = 0;
    let d31to60 = 0;
    let d60plus = 0;
    for (const inv of fyFilteredInvoices) {
      if (inv.balance <= 0.01) continue;
      if (inv.dLeft >= 0) current += inv.balance;
      else if (inv.dLeft >= -30) d1to30 += inv.balance;
      else if (inv.dLeft >= -60) d31to60 += inv.balance;
      else d60plus += inv.balance;
    }

    return {
      grossBilled,
      totalCredits,
      netBilled,
      collected,
      outstanding,
      overdueCount: overdueInvoices.length,
      overdueAmount,
      collectionRate,
      aging: { current, d1to30, d31to60, d60plus },
    };
  }, [fyFilteredInvoices]);

  const filteredTableInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return fyFilteredInvoices.filter((inv) => {
      if (statusFilter !== 'all' && inv.computedStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.clientName.toLowerCase().includes(q) ||
        inv.serviceDescription.toLowerCase().includes(q)
      );
    });
  }, [fyFilteredInvoices, statusFilter, search]);

  // Client-wise Fee Report
  const clientFeeReport = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        clientName: string;
        invoiceCount: number;
        grossBilled: number;
        creditNotes: number;
        collected: number;
        outstanding: number;
      }
    >();
    for (const inv of fyFilteredInvoices) {
      const existing = map.get(inv.clientId) || {
        id: inv.clientId,
        clientName: inv.clientName,
        invoiceCount: 0,
        grossBilled: 0,
        creditNotes: 0,
        collected: 0,
        outstanding: 0,
      };
      existing.invoiceCount += 1;
      existing.grossBilled += inv.totalAmount;
      existing.creditNotes += inv.creditAdjusted || 0;
      existing.collected += inv.paidAmount;
      existing.outstanding += inv.balance;
      map.set(inv.clientId, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.grossBilled - a.grossBilled);
  }, [fyFilteredInvoices]);

  // Monthly Revenue Report
  const monthlyRevenueReport = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        monthKey: string;
        invoicesIssued: number;
        taxableFees: number;
        gstAmount: number;
        grossBilled: number;
        collected: number;
      }
    >();
    for (const inv of fyFilteredInvoices) {
      const mKey = (inv.issueDate || '').slice(0, 7) || 'Unknown';
      const curr = map.get(mKey) || {
        id: mKey,
        monthKey: mKey,
        invoicesIssued: 0,
        taxableFees: 0,
        gstAmount: 0,
        grossBilled: 0,
        collected: 0,
      };
      curr.invoicesIssued += 1;
      curr.taxableFees += inv.subtotal;
      curr.gstAmount += inv.gstAmount;
      curr.grossBilled += inv.totalAmount;
      curr.collected += inv.paidAmount;
      map.set(mKey, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
  }, [fyFilteredInvoices]);

  const dueRecurringStructures = useMemo(
    () =>
      feeStructures.filter(
        (fs) =>
          fs.active &&
          fs.billingCycle !== 'one_time' &&
          fs.nextBillingDate &&
          fs.nextBillingDate <= todayIso
      ),
    [feeStructures, todayIso]
  );

  // Invoice Modal Line Calculations
  const invSubtotal = useMemo(
    () => invLines.reduce((s, ln) => s + Math.max(0, Number(ln.quantity || 0) * Number(ln.rate || 0)), 0),
    [invLines]
  );
  const invGstAmt = useMemo(() => {
    if (!invGstEnabled || invGstType === 'EXEMPT') return 0;
    return Math.round(invSubtotal * (invGstRate / 100) * 100) / 100;
  }, [invSubtotal, invGstEnabled, invGstType, invGstRate]);
  const invTotal = Math.round((invSubtotal + invGstAmt) * 100) / 100;

  const openCreateInvoiceModal = () => {
    const firstClient = clients[0];
    setInvClientId(firstClient?.id || '');
    setInvPlaceOfSupply(firstClient?.state || 'Maharashtra');
    setInvNumber(
      `${firmSettings?.invoicePrefix || 'LA/26-27/'}${String(invoices.length + 101).padStart(3, '0')}`
    );
    setInvIssueDate(todayIso);
    setInvDueDate(defaultDueIso);
    setInvGstEnabled(true);
    setInvGstRate(firmSettings?.defaultGstRate ?? 18);
    setInvGstType('CGST_SGST');
    setInvCycle('one_time');
    setInvNotes('');
    setInvErrors({});
    setInvLines([
      {
        id: generateSafeId('ln'),
        description: 'Monthly GST Filing & Compliance Advisory',
        sacCode: '998221',
        quantity: 1,
        rate: 15000,
        taxableAmount: 15000,
        gstRate: firmSettings?.defaultGstRate ?? 18,
      },
    ]);
    setShowInvoiceModal(true);
  };

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const targetClient = clientMap.get(invClientId);
    if (!targetClient) errs.client = 'Please select a client.';
    if (!invNumber.trim()) errs.invoiceNumber = 'Invoice number is required.';
    if (!invIssueDate) errs.issueDate = 'Issue date is required.';
    if (!invDueDate) errs.dueDate = 'Due date is required.';
    if (invDueDate && invIssueDate && invDueDate < invIssueDate) {
      errs.dueDate = 'Due date cannot be earlier than issue date.';
    }
    const validLines = invLines.filter((l) => l.description.trim() && Number(l.rate) > 0 && Number(l.quantity) > 0);
    if (validLines.length === 0) errs.lines = 'Add at least one billable line item with a positive rate.';

    setInvErrors(errs);
    if (Object.keys(errs).length > 0 || !targetClient) return;

    setInvSaving(true);
    try {
      const normalizedLines: InvoiceLineItem[] = validLines.map((l) => {
        const taxableAmount = Math.round(Number(l.quantity) * Number(l.rate) * 100) / 100;
        return {
          ...l,
          description: l.description.trim(),
          sacCode: l.sacCode.trim() || '998221',
          quantity: Number(l.quantity),
          rate: Number(l.rate),
          taxableAmount,
          gstRate: invGstEnabled && invGstType !== 'EXEMPT' ? invGstRate : 0,
        };
      });
      const summaryDesc =
        normalizedLines.length === 1
          ? normalizedLines[0].description
          : `${normalizedLines[0].description} (+${normalizedLines.length - 1} more)`;

      const cgstAmount =
        invGstEnabled && invGstType === 'CGST_SGST' ? Math.round((invGstAmt / 2) * 100) / 100 : 0;
      const sgstAmount =
        invGstEnabled && invGstType === 'CGST_SGST' ? Math.round((invGstAmt - cgstAmount) * 100) / 100 : 0;
      const igstAmount = invGstEnabled && invGstType === 'IGST' ? invGstAmt : 0;

      await onCreateInvoice(targetClient, {
        invoiceNumber: invNumber.trim(),
        financialYear: invFy,
        issueDate: invIssueDate,
        dueDate: invDueDate,
        serviceDescription: summaryDesc,
        lineItems: normalizedLines,
        gstEnabled: invGstEnabled && invGstType !== 'EXEMPT',
        gstRate: invGstEnabled && invGstType !== 'EXEMPT' ? invGstRate : 0,
        gstType: invGstEnabled ? invGstType : 'EXEMPT',
        cgstAmount,
        sgstAmount,
        igstAmount,
        clientGstin: targetClient.gstRegistrations?.[0]?.gstin || '',
        placeOfSupply: invPlaceOfSupply.trim() || targetClient.state || 'Maharashtra',
        billingCycle: invCycle,
        feeStructureId: '',
        subtotal: invSubtotal,
        gstAmount: invGstAmt,
        totalAmount: invTotal,
        creditAdjusted: 0,
        paidAmount: 0,
        payments: [],
        reminderCount: 0,
        lastReminderAt: '',
        notes: invNotes.trim(),
        status: 'unpaid',
        paymentMethod: '',
        paidDate: '',
      });
      setShowInvoiceModal(false);
    } finally {
      setInvSaving(false);
    }
  };

  const handleDownloadPdf = async (inv: Invoice) => {
    setBusyId(`pdf_${inv.id}`);
    try {
      const client = clientMap.get(inv.clientId) || null;
      await downloadInvoicePdf({
        invoice: inv as unknown as Record<string, unknown>,
        client: client as unknown as Record<string, unknown> | null,
        firm: firmSettings as unknown as Record<string, unknown> | null,
      });
      onNotify(`Downloaded PDF for ${inv.invoiceNumber}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'PDF download failed.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const handleOpenPaymentModal = (inv: Invoice) => {
    const remaining = Math.max(0, inv.totalAmount - (inv.creditAdjusted || 0) - inv.paidAmount);
    setPaymentModalInvoice(inv);
    setPayAmount(String(Math.round(remaining * 100) / 100));
    setPayDate(todayIso);
    setPayMethod('NEFT / RTGS');
    setPayRef('');
    setPayNote('');
    setPayError('');
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalInvoice) return;
    const amt = Number(payAmount);
    const remaining = Math.max(
      0,
      paymentModalInvoice.totalAmount -
        (paymentModalInvoice.creditAdjusted || 0) -
        paymentModalInvoice.paidAmount
    );
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayError('Enter a valid payment amount greater than zero.');
      return;
    }
    if (amt > remaining + 0.01) {
      setPayError(`Amount exceeds remaining balance (${formatCurrencyINR(remaining)}).`);
      return;
    }
    setPayError('');
    setPaySaving(true);
    try {
      await onRecordPayment(paymentModalInvoice, {
        amount: amt,
        date: payDate,
        method: payMethod,
        referenceNo: payRef.trim(),
        note: payNote.trim(),
      });
      setPaymentModalInvoice(null);
    } finally {
      setPaySaving(false);
    }
  };

  const handleSaveStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = clientMap.get(fsClientId);
    const fee = Number(fsBaseFee);
    if (!target) {
      setFsError('Please select a client.');
      return;
    }
    if (!fsTitle.trim()) {
      setFsError('Enter a retainer or fee structure title.');
      return;
    }
    if (!Number.isFinite(fee) || fee <= 0) {
      setFsError('Base fee must be greater than zero.');
      return;
    }
    setFsError('');
    setFsSaving(true);
    try {
      await onCreateFeeStructure(target, {
        title: fsTitle.trim(),
        serviceCategory: fsCategory,
        billingCycle: fsCycle,
        baseFee: fee,
        gstEnabled: fsGstEnabled && fsGstType !== 'EXEMPT',
        gstRate: fsGstEnabled && fsGstType !== 'EXEMPT' ? Number(fsGstRate) || 18 : 0,
        gstType: fsGstEnabled ? fsGstType : 'EXEMPT',
        sacCode: fsSac.trim() || '998221',
        nextBillingDate: fsNextDate || todayIso,
        autoGenerateReminder: true,
        active: true,
        notes: fsNotes.trim(),
      });
      setShowStructureModal(false);
    } finally {
      setFsSaving(false);
    }
  };

  const handleGenerateFromStructure = async (structures: ClientFeeStructure[]) => {
    if (structures.length === 0) return;
    setGeneratingRecurring(true);
    try {
      let generated = 0;
      const prefix = firmSettings?.invoicePrefix || 'LA/26-27/';
      for (const st of structures) {
        const client = clientMap.get(st.clientId);
        if (!client) continue;
        const gstAmt =
          st.gstEnabled && st.gstType !== 'EXEMPT'
            ? Math.round(st.baseFee * (st.gstRate / 100) * 100) / 100
            : 0;
        const total = Math.round((st.baseFee + gstAmt) * 100) / 100;
        const cgst = st.gstType === 'CGST_SGST' ? Math.round((gstAmt / 2) * 100) / 100 : 0;
        const sgst = st.gstType === 'CGST_SGST' ? Math.round((gstAmt - cgst) * 100) / 100 : 0;
        const igst = st.gstType === 'IGST' ? gstAmt : 0;
        const invNo = `${prefix}${String(invoices.length + 101 + generated).padStart(3, '0')}`;
        const due = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);

        await onCreateInvoice(client, {
          invoiceNumber: invNo,
          financialYear: FINANCIAL_YEARS[0],
          issueDate: todayIso,
          dueDate: due,
          serviceDescription: `${st.title} (${CYCLE_LABELS[st.billingCycle]} Billing)`,
          lineItems: [
            {
              id: generateSafeId('ln'),
              description: st.title,
              sacCode: st.sacCode || '998221',
              quantity: 1,
              rate: st.baseFee,
              taxableAmount: st.baseFee,
              gstRate: st.gstEnabled ? st.gstRate : 0,
            },
          ],
          gstEnabled: st.gstEnabled,
          gstRate: st.gstRate,
          gstType: st.gstType,
          cgstAmount: cgst,
          sgstAmount: sgst,
          igstAmount: igst,
          clientGstin: client.gstRegistrations?.[0]?.gstin || '',
          placeOfSupply: client.state || 'Maharashtra',
          billingCycle: st.billingCycle,
          feeStructureId: st.id,
          subtotal: st.baseFee,
          gstAmount: gstAmt,
          totalAmount: total,
          creditAdjusted: 0,
          paidAmount: 0,
          payments: [],
          reminderCount: 0,
          lastReminderAt: '',
          notes: st.notes || '',
          status: 'unpaid',
          paymentMethod: '',
          paidDate: '',
        });

        if (st.billingCycle !== 'one_time') {
          await onUpdateFeeStructure(st.id, {
            nextBillingDate: addBillingCycle(st.nextBillingDate || todayIso, st.billingCycle),
          });
        }
        generated += 1;
      }
      onNotify(`Generated ${generated} recurring invoice${generated === 1 ? '' : 's'}.`);
    } finally {
      setGeneratingRecurring(false);
    }
  };

  const handleSaveCreditNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetClient = clientMap.get(cnClientId);
    const baseAmt = Number(cnBase);
    const gstAmt = Number(cnGst || 0);
    if (!targetClient) {
      setCnError('Select a client.');
      return;
    }
    if (!cnNumber.trim() || !cnReason.trim()) {
      setCnError('Credit note number and adjustment reason are required.');
      return;
    }
    if (!Number.isFinite(baseAmt) || baseAmt <= 0) {
      setCnError('Enter a positive base credit amount.');
      return;
    }
    setCnError('');
    setCnSaving(true);
    try {
      const linkedInv = invoices.find((i) => i.id === cnInvoiceId) || null;
      await onCreateCreditNote({
        client: targetClient,
        invoice: linkedInv,
        creditNoteNumber: cnNumber.trim(),
        financialYear: cnFy,
        issueDate: cnDate,
        reason: cnReason.trim(),
        baseAmount: baseAmt,
        gstAmount: Math.max(0, gstAmt),
        applyToInvoice: cnApplyToInv && Boolean(linkedInv),
      });
      setShowCreditNoteModal(false);
    } finally {
      setCnSaving(false);
    }
  };

  type EnrichedInvoice = (typeof enrichedInvoices)[number];

  const invoiceColumns: ColumnDef<EnrichedInvoice>[] = [
    {
      key: 'invoiceNumber',
      header: 'Invoice & Client',
      sortable: true,
      sortValue: (r) => r.invoiceNumber,
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-900">
            {r.invoiceNumber}
            {r.billingCycle && r.billingCycle !== 'one_time' && (
              <span className="ml-2 font-sans font-normal text-slate-500">
                · {CYCLE_LABELS[r.billingCycle]}
              </span>
            )}
          </div>
          <div className="text-sm font-medium text-slate-900">{r.clientName}</div>
          <div className="text-xs text-slate-500 truncate max-w-xs">{r.serviceDescription}</div>
        </div>
      ),
    },
    {
      key: 'dueDate',
      header: 'Issued / Due',
      sortable: true,
      sortValue: (r) => r.dueDate,
      render: (r) => (
        <div className="font-mono tabular-nums text-xs">
          <div className="text-slate-600">{formatDateShort(r.issueDate)}</div>
          <div className={r.balance > 0.01 && r.dLeft < 0 ? 'text-red-700 font-semibold' : 'text-slate-500'}>
            Due {formatDateShort(r.dueDate)}
          </div>
        </div>
      ),
    },
    {
      key: 'gst',
      header: 'Taxable + GST',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.totalAmount,
      render: (r) => (
        <div className="font-mono tabular-nums text-xs">
          <div className="font-semibold text-slate-900">{formatCurrencyINR(r.totalAmount)}</div>
          <div className="text-slate-500">
            {r.gstAmount > 0
              ? `Base ${formatCurrencyINR(r.subtotal)} + GST ${formatCurrencyINR(r.gstAmount)}`
              : 'GST Exempt'}
          </div>
        </div>
      ),
    },
    {
      key: 'balance',
      header: 'Paid / Balance',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.balance,
      render: (r) => (
        <div className="font-mono tabular-nums text-xs">
          <div className="text-emerald-700">Paid {formatCurrencyINR(r.paidAmount)}</div>
          {(r.creditAdjusted || 0) > 0 && (
            <div className="text-teal-700">CN -{formatCurrencyINR(r.creditAdjusted || 0)}</div>
          )}
          <div className={r.balance > 0.01 ? 'font-semibold text-amber-800' : 'text-slate-400'}>
            Bal {formatCurrencyINR(r.balance)}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => r.computedStatus,
      render: (r) => (
        <div className="text-xs">
          <span className={getStatusTextClass(r.computedStatus)}>
            {formatStatusLabel(r.computedStatus)}
          </span>
          {(r.reminderCount || 0) > 0 && (
            <div className="text-[11px] text-slate-400 mt-0.5">
              {r.reminderCount} reminder{r.reminderCount === 1 ? '' : 's'}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          {r.balance > 0.01 && (
            <>
              <button
                type="button"
                onClick={() => handleOpenPaymentModal(r)}
                className="px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 cursor-pointer whitespace-nowrap"
              >
                Record Payment
              </button>
              <button
                type="button"
                disabled={busyId === `rem_${r.id}`}
                onClick={async () => {
                  setBusyId(`rem_${r.id}`);
                  try {
                    await onSendReminder(r, clientMap.get(r.clientId));
                  } finally {
                    setBusyId('');
                  }
                }}
                title="Send payment reminder"
                className="p-1.5 text-slate-600 hover:text-amber-800 border border-slate-200 rounded hover:bg-amber-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            disabled={busyId === `pdf_${r.id}`}
            onClick={() => handleDownloadPdf(r)}
            title="Download GST PDF Invoice"
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            type="button"
            onClick={() => onDeleteInvoice(r.id)}
            title="Delete invoice"
            className="p-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];

  const structureColumns: ColumnDef<ClientFeeStructure>[] = [
    {
      key: 'clientName',
      header: 'Client & Retainer',
      sortable: true,
      sortValue: (r) => r.clientName,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.clientName}</div>
          <div className="text-xs text-slate-500">
            {r.title} · {r.serviceCategory} · SAC {r.sacCode}
          </div>
        </div>
      ),
    },
    {
      key: 'billingCycle',
      header: 'Cycle',
      sortable: true,
      sortValue: (r) => r.billingCycle,
      render: (r) => <span className="text-xs text-slate-700">{CYCLE_LABELS[r.billingCycle]}</span>,
    },
    {
      key: 'baseFee',
      header: 'Fee + GST',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.baseFee,
      render: (r) => (
        <div className="font-mono tabular-nums text-xs">
          <div className="font-semibold text-slate-900">{formatCurrencyINR(r.baseFee)}</div>
          <div className="text-slate-500">
            {r.gstEnabled ? `${r.gstRate}% ${r.gstType.replace('_', '+')}` : 'GST Exempt'}
          </div>
        </div>
      ),
    },
    {
      key: 'nextBillingDate',
      header: 'Next Billing',
      sortable: true,
      sortValue: (r) => r.nextBillingDate,
      render: (r) => (
        <span
          className={`font-mono tabular-nums text-xs ${
            r.active && r.nextBillingDate <= todayIso ? 'text-amber-800 font-semibold' : 'text-slate-600'
          }`}
        >
          {formatDateShort(r.nextBillingDate)}
        </span>
      ),
    },
    {
      key: 'active',
      header: 'Status',
      render: (r) => (
        <span className={`text-xs font-medium ${r.active ? 'text-emerald-700' : 'text-slate-400'}`}>
          {r.active ? 'Active' : 'Paused'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            disabled={!r.active || generatingRecurring}
            onClick={() => handleGenerateFromStructure([r])}
            className="px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
          >
            Bill Now
          </button>
          <button
            type="button"
            onClick={() => onUpdateFeeStructure(r.id, { active: !r.active })}
            className="px-2 py-1 text-xs text-slate-600 border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
          >
            {r.active ? 'Pause' : 'Resume'}
          </button>
          <button
            type="button"
            onClick={() => onDeleteFeeStructure(r.id)}
            className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];

  const creditNoteColumns: ColumnDef<CreditNote>[] = [
    {
      key: 'creditNoteNumber',
      header: 'Credit Note #',
      sortable: true,
      sortValue: (r) => r.creditNoteNumber,
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-900">{r.creditNoteNumber}</div>
          <div className="text-xs text-slate-500">FY {r.financialYear}</div>
        </div>
      ),
    },
    {
      key: 'clientName',
      header: 'Client & Linked Invoice',
      sortable: true,
      sortValue: (r) => r.clientName,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.clientName}</div>
          <div className="text-xs text-slate-500 font-mono">
            {r.invoiceNumber ? `Against ${r.invoiceNumber}` : 'Unlinked adjustment'}
          </div>
        </div>
      ),
    },
    {
      key: 'reason',
      header: 'Adjustment Reason',
      render: (r) => <span className="text-xs text-slate-600">{r.reason}</span>,
    },
    {
      key: 'issueDate',
      header: 'Date',
      sortable: true,
      sortValue: (r) => r.issueDate,
      render: (r) => <span className="font-mono text-xs text-slate-600">{formatDateShort(r.issueDate)}</span>,
    },
    {
      key: 'totalCredit',
      header: 'Total Credit',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.totalCredit,
      render: (r) => (
        <div className="font-mono tabular-nums text-xs">
          <div className="font-semibold text-teal-800">{formatCurrencyINR(r.totalCredit)}</div>
          <div className="text-slate-500">
            Base {formatCurrencyINR(r.baseAmount)} + GST {formatCurrencyINR(r.gstAmount)}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <span className="text-xs font-medium capitalize text-emerald-700">{r.status}</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Fees, Invoices &amp; Collections
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            GST-enabled fee billing, custom client retainers, partial payments, credit notes, PDF invoices, and revenue reports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter billing by financial year"
            value={fyFilter}
            onChange={(e) => setFyFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md cursor-pointer"
          >
            <option value="ALL">All Financial Years</option>
            {FINANCIAL_YEARS.map((fy) => (
              <option key={fy} value={fy}>
                FY {fy}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={clients.length === 0}
            onClick={openCreateInvoiceModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New GST Invoice
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="border-b border-slate-200 flex items-center gap-6 overflow-x-auto">
        {(
          [
            { id: 'dashboard', label: 'Collection Dashboard', icon: ReceiptIndianRupee },
            { id: 'invoices', label: `Invoices (${fyFilteredInvoices.length})`, icon: CreditCard },
            { id: 'structures', label: `Fee Structures & Recurring (${feeStructures.length})`, icon: Repeat },
            { id: 'credit_notes', label: `Credit Notes (${creditNotes.length})`, icon: FileMinus },
            { id: 'reports', label: 'Client & Revenue Reports', icon: BarChart3 },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-teal-700 text-teal-800'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: COLLECTION DASHBOARD */}
      {tab === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">Net Billed (After Credit Notes)</div>
              <div className="font-mono tabular-nums text-2xl font-semibold text-slate-950 mt-2">
                {formatCurrencyINR(metrics.netBilled)}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Gross {formatCurrencyINR(metrics.grossBilled)} · Credits {formatCurrencyINR(metrics.totalCredits)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">Total Collected</div>
              <div className="font-mono tabular-nums text-2xl font-semibold text-emerald-700 mt-2">
                {formatCurrencyINR(metrics.collected)}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {metrics.collectionRate}% collection efficiency
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">Outstanding Receivables</div>
              <div className="font-mono tabular-nums text-2xl font-semibold text-amber-800 mt-2">
                {formatCurrencyINR(metrics.outstanding)}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Across {fyFilteredInvoices.filter((i) => i.balance > 0.01).length} open invoices
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">Overdue Balance</div>
              <div className="font-mono tabular-nums text-2xl font-semibold text-red-700 mt-2">
                {formatCurrencyINR(metrics.overdueAmount)}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {metrics.overdueCount} past-due invoice{metrics.overdueCount === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          {/* Receivables Aging Strip */}
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h2 className="font-display text-sm font-semibold text-slate-900 mb-4">
              Receivables Aging Analysis
            </h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Not Due Yet', val: metrics.aging.current, tone: 'text-slate-900' },
                { label: '1 – 30 Days Overdue', val: metrics.aging.d1to30, tone: 'text-amber-800' },
                { label: '31 – 60 Days Overdue', val: metrics.aging.d31to60, tone: 'text-orange-800' },
                { label: '60+ Days Overdue', val: metrics.aging.d60plus, tone: 'text-red-700' },
              ].map((b) => (
                <div key={b.label} className="p-3.5 rounded-md bg-slate-50 border border-slate-200/80">
                  <div className="text-xs text-slate-500">{b.label}</div>
                  <div className={`font-mono tabular-nums text-lg font-semibold mt-1 ${b.tone}`}>
                    {formatCurrencyINR(b.val)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Actionable Outstanding Balances Queue */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Open &amp; Overdue Collections Queue
              </h2>
              {dueRecurringStructures.length > 0 && (
                <button
                  type="button"
                  disabled={generatingRecurring}
                  onClick={() => handleGenerateFromStructure(dueRecurringStructures)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Generate {dueRecurringStructures.length} Due Recurring Bill
                  {dueRecurringStructures.length === 1 ? '' : 's'}
                </button>
              )}
            </div>
            <DataTable
              data={fyFilteredInvoices.filter((i) => i.balance > 0.01)}
              columns={invoiceColumns}
              defaultSortKey="dueDate"
              defaultSortDir="asc"
              emptyTitle="All invoices collected"
              emptyDescription="No outstanding fee invoices for this financial year."
            />
          </div>
        </div>
      )}

      {/* TAB 2: INVOICES */}
      {tab === 'invoices' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice number, client, or service..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
            <select
              aria-label="Filter invoices by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="unpaid">Unpaid</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="overdue">Overdue</option>
              <option value="paid">Paid</option>
              <option value="draft">Draft</option>
            </select>
          </div>

          <DataTable
            data={filteredTableInvoices}
            columns={invoiceColumns}
            defaultSortKey="dueDate"
            defaultSortDir="desc"
            emptyTitle="No invoices match your filters"
            emptyDescription="Create a GST-enabled fee invoice or adjust your search criteria."
            emptyAction={
              <button
                type="button"
                disabled={clients.length === 0}
                onClick={openCreateInvoiceModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Create First GST Invoice
              </button>
            }
          />
        </div>
      )}

      {/* TAB 3: FEE STRUCTURES & RECURRING BILLING */}
      {tab === 'structures' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Define custom monthly, quarterly, or annual retainer fee structures per client and generate recurring GST invoices in one click.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {dueRecurringStructures.length > 0 && (
                <button
                  type="button"
                  disabled={generatingRecurring}
                  onClick={() => handleGenerateFromStructure(dueRecurringStructures)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  <Repeat className="w-3.5 h-3.5" />
                  {generatingRecurring
                    ? 'Generating...'
                    : `Run Due Recurring Billing (${dueRecurringStructures.length})`}
                </button>
              )}
              <button
                type="button"
                disabled={clients.length === 0}
                onClick={() => {
                  setFsClientId(clients[0]?.id || '');
                  setFsTitle('');
                  setFsBaseFee('15000');
                  setFsNextDate(todayIso);
                  setFsError('');
                  setShowStructureModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Fee Structure
              </button>
            </div>
          </div>

          <DataTable
            data={feeStructures}
            columns={structureColumns}
            defaultSortKey="nextBillingDate"
            defaultSortDir="asc"
            emptyTitle="No custom fee structures configured"
            emptyDescription="Set up client-specific monthly GST retainers, quarterly TDS billing, or annual audit fee schedules."
          />
        </div>
      )}

      {/* TAB 4: CREDIT NOTES & ADJUSTMENTS */}
      {tab === 'credit_notes' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Issue GST credit notes or fee waivers and automatically adjust linked invoice receivables.
            </p>
            <button
              type="button"
              disabled={clients.length === 0}
              onClick={() => {
                const first = clients[0];
                setCnClientId(first?.id || '');
                setCnInvoiceId('');
                setCnNumber(`CN/26-27/${String(creditNotes.length + 1).padStart(3, '0')}`);
                setCnDate(todayIso);
                setCnBase('');
                setCnGst('');
                setCnReason('');
                setCnApplyToInv(true);
                setCnError('');
                setShowCreditNoteModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Issue Credit Note
            </button>
          </div>

          <DataTable
            data={creditNotes}
            columns={creditNoteColumns}
            defaultSortKey="issueDate"
            defaultSortDir="desc"
            emptyTitle="No credit notes issued"
            emptyDescription="Issue a credit note when adjusting billed fees, GST corrections, or scope discounts."
          />
        </div>
      )}

      {/* TAB 5: CLIENT-WISE FEE REPORTS & REVENUE REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Client-wise Fee &amp; Collection Report ({fyFilter === 'ALL' ? 'All FY' : `FY ${fyFilter}`})
              </h2>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `Client_Fee_Report_${fyFilter}.csv`,
                    ['Client', 'Invoices', 'Gross Billed', 'Credit Notes', 'Collected', 'Outstanding'],
                    clientFeeReport.map((r) => [
                      r.clientName,
                      r.invoiceCount,
                      r.grossBilled,
                      r.creditNotes,
                      r.collected,
                      r.outstanding,
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export Client Report CSV
              </button>
            </div>
            <DataTable
              data={clientFeeReport}
              columns={[
                {
                  key: 'clientName',
                  header: 'Client',
                  sortable: true,
                  sortValue: (r) => r.clientName,
                  render: (r) => <span className="font-medium text-slate-900">{r.clientName}</span>,
                },
                {
                  key: 'invoiceCount',
                  header: 'Invoices',
                  align: 'right',
                  sortable: true,
                  sortValue: (r) => r.invoiceCount,
                  render: (r) => <span className="font-mono tabular-nums">{r.invoiceCount}</span>,
                },
                {
                  key: 'grossBilled',
                  header: 'Gross Billed',
                  align: 'right',
                  sortable: true,
                  sortValue: (r) => r.grossBilled,
                  render: (r) => <span className="font-mono tabular-nums">{formatCurrencyINR(r.grossBilled)}</span>,
                },
                {
                  key: 'creditNotes',
                  header: 'Credits',
                  align: 'right',
                  sortable: true,
                  sortValue: (r) => r.creditNotes,
                  render: (r) => <span className="font-mono tabular-nums text-teal-700">{formatCurrencyINR(r.creditNotes)}</span>,
                },
                {
                  key: 'collected',
                  header: 'Collected',
                  align: 'right',
                  sortable: true,
                  sortValue: (r) => r.collected,
                  render: (r) => <span className="font-mono tabular-nums text-emerald-700">{formatCurrencyINR(r.collected)}</span>,
                },
                {
                  key: 'outstanding',
                  header: 'Outstanding',
                  align: 'right',
                  sortable: true,
                  sortValue: (r) => r.outstanding,
                  render: (r) => (
                    <span className={`font-mono tabular-nums font-semibold ${r.outstanding > 0 ? 'text-amber-800' : 'text-slate-400'}`}>
                      {formatCurrencyINR(r.outstanding)}
                    </span>
                  ),
                },
              ]}
              defaultSortKey="grossBilled"
              defaultSortDir="desc"
              emptyTitle="No client billing data"
              emptyDescription="Issue invoices to generate client-wise fee reports."
            />
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Monthly Revenue &amp; GST Register
              </h2>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `Monthly_Revenue_Report_${fyFilter}.csv`,
                    ['Month', 'Invoices Issued', 'Taxable Fees', 'GST Amount', 'Gross Billed', 'Cash Collected'],
                    monthlyRevenueReport.map((r) => [
                      r.monthKey,
                      r.invoicesIssued,
                      r.taxableFees,
                      r.gstAmount,
                      r.grossBilled,
                      r.collected,
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export Revenue CSV
              </button>
            </div>
            <DataTable
              data={monthlyRevenueReport}
              columns={[
                {
                  key: 'monthKey',
                  header: 'Billing Month',
                  sortable: true,
                  sortValue: (r) => r.monthKey,
                  render: (r) => <span className="font-mono font-medium text-slate-900">{r.monthKey}</span>,
                },
                {
                  key: 'invoicesIssued',
                  header: 'Invoices',
                  align: 'right',
                  sortable: true,
                  sortValue: (r) => r.invoicesIssued,
                  render: (r) => <span className="font-mono tabular-nums">{r.invoicesIssued}</span>,
                },
                {
                  key: 'taxableFees',
                  header: 'Taxable Fees',
                  align: 'right',
                  sortable: true,
                  sortValue: (r) => r.taxableFees,
                  render: (r) => <span className="font-mono tabular-nums">{formatCurrencyINR(r.taxableFees)}</span>,
                },
                {
                  key: 'gstAmount',
                  header: 'GST Billed',
                  align: 'right',
                  sortable: true,
                  sortValue: (r) => r.gstAmount,
                  render: (r) => <span className="font-mono tabular-nums text-slate-600">{formatCurrencyINR(r.gstAmount)}</span>,
                },
                {
                  key: 'grossBilled',
                  header: 'Gross Billed',
                  align: 'right',
                  sortable: true,
                  sortValue: (r) => r.grossBilled,
                  render: (r) => <span className="font-mono tabular-nums font-semibold text-slate-900">{formatCurrencyINR(r.grossBilled)}</span>,
                },
                {
                  key: 'collected',
                  header: 'Collected',
                  align: 'right',
                  sortable: true,
                  sortValue: (r) => r.collected,
                  render: (r) => <span className="font-mono tabular-nums text-emerald-700">{formatCurrencyINR(r.collected)}</span>,
                },
              ]}
              defaultSortKey="monthKey"
              defaultSortDir="desc"
              emptyTitle="No revenue recorded yet"
              emptyDescription="Monthly fee and GST revenue breakdown will appear as invoices are issued."
            />
          </div>
        </div>
      )}

      {/* MODAL 1: CREATE PROFESSIONAL GST INVOICE */}
      {showInvoiceModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Create Professional GST Fee Invoice
              </h2>
              <button type="button" onClick={() => setShowInvoiceModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form noValidate onSubmit={handleSaveInvoice} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Client *</label>
                  <select
                    value={invClientId}
                    onChange={(e) => {
                      setInvClientId(e.target.value);
                      const c = clientMap.get(e.target.value);
                      if (c?.state) setInvPlaceOfSupply(c.state);
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Select client...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.clientCode})
                      </option>
                    ))}
                  </select>
                  {invErrors.client && <p className="text-xs text-red-700 mt-1">{invErrors.client}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Number *</label>
                  <input
                    type="text"
                    value={invNumber}
                    onChange={(e) => setInvNumber(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                  {invErrors.invoiceNumber && <p className="text-xs text-red-700 mt-1">{invErrors.invoiceNumber}</p>}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Financial Year</label>
                  <select
                    value={invFy}
                    onChange={(e) => setInvFy(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    {FINANCIAL_YEARS.map((fy) => (
                      <option key={fy} value={fy}>
                        FY {fy}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Billing Cycle</label>
                  <select
                    value={invCycle}
                    onChange={(e) => setInvCycle(e.target.value as BillingCycle)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="one_time">One-time Engagement</option>
                    <option value="monthly">Monthly Retainer</option>
                    <option value="quarterly">Quarterly Retainer</option>
                    <option value="yearly">Annual Assignment</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Issue Date *</label>
                  <input
                    type="date"
                    value={invIssueDate}
                    onChange={(e) => setInvIssueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Due Date *</label>
                  <input
                    type="date"
                    value={invDueDate}
                    onChange={(e) => setInvDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  {invErrors.dueDate && <p className="text-xs text-red-700 mt-1">{invErrors.dueDate}</p>}
                </div>
              </div>

              {/* GST Settings */}
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer pb-2">
                  <input
                    type="checkbox"
                    checked={invGstEnabled}
                    onChange={(e) => setInvGstEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  Enable GST Billing
                </label>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">GST Type</label>
                  <select
                    disabled={!invGstEnabled}
                    value={invGstType}
                    onChange={(e) => setInvGstType(e.target.value as GstType)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <option value="CGST_SGST">CGST + SGST (Intra-State)</option>
                    <option value="IGST">IGST (Inter-State)</option>
                    <option value="EXEMPT">Exempt / Zero-Rated</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">GST Rate %</label>
                  <select
                    disabled={!invGstEnabled || invGstType === 'EXEMPT'}
                    value={invGstRate}
                    onChange={(e) => setInvGstRate(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <option value={18}>18% (CA Services)</option>
                    <option value={12}>12%</option>
                    <option value={5}>5%</option>
                    <option value={0}>0%</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Place of Supply</label>
                  <input
                    type="text"
                    value={invPlaceOfSupply}
                    onChange={(e) => setInvPlaceOfSupply(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  />
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">Fee Line Items</span>
                  <button
                    type="button"
                    onClick={() =>
                      setInvLines((prev) => [
                        ...prev,
                        {
                          id: generateSafeId('ln'),
                          description: '',
                          sacCode: '998221',
                          quantity: 1,
                          rate: 5000,
                          taxableAmount: 5000,
                          gstRate: invGstRate,
                        },
                      ])
                    }
                    className="text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                  >
                    + Add Line Item
                  </button>
                </div>
                {invLines.map((ln, idx) => (
                  <div key={ln.id} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      placeholder="Service description"
                      value={ln.description}
                      onChange={(e) =>
                        setInvLines((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x))
                        )
                      }
                      className="col-span-6 px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                    />
                    <input
                      type="text"
                      placeholder="SAC"
                      value={ln.sacCode}
                      onChange={(e) =>
                        setInvLines((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, sacCode: e.target.value } : x))
                        )
                      }
                      className="col-span-2 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded"
                    />
                    <input
                      type="number"
                      min={1}
                      value={ln.quantity}
                      onChange={(e) =>
                        setInvLines((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, quantity: Number(e.target.value) } : x))
                        )
                      }
                      className="col-span-1 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded text-right"
                    />
                    <input
                      type="number"
                      min={0}
                      value={ln.rate}
                      onChange={(e) =>
                        setInvLines((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, rate: Number(e.target.value) } : x))
                        )
                      }
                      className="col-span-2 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded text-right"
                    />
                    <button
                      type="button"
                      disabled={invLines.length <= 1}
                      onClick={() => setInvLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="col-span-1 p-1.5 text-slate-400 hover:text-red-700 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {invErrors.lines && <p className="text-xs text-red-700">{invErrors.lines}</p>}
              </div>

              {/* Totals Preview */}
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                <div className="flex justify-between text-slate-600">
                  <span>Taxable Subtotal</span>
                  <span className="font-mono tabular-nums">{formatCurrencyINR(invSubtotal)}</span>
                </div>
                {invGstEnabled && invGstType === 'CGST_SGST' && (
                  <>
                    <div className="flex justify-between text-slate-600">
                      <span>CGST ({invGstRate / 2}%)</span>
                      <span className="font-mono tabular-nums">{formatCurrencyINR(invGstAmt / 2)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>SGST ({invGstRate / 2}%)</span>
                      <span className="font-mono tabular-nums">{formatCurrencyINR(invGstAmt - invGstAmt / 2)}</span>
                    </div>
                  </>
                )}
                {invGstEnabled && invGstType === 'IGST' && (
                  <div className="flex justify-between text-slate-600">
                    <span>IGST ({invGstRate}%)</span>
                    <span className="font-mono tabular-nums">{formatCurrencyINR(invGstAmt)}</span>
                  </div>
                )}
                <div className="flex justify-between font-semibold text-sm text-slate-950 pt-1.5 border-t border-slate-200">
                  <span>Grand Total</span>
                  <span className="font-mono tabular-nums">{formatCurrencyINR(invTotal)}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Notes (Optional)</label>
                <input
                  type="text"
                  value={invNotes}
                  onChange={(e) => setInvNotes(e.target.value)}
                  placeholder="Payment terms, engagement letter reference, or TDS note..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowInvoiceModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={invSaving}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {invSaving ? 'Issuing Invoice...' : 'Issue GST Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: RECORD PARTIAL OR FULL PAYMENT */}
      {paymentModalInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Record Payment — {paymentModalInvoice.invoiceNumber}
              </h2>
              <button type="button" onClick={() => setPaymentModalInvoice(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form noValidate onSubmit={handleSubmitPayment} className="p-6 space-y-4">
              <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Client</span>
                  <span className="font-medium text-slate-900">{paymentModalInvoice.clientName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Net Invoice Total</span>
                  <span className="font-mono">{formatCurrencyINR(paymentModalInvoice.totalAmount - (paymentModalInvoice.creditAdjusted || 0))}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Already Paid</span>
                  <span className="font-mono text-emerald-700">{formatCurrencyINR(paymentModalInvoice.paidAmount)}</span>
                </div>
                <div className="flex justify-between font-semibold">
                  <span className="text-slate-700">Remaining Balance</span>
                  <span className="font-mono text-amber-800">
                    {formatCurrencyINR(
                      Math.max(
                        0,
                        paymentModalInvoice.totalAmount -
                          (paymentModalInvoice.creditAdjusted || 0) -
                          paymentModalInvoice.paidAmount
                      )
                    )}
                  </span>
                </div>
              </div>

              {(paymentModalInvoice.payments || []).length > 0 && (
                <div className="text-xs space-y-1">
                  <div className="font-medium text-slate-600">Previous Installments</div>
                  <div className="max-h-24 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-md">
                    {paymentModalInvoice.payments!.map((p) => (
                      <div key={p.id} className="px-2.5 py-1.5 flex justify-between">
                        <span className="text-slate-600">
                          {formatDateShort(p.date)} · {p.method}
                        </span>
                        <span className="font-mono font-medium text-emerald-700">
                          {formatCurrencyINR(p.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Amount Received (INR) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Payment Date</label>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Payment Mode</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="NEFT / RTGS">NEFT / RTGS</option>
                    <option value="UPI">UPI</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Card">Card</option>
                    <option value="TDS Adjustment">TDS 194J Adjustment</option>
                    <option value="Cash">Cash</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">UTR / Ref No.</label>
                  <input
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="UTR / Cheque #"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="e.g. Partial payment 1st installment / net of 10% TDS"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              {payError && <p className="text-xs text-red-700">{payError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPaymentModalInvoice(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={paySaving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {paySaving ? 'Recording...' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: ADD CLIENT FEE STRUCTURE */}
      {showStructureModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Add Custom Client Fee Structure
              </h2>
              <button type="button" onClick={() => setShowStructureModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form noValidate onSubmit={handleSaveStructure} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Client *</label>
                  <select
                    value={fsClientId}
                    onChange={(e) => setFsClientId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Select client...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Service Category</label>
                  <select
                    value={fsCategory}
                    onChange={(e) => setFsCategory(e.target.value as ClientFeeStructure['serviceCategory'])}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    {(['Retainer', 'GST', 'TDS', 'ITR', 'Audit', 'ROC', 'Advisory'] as const).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Fee Plan Title *</label>
                <input
                  type="text"
                  value={fsTitle}
                  onChange={(e) => setFsTitle(e.target.value)}
                  placeholder="e.g. Monthly GST + Accounting Retainer"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Cycle</label>
                  <select
                    value={fsCycle}
                    onChange={(e) => setFsCycle(e.target.value as BillingCycle)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="yearly">Yearly</option>
                    <option value="one_time">One-time</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Base Fee (INR) *</label>
                  <input
                    type="number"
                    value={fsBaseFee}
                    onChange={(e) => setFsBaseFee(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Next Billing Date</label>
                  <input
                    type="date"
                    value={fsNextDate}
                    onChange={(e) => setFsNextDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 items-end">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 pb-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fsGstEnabled}
                    onChange={(e) => setFsGstEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  GST Applicable
                </label>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">GST Type</label>
                  <select
                    disabled={!fsGstEnabled}
                    value={fsGstType}
                    onChange={(e) => setFsGstType(e.target.value as GstType)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <option value="CGST_SGST">CGST + SGST</option>
                    <option value="IGST">IGST</option>
                    <option value="EXEMPT">Exempt</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">SAC Code</label>
                  <input
                    type="text"
                    value={fsSac}
                    onChange={(e) => setFsSac(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">GST Rate %</label>
                  <input
                    type="number"
                    disabled={!fsGstEnabled}
                    value={fsGstRate}
                    onChange={(e) => setFsGstRate(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                  <input
                    type="text"
                    value={fsNotes}
                    onChange={(e) => setFsNotes(e.target.value)}
                    placeholder="Retainer scope notes"
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              {fsError && <p className="text-xs text-red-700">{fsError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowStructureModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={fsSaving}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {fsSaving ? 'Saving...' : 'Save Fee Structure'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: ISSUE CREDIT NOTE */}
      {showCreditNoteModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Issue Credit Note &amp; Fee Adjustment
              </h2>
              <button type="button" onClick={() => setShowCreditNoteModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form noValidate onSubmit={handleSaveCreditNote} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Client *</label>
                  <select
                    value={cnClientId}
                    onChange={(e) => {
                      setCnClientId(e.target.value);
                      setCnInvoiceId('');
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Select client...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Linked Invoice</label>
                  <select
                    value={cnInvoiceId}
                    onChange={(e) => setCnInvoiceId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Standalone credit note</option>
                    {invoices
                      .filter((i) => i.clientId === cnClientId)
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.invoiceNumber} ({formatCurrencyINR(i.totalAmount)})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Credit Note # *</label>
                  <input
                    type="text"
                    value={cnNumber}
                    onChange={(e) => setCnNumber(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Issue Date</label>
                  <input
                    type="date"
                    value={cnDate}
                    onChange={(e) => setCnDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Base Credit (INR) *</label>
                  <input
                    type="number"
                    value={cnBase}
                    onChange={(e) => {
                      setCnBase(e.target.value);
                      const num = Number(e.target.value);
                      if (Number.isFinite(num) && num > 0) {
                        setCnGst(String(Math.round(num * 0.18 * 100) / 100));
                      }
                    }}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">GST Adjustment (INR)</label>
                  <input
                    type="number"
                    value={cnGst}
                    onChange={(e) => setCnGst(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reason for Credit Note *</label>
                <input
                  type="text"
                  value={cnReason}
                  onChange={(e) => setCnReason(e.target.value)}
                  placeholder="e.g. Fee revision, scope reduction, or duplicate billing reversal"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              {cnInvoiceId && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cnApplyToInv}
                    onChange={(e) => setCnApplyToInv(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  Immediately reduce linked invoice receivable balance
                </label>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Financial Year</label>
                <select
                  value={cnFy}
                  onChange={(e) => setCnFy(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {FINANCIAL_YEARS.map((fy) => (
                    <option key={fy} value={fy}>
                      FY {fy}
                    </option>
                  ))}
                </select>
              </div>

              {cnError && <p className="text-xs text-red-700">{cnError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreditNoteModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={cnSaving}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {cnSaving ? 'Issuing...' : 'Issue Credit Note'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
