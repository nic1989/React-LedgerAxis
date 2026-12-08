import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  CheckCircle2,
  X,
  Calendar as CalendarIcon,
  Settings2,
  AlertTriangle,
  Repeat,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Send,
  LayoutGrid,
  ListChecks,
  Receipt,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../ui/DataTable';
import {
  adjustDueDateForHolidays,
  advanceDateByRecurrence,
} from '../../lib/communicationHelpers';
import {
  ADVANCE_TAX_SUBTYPES,
  AUDIT_SUBTYPES,
  FINANCIAL_YEARS,
  GST_SUBTYPES,
  ITR_SUBTYPES,
  ROC_SUBTYPES,
  TDS_SUBTYPES,
  type Client,
  type ComplianceConfig,
  type ComplianceItem,
  type ComplianceRecurrence,
  type ComplianceStatus,
  type ComplianceType,
  type Invoice,
} from '../../types';
import {
  daysUntil,
  formatCurrencyINR,
  formatDateShort,
  formatStatusLabel,
  getStatusTextClass,
} from '../../lib/formatters';

interface ComplianceBillingViewProps {
  clients: Client[];
  complianceItems: ComplianceItem[];
  complianceConfigs: ComplianceConfig[];
  invoices: Invoice[];
  loading: boolean;
  onCreateCompliance: (
    client: Client,
    payload: Omit<
      ComplianceItem,
      'id' | 'clientId' | 'clientName' | 'portalUserEmails' | 'createdBy' | 'createdAt' | 'updatedAt'
    >,
    alsoCreateTask?: boolean
  ) => Promise<void>;
  onUpdateComplianceStatus: (item: ComplianceItem, status: ComplianceStatus, ackNo?: string) => Promise<void>;
  onDeleteCompliance?: (itemId: string) => Promise<void>;
  onCreateConfig: (
    payload: Omit<ComplianceConfig, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateConfig: (
    configId: string,
    updates: Partial<Omit<ComplianceConfig, 'id' | 'configType' | 'createdBy' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onDeleteConfig: (configId: string) => Promise<void>;
  onCreateInvoice: (
    client: Client,
    payload: Omit<Invoice, 'id' | 'clientId' | 'clientName' | 'portalUserEmails' | 'createdBy' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onMarkInvoicePaid: (invoice: Invoice, paymentMethod: string) => Promise<void>;
  onSendPaymentReminder?: (invoice: Invoice) => Promise<void>;
  onSeedDefaults?: () => Promise<void>;
}

type ComplianceTab = 'dashboard' | 'tracker' | 'calendar' | 'config' | 'invoices';

const SUBTYPE_MAP: Record<ComplianceType, readonly string[]> = {
  GST: GST_SUBTYPES,
  TDS: TDS_SUBTYPES,
  ITR: ITR_SUBTYPES,
  'Advance Tax': ADVANCE_TAX_SUBTYPES,
  ROC: ROC_SUBTYPES,
  Audit: AUDIT_SUBTYPES,
  Custom: [],
};

export function ComplianceBillingView({
  clients,
  complianceItems,
  complianceConfigs,
  invoices,
  loading,
  onCreateCompliance,
  onUpdateComplianceStatus,
  onDeleteCompliance,
  onCreateConfig,
  onUpdateConfig,
  onDeleteConfig,
  onCreateInvoice,
  onMarkInvoicePaid,
  onSendPaymentReminder,
  onSeedDefaults,
}: ComplianceBillingViewProps) {
  const [subTab, setSubTab] = useState<ComplianceTab>('dashboard');
  const [search, setSearch] = useState('');
  const [fyFilter, setFyFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [clientFilter, setClientFilter] = useState('all');

  // Calendar State (Firm-wide vs Client-wise)
  const [calScopeClientId, setCalScopeClientId] = useState<string>('firm');
  const [calMonthDate, setCalMonthDate] = useState<Date>(() => new Date(2026, 11, 1));
  const [selectedCalDate, setSelectedCalDate] = useState<string>('');

  // Modals
  const [showAddCompliance, setShowAddCompliance] = useState(false);
  const [showAddInvoice, setShowAddInvoice] = useState(false);
  const [showAddConfig, setShowAddConfig] = useState<'due_date_rule' | 'holiday' | 'custom_type' | null>(null);
  const [showRecurringModal, setShowRecurringModal] = useState(false);

  // New Compliance Form State
  const [cmpClientId, setCmpClientId] = useState(clients[0]?.id || '');
  const [cmpType, setCmpType] = useState<ComplianceType>('GST');
  const [cmpSubType, setCmpSubType] = useState<string>('GSTR-1');
  const [cmpCustomName, setCmpCustomName] = useState<string>('');
  const [cmpTitle, setCmpTitle] = useState('');
  const [cmpFy, setCmpFy] = useState<string>('2026-27');
  const [cmpPeriod, setCmpPeriod] = useState('December 2026');
  const [cmpDueDate, setCmpDueDate] = useState('2026-12-20');
  const [cmpRecurrence, setCmpRecurrence] = useState<ComplianceRecurrence>('monthly');
  const [cmpCircularRef, setCmpCircularRef] = useState('');
  const [cmpAlsoTask, setCmpAlsoTask] = useState(true);
  const [saving, setSaving] = useState(false);

  // Config Modal State
  const [cfgName, setCfgName] = useState('');
  const [cfgCategory, setCfgCategory] = useState('GST');
  const [cfgSubType, setCfgSubType] = useState('');
  const [cfgFrequency, setCfgFrequency] = useState<ComplianceRecurrence>('monthly');
  const [cfgDueDay, setCfgDueDay] = useState('20');
  const [cfgDueMonth, setCfgDueMonth] = useState('0');
  const [cfgHolidayDate, setCfgHolidayDate] = useState('2026-12-25');
  const [cfgHolidayScope, setCfgHolidayScope] = useState('All India');
  const [cfgShiftHoliday, setCfgShiftHoliday] = useState(true);
  const [cfgSourceRef, setCfgSourceRef] = useState('');
  const [cfgDesc, setCfgDesc] = useState('');

  // Recurring Bulk Generator State
  const [recRuleId, setRecRuleId] = useState('');
  const [recPeriod, setRecPeriod] = useState('January 2027');
  const [recFy, setRecFy] = useState('2026-27');
  const [recTargetMonth, setRecTargetMonth] = useState('2027-01');
  const [recClientIds, setRecClientIds] = useState<Set<string>>(new Set());
  const [recCreateTasks, setRecCreateTasks] = useState(true);

  // New Invoice Form State
  const [invClientId, setInvClientId] = useState(clients[0]?.id || '');
  const [invNumber, setInvNumber] = useState(`LA/26-27/${String(invoices.length + 501).padStart(4, '0')}`);
  const [invFy, setInvFy] = useState<string>('2026-27');
  const [invDueDate, setInvDueDate] = useState('2026-12-25');
  const [invDesc, setInvDesc] = useState('');
  const [invSubtotal, setInvSubtotal] = useState('25000');

  // Inline Validation Errors
  const [complianceFormError, setComplianceFormError] = useState<string | null>(null);
  const [recurringFormError, setRecurringFormError] = useState<string | null>(null);
  const [configFormError, setConfigFormError] = useState<string | null>(null);
  const [invoiceFormError, setInvoiceFormError] = useState<string | null>(null);

  const dueDateRules = useMemo(
    () => complianceConfigs.filter((c) => c.configType === 'due_date_rule'),
    [complianceConfigs]
  );
  const holidays = useMemo(
    () => complianceConfigs.filter((c) => c.configType === 'holiday'),
    [complianceConfigs]
  );
  const customTypes = useMemo(
    () => complianceConfigs.filter((c) => c.configType === 'custom_type'),
    [complianceConfigs]
  );

  // Live holiday check preview for Add Compliance form
  const dueDateHolidayCheck = useMemo(
    () => adjustDueDateForHolidays(cmpDueDate, holidays, true),
    [cmpDueDate, holidays]
  );

  const overdueItems = useMemo(
    () =>
      complianceItems.filter(
        (c) => c.status === 'overdue' || (c.status !== 'filed' && daysUntil(c.dueDate) < 0)
      ),
    [complianceItems]
  );

  const filteredCompliance = useMemo(() => {
    const q = search.trim().toLowerCase();
    return complianceItems.filter((item) => {
      if (fyFilter !== 'all' && item.financialYear !== fyFilter) return false;
      if (typeFilter !== 'all' && item.complianceType !== typeFilter) return false;
      if (clientFilter !== 'all' && item.clientId !== clientFilter) return false;
      if (statusFilter === 'overdue') {
        const isOv = item.status === 'overdue' || (item.status !== 'filed' && daysUntil(item.dueDate) < 0);
        if (!isOv) return false;
      } else if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = `${item.title} ${item.clientName} ${item.complianceType} ${item.returnSubType || ''} ${item.customTypeName || ''} ${item.period} ${item.acknowledgementNo}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [complianceItems, search, fyFilter, typeFilter, clientFilter, statusFilter]);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (fyFilter !== 'all' && inv.financialYear !== fyFilter) return false;
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (q) {
        const hay = `${inv.invoiceNumber} ${inv.clientName} ${inv.serviceDescription}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [invoices, search, fyFilter, statusFilter]);

  // Compliance Status Dashboard Breakdown by Type
  const categoryStats = useMemo(() => {
    const types: ComplianceType[] = ['GST', 'TDS', 'ITR', 'Advance Tax', 'ROC', 'Audit', 'Custom'];
    return types.map((t) => {
      const pool = complianceItems.filter((c) => c.complianceType === t);
      const filed = pool.filter((c) => c.status === 'filed').length;
      const overdue = pool.filter((c) => c.status === 'overdue' || (c.status !== 'filed' && daysUntil(c.dueDate) < 0)).length;
      const pending = pool.length - filed;
      const pct = pool.length > 0 ? Math.round((filed / pool.length) * 100) : 0;
      return { type: t, total: pool.length, filed, overdue, pending, pct };
    });
  }, [complianceItems]);

  // Dedicated GST Return Tracking Matrix (GSTR-1, GSTR-3B, GSTR-9, GSTR-9C)
  const gstMatrixRows = useMemo(() => {
    const gstClients = clients.filter((c) => c.status === 'active' && c.gstRegistrations.length > 0);
    const findReturn = (clientId: string, token: string) => {
      return complianceItems.find(
        (c) =>
          c.clientId === clientId &&
          c.complianceType === 'GST' &&
          ((c.returnSubType || '').toUpperCase() === token || c.title.toUpperCase().includes(token))
      );
    };
    return gstClients.map((client) => ({
      client,
      gstr1: findReturn(client.id, 'GSTR-1'),
      gstr3b: findReturn(client.id, 'GSTR-3B'),
      gstr9: findReturn(client.id, 'GSTR-9'),
      gstr9c: findReturn(client.id, 'GSTR-9C'),
    }));
  }, [clients, complianceItems]);

  // Calendar grid generation
  const calendarDays = useMemo(() => {
    const year = calMonthDate.getFullYear();
    const month = calMonthDate.getMonth();
    const firstDayOfWeek = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateStr: string; day: number } | null> = [];
    for (let i = 0; i < firstDayOfWeek; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      const mm = String(month + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push({ dateStr: `${year}-${mm}-${dd}`, day: d });
    }
    return cells;
  }, [calMonthDate]);

  const calendarItemsByDate = useMemo(() => {
    const map = new Map<string, { filings: ComplianceItem[]; holidays: ComplianceConfig[] }>();
    for (const item of complianceItems) {
      if (calScopeClientId !== 'firm' && item.clientId !== calScopeClientId) continue;
      if (!item.dueDate) continue;
      const entry = map.get(item.dueDate) || { filings: [], holidays: [] };
      entry.filings.push(item);
      map.set(item.dueDate, entry);
    }
    for (const h of holidays) {
      if (!h.active || !h.holidayDate) continue;
      const entry = map.get(h.holidayDate) || { filings: [], holidays: [] };
      entry.holidays.push(h);
      map.set(h.holidayDate, entry);
    }
    return map;
  }, [complianceItems, holidays, calScopeClientId]);

  const totalBilled = invoices.reduce((s, i) => s + i.totalAmount, 0);
  const totalCollected = invoices.reduce((s, i) => s + i.paidAmount, 0);

  const handleSaveCompliance = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = clients.find((c) => c.id === cmpClientId) || clients[0];
    if (!target) {
      setComplianceFormError('Please add or select a client before scheduling a filing.');
      return;
    }
    if (cmpType === 'Custom' && cmpCustomName.trim().length < 2) {
      setComplianceFormError('Please enter a custom compliance type name (at least 2 characters).');
      return;
    }
    if (cmpTitle.trim().length < 3) {
      setComplianceFormError('Filing title must be at least 3 characters.');
      return;
    }
    if (!cmpDueDate) {
      setComplianceFormError('Please select a due date.');
      return;
    }
    setComplianceFormError(null);
    setSaving(true);
    try {
      const check = adjustDueDateForHolidays(cmpDueDate, holidays, true);
      await onCreateCompliance(
        target,
        {
          financialYear: cmpFy,
          period: cmpPeriod.trim() || 'Current Period',
          complianceType: cmpType,
          returnSubType: cmpType === 'Custom' ? cmpCustomName.trim() || 'Custom' : cmpSubType,
          customTypeName: cmpType === 'Custom' ? cmpCustomName.trim() : '',
          title: cmpTitle.trim(),
          dueDate: check.adjustedDate,
          originalDueDate: cmpDueDate,
          holidayAdjusted: check.wasAdjusted,
          recurrence: cmpRecurrence,
          officialCircularRef: cmpCircularRef.trim(),
          status: 'upcoming',
          acknowledgementNo: '',
          filedDate: '',
          assignedTo: target.responsibleCaName,
        },
        cmpAlsoTask
      );
      setCmpTitle('');
      setComplianceFormError(null);
      setShowAddCompliance(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSpawnNextRecurrence = async (item: ComplianceItem) => {
    if (!item.recurrence || item.recurrence === 'none') return;
    const targetClient = clients.find((c) => c.id === item.clientId);
    if (!targetClient) return;
    const nextRaw = advanceDateByRecurrence(item.originalDueDate || item.dueDate, item.recurrence);
    const check = adjustDueDateForHolidays(nextRaw, holidays, true);
    const nextMonthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(
      new Date(`${check.adjustedDate}T00:00:00`)
    );
    await onCreateCompliance(
      targetClient,
      {
        financialYear: item.financialYear,
        period: nextMonthName,
        complianceType: item.complianceType,
        returnSubType: item.returnSubType || '',
        customTypeName: item.customTypeName || '',
        title: item.title,
        dueDate: check.adjustedDate,
        originalDueDate: nextRaw,
        holidayAdjusted: check.wasAdjusted,
        recurrence: item.recurrence,
        officialCircularRef: item.officialCircularRef || '',
        status: 'upcoming',
        acknowledgementNo: '',
        filedDate: '',
        assignedTo: item.assignedTo,
      },
      true
    );
  };

  const handleRunRecurringGenerator = async (e: React.FormEvent) => {
    e.preventDefault();
    const rule = complianceConfigs.find((c) => c.id === recRuleId);
    if (!rule) {
      setRecurringFormError('Please select a statutory rule or custom compliance type.');
      return;
    }
    if (!recTargetMonth || !/^\d{4}-\d{2}$/.test(recTargetMonth)) {
      setRecurringFormError('Please choose a valid due month.');
      return;
    }
    if (recPeriod.trim().length < 2) {
      setRecurringFormError('Please enter a period label (e.g., January 2027).');
      return;
    }
    if (recClientIds.size === 0) {
      setRecurringFormError('Select at least one active client to generate filings.');
      return;
    }
    setRecurringFormError(null);
    setSaving(true);
    try {
      const [yyyy, mm] = recTargetMonth.split('-').map((n) => Number(n));
      const day = Math.min(28, Math.max(1, rule.dueDay || 15));
      const rawDue = `${yyyy}-${String(mm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const check = adjustDueDateForHolidays(rawDue, holidays, rule.shiftOnHoliday !== false);

      const allowedTypes: ComplianceType[] = ['GST', 'ITR', 'TDS', 'Audit', 'ROC', 'Advance Tax', 'Custom'];
      const mappedType: ComplianceType = allowedTypes.includes(rule.category as ComplianceType)
        ? (rule.category as ComplianceType)
        : 'Custom';

      for (const cId of Array.from(recClientIds)) {
        const client = clients.find((c) => c.id === cId);
        if (!client) continue;
        await onCreateCompliance(
          client,
          {
            financialYear: recFy,
            period: recPeriod.trim(),
            complianceType: mappedType,
            returnSubType: rule.returnSubType || rule.name,
            customTypeName: mappedType === 'Custom' ? rule.name : '',
            title: `${rule.returnSubType || rule.name} — ${recPeriod.trim()}`,
            dueDate: check.adjustedDate,
            originalDueDate: rawDue,
            holidayAdjusted: check.wasAdjusted,
            recurrence: rule.frequency || 'monthly',
            officialCircularRef: rule.officialSourceRef || '',
            status: 'upcoming',
            acknowledgementNo: '',
            filedDate: '',
            assignedTo: client.responsibleCaName,
          },
          recCreateTasks
        );
      }
      setRecurringFormError(null);
      setShowRecurringModal(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showAddConfig) return;
    if (cfgName.trim().length < 2) {
      setConfigFormError('Name must be at least 2 characters.');
      return;
    }
    if (showAddConfig === 'holiday') {
      if (!cfgHolidayDate) {
        setConfigFormError('Please choose a valid holiday date.');
        return;
      }
    } else {
      const dayNum = Number(cfgDueDay);
      if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) {
        setConfigFormError('Due day must be a whole number between 1 and 31.');
        return;
      }
    }
    setConfigFormError(null);
    setSaving(true);
    try {
      await onCreateConfig({
        configType: showAddConfig,
        name: cfgName.trim(),
        category: showAddConfig === 'holiday' ? 'Holiday' : showAddConfig === 'custom_type' ? 'Custom' : cfgCategory,
        returnSubType: cfgSubType.trim(),
        frequency: showAddConfig === 'holiday' ? 'none' : cfgFrequency,
        dueDay: showAddConfig === 'holiday' ? 0 : Number(cfgDueDay) || 15,
        dueMonth: showAddConfig === 'holiday' ? 0 : Number(cfgDueMonth) || 0,
        holidayDate: showAddConfig === 'holiday' ? cfgHolidayDate : '',
        holidayScope: showAddConfig === 'holiday' ? cfgHolidayScope.trim() : '',
        shiftOnHoliday: cfgShiftHoliday,
        officialSourceRef: cfgSourceRef.trim(),
        lastVerifiedDate: new Date().toISOString().slice(0, 10),
        description: cfgDesc.trim(),
        active: true,
      });
      setCfgName('');
      setCfgSourceRef('');
      setCfgDesc('');
      setConfigFormError(null);
      setShowAddConfig(null);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = clients.find((c) => c.id === invClientId) || clients[0];
    if (!target) {
      setInvoiceFormError('Please select a client to issue an invoice.');
      return;
    }
    if (invNumber.trim().length < 2) {
      setInvoiceFormError('Invoice number is required (minimum 2 characters).');
      return;
    }
    if (invDesc.trim().length < 3) {
      setInvoiceFormError('Service description must be at least 3 characters.');
      return;
    }
    const sub = Number(invSubtotal);
    if (!Number.isFinite(sub) || sub <= 0) {
      setInvoiceFormError('Professional fee must be a valid amount greater than ₹0.');
      return;
    }
    if (!invDueDate) {
      setInvoiceFormError('Please choose an invoice due date.');
      return;
    }
    const issueDate = new Date().toISOString().slice(0, 10);
    if (invDueDate < issueDate) {
      setInvoiceFormError('Due date cannot be earlier than today’s issue date.');
      return;
    }
    const gst = Math.round(sub * 0.18);
    setInvoiceFormError(null);
    setSaving(true);
    try {
      await onCreateInvoice(target, {
        invoiceNumber: invNumber.trim(),
        financialYear: invFy,
        issueDate,
        dueDate: invDueDate,
        serviceDescription: invDesc.trim(),
        subtotal: sub,
        gstAmount: gst,
        totalAmount: sub + gst,
        paidAmount: 0,
        status: 'unpaid',
        paymentMethod: '',
        paidDate: '',
      });
      setInvDesc('');
      setInvoiceFormError(null);
      setShowAddInvoice(false);
    } finally {
      setSaving(false);
    }
  };

  const complianceColumns: ColumnDef<ComplianceItem>[] = [
    {
      key: 'title',
      header: 'Compliance Filing',
      sortable: true,
      sortValue: (c) => c.title,
      render: (c) => (
        <div>
          <div className="font-medium text-slate-900">{c.title}</div>
          <div className="text-xs text-slate-500 mt-0.5">
            {c.complianceType}
            {c.returnSubType ? ` · ${c.returnSubType}` : ''} · FY {c.financialYear} · {c.period}
            {c.recurrence && c.recurrence !== 'none' ? ` · Repeats ${formatStatusLabel(c.recurrence)}` : ''}
          </div>
          {c.officialCircularRef && (
            <div className="text-[11px] text-slate-400 mt-0.5">Ref: {c.officialCircularRef}</div>
          )}
        </div>
      ),
    },
    {
      key: 'client',
      header: 'Client & Owner',
      sortable: true,
      sortValue: (c) => c.clientName,
      render: (c) => (
        <div>
          <div className="text-sm text-slate-800">{c.clientName}</div>
          <div className="text-xs text-slate-500">{c.assignedTo}</div>
        </div>
      ),
    },
    {
      key: 'dueDate',
      header: 'Due Date',
      sortable: true,
      sortValue: (c) => c.dueDate,
      render: (c) => {
        const diff = daysUntil(c.dueDate);
        return (
          <div className="font-mono tabular-nums text-xs">
            <div className="text-slate-900">{formatDateShort(c.dueDate)}</div>
            {c.holidayAdjusted && c.originalDueDate && (
              <div className="text-[10px] text-teal-700">Adjusted from {formatDateShort(c.originalDueDate)}</div>
            )}
            {c.status !== 'filed' && (
              <div className={diff < 0 ? 'text-red-700' : diff <= 5 ? 'text-amber-700' : 'text-slate-500'}>
                {diff < 0 ? `${Math.abs(diff)}d overdue` : diff === 0 ? 'Due today' : `In ${diff}d`}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (c) => c.status,
      render: (c) => (
        <div>
          <span className={`text-xs ${getStatusTextClass(c.status)}`}>{formatStatusLabel(c.status)}</span>
          {c.acknowledgementNo && (
            <div className="text-[11px] font-mono text-slate-500 mt-0.5">ARN {c.acknowledgementNo}</div>
          )}
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Actions',
      align: 'right',
      render: (c) => (
        <div className="inline-flex items-center gap-1.5">
          <select
            value={c.status}
            onChange={(e) =>
              onUpdateComplianceStatus(
                c,
                e.target.value as ComplianceStatus,
                e.target.value === 'filed' && !c.acknowledgementNo
                  ? `ARN${Date.now().toString().slice(-10)}`
                  : c.acknowledgementNo
              )
            }
            className="px-2 py-1 text-xs border border-slate-300 rounded bg-white text-slate-700 cursor-pointer"
          >
            <option value="upcoming">Upcoming</option>
            <option value="pending_docs">Pending Docs</option>
            <option value="in_progress">In Progress</option>
            <option value="filed">Filed</option>
            <option value="overdue">Overdue</option>
          </select>
          {c.recurrence && c.recurrence !== 'none' && (
            <button
              type="button"
              onClick={() => handleSpawnNextRecurrence(c)}
              title="Generate next recurring filing cycle & linked task"
              className="p-1.5 text-slate-500 hover:text-teal-700 border border-slate-200 rounded cursor-pointer"
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>
          )}
          {onDeleteCompliance && (
            <button
              type="button"
              onClick={() => onDeleteCompliance(c.id)}
              title="Delete compliance entry"
              className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const invoiceColumns: ColumnDef<Invoice>[] = [
    {
      key: 'invoiceNumber',
      header: 'Invoice #',
      sortable: true,
      sortValue: (i) => i.invoiceNumber,
      render: (i) => (
        <div>
          <div className="font-mono font-medium text-slate-900">{i.invoiceNumber}</div>
          <div className="text-xs text-slate-500">FY {i.financialYear}</div>
        </div>
      ),
    },
    {
      key: 'client',
      header: 'Client & Services',
      sortable: true,
      sortValue: (i) => i.clientName,
      render: (i) => (
        <div className="max-w-xs">
          <div className="font-medium text-slate-900">{i.clientName}</div>
          <div className="text-xs text-slate-500 truncate">{i.serviceDescription}</div>
        </div>
      ),
    },
    {
      key: 'dueDate',
      header: 'Due Date',
      sortable: true,
      sortValue: (i) => i.dueDate,
      render: (i) => <span className="font-mono tabular-nums text-xs text-slate-700">{formatDateShort(i.dueDate)}</span>,
    },
    {
      key: 'total',
      header: 'Total (incl. GST)',
      align: 'right',
      sortable: true,
      sortValue: (i) => i.totalAmount,
      render: (i) => (
        <div className="font-mono tabular-nums">
          <div className="font-medium text-slate-900">{formatCurrencyINR(i.totalAmount)}</div>
          <div className="text-[11px] text-slate-500">GST {formatCurrencyINR(i.gstAmount)}</div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Payment Status',
      sortable: true,
      sortValue: (i) => i.status,
      render: (i) => (
        <div>
          <span className={`text-xs ${getStatusTextClass(i.status)}`}>{formatStatusLabel(i.status)}</span>
          {i.paidDate && <div className="text-[11px] text-slate-500 font-mono">Paid {formatDateShort(i.paidDate)}</div>}
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Actions',
      align: 'right',
      render: (i) =>
        i.status !== 'paid' ? (
          <div className="inline-flex items-center gap-1.5">
            {onSendPaymentReminder && (
              <button
                type="button"
                onClick={() => onSendPaymentReminder(i)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                title="Send payment reminder via WhatsApp & In-App"
              >
                <Send className="w-3 h-3" />
                Remind
              </button>
            )}
            <button
              type="button"
              onClick={() => onMarkInvoicePaid(i, 'NEFT / UPI')}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Mark Paid
            </button>
          </div>
        ) : (
          <span className="text-xs text-slate-400">Settled</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Compliance, Deadlines & Fee Billing
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Track GSTR-1/3B/9/9C, TDS, ITR, Advance Tax, ROC, Audit & custom filings with firm/client calendars, configurable due-date rules, and holidays.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {complianceConfigs.length === 0 && onSeedDefaults && (
            <button
              type="button"
              onClick={onSeedDefaults}
              className="px-3.5 py-2 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 cursor-pointer whitespace-nowrap"
            >
              Load Official Rules & Holidays
            </button>
          )}
          <button
            type="button"
            disabled={clients.length === 0 || complianceConfigs.length === 0}
            onClick={() => {
              const firstRule = dueDateRules[0] || customTypes[0];
              setRecRuleId(firstRule?.id || '');
              setRecClientIds(new Set(clients.filter((c) => c.status === 'active').map((c) => c.id)));
              setShowRecurringModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Repeat className="w-3.5 h-3.5" />
            Run Recurring Cycle
          </button>
          <button
            type="button"
            disabled={clients.length === 0}
            onClick={() => {
              setCmpClientId(clients[0]?.id || '');
              setShowAddCompliance(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Deadline
          </button>
          <button
            type="button"
            disabled={clients.length === 0}
            onClick={() => {
              setInvClientId(clients[0]?.id || '');
              setShowAddInvoice(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Create Invoice
          </button>
        </div>
      </div>

      {/* Overdue Alert Banner */}
      {overdueItems.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-red-900">
            <AlertTriangle className="w-4 h-4 text-red-700 mt-0.5 shrink-0" />
            <div>
              <span className="font-semibold">
                {overdueItems.length} Overdue Compliance Filing{overdueItems.length === 1 ? '' : 's'} Require Immediate Attention:
              </span>{' '}
              {overdueItems
                .slice(0, 3)
                .map((i) => `${i.clientName} (${i.returnSubType || i.title})`)
                .join(' · ')}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setSubTab('tracker');
              setStatusFilter('overdue');
            }}
            className="text-xs font-medium text-red-800 underline cursor-pointer whitespace-nowrap"
          >
            Review Overdue
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Tracked Statutory Filings</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">{complianceItems.length}</p>
          <p className="text-xs text-slate-500 mt-1">
            {complianceItems.filter((c) => c.status === 'filed').length} filed ·{' '}
            {complianceItems.filter((c) => c.status === 'pending_docs').length} awaiting docs
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Overdue Deadlines</p>
          <p className={`font-mono tabular-nums text-2xl font-semibold mt-1 ${overdueItems.length > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            {overdueItems.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {dueDateRules.length} due-date rules · {holidays.filter((h) => h.active).length} holidays configured
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Total Billed</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">{formatCurrencyINR(totalBilled)}</p>
          <p className="text-xs text-slate-500 mt-1">Across {invoices.length} invoices</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Outstanding Receivables</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-amber-700 mt-1">
            {formatCurrencyINR(Math.max(0, totalBilled - totalCollected))}
          </p>
          <p className="text-xs text-slate-500 mt-1">Collected {formatCurrencyINR(totalCollected)}</p>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        {(
          [
            { id: 'dashboard', label: 'Compliance Dashboard', icon: LayoutGrid },
            { id: 'tracker', label: `All Filings (${complianceItems.length})`, icon: ListChecks },
            { id: 'calendar', label: 'Firm & Client Calendar', icon: CalendarIcon },
            { id: 'config', label: `Rules & Holidays (${complianceConfigs.length})`, icon: Settings2 },
            { id: 'invoices', label: `Invoices & Billing (${invoices.length})`, icon: Receipt },
          ] as Array<{ id: ComplianceTab; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubTab(tab.id);
                setStatusFilter('all');
              }}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 cursor-pointer ${
                active ? 'border-teal-700 text-teal-800' : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: COMPLIANCE STATUS DASHBOARD + GSTR-1/3B/9/9C MATRIX */}
      {subTab === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {categoryStats.map((st) => (
              <div key={st.type} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">{st.type}</span>
                  <span className="font-mono tabular-nums text-xs text-slate-500">
                    {st.filed}/{st.total} filed
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-700 transition-all"
                    style={{ width: `${st.pct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>{st.pending} open</span>
                  <span className={st.overdue > 0 ? 'text-red-700 font-medium' : 'text-slate-400'}>
                    {st.overdue > 0 ? `${st.overdue} overdue` : 'On track'}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Dedicated GST Return Tracking Matrix (GSTR-1, GSTR-3B, GSTR-9, GSTR-9C) */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  GST Return Status Matrix (GSTR-1 · GSTR-3B · GSTR-9 · GSTR-9C)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Client-wise tracking across monthly/quarterly and annual GST reconciliation filings.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSubTab('tracker');
                  setTypeFilter('GST');
                }}
                className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
              >
                Open Full GST Tracker
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="py-2.5 px-4 font-medium">GST Client & Registrations</th>
                    <th className="py-2.5 px-4 font-medium">GSTR-1</th>
                    <th className="py-2.5 px-4 font-medium">GSTR-3B</th>
                    <th className="py-2.5 px-4 font-medium">GSTR-9 (Annual)</th>
                    <th className="py-2.5 px-4 font-medium">GSTR-9C (Recon)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gstMatrixRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        No GST-registered clients yet.
                      </td>
                    </tr>
                  ) : (
                    gstMatrixRows.map(({ client, gstr1, gstr3b, gstr9, gstr9c }) => (
                      <tr key={client.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{client.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {client.gstRegistrations.length} GSTIN(s) · {client.gstRegistrations[0]?.frequency}
                          </div>
                        </td>
                        {[gstr1, gstr3b, gstr9, gstr9c].map((rec, i) => (
                          <td key={i} className="py-3 px-4 font-mono tabular-nums">
                            {rec ? (
                              <div>
                                <span className={getStatusTextClass(rec.status)}>
                                  {formatStatusLabel(rec.status)}
                                </span>
                                <div className="text-[11px] text-slate-400">
                                  Due {formatDateShort(rec.dueDate)}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400">Not scheduled</span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: ALL FILINGS TRACKER */}
      {subTab === 'tracker' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search GSTR-1, GSTR-9C, Form 26Q, client, ARN..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <select
              value={clientFilter}
              onChange={(e) => setClientFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white max-w-[180px]"
            >
              <option value="all">All Clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="all">All Types</option>
              {(['GST', 'TDS', 'ITR', 'Advance Tax', 'ROC', 'Audit', 'Custom'] as ComplianceType[]).map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <select
              value={fyFilter}
              onChange={(e) => setFyFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
            >
              <option value="all">All FYs</option>
              {FINANCIAL_YEARS.map((fy) => (
                <option key={fy} value={fy}>FY {fy}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="all">All Statuses</option>
              <option value="upcoming">Upcoming</option>
              <option value="pending_docs">Pending Docs</option>
              <option value="in_progress">In Progress</option>
              <option value="filed">Filed</option>
              <option value="overdue">Overdue</option>
            </select>
          </div>

          <DataTable
            data={filteredCompliance}
            columns={complianceColumns}
            defaultSortKey="dueDate"
            loading={loading}
            emptyTitle="No compliance items match"
            emptyDescription="Add statutory deadlines or run a recurring schedule to track GST, TDS, ITR, Advance Tax, ROC, Audit, and custom filings."
          />
        </div>
      )}

      {/* TAB 3: FIRM-WIDE & CLIENT-WISE COMPLIANCE CALENDAR */}
      {subTab === 'calendar' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setCalMonthDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
                  }
                  className="p-1.5 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <h2 className="font-display text-base font-semibold text-slate-900 min-w-[150px] text-center">
                  {new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(calMonthDate)}
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setCalMonthDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
                  }
                  className="p-1.5 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Calendar View:</span>
                <select
                  value={calScopeClientId}
                  onChange={(e) => setCalScopeClientId(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-slate-800"
                >
                  <option value="firm">Firm-Wide Compliance Calendar</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      Client: {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500 text-center">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-2">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
              {calendarDays.map((cell, idx) => {
                if (!cell) return <div key={`empty_${idx}`} className="min-h-[86px] bg-slate-50/40" />;
                const bucket = calendarItemsByDate.get(cell.dateStr);
                const filings = bucket?.filings || [];
                const dayHolidays = bucket?.holidays || [];
                const isSelected = selectedCalDate === cell.dateStr;
                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    onClick={() => setSelectedCalDate(cell.dateStr)}
                    className={`min-h-[86px] p-2 text-left flex flex-col gap-1 transition-colors cursor-pointer ${
                      isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="font-mono tabular-nums text-xs font-medium text-slate-700">
                      {cell.day}
                    </span>
                    {dayHolidays.map((h) => (
                      <div key={h.id} className="text-[10px] text-amber-800 bg-amber-50 px-1 py-0.5 rounded truncate">
                        Holiday: {h.name}
                      </div>
                    ))}
                    {filings.slice(0, 2).map((f) => (
                      <div
                        key={f.id}
                        className={`text-[10px] px-1 py-0.5 rounded truncate ${
                          f.status === 'filed'
                            ? 'bg-emerald-50 text-emerald-800'
                            : f.status === 'overdue' || daysUntil(f.dueDate) < 0
                              ? 'bg-red-50 text-red-800'
                              : 'bg-slate-100 text-slate-800'
                        }`}
                      >
                        {f.returnSubType || f.complianceType}: {f.clientName.split(' ')[0]}
                      </div>
                    ))}
                    {filings.length > 2 && (
                      <span className="text-[10px] text-slate-500 font-mono">+{filings.length - 2} more</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Day Detail Panel */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">
              {selectedCalDate ? `Schedule for ${formatDateShort(selectedCalDate)}` : 'Select a calendar date'}
            </h3>
            {!selectedCalDate ? (
              <p className="text-xs text-slate-500">
                Click any date on the {calScopeClientId === 'firm' ? 'firm-wide' : 'client-wise'} calendar to inspect deadlines, holidays, and filing status.
              </p>
            ) : (
              (() => {
                const bucket = calendarItemsByDate.get(selectedCalDate);
                const filings = bucket?.filings || [];
                const dayHolidays = bucket?.holidays || [];
                if (filings.length === 0 && dayHolidays.length === 0) {
                  return <p className="text-xs text-slate-500">No statutory deadlines or holidays scheduled on this date.</p>;
                }
                return (
                  <div className="space-y-3">
                    {dayHolidays.map((h) => (
                      <div key={h.id} className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs">
                        <div className="font-medium text-amber-900">{h.name}</div>
                        <div className="text-amber-800 mt-0.5">{h.holidayScope} · {h.officialSourceRef}</div>
                      </div>
                    ))}
                    {filings.map((f) => (
                      <div key={f.id} className="p-3 border border-slate-200 rounded-md text-xs space-y-1">
                        <div className="font-medium text-slate-900">{f.title}</div>
                        <div className="text-slate-500">
                          {f.clientName} · {f.complianceType} · {f.assignedTo}
                        </div>
                        <div className="flex items-center justify-between pt-1">
                          <span className={getStatusTextClass(f.status)}>{formatStatusLabel(f.status)}</span>
                          {f.status !== 'filed' && (
                            <button
                              type="button"
                              onClick={() => onUpdateComplianceStatus(f, 'filed', `ARN${Date.now().toString().slice(-10)}`)}
                              className="text-teal-700 font-medium hover:underline cursor-pointer"
                            >
                              Mark Filed
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}

      {/* TAB 4: CONFIGURABLE DUE-DATE RULES, HOLIDAYS & CUSTOM TYPES */}
      {subTab === 'config' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-600">
            <strong className="text-slate-900">Official Statutory Governance:</strong> All due-date rules below are fully configurable and cite official CBIC / CBDT / MCA notifications rather than permanently hardcoded dates. When a deadline falls on a configured holiday or Sunday, LedgerAxis automatically shifts it forward to the next working day.
          </div>

          {/* Section A: Configurable Due-Date Rules */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Statutory Due-Date Rules ({dueDateRules.length})</h2>
                <p className="text-xs text-slate-500">Edit due day or official circular reference whenever CBIC/CBDT/MCA issues an extension.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCfgCategory('GST');
                  setShowAddConfig('due_date_rule');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Rule
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {dueDateRules.map((rule) => (
                <div key={rule.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-900">
                      {rule.name} <span className="font-mono text-slate-500">· Day {rule.dueDay}{rule.dueMonth ? ` / Month ${rule.dueMonth}` : ''} ({formatStatusLabel(rule.frequency || 'monthly')})</span>
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      Official Ref: {rule.officialSourceRef || 'Manual entry'} · Verified {formatDateShort(rule.lastVerifiedDate)} · {rule.shiftOnHoliday ? 'Shifts on holiday' : 'Fixed date'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUpdateConfig(rule.id, { lastVerifiedDate: new Date().toISOString().slice(0, 10) })}
                      className="px-2.5 py-1 border border-slate-300 rounded text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Verify Today
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteConfig(rule.id)}
                      className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Section B: Holidays */}
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Holiday Calendar ({holidays.length})</h2>
                  <p className="text-xs text-slate-500">Deadlines on active holidays roll to next working day.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddConfig('holiday')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Holiday
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {holidays.map((h) => (
                  <div key={h.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-medium text-slate-900">{h.name}</div>
                      <div className="text-slate-500 font-mono">
                        {formatDateShort(h.holidayDate)} · {h.holidayScope}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onUpdateConfig(h.id, { active: !h.active })}
                        className={`text-xs font-medium cursor-pointer ${h.active ? 'text-emerald-700' : 'text-slate-400'}`}
                      >
                        {h.active ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteConfig(h.id)}
                        className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Section C: Custom Compliance Types */}
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Custom Compliance Types ({customTypes.length})</h2>
                  <p className="text-xs text-slate-500">Add PT, PF/ESIC, RERA, FEMA/FLA, or sector-specific filings.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddConfig('custom_type')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Custom Type
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {customTypes.map((ct) => (
                  <div key={ct.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-medium text-slate-900">{ct.name}</div>
                      <div className="text-slate-500">
                        {formatStatusLabel(ct.frequency || 'monthly')} · Day {ct.dueDay || 15} · {ct.officialSourceRef}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteConfig(ct.id)}
                      className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 5: INVOICES & BILLING */}
      {subTab === 'invoices' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice number, client, service..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <select
              value={fyFilter}
              onChange={(e) => setFyFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
            >
              <option value="all">All FYs</option>
              {FINANCIAL_YEARS.map((fy) => (
                <option key={fy} value={fy}>FY {fy}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="all">All Statuses</option>
              <option value="unpaid">Unpaid</option>
              <option value="overdue">Overdue</option>
              <option value="paid">Paid</option>
            </select>
          </div>

          <DataTable
            data={filteredInvoices}
            columns={invoiceColumns}
            defaultSortKey="dueDate"
            loading={loading}
            emptyTitle="No invoices created yet"
            emptyDescription="Issue engagement or monthly retainer invoices so clients can view payment status in their portal."
          />
        </div>
      )}

      {/* Add Compliance Modal */}
      {showAddCompliance && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Schedule Statutory Compliance</h2>
              <button type="button" onClick={() => setShowAddCompliance(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCompliance} noValidate className="p-6 space-y-4">
              {complianceFormError && (
                <div className="p-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{complianceFormError}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Client</label>
                <select value={cmpClientId} onChange={(e) => setCmpClientId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Compliance Type</label>
                  <select
                    value={cmpType}
                    onChange={(e) => {
                      const t = e.target.value as ComplianceType;
                      setCmpType(t);
                      const subs = SUBTYPE_MAP[t];
                      setCmpSubType(subs[0] || '');
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    {(['GST', 'TDS', 'ITR', 'Advance Tax', 'ROC', 'Audit', 'Custom'] as ComplianceType[]).map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {cmpType === 'Custom' ? 'Custom Compliance Type' : 'Return / Form Sub-Type'}
                  </label>
                  {cmpType === 'Custom' ? (
                    <input
                      value={cmpCustomName}
                      onChange={(e) => {
                        setCmpCustomName(e.target.value);
                        if (complianceFormError) setComplianceFormError(null);
                      }}
                      list="custom-compliance-types"
                      placeholder="e.g. Professional Tax"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  ) : (
                    <select value={cmpSubType} onChange={(e) => setCmpSubType(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                      {SUBTYPE_MAP[cmpType].map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  )}
                  <datalist id="custom-compliance-types">
                    {customTypes.map((ct) => (
                      <option key={ct.id} value={ct.name} />
                    ))}
                  </datalist>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Filing Title *</label>
                <input
                  required
                  value={cmpTitle}
                  onChange={(e) => {
                    setCmpTitle(e.target.value);
                    if (complianceFormError) setComplianceFormError(null);
                  }}
                  placeholder="e.g. GSTR-3B Monthly Return — Dec 2026"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Financial Year</label>
                  <select value={cmpFy} onChange={(e) => setCmpFy(e.target.value)} className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white">
                    {FINANCIAL_YEARS.map((fy) => <option key={fy} value={fy}>{fy}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Period</label>
                  <input value={cmpPeriod} onChange={(e) => setCmpPeriod(e.target.value)} className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Recurrence</label>
                  <select value={cmpRecurrence} onChange={(e) => setCmpRecurrence(e.target.value as ComplianceRecurrence)} className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white">
                    <option value="none">One-time</option>
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="half_yearly">Half-Yearly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Due Date *</label>
                  <input type="date" required value={cmpDueDate} onChange={(e) => setCmpDueDate(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md" />
                  {dueDateHolidayCheck.wasAdjusted && (
                    <p className="text-[11px] text-teal-700 mt-1">
                      Auto-adjusts to {formatDateShort(dueDateHolidayCheck.adjustedDate)} ({dueDateHolidayCheck.reason})
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Official Circular / Rule Ref</label>
                  <input value={cmpCircularRef} onChange={(e) => setCmpCircularRef(e.target.value)} placeholder="e.g. CBIC Notification / Rule 61" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input type="checkbox" checked={cmpAlsoTask} onChange={(e) => setCmpAlsoTask(e.target.checked)} />
                Automatically create linked team execution task in Tasks & Team
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => { setShowAddCompliance(false); setComplianceFormError(null); }} className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">
                  {saving ? 'Saving...' : 'Save Deadline'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Recurring Schedule Bulk Generator Modal */}
      {showRecurringModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Run Automatic Recurring Compliance Cycle</h2>
              <button type="button" onClick={() => setShowRecurringModal(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleRunRecurringGenerator} noValidate className="p-6 space-y-4">
              {recurringFormError && (
                <div className="p-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{recurringFormError}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Statutory Rule / Custom Type</label>
                <select value={recRuleId} onChange={(e) => { setRecRuleId(e.target.value); if (recurringFormError) setRecurringFormError(null); }} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                  {[...dueDateRules, ...customTypes].map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} (Day {r.dueDay || 15} · {formatStatusLabel(r.frequency || 'monthly')})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Due Month</label>
                  <input type="month" value={recTargetMonth} onChange={(e) => setRecTargetMonth(e.target.value)} className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Period Label</label>
                  <input value={recPeriod} onChange={(e) => { setRecPeriod(e.target.value); if (recurringFormError) setRecurringFormError(null); }} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">FY</label>
                  <select value={recFy} onChange={(e) => setRecFy(e.target.value)} className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white">
                    {FINANCIAL_YEARS.map((fy) => <option key={fy} value={fy}>{fy}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Target Clients ({recClientIds.size} selected)
                </label>
                <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-md divide-y divide-slate-100">
                  {clients.filter((c) => c.status === 'active').map((c) => (
                    <label key={c.id} className="px-3 py-2 flex items-center gap-2 text-xs text-slate-800 cursor-pointer hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={recClientIds.has(c.id)}
                        onChange={() =>
                          setRecClientIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(c.id)) next.delete(c.id);
                            else next.add(c.id);
                            return next;
                          })
                        }
                      />
                      <span>{c.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input type="checkbox" checked={recCreateTasks} onChange={(e) => setRecCreateTasks(e.target.checked)} />
                Also generate recurring staff tasks automatically
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => { setShowRecurringModal(false); setRecurringFormError(null); }} className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">Cancel</button>
                <button type="submit" disabled={saving || recClientIds.size === 0} className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-md disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer">
                  {saving ? 'Generating...' : `Generate for ${recClientIds.size} Clients`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Config Modal (Rule / Holiday / Custom Type) */}
      {showAddConfig && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                {showAddConfig === 'holiday'
                  ? 'Add Firm / Bank Holiday'
                  : showAddConfig === 'custom_type'
                    ? 'Add Custom Compliance Type'
                    : 'Add Configurable Due-Date Rule'}
              </h2>
              <button type="button" onClick={() => setShowAddConfig(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveConfig} noValidate className="p-6 space-y-4">
              {configFormError && (
                <div className="p-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{configFormError}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Name *</label>
                <input
                  required
                  value={cfgName}
                  onChange={(e) => {
                    setCfgName(e.target.value);
                    if (configFormError) setConfigFormError(null);
                  }}
                  placeholder={
                    showAddConfig === 'holiday'
                      ? 'e.g. Holi / Bank Holiday'
                      : showAddConfig === 'custom_type'
                        ? 'e.g. FEMA FLA Annual Return'
                        : 'e.g. GSTR-1 QRMP Quarterly Return'
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              {showAddConfig === 'holiday' ? (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Holiday Date *</label>
                    <input type="date" required value={cfgHolidayDate} onChange={(e) => { setCfgHolidayDate(e.target.value); if (configFormError) setConfigFormError(null); }} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Scope</label>
                    <input value={cfgHolidayScope} onChange={(e) => setCfgHolidayScope(e.target.value)} placeholder="All India / Maharashtra" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                    <select value={cfgCategory} onChange={(e) => setCfgCategory(e.target.value)} className="w-full px-2 py-2 text-xs border border-slate-300 rounded-md bg-white">
                      {(['GST', 'TDS', 'ITR', 'Advance Tax', 'ROC', 'Audit', 'Custom'] as ComplianceType[]).map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Frequency</label>
                    <select value={cfgFrequency} onChange={(e) => setCfgFrequency(e.target.value as ComplianceRecurrence)} className="w-full px-2 py-2 text-xs border border-slate-300 rounded-md bg-white">
                      <option value="monthly">Monthly</option>
                      <option value="quarterly">Quarterly</option>
                      <option value="half_yearly">Half-Yearly</option>
                      <option value="yearly">Yearly</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Due Day (1–31)</label>
                    <input type="number" min={1} max={31} value={cfgDueDay} onChange={(e) => { setCfgDueDay(e.target.value); if (configFormError) setConfigFormError(null); }} className="w-full px-2 py-2 text-xs font-mono border border-slate-300 rounded-md" />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Verified Official Source / Circular Ref</label>
                <input value={cfgSourceRef} onChange={(e) => setCfgSourceRef(e.target.value)} placeholder="e.g. CBIC Notification / CBDT Circular / RBI List" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
              </div>

              {showAddConfig !== 'holiday' && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={cfgShiftHoliday} onChange={(e) => setCfgShiftHoliday(e.target.checked)} />
                  Shift due date to next working day on Sunday / Holiday
                </label>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => { setShowAddConfig(null); setConfigFormError(null); }} className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">
                  {saving ? 'Saving...' : 'Save Configuration'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Invoice Modal */}
      {showAddInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Create Client Invoice</h2>
              <button type="button" onClick={() => setShowAddInvoice(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveInvoice} noValidate className="p-6 space-y-4">
              {invoiceFormError && (
                <div className="p-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{invoiceFormError}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Client</label>
                <select value={invClientId} onChange={(e) => setInvClientId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Number *</label>
                  <input required value={invNumber} onChange={(e) => { setInvNumber(e.target.value); if (invoiceFormError) setInvoiceFormError(null); }} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Financial Year</label>
                  <select value={invFy} onChange={(e) => setInvFy(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md bg-white">
                    {FINANCIAL_YEARS.map((fy) => <option key={fy} value={fy}>{fy}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Service Description *</label>
                <input required value={invDesc} onChange={(e) => { setInvDesc(e.target.value); if (invoiceFormError) setInvoiceFormError(null); }} placeholder="e.g. Monthly GST Retainer & Advisory" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Professional Fee (INR) *</label>
                  <input type="number" min={1} required value={invSubtotal} onChange={(e) => { setInvSubtotal(e.target.value); if (invoiceFormError) setInvoiceFormError(null); }} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md" />
                  <p className="text-[11px] text-slate-500 mt-1">
                    +18% GST = {formatCurrencyINR(Math.round((Math.max(0, Number(invSubtotal)) || 0) * 1.18))}
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Due Date *</label>
                  <input type="date" required value={invDueDate} onChange={(e) => { setInvDueDate(e.target.value); if (invoiceFormError) setInvoiceFormError(null); }} className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => { setShowAddInvoice(false); setInvoiceFormError(null); }} className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer">Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">
                  {saving ? 'Creating...' : 'Issue Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
