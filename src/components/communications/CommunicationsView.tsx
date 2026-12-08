import React, { useEffect, useMemo, useState } from 'react';
import {
  Send,
  Users,
  FileText,
  History,
  Zap,
  Search,
  Plus,
  CheckSquare,
  Square,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  ExternalLink,
  Trash2,
  Edit3,
  X,
  MessageCircle,
  Mail,
  Bell,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../ui/DataTable';
import {
  dispatchCommunicationsBatch,
  fetchCommunicationStatus,
  fetchWhatsAppWebhookEvents,
  type CommunicationIntegrationStatus,
} from '../../lib/api';
import {
  buildClientPortalUrl,
  getTemplateBodyByLanguage,
  renderTemplateString,
} from '../../lib/communicationHelpers';
import {
  daysUntil,
  formatCurrencyINR,
  formatDateShort,
  formatDateTimeShort,
  formatStatusLabel,
  generateSafeId,
  getStatusTextClass,
} from '../../lib/formatters';
import {
  LANGUAGE_LABELS,
  type Client,
  type CommunicationChannel,
  type CommunicationEventType,
  type CommunicationLanguage,
  type CommunicationLog,
  type CommunicationTemplate,
  type ComplianceItem,
  type DeliveryStatus,
  type DocumentRequest,
  type Invoice,
} from '../../types';

interface CommunicationsViewProps {
  clients: Client[];
  requests: DocumentRequest[];
  complianceItems: ComplianceItem[];
  invoices: Invoice[];
  templates: CommunicationTemplate[];
  logs: CommunicationLog[];
  loading: boolean;
  onUpdateClientConsent: (
    client: Client,
    updates: {
      whatsappOptIn: boolean;
      whatsappNumber: string;
      whatsappConsentDate: string;
      whatsappConsentSource: string;
      preferredLanguage: CommunicationLanguage;
    }
  ) => Promise<void>;
  onRecordCommunication: (params: {
    client: Client;
    channel: CommunicationChannel;
    eventType: CommunicationEventType;
    language: CommunicationLanguage;
    templateId?: string;
    templateName?: string;
    campaignId?: string;
    recipient: string;
    subject?: string;
    messageBody: string;
    consentVerified: boolean;
    providerMode: CommunicationLog['providerMode'];
    providerMessageId?: string;
    deliveryStatus: DeliveryStatus;
    errorMessage?: string;
    createInAppNotification?: boolean;
  }) => Promise<void>;
  onUpdateLogStatus: (
    logId: string,
    updates: { deliveryStatus?: DeliveryStatus; clientResponse?: string }
  ) => Promise<void>;
  onCreateTemplate: (
    payload: Omit<CommunicationTemplate, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateTemplate: (
    templateId: string,
    updates: Partial<Omit<CommunicationTemplate, 'id' | 'isSystem' | 'createdBy' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onDeleteTemplate: (templateId: string) => Promise<void>;
  onSeedDefaults?: () => Promise<void>;
}

type CommTab = 'bulk' | 'single' | 'automation' | 'templates' | 'logs';
type BulkAudience = 'pending_docs' | 'upcoming_filings' | 'unpaid_invoices' | 'all_active';

const EVENT_LABELS: Record<CommunicationEventType, string> = {
  document_reminder: 'Document Reminder',
  document_request: 'Document Request',
  document_rejected: 'Document Rejected',
  filing_completed: 'Filing Completed',
  payment_reminder: 'Payment Reminder',
  advance_tax_reminder: 'Advance Tax Reminder',
  custom: 'Custom Message',
};

export function CommunicationsView({
  clients,
  requests,
  complianceItems,
  invoices,
  templates,
  logs,
  loading,
  onUpdateClientConsent,
  onRecordCommunication,
  onUpdateLogStatus,
  onCreateTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
  onSeedDefaults,
}: CommunicationsViewProps) {
  const [subTab, setSubTab] = useState<CommTab>('bulk');
  const [integration, setIntegration] = useState<CommunicationIntegrationStatus | null>(null);
  const [syncingWebhooks, setSyncingWebhooks] = useState(false);

  // Bulk Reminder State
  const [audience, setAudience] = useState<BulkAudience>('pending_docs');
  const [bulkSearch, setBulkSearch] = useState('');
  const [selectedClientIds, setSelectedClientIds] = useState<Set<string>>(new Set());
  const [bulkEventType, setBulkEventType] = useState<CommunicationEventType>('document_reminder');
  const [bulkTemplateId, setBulkTemplateId] = useState<string>('');
  const [bulkCustomBody, setBulkCustomBody] = useState('');
  const [bulkLangMode, setBulkLangMode] = useState<'client_pref' | CommunicationLanguage>('client_pref');
  const [bulkChannels, setBulkChannels] = useState<{ whatsapp: boolean; email: boolean; in_app: boolean }>({
    whatsapp: true,
    email: true,
    in_app: true,
  });
  const [previewClientId, setPreviewClientId] = useState<string>('');
  const [sendingBulk, setSendingBulk] = useState(false);
  const [lastDispatchLinks, setLastDispatchLinks] = useState<
    Array<{ clientName: string; status: string; waDeepLink?: string; note?: string }>
  >([]);

  // Single / Custom Message State
  const [singleClientId, setSingleClientId] = useState<string>(clients[0]?.id || '');
  const [singleEventType, setSingleEventType] = useState<CommunicationEventType>('custom');
  const [singleTemplateId, setSingleTemplateId] = useState<string>('');
  const [singleLang, setSingleLang] = useState<CommunicationLanguage>('en');
  const [singleSubject, setSingleSubject] = useState('');
  const [singleBody, setSingleBody] = useState('');
  const [singleChannels, setSingleChannels] = useState<{ whatsapp: boolean; email: boolean; in_app: boolean }>({
    whatsapp: true,
    email: false,
    in_app: true,
  });
  const [sendingSingle, setSendingSingle] = useState(false);

  // Log filters & Response modal
  const [logSearch, setLogSearch] = useState('');
  const [logChannelFilter, setLogChannelFilter] = useState('all');
  const [logStatusFilter, setLogStatusFilter] = useState('all');
  const [logLangFilter, setLogLangFilter] = useState('all');
  const [editingLog, setEditingLog] = useState<CommunicationLog | null>(null);
  const [editLogStatus, setEditLogStatus] = useState<DeliveryStatus>('delivered');
  const [editLogResponse, setEditLogResponse] = useState('');

  // Template Modal State
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<CommunicationTemplate | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplEvent, setTplEvent] = useState<CommunicationEventType>('document_reminder');
  const [tplChannel, setTplChannel] = useState<CommunicationTemplate['channel']>('all');
  const [tplMetaName, setTplMetaName] = useState('');
  const [tplMetaStatus, setTplMetaStatus] = useState<CommunicationTemplate['metaApprovalStatus']>('local_custom');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBodyEn, setTplBodyEn] = useState('');
  const [tplBodyHi, setTplBodyHi] = useState('');
  const [tplBodyGu, setTplBodyGu] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);

  // Auto-reminder runner
  const [runningAuto, setRunningAuto] = useState<string | null>(null);

  useEffect(() => {
    fetchCommunicationStatus().then(setIntegration).catch(() => {});
  }, []);

  useEffect(() => {
    if (!bulkTemplateId && templates.length > 0) {
      const match = templates.find((t) => t.eventType === bulkEventType) || templates[0];
      if (match) setBulkTemplateId(match.id);
    }
  }, [templates, bulkTemplateId, bulkEventType]);

  useEffect(() => {
    if (!singleClientId && clients.length > 0) {
      setSingleClientId(clients[0].id);
    }
  }, [clients, singleClientId]);

  const activeClients = useMemo(() => clients.filter((c) => c.status === 'active'), [clients]);

  // Compute per-client pending documents, upcoming filings, and unpaid invoices
  const clientContextMap = useMemo(() => {
    const map = new Map<
      string,
      {
        pendingItems: string[];
        earliestDocDue: string;
        pendingFilings: ComplianceItem[];
        unpaidInvoices: Invoice[];
        totalUnpaid: number;
      }
    >();
    for (const c of activeClients) {
      const cReqs = requests.filter((r) => r.clientId === c.id && r.status !== 'approved');
      const missing: string[] = [];
      let earliestDocDue = '';
      for (const r of cReqs) {
        if (!earliestDocDue || r.dueDate < earliestDocDue) earliestDocDue = r.dueDate;
        for (const item of r.requiredItems || []) {
          if (item.status === 'missing' || item.status === 'rejected' || item.status === 'additional_requested') {
            missing.push(item.title);
          }
        }
      }
      const cFilings = complianceItems.filter((f) => f.clientId === c.id && f.status !== 'filed');
      const cInvs = invoices.filter((i) => i.clientId === c.id && i.status !== 'paid');
      const totalUnpaid = cInvs.reduce((s, i) => s + Math.max(0, i.totalAmount - i.paidAmount), 0);
      map.set(c.id, {
        pendingItems: missing,
        earliestDocDue,
        pendingFilings: cFilings,
        unpaidInvoices: cInvs,
        totalUnpaid,
      });
    }
    return map;
  }, [activeClients, requests, complianceItems, invoices]);

  const audienceClients = useMemo(() => {
    const q = bulkSearch.trim().toLowerCase();
    return activeClients.filter((c) => {
      const ctx = clientContextMap.get(c.id);
      if (audience === 'pending_docs' && (!ctx || ctx.pendingItems.length === 0)) return false;
      if (audience === 'upcoming_filings' && (!ctx || ctx.pendingFilings.length === 0)) return false;
      if (audience === 'unpaid_invoices' && (!ctx || ctx.unpaidInvoices.length === 0)) return false;
      if (q) {
        const hay = `${c.name} ${c.clientCode} ${c.pan} ${c.primaryEmail} ${c.phone} ${c.responsibleCaName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeClients, clientContextMap, audience, bulkSearch]);

  const selectedBulkTemplate = useMemo(
    () => templates.find((t) => t.id === bulkTemplateId) || null,
    [templates, bulkTemplateId]
  );

  function buildRenderedForClient(
    client: Client,
    eventType: CommunicationEventType,
    tpl: CommunicationTemplate | null,
    lang: CommunicationLanguage,
    customBodyOverride?: string
  ): { subject: string; body: string } {
    const ctx = clientContextMap.get(client.id);
    const pendingList =
      ctx && ctx.pendingItems.length > 0
        ? ctx.pendingItems.slice(0, 3).join(', ') + (ctx.pendingItems.length > 3 ? ` (+${ctx.pendingItems.length - 3} more)` : '')
        : 'monthly compliance documents';
    const nextFiling = ctx?.pendingFilings[0];
    const nextInv = ctx?.unpaidInvoices[0];

    const renderCtx = {
      clientName: client.name,
      contactName: client.authorizedReps?.[0]?.name || client.name,
      dueDate:
        eventType === 'payment_reminder' && nextInv
          ? formatDateShort(nextInv.dueDate)
          : eventType === 'filing_completed' || eventType === 'advance_tax_reminder'
            ? nextFiling
              ? formatDateShort(nextFiling.dueDate)
              : 'upcoming due date'
            : ctx?.earliestDocDue
              ? formatDateShort(ctx.earliestDocDue)
              : nextFiling
                ? formatDateShort(nextFiling.dueDate)
                : 'the due date',
      pendingDocs: pendingList,
      filingTitle: nextFiling?.title || 'Statutory Return Filing',
      invoiceNumber: nextInv?.invoiceNumber || 'Retainer Invoice',
      amount: ctx && ctx.totalUnpaid > 0 ? formatCurrencyINR(ctx.totalUnpaid) : 'due balance',
      acknowledgementNo: nextFiling?.acknowledgementNo || 'Available in Portal',
      portalLink: buildClientPortalUrl(client),
    };

    const rawBody =
      customBodyOverride && customBodyOverride.trim()
        ? customBodyOverride
        : tpl
          ? getTemplateBodyByLanguage(tpl, lang)
          : 'Dear {{client_name}}, please review your pending compliance items on {{portal_link}}.';
    const rawSubject = tpl?.subjectEn || `${EVENT_LABELS[eventType]} — {{client_name}}`;

    return {
      subject: renderTemplateString(rawSubject, renderCtx),
      body: renderTemplateString(rawBody, renderCtx),
    };
  }

  const toggleSelectClient = (id: string) => {
    setSelectedClientIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedClientIds(new Set(audienceClients.map((c) => c.id)));
  };

  const selectOptedInVisible = () => {
    setSelectedClientIds(new Set(audienceClients.filter((c) => c.whatsappOptIn).map((c) => c.id)));
  };

  const handleBulkDispatch = async () => {
    const targets = activeClients.filter((c) => selectedClientIds.has(c.id));
    if (targets.length === 0) return;
    if (!bulkChannels.whatsapp && !bulkChannels.email && !bulkChannels.in_app) return;

    setSendingBulk(true);
    setLastDispatchLinks([]);
    const campaignId = generateSafeId('cmpgn');
    const summaryLinks: Array<{ clientName: string; status: string; waDeepLink?: string; note?: string }> = [];

    try {
      // Build outbound server payloads for WhatsApp & Email
      const serverPayloads: Array<{
        client: Client;
        channel: 'whatsapp' | 'email';
        language: CommunicationLanguage;
        recipient: string;
        subject: string;
        body: string;
      }> = [];

      for (const client of targets) {
        const lang: CommunicationLanguage =
          bulkLangMode === 'client_pref' ? client.preferredLanguage || 'en' : bulkLangMode;
        const { subject, body } = buildRenderedForClient(
          client,
          bulkEventType,
          selectedBulkTemplate,
          lang,
          bulkCustomBody
        );

        if (bulkChannels.whatsapp) {
          serverPayloads.push({
            client,
            channel: 'whatsapp',
            language: lang,
            recipient: client.whatsappNumber || client.phone || '',
            subject,
            body,
          });
        }
        if (bulkChannels.email) {
          serverPayloads.push({
            client,
            channel: 'email',
            language: lang,
            recipient: client.primaryEmail,
            subject,
            body,
          });
        }
        if (bulkChannels.in_app) {
          await onRecordCommunication({
            client,
            channel: 'in_app',
            eventType: bulkEventType,
            language: lang,
            templateId: selectedBulkTemplate?.id || '',
            templateName: selectedBulkTemplate?.name || 'Bulk Reminder',
            campaignId,
            recipient: client.primaryEmail,
            subject,
            messageBody: body,
            consentVerified: true,
            providerMode: 'in_app_native',
            providerMessageId: generateSafeId('inapp'),
            deliveryStatus: 'delivered',
            createInAppNotification: true,
          });
        }
      }

      if (serverPayloads.length > 0) {
        const results = await dispatchCommunicationsBatch(
          serverPayloads.map((p) => ({
            clientId: p.client.id,
            clientName: p.client.name,
            channel: p.channel,
            recipient: p.recipient,
            subject: p.subject,
            messageBody: p.body,
            language: p.language,
            consentVerified: p.channel === 'whatsapp' ? Boolean(p.client.whatsappOptIn) : true,
            metaTemplateName:
              p.channel === 'whatsapp' && selectedBulkTemplate?.metaApprovalStatus === 'approved'
                ? selectedBulkTemplate.metaTemplateName
                : undefined,
          }))
        );

        for (let i = 0; i < serverPayloads.length; i += 1) {
          const item = serverPayloads[i];
          const res = results[i];
          if (!res) continue;

          await onRecordCommunication({
            client: item.client,
            channel: item.channel,
            eventType: bulkEventType,
            language: item.language,
            templateId: selectedBulkTemplate?.id || '',
            templateName: selectedBulkTemplate?.name || 'Bulk Reminder',
            campaignId,
            recipient: item.recipient || 'No number on file',
            subject: item.subject,
            messageBody: item.body,
            consentVerified: item.channel === 'whatsapp' ? Boolean(item.client.whatsappOptIn) : true,
            providerMode: res.providerMode,
            providerMessageId: res.providerMessageId,
            deliveryStatus: res.deliveryStatus,
            errorMessage: res.errorMessage,
          });

          if (item.channel === 'whatsapp') {
            summaryLinks.push({
              clientName: item.client.name,
              status: res.deliveryStatus,
              waDeepLink: res.waDeepLink,
              note: res.errorMessage || undefined,
            });
          }
        }
      }

      setLastDispatchLinks(summaryLinks);
      setSelectedClientIds(new Set());
    } finally {
      setSendingBulk(false);
    }
  };

  const applySingleTemplate = (tplId: string, lang: CommunicationLanguage, cId: string) => {
    const client = clients.find((c) => c.id === cId);
    const tpl = templates.find((t) => t.id === tplId) || null;
    if (!client || !tpl) return;
    const { subject, body } = buildRenderedForClient(client, tpl.eventType, tpl, lang);
    setSingleEventType(tpl.eventType);
    setSingleSubject(subject);
    setSingleBody(body);
  };

  const handleSendSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = clients.find((c) => c.id === singleClientId);
    if (!client || !singleBody.trim()) return;
    if (!singleChannels.whatsapp && !singleChannels.email && !singleChannels.in_app) return;

    setSendingSingle(true);
    setLastDispatchLinks([]);
    try {
      const tpl = templates.find((t) => t.id === singleTemplateId) || null;
      const payloads: Array<{ channel: 'whatsapp' | 'email'; recipient: string }> = [];
      if (singleChannels.whatsapp) {
        payloads.push({ channel: 'whatsapp', recipient: client.whatsappNumber || client.phone || '' });
      }
      if (singleChannels.email) {
        payloads.push({ channel: 'email', recipient: client.primaryEmail });
      }

      if (payloads.length > 0) {
        const results = await dispatchCommunicationsBatch(
          payloads.map((p) => ({
            clientId: client.id,
            clientName: client.name,
            channel: p.channel,
            recipient: p.recipient,
            subject: singleSubject || `${EVENT_LABELS[singleEventType]} — ${client.name}`,
            messageBody: singleBody.trim(),
            language: singleLang,
            consentVerified: p.channel === 'whatsapp' ? Boolean(client.whatsappOptIn) : true,
          }))
        );

        const waLinks: Array<{ clientName: string; status: string; waDeepLink?: string; note?: string }> = [];
        for (let i = 0; i < payloads.length; i += 1) {
          const p = payloads[i];
          const res = results[i];
          if (!res) continue;
          await onRecordCommunication({
            client,
            channel: p.channel,
            eventType: singleEventType,
            language: singleLang,
            templateId: tpl?.id || '',
            templateName: tpl?.name || 'Custom Message',
            recipient: p.recipient || 'No contact',
            subject: singleSubject,
            messageBody: singleBody.trim(),
            consentVerified: p.channel === 'whatsapp' ? Boolean(client.whatsappOptIn) : true,
            providerMode: res.providerMode,
            providerMessageId: res.providerMessageId,
            deliveryStatus: res.deliveryStatus,
            errorMessage: res.errorMessage,
          });
          if (p.channel === 'whatsapp') {
            waLinks.push({
              clientName: client.name,
              status: res.deliveryStatus,
              waDeepLink: res.waDeepLink,
              note: res.errorMessage || undefined,
            });
          }
        }
        setLastDispatchLinks(waLinks);
      }

      if (singleChannels.in_app) {
        await onRecordCommunication({
          client,
          channel: 'in_app',
          eventType: singleEventType,
          language: singleLang,
          templateId: tpl?.id || '',
          templateName: tpl?.name || 'Custom Message',
          recipient: client.primaryEmail,
          subject: singleSubject || EVENT_LABELS[singleEventType],
          messageBody: singleBody.trim(),
          consentVerified: true,
          providerMode: 'in_app_native',
          providerMessageId: generateSafeId('inapp'),
          deliveryStatus: 'delivered',
          createInAppNotification: true,
        });
      }
      setSingleBody('');
      setSingleSubject('');
    } finally {
      setSendingSingle(false);
    }
  };

  const handleRunAutoSweep = async (mode: 'pending_docs' | 'payment' | 'advance_tax') => {
    setRunningAuto(mode);
    try {
      const eventMap: Record<typeof mode, CommunicationEventType> = {
        pending_docs: 'document_reminder',
        payment: 'payment_reminder',
        advance_tax: 'advance_tax_reminder',
      };
      const eventType = eventMap[mode];
      const tpl = templates.find((t) => t.eventType === eventType) || templates[0] || null;
      const targets = activeClients.filter((c) => {
        const ctx = clientContextMap.get(c.id);
        if (!ctx) return false;
        if (mode === 'pending_docs') return ctx.pendingItems.length > 0;
        if (mode === 'payment') return ctx.unpaidInvoices.length > 0;
        return ctx.pendingFilings.some((f) => f.complianceType === 'Advance Tax');
      });

      if (targets.length === 0) return;
      const campaignId = generateSafeId(`auto_${mode}`);
      const serverMessages = targets.map((c) => {
        const lang = c.preferredLanguage || 'en';
        const { subject, body } = buildRenderedForClient(c, eventType, tpl, lang);
        return {
          client: c,
          lang,
          subject,
          body,
        };
      });

      const results = await dispatchCommunicationsBatch(
        serverMessages.map((m) => ({
          clientId: m.client.id,
          clientName: m.client.name,
          channel: 'whatsapp',
          recipient: m.client.whatsappNumber || m.client.phone || '',
          subject: m.subject,
          messageBody: m.body,
          language: m.lang,
          consentVerified: Boolean(m.client.whatsappOptIn),
          metaTemplateName: tpl?.metaApprovalStatus === 'approved' ? tpl.metaTemplateName : undefined,
        }))
      );

      for (let i = 0; i < serverMessages.length; i += 1) {
        const m = serverMessages[i];
        const res = results[i];
        if (res) {
          await onRecordCommunication({
            client: m.client,
            channel: 'whatsapp',
            eventType,
            language: m.lang,
            templateId: tpl?.id || '',
            templateName: tpl?.name || 'Automated Reminder',
            campaignId,
            recipient: m.client.whatsappNumber || m.client.phone || 'N/A',
            subject: m.subject,
            messageBody: m.body,
            consentVerified: Boolean(m.client.whatsappOptIn),
            providerMode: res.providerMode,
            providerMessageId: res.providerMessageId,
            deliveryStatus: res.deliveryStatus,
            errorMessage: res.errorMessage,
          });
        }
        await onRecordCommunication({
          client: m.client,
          channel: 'in_app',
          eventType,
          language: m.lang,
          templateId: tpl?.id || '',
          templateName: tpl?.name || 'Automated Reminder',
          campaignId,
          recipient: m.client.primaryEmail,
          subject: m.subject,
          messageBody: m.body,
          consentVerified: true,
          providerMode: 'in_app_native',
          providerMessageId: generateSafeId('inapp'),
          deliveryStatus: 'delivered',
          createInAppNotification: true,
        });
      }
    } finally {
      setRunningAuto(null);
    }
  };

  const handleSyncWebhookReceipts = async () => {
    setSyncingWebhooks(true);
    try {
      const events = await fetchWhatsAppWebhookEvents();
      for (const ev of events) {
        if (ev.type === 'status' && ev.providerMessageId && ev.status) {
          const matched = logs.find((l) => l.providerMessageId === ev.providerMessageId);
          if (matched && matched.deliveryStatus !== ev.status) {
            await onUpdateLogStatus(matched.id, { deliveryStatus: ev.status });
          }
        } else if (ev.type === 'reply' && ev.fromPhone && ev.replyText) {
          const digits = ev.fromPhone.replace(/[^\d]/g, '').slice(-10);
          const matched = logs.find(
            (l) => l.channel === 'whatsapp' && l.recipient.replace(/[^\d]/g, '').endsWith(digits)
          );
          if (matched && matched.clientResponse !== ev.replyText) {
            await onUpdateLogStatus(matched.id, {
              deliveryStatus: 'replied',
              clientResponse: ev.replyText,
            });
          }
        }
      }
    } finally {
      setSyncingWebhooks(false);
    }
  };

  const openTemplateModal = (tpl?: CommunicationTemplate) => {
    if (tpl) {
      setEditingTemplate(tpl);
      setTplName(tpl.name);
      setTplEvent(tpl.eventType);
      setTplChannel(tpl.channel);
      setTplMetaName(tpl.metaTemplateName);
      setTplMetaStatus(tpl.metaApprovalStatus);
      setTplSubject(tpl.subjectEn);
      setTplBodyEn(tpl.bodyEn);
      setTplBodyHi(tpl.bodyHi);
      setTplBodyGu(tpl.bodyGu);
    } else {
      setEditingTemplate(null);
      setTplName('');
      setTplEvent('custom');
      setTplChannel('all');
      setTplMetaName('');
      setTplMetaStatus('local_custom');
      setTplSubject('');
      setTplBodyEn('Dear {{client_name}}, ');
      setTplBodyHi('प्रिय {{client_name}}, ');
      setTplBodyGu('પ્રિય {{client_name}}, ');
    }
    setShowTemplateModal(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim() || !tplBodyEn.trim()) return;
    setSavingTpl(true);
    try {
      if (editingTemplate) {
        await onUpdateTemplate(editingTemplate.id, {
          name: tplName.trim(),
          eventType: tplEvent,
          channel: tplChannel,
          metaTemplateName: tplMetaName.trim(),
          metaApprovalStatus: tplMetaStatus,
          subjectEn: tplSubject.trim(),
          bodyEn: tplBodyEn.trim(),
          bodyHi: tplBodyHi.trim(),
          bodyGu: tplBodyGu.trim(),
        });
      } else {
        await onCreateTemplate({
          name: tplName.trim(),
          eventType: tplEvent,
          channel: tplChannel,
          metaTemplateName: tplMetaName.trim(),
          metaApprovalStatus: tplMetaStatus,
          subjectEn: tplSubject.trim(),
          bodyEn: tplBodyEn.trim(),
          bodyHi: tplBodyHi.trim(),
          bodyGu: tplBodyGu.trim(),
          isSystem: false,
        });
      }
      setShowTemplateModal(false);
    } finally {
      setSavingTpl(false);
    }
  };

  // Filtered Communication Logs
  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      if (logChannelFilter !== 'all' && l.channel !== logChannelFilter) return false;
      if (logStatusFilter !== 'all' && l.deliveryStatus !== logStatusFilter) return false;
      if (logLangFilter !== 'all' && l.language !== logLangFilter) return false;
      if (q) {
        const hay = `${l.clientName} ${l.recipient} ${l.templateName} ${l.messageBody} ${l.campaignId} ${l.clientResponse}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, logSearch, logChannelFilter, logStatusFilter, logLangFilter]);

  const optedInCount = activeClients.filter((c) => c.whatsappOptIn).length;
  const pendingDocsClientCount = activeClients.filter((c) => (clientContextMap.get(c.id)?.pendingItems.length || 0) > 0).length;
  const deliveredOrReadCount = logs.filter((l) => ['sent', 'delivered', 'read', 'replied'].includes(l.deliveryStatus)).length;

  const previewClient =
    activeClients.find((c) => c.id === previewClientId) ||
    activeClients.find((c) => selectedClientIds.has(c.id)) ||
    audienceClients[0] ||
    null;

  const previewRendered = useMemo(() => {
    if (!previewClient) return null;
    const lang: CommunicationLanguage =
      bulkLangMode === 'client_pref' ? previewClient.preferredLanguage || 'en' : bulkLangMode;
    return {
      lang,
      ...buildRenderedForClient(previewClient, bulkEventType, selectedBulkTemplate, lang, bulkCustomBody),
    };
  }, [previewClient, bulkLangMode, bulkEventType, selectedBulkTemplate, bulkCustomBody, clientContextMap]);

  const logColumns: ColumnDef<CommunicationLog>[] = [
    {
      key: 'sentAt',
      header: 'Timestamp',
      sortable: true,
      sortValue: (l) => l.createdAt?.toMillis() || 0,
      render: (l) => (
        <div className="font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
          <div>{formatDateTimeShort(l.createdAt)}</div>
          <div className="text-[11px] text-slate-400">{l.sentByName}</div>
        </div>
      ),
    },
    {
      key: 'client',
      header: 'Client & Recipient',
      sortable: true,
      sortValue: (l) => l.clientName,
      render: (l) => (
        <div>
          <div className="font-medium text-slate-900">{l.clientName}</div>
          <div className="text-xs text-slate-500 font-mono">
            {l.channel.toUpperCase()} · {l.recipient} · {l.language.toUpperCase()}
          </div>
        </div>
      ),
    },
    {
      key: 'message',
      header: 'Template & Message',
      render: (l) => (
        <div className="max-w-md">
          <div className="text-xs font-medium text-slate-800">
            {l.templateName} <span className="text-slate-400">· {EVENT_LABELS[l.eventType]}</span>
          </div>
          <p className="text-xs text-slate-600 line-clamp-2 mt-0.5">{l.messageBody}</p>
          {l.clientResponse && (
            <p className="text-xs text-teal-800 mt-1">Client reply: &ldquo;{l.clientResponse}&rdquo;</p>
          )}
          {l.errorMessage && <p className="text-xs text-red-700 mt-0.5">{l.errorMessage}</p>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Delivery Status',
      sortable: true,
      sortValue: (l) => l.deliveryStatus,
      render: (l) => (
        <div className="text-xs">
          <div className={getStatusTextClass(l.deliveryStatus)}>{formatStatusLabel(l.deliveryStatus)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {l.consentVerified ? 'Consent verified' : 'No WA opt-in'} · {formatStatusLabel(l.providerMode)}
          </div>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Track',
      align: 'right',
      render: (l) => (
        <button
          type="button"
          onClick={() => {
            setEditingLog(l);
            setEditLogStatus(l.deliveryStatus);
            setEditLogResponse(l.clientResponse || '');
          }}
          className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer whitespace-nowrap"
        >
          Log Status
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            WhatsApp & Client Communications
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Bulk document reminders in English, Hindi & Gujarati, approved WhatsApp Business opt-in governance, Email & In-App alerts, and full delivery logs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {templates.length === 0 && onSeedDefaults && (
            <button
              type="button"
              onClick={onSeedDefaults}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 cursor-pointer whitespace-nowrap"
            >
              Load EN / HI / GU Presets
            </button>
          )}
          <button
            type="button"
            disabled={syncingWebhooks}
            onClick={handleSyncWebhookReceipts}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingWebhooks ? 'animate-spin' : ''}`} />
            Sync Receipts
          </button>
          <button
            type="button"
            onClick={() => openTemplateModal()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Template
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Clients With Pending Docs</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-amber-700 mt-1">{pendingDocsClientCount}</p>
          <p className="text-xs text-slate-500 mt-1">Ready for bulk personalized reminder</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">WhatsApp Opt-In Consent</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-emerald-700 mt-1">
            {optedInCount} / {activeClients.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Verified Business API consent</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Messages Dispatched</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">{logs.length}</p>
          <p className="text-xs text-slate-500 mt-1">
            {deliveredOrReadCount} sent / delivered / replied
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Multilingual Templates</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">{templates.length}</p>
          <p className="text-xs text-slate-500 mt-1">English · हिन्दी · ગુજરાતી</p>
        </div>
      </div>

      {/* Approved Integration & Consent Notice Bar */}
      <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-medium text-slate-900">Channel Integrations:</span>
          <span>
            WhatsApp Business Cloud API ({integration?.whatsappApiVersion || 'v21.0'}):{' '}
            <strong className={integration?.whatsappConfigured ? 'text-emerald-700' : 'text-amber-700'}>
              {integration?.whatsappConfigured ? 'Live Connected' : 'Sandbox + Official wa.me Handoff'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            Email Gateway:{' '}
            <strong className={integration?.emailConfigured ? 'text-emerald-700' : 'text-amber-700'}>
              {integration?.emailConfigured ? 'Live Connected' : 'Sandbox Log Mode'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            In-App Portal Alerts: <strong className="text-emerald-700">Active</strong>
          </span>
        </div>
        <span className="text-[11px] text-slate-500">
          Consent policy enforced: clients without recorded opt-in are skipped on WhatsApp.
        </span>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        {(
          [
            { id: 'bulk', label: 'Bulk Reminders', icon: Users },
            { id: 'single', label: 'Send Message', icon: Send },
            { id: 'automation', label: 'Auto Triggers', icon: Zap },
            { id: 'templates', label: `Templates (${templates.length})`, icon: FileText },
            { id: 'logs', label: `Communication Log (${logs.length})`, icon: History },
          ] as Array<{ id: CommTab; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-teal-700 text-teal-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: BULK PERSONALIZED REMINDERS (STANDOUT FEATURE) */}
      {subTab === 'bulk' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 7 cols: Client Selection with Pending Docs Filter & Consent Toggle */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="p-4 border-b border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  1. Select Recipients ({selectedClientIds.size} selected of {audienceClients.length})
                </h2>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={selectAllVisible}
                    className="text-teal-700 font-medium hover:underline cursor-pointer"
                  >
                    Select All ({audienceClients.length})
                  </button>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={selectOptedInVisible}
                    className="text-slate-700 hover:underline cursor-pointer"
                  >
                    Opted-In Only
                  </button>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedClientIds(new Set())}
                    className="text-slate-500 hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    { id: 'pending_docs', label: 'Pending Documents' },
                    { id: 'upcoming_filings', label: 'Pending Filings' },
                    { id: 'unpaid_invoices', label: 'Unpaid Invoices' },
                    { id: 'all_active', label: 'All Active Clients' },
                  ] as Array<{ id: BulkAudience; label: string }>
                ).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      setAudience(a.id);
                      if (a.id === 'pending_docs') setBulkEventType('document_reminder');
                      if (a.id === 'unpaid_invoices') setBulkEventType('payment_reminder');
                      if (a.id === 'upcoming_filings') setBulkEventType('advance_tax_reminder');
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      audience === a.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={bulkSearch}
                  onChange={(e) => setBulkSearch(e.target.value)}
                  placeholder="Filter clients by name, PAN, code, phone, or CA manager..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {audienceClients.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No clients match this filter. Try switching to &ldquo;All Active Clients&rdquo;.
                </div>
              ) : (
                audienceClients.map((client) => {
                  const ctx = clientContextMap.get(client.id);
                  const checked = selectedClientIds.has(client.id);
                  const optedIn = Boolean(client.whatsappOptIn);
                  const lang = client.preferredLanguage || 'en';
                  return (
                    <div
                      key={client.id}
                      className={`px-4 py-3 flex items-start justify-between gap-3 hover:bg-slate-50 transition-colors ${
                        checked ? 'bg-teal-50/40' : ''
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleSelectClient(client.id)}
                          className="mt-0.5 text-slate-500 hover:text-teal-700 cursor-pointer shrink-0"
                          aria-label={`Select ${client.name}`}
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-teal-700" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <button
                              type="button"
                              onClick={() => setPreviewClientId(client.id)}
                              className="text-sm font-medium text-slate-900 hover:text-teal-800 text-left cursor-pointer truncate"
                            >
                              {client.name}
                            </button>
                            <span className="font-mono text-[11px] text-slate-400">
                              {lang.toUpperCase()}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {ctx && ctx.pendingItems.length > 0
                              ? `${ctx.pendingItems.length} missing doc(s)`
                              : 'No missing docs'}{' '}
                            · {ctx?.pendingFilings.length || 0} open filing(s)
                            {ctx && ctx.totalUnpaid > 0
                              ? ` · Due ${formatCurrencyINR(ctx.totalUnpaid)}`
                              : ''}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            WA: {client.whatsappNumber || client.phone || 'Not set'} · {client.primaryEmail}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateClientConsent(client, {
                              whatsappOptIn: !optedIn,
                              whatsappNumber: client.whatsappNumber || client.phone || '',
                              whatsappConsentDate: !optedIn ? new Date().toISOString().slice(0, 10) : '',
                              whatsappConsentSource: !optedIn ? 'Recorded by CA Staff' : 'Consent Revoked',
                              preferredLanguage: lang,
                            })
                          }
                          className={`inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer ${
                            optedIn ? 'text-emerald-700' : 'text-red-700'
                          }`}
                          title="Toggle client WhatsApp Business opt-in consent"
                        >
                          {optedIn ? (
                            <>
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Opted In
                            </>
                          ) : (
                            <>
                              <ShieldAlert className="w-3.5 h-3.5" />
                              No Consent
                            </>
                          )}
                        </button>
                        <select
                          value={lang}
                          onChange={(e) =>
                            onUpdateClientConsent(client, {
                              whatsappOptIn: optedIn,
                              whatsappNumber: client.whatsappNumber || client.phone || '',
                              whatsappConsentDate: client.whatsappConsentDate || '',
                              whatsappConsentSource: client.whatsappConsentSource || '',
                              preferredLanguage: e.target.value as CommunicationLanguage,
                            })
                          }
                          aria-label={`Preferred language for ${client.name}`}
                          className="text-[11px] border border-slate-200 rounded px-1.5 py-0.5 bg-white text-slate-600 cursor-pointer"
                        >
                          <option value="en">EN</option>
                          <option value="hi">HI</option>
                          <option value="gu">GU</option>
                        </select>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right 5 cols: Bulk Campaign Configuration & Personalized Preview */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">2. Configure Bulk Campaign</h2>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Campaign Event</label>
                <select
                  value={bulkEventType}
                  onChange={(e) => {
                    const ev = e.target.value as CommunicationEventType;
                    setBulkEventType(ev);
                    const matched = templates.find((t) => t.eventType === ev);
                    if (matched) setBulkTemplateId(matched.id);
                  }}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  {Object.entries(EVENT_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Language Mode</label>
                <select
                  value={bulkLangMode}
                  onChange={(e) =>
                    setBulkLangMode(e.target.value as 'client_pref' | CommunicationLanguage)
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="client_pref">Per Client Preference (EN/HI/GU)</option>
                  <option value="en">Force English</option>
                  <option value="hi">Force हिन्दी (Hindi)</option>
                  <option value="gu">Force ગુજરાતી (Gujarati)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Approved Message Template
              </label>
              <select
                value={bulkTemplateId}
                onChange={(e) => {
                  setBulkTemplateId(e.target.value);
                  setBulkCustomBody('');
                }}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="">— Custom Message —</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.metaApprovalStatus === 'approved' ? 'Meta Approved' : 'Custom'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Delivery Channels
              </label>
              <div className="flex flex-wrap gap-3 text-xs text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkChannels.whatsapp}
                    onChange={(e) => setBulkChannels((p) => ({ ...p, whatsapp: e.target.checked }))}
                  />
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-700" />
                  WhatsApp Business
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkChannels.email}
                    onChange={(e) => setBulkChannels((p) => ({ ...p, email: e.target.checked }))}
                  />
                  <Mail className="w-3.5 h-3.5 text-slate-600" />
                  Email
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkChannels.in_app}
                    onChange={(e) => setBulkChannels((p) => ({ ...p, in_app: e.target.checked }))}
                  />
                  <Bell className="w-3.5 h-3.5 text-teal-700" />
                  In-App Portal Alert
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Optional Custom Message Override
              </label>
              <textarea
                rows={2}
                value={bulkCustomBody}
                onChange={(e) => setBulkCustomBody(e.target.value)}
                placeholder="Leave blank to use the multilingual template above. Supports {{client_name}}, {{pending_docs}}, {{due_date}}, {{portal_link}}."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>

            {previewClient && previewRendered && (
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>Personalized Preview: <strong className="text-slate-800">{previewClient.name}</strong></span>
                  <span className="font-mono">{LANGUAGE_LABELS[previewRendered.lang]}</span>
                </div>
                <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {previewRendered.body}
                </p>
              </div>
            )}

            <button
              type="button"
              disabled={sendingBulk || selectedClientIds.size === 0}
              onClick={handleBulkDispatch}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-40 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {sendingBulk
                ? 'Dispatching Personalized Reminders...'
                : `Send Personalized Reminders (${selectedClientIds.size} client${selectedClientIds.size === 1 ? '' : 's'})`}
            </button>

            {lastDispatchLinks.length > 0 && (
              <div className="border-t border-slate-200 pt-3 space-y-2">
                <p className="text-xs font-medium text-slate-900">
                  Latest WhatsApp Dispatch Results ({lastDispatchLinks.length})
                </p>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 text-xs">
                  {lastDispatchLinks.map((item, idx) => (
                    <div key={idx} className="py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-medium text-slate-800">{item.clientName}</span>{' '}
                        <span className={getStatusTextClass(item.status)}>
                          · {formatStatusLabel(item.status)}
                        </span>
                        {item.note && <p className="text-[11px] text-red-700">{item.note}</p>}
                      </div>
                      {item.waDeepLink && item.status !== 'consent_skipped' && (
                        <a
                          href={item.waDeepLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline shrink-0"
                        >
                          Open WA
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: INDIVIDUAL / CUSTOM MESSAGE */}
      {subTab === 'single' && (
        <form
          onSubmit={handleSendSingle}
          className="bg-white border border-slate-200 rounded-lg p-6 max-w-3xl space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900">
            Send Individual WhatsApp, Email, or In-App Message
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Client *</label>
              <select
                value={singleClientId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSingleClientId(id);
                  const c = clients.find((x) => x.id === id);
                  if (c?.preferredLanguage) setSingleLang(c.preferredLanguage);
                  if (singleTemplateId) applySingleTemplate(singleTemplateId, c?.preferredLanguage || singleLang, id);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.whatsappOptIn ? '' : '(No WA Consent)'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Template Preset</label>
              <select
                value={singleTemplateId}
                onChange={(e) => {
                  setSingleTemplateId(e.target.value);
                  if (e.target.value) applySingleTemplate(e.target.value, singleLang, singleClientId);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="">Custom Message</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Language</label>
              <select
                value={singleLang}
                onChange={(e) => {
                  const lang = e.target.value as CommunicationLanguage;
                  setSingleLang(lang);
                  if (singleTemplateId) applySingleTemplate(singleTemplateId, lang, singleClientId);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="en">English</option>
                <option value="hi">हिन्दी (Hindi)</option>
                <option value="gu">ગુજરાતી (Gujarati)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Subject (Email & In-App Title)</label>
            <input
              type="text"
              value={singleSubject}
              onChange={(e) => setSingleSubject(e.target.value)}
              placeholder="e.g. GSTR-3B Document Checklist Reminder"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Message Body *</label>
            <textarea
              required
              rows={5}
              value={singleBody}
              onChange={(e) => setSingleBody(e.target.value)}
              placeholder="Write a custom message or select an English / Hindi / Gujarati template above..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap gap-4 text-xs text-slate-700">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={singleChannels.whatsapp}
                  onChange={(e) => setSingleChannels((p) => ({ ...p, whatsapp: e.target.checked }))}
                />
                WhatsApp Business
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={singleChannels.email}
                  onChange={(e) => setSingleChannels((p) => ({ ...p, email: e.target.checked }))}
                />
                Email
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={singleChannels.in_app}
                  onChange={(e) => setSingleChannels((p) => ({ ...p, in_app: e.target.checked }))}
                />
                In-App Notification
              </label>
            </div>
            <button
              type="submit"
              disabled={sendingSingle}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {sendingSingle ? 'Sending...' : 'Send Message'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: AUTOMATIC TRIGGERS & REMINDER SWEEPS */}
      {subTab === 'automation' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Document Rejection Alerts</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Automatically sends an In-App portal alert and logs a localized WhatsApp/Email notice whenever a CA rejects an uploaded document or requests a clearer scan.
                </p>
              </div>
              <span className="text-xs font-medium text-emerald-700 shrink-0">Auto-Wired</span>
            </div>
            <p className="text-[11px] text-slate-500">
              Triggered automatically from Document Review Drawer in Documents & AI OCR.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Filing Completion Notifications</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Automatically sends the client an acknowledgement (ARN) notification in their preferred language (EN/HI/GU) as soon as any compliance return is marked Filed.
                </p>
              </div>
              <span className="text-xs font-medium text-emerald-700 shrink-0">Auto-Wired</span>
            </div>
            <p className="text-[11px] text-slate-500">
              Triggered automatically from Compliance & Deadlines status updates.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Automated Pending Document Sweep</h3>
              <p className="text-xs text-slate-500 mt-1">
                Sends localized WhatsApp + In-App reminders to all {pendingDocsClientCount} active clients who currently have missing or rejected items in open document requests.
              </p>
            </div>
            <button
              type="button"
              disabled={runningAuto !== null || pendingDocsClientCount === 0}
              onClick={() => handleRunAutoSweep('pending_docs')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-40 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              {runningAuto === 'pending_docs'
                ? 'Sending Auto-Reminders...'
                : `Run Pending Docs Sweep (${pendingDocsClientCount} clients)`}
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Automated Payment & Advance Tax Reminders</h3>
              <p className="text-xs text-slate-500 mt-1">
                Dispatches personalized fee reminders to clients with unpaid/overdue invoices, or quarterly Advance Tax reminders in their preferred language.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={runningAuto !== null}
                onClick={() => handleRunAutoSweep('payment')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                {runningAuto === 'payment' ? 'Sending...' : 'Send Payment Reminders'}
              </button>
              <button
                type="button"
                disabled={runningAuto !== null}
                onClick={() => handleRunAutoSweep('advance_tax')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                {runningAuto === 'advance_tax' ? 'Sending...' : 'Send Advance Tax Reminders'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: MULTILINGUAL TEMPLATES (EN / HI / GU) */}
      {subTab === 'templates' && (
        <div className="space-y-4">
          {templates.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-3">
              <p className="text-sm text-slate-600">No communication templates found yet.</p>
              {onSeedDefaults && (
                <button
                  type="button"
                  onClick={onSeedDefaults}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md cursor-pointer"
                >
                  Load Default English, Hindi & Gujarati Templates
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {templates.map((tpl) => (
                <div key={tpl.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">{tpl.name}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {EVENT_LABELS[tpl.eventType]} · Channel: {tpl.channel.toUpperCase()}
                        {tpl.metaTemplateName ? ` · Meta ID: ${tpl.metaTemplateName}` : ''} ·{' '}
                        <span className={tpl.metaApprovalStatus === 'approved' ? 'text-emerald-700 font-medium' : 'text-slate-600'}>
                          {formatStatusLabel(tpl.metaApprovalStatus)}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openTemplateModal(tpl)}
                        className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                        title="Edit template"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      {!tpl.isSystem && (
                        <button
                          type="button"
                          onClick={() => onDeleteTemplate(tpl.id)}
                          className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                          title="Delete custom template"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="space-y-2 text-xs text-slate-600 border-t border-slate-100 pt-3">
                    <div>
                      <span className="font-semibold text-slate-800">EN:</span> {tpl.bodyEn}
                    </div>
                    {tpl.bodyHi && (
                      <div>
                        <span className="font-semibold text-slate-800">हिन्दी:</span> {tpl.bodyHi}
                      </div>
                    )}
                    {tpl.bodyGu && (
                      <div>
                        <span className="font-semibold text-slate-800">ગુજરાતી:</span> {tpl.bodyGu}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: COMMUNICATION LOG */}
      {subTab === 'logs' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search client, phone/email, template, or client reply..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <select
              value={logChannelFilter}
              onChange={(e) => setLogChannelFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="all">All Channels</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="email">Email</option>
              <option value="in_app">In-App</option>
            </select>
            <select
              value={logLangFilter}
              onChange={(e) => setLogLangFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="all">All Languages</option>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="gu">Gujarati</option>
            </select>
            <select
              value={logStatusFilter}
              onChange={(e) => setLogStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="all">All Statuses</option>
              <option value="queued">Queued</option>
              <option value="sent">Sent</option>
              <option value="delivered">Delivered</option>
              <option value="read">Read</option>
              <option value="replied">Replied</option>
              <option value="consent_skipped">Consent Skipped</option>
              <option value="failed">Failed</option>
            </select>
          </div>

          <DataTable
            data={filteredLogs}
            columns={logColumns}
            defaultSortKey="sentAt"
            defaultSortDir="desc"
            loading={loading}
            emptyTitle="No communication logs yet"
            emptyDescription="Send a bulk reminder or individual WhatsApp/Email message to track delivery and client responses."
          />
        </div>
      )}

      {/* Modal: Update Delivery Status & Client Response */}
      {editingLog && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Update Delivery & Response</h3>
              <button type="button" onClick={() => setEditingLog(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600">
                {editingLog.clientName} · {editingLog.channel.toUpperCase()} ({editingLog.recipient})
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Delivery Status</label>
                <select
                  value={editLogStatus}
                  onChange={(e) => setEditLogStatus(e.target.value as DeliveryStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="queued">Queued</option>
                  <option value="sent">Sent</option>
                  <option value="delivered">Delivered</option>
                  <option value="read">Read</option>
                  <option value="replied">Replied</option>
                  <option value="failed">Failed</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Client Response / Callback Note</label>
                <textarea
                  rows={3}
                  value={editLogResponse}
                  onChange={(e) => setEditLogResponse(e.target.value)}
                  placeholder="e.g. Client confirmed purchase register will be uploaded by 5 PM today."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingLog(null)}
                  className="px-3.5 py-1.5 text-xs border border-slate-300 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onUpdateLogStatus(editingLog.id, {
                      deliveryStatus: editLogStatus,
                      clientResponse: editLogResponse.trim(),
                    });
                    setEditingLog(null);
                  }}
                  className="px-4 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md cursor-pointer"
                >
                  Save Update
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create / Edit Multilingual Template */}
      {showTemplateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                {editingTemplate ? 'Edit Multilingual Template' : 'Create Multilingual Template'}
              </h2>
              <button type="button" onClick={() => setShowTemplateModal(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveTemplate} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Template Name *</label>
                  <input
                    required
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder="e.g. Monthly GST Document Follow-Up"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Event Trigger</label>
                  <select
                    value={tplEvent}
                    onChange={(e) => setTplEvent(e.target.value as CommunicationEventType)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    {Object.entries(EVENT_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Channel</label>
                  <select
                    value={tplChannel}
                    onChange={(e) => setTplChannel(e.target.value as CommunicationTemplate['channel'])}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="all">All Channels</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="email">Email</option>
                    <option value="in_app">In-App</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Meta Template Name</label>
                  <input
                    value={tplMetaName}
                    onChange={(e) => setTplMetaName(e.target.value)}
                    placeholder="ca_gst_reminder_v1"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Approval Status</label>
                  <select
                    value={tplMetaStatus}
                    onChange={(e) =>
                      setTplMetaStatus(e.target.value as CommunicationTemplate['metaApprovalStatus'])
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="approved">Meta Approved</option>
                    <option value="pending_review">Pending Review</option>
                    <option value="local_custom">Local Custom</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email / In-App Subject</label>
                <input
                  value={tplSubject}
                  onChange={(e) => setTplSubject(e.target.value)}
                  placeholder="Action Required: {{filing_title}} due {{due_date}}"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              <p className="text-[11px] text-slate-500 font-mono">
                Variables: {'{{client_name}}'}, {'{{due_date}}'}, {'{{pending_docs}}'}, {'{{filing_title}}'}, {'{{amount}}'}, {'{{acknowledgement_no}}'}, {'{{portal_link}}'}
              </p>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">English Body *</label>
                <textarea
                  required
                  rows={3}
                  value={tplBodyEn}
                  onChange={(e) => setTplBodyEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">हिन्दी (Hindi) Body</label>
                <textarea
                  rows={3}
                  value={tplBodyHi}
                  onChange={(e) => setTplBodyHi(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">ગુજરાતી (Gujarati) Body</label>
                <textarea
                  rows={3}
                  value={tplBodyGu}
                  onChange={(e) => setTplBodyGu(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowTemplateModal(false)}
                  className="px-4 py-2 text-sm border border-slate-300 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTpl}
                  className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md cursor-pointer"
                >
                  {savingTpl ? 'Saving...' : 'Save Template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
