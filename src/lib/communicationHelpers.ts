import type {
  Client,
  CommunicationLanguage,
  CommunicationTemplate,
  ComplianceConfig,
  ComplianceRecurrence,
  TaskRecurrence,
} from '../types';

export interface TemplateRenderContext {
  clientName: string;
  contactName?: string;
  dueDate?: string;
  pendingDocs?: string;
  filingTitle?: string;
  invoiceNumber?: string;
  amount?: string;
  rejectionReason?: string;
  documentName?: string;
  acknowledgementNo?: string;
  portalLink?: string;
  firmName?: string;
}

export function renderTemplateString(template: string, ctx: TemplateRenderContext): string {
  const vars: Record<string, string> = {
    '{{client_name}}': ctx.clientName || 'Valued Client',
    '{{contact_name}}': ctx.contactName || ctx.clientName || 'Sir/Madam',
    '{{due_date}}': ctx.dueDate || 'the upcoming due date',
    '{{pending_docs}}': ctx.pendingDocs || 'requested compliance documents',
    '{{filing_title}}': ctx.filingTitle || 'statutory return',
    '{{invoice_number}}': ctx.invoiceNumber || 'Invoice',
    '{{amount}}': ctx.amount || 'the due amount',
    '{{rejection_reason}}': ctx.rejectionReason || 'document clarity or completeness mismatch',
    '{{document_name}}': ctx.documentName || 'uploaded document',
    '{{acknowledgement_no}}': ctx.acknowledgementNo || 'Available in Portal',
    '{{portal_link}}': ctx.portalLink || window.location.origin,
    '{{firm_name}}': ctx.firmName || 'LedgerAxis Chartered Accountants',
  };

  let out = template || '';
  for (const [token, val] of Object.entries(vars)) {
    out = out.split(token).join(val);
  }
  return out;
}

export function getTemplateBodyByLanguage(
  tpl: Pick<CommunicationTemplate, 'bodyEn' | 'bodyHi' | 'bodyGu'>,
  lang: CommunicationLanguage
): string {
  if (lang === 'hi' && tpl.bodyHi.trim()) return tpl.bodyHi;
  if (lang === 'gu' && tpl.bodyGu.trim()) return tpl.bodyGu;
  return tpl.bodyEn;
}

export function buildClientPortalUrl(client: Client): string {
  return `${window.location.origin}/?portal=${encodeURIComponent(client.portalAccessToken)}`;
}

export const SYSTEM_COMMUNICATION_TEMPLATES: Array<
  Omit<CommunicationTemplate, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
> = [
  {
    name: 'Pending Document Request & Reminder',
    eventType: 'document_reminder',
    channel: 'all',
    metaTemplateName: 'ca_pending_docs_reminder_v1',
    metaApprovalStatus: 'approved',
    subjectEn: 'Action Required: Pending Documents for {{filing_title}} (Due {{due_date}})',
    bodyEn:
      'Dear {{client_name}}, this is a gentle reminder from {{firm_name}} to upload your pending documents ({{pending_docs}}) by {{due_date}} to avoid late filing fees. Upload securely here: {{portal_link}}',
    bodyHi:
      'प्रिय {{client_name}}, {{firm_name}} की ओर से विनम्र अनुस्मारक: कृपया विलंब शुल्क से बचने के लिए अपने लंबित दस्तावेज़ ({{pending_docs}}) {{due_date}} तक अपलोड करें। सुरक्षित पोर्टल लिंक: {{portal_link}}',
    bodyGu:
      'પ્રિય {{client_name}}, {{firm_name}} તરફથી નમ્ર યાદગીરી: વિલંબ દંડ ટાળવા માટે કૃપા કરીને તમારા બાકી દસ્તાવેજો ({{pending_docs}}) {{due_date}} સુધીમાં અપલોડ કરો. સુરક્ષિત પોર્ટલ લિંક: {{portal_link}}',
    isSystem: true,
  },
  {
    name: 'New Document Collection Request',
    eventType: 'document_request',
    channel: 'all',
    metaTemplateName: 'ca_document_request_v1',
    metaApprovalStatus: 'approved',
    subjectEn: 'Document Request: {{filing_title}} — Due {{due_date}}',
    bodyEn:
      'Hello {{client_name}}, {{firm_name}} has created a document request for {{filing_title}}. Required items: {{pending_docs}}. Please submit via your client portal before {{due_date}}: {{portal_link}}',
    bodyHi:
      'नमस्ते {{client_name}}, {{firm_name}} ने {{filing_title}} के लिए दस्तावेज़ अनुरोध बनाया है। आवश्यक दस्तावेज़: {{pending_docs}}। कृपया {{due_date}} से पहले अपने क्लाइंट पोर्टल पर अपलोड करें: {{portal_link}}',
    bodyGu:
      'નમસ્તે {{client_name}}, {{firm_name}} એ {{filing_title}} માટે દસ્તાવેજ વિનંતી બનાવી છે. જરૂરી દસ્તાવેજો: {{pending_docs}}. કૃપા કરીને {{due_date}} પહેલા તમારા ક્લાયન્ટ પોર્ટલ પર અપલોડ કરો: {{portal_link}}',
    isSystem: true,
  },
  {
    name: 'Document Rejected — Re-upload Needed',
    eventType: 'document_rejected',
    channel: 'all',
    metaTemplateName: 'ca_document_rejected_v1',
    metaApprovalStatus: 'approved',
    subjectEn: 'Re-upload Needed: {{document_name}} Rejected During CA Review',
    bodyEn:
      'Dear {{client_name}}, the uploaded file "{{document_name}}" could not be approved. Reason: {{rejection_reason}}. Please upload a clear/corrected copy at {{portal_link}} — {{firm_name}}.',
    bodyHi:
      'प्रिय {{client_name}}, आपका अपलोड किया गया दस्तावेज़ "{{document_name}}" समीक्षा में अस्वीकार कर दिया गया है। कारण: {{rejection_reason}}। कृपया स्पष्ट/सही प्रति {{portal_link}} पर पुनः अपलोड करें — {{firm_name}}।',
    bodyGu:
      'પ્રિય {{client_name}}, તમારો અપલોડ કરેલો દસ્તાવેજ "{{document_name}}" સમીક્ષામાં અસ્વીકાર કરવામાં આવ્યો છે. કારણ: {{rejection_reason}}. કૃપા કરીને સ્પષ્ટ/સાચી નકલ {{portal_link}} પર ફરીથી અપલોડ કરો — {{firm_name}}.',
    isSystem: true,
  },
  {
    name: 'Statutory Filing Completed Notification',
    eventType: 'filing_completed',
    channel: 'all',
    metaTemplateName: 'ca_filing_completed_v1',
    metaApprovalStatus: 'approved',
    subjectEn: 'Filed Successfully: {{filing_title}} (ARN: {{acknowledgement_no}})',
    bodyEn:
      'Dear {{client_name}}, your {{filing_title}} has been filed successfully. Acknowledgement / ARN: {{acknowledgement_no}}. Download the filed return copy anytime from your portal: {{portal_link}} — {{firm_name}}.',
    bodyHi:
      'प्रिय {{client_name}}, आपका {{filing_title}} सफलतापूर्वक फाइल कर दिया गया है। पावती / ARN नंबर: {{acknowledgement_no}}। फाइल की गई प्रति अपने पोर्टल से डाउनलोड करें: {{portal_link}} — {{firm_name}}।',
    bodyGu:
      'પ્રિય {{client_name}}, તમારું {{filing_title}} સફળતાપૂર્વક ફાઇલ થઈ ગયું છે. રસીદ / ARN નંબર: {{acknowledgement_no}}. ફાઇલ કરેલી નકલ તમારા પોર્ટલ પરથી ડાઉનલોડ કરો: {{portal_link}} — {{firm_name}}.',
    isSystem: true,
  },
  {
    name: 'Professional Fee Payment Reminder',
    eventType: 'payment_reminder',
    channel: 'all',
    metaTemplateName: 'ca_invoice_payment_reminder_v1',
    metaApprovalStatus: 'approved',
    subjectEn: 'Payment Reminder: Invoice {{invoice_number}} ({{amount}}) Due {{due_date}}',
    bodyEn:
      'Dear {{client_name}}, invoice {{invoice_number}} for {{amount}} is due on {{due_date}}. Kindly arrange payment via NEFT/UPI and view invoice details on your client portal: {{portal_link}} — {{firm_name}}.',
    bodyHi:
      'प्रिय {{client_name}}, इनवॉइस {{invoice_number}} (राशि {{amount}}) की देय तिथि {{due_date}} है। कृपया NEFT/UPI द्वारा भुगतान करें और पोर्टल पर विवरण देखें: {{portal_link}} — {{firm_name}}।',
    bodyGu:
      'પ્રિય {{client_name}}, ઇનવોઇસ {{invoice_number}} (રકમ {{amount}}) ની નિયત તારીખ {{due_date}} છે. કૃપા કરીને NEFT/UPI દ્વારા ચુકવણી કરો અને પોર્ટલ પર વિગતો જુઓ: {{portal_link}} — {{firm_name}}.',
    isSystem: true,
  },
  {
    name: 'Advance Tax Installment Reminder',
    eventType: 'advance_tax_reminder',
    channel: 'all',
    metaTemplateName: 'ca_advance_tax_reminder_v1',
    metaApprovalStatus: 'approved',
    subjectEn: 'Advance Tax Reminder: {{filing_title}} Due {{due_date}}',
    bodyEn:
      'Dear {{client_name}}, your {{filing_title}} payment is due on {{due_date}}. Please confirm estimated profit figures with your CA team so we can generate the challan on time: {{portal_link}} — {{firm_name}}.',
    bodyHi:
      'प्रिय {{client_name}}, आपकी {{filing_title}} किस्त {{due_date}} को देय है। समय पर चालान तैयार करने के लिए कृपया अपनी अनुमानित आय की पुष्टि करें: {{portal_link}} — {{firm_name}}।',
    bodyGu:
      'પ્રિય {{client_name}}, તમારો {{filing_title}} હપ્તો {{due_date}} ના રોજ ભરવાનો છે. સમયસર ચલણ તૈયાર કરવા માટે કૃપા કરીને અંદાજિત આવકની પુષ્ટિ કરો: {{portal_link}} — {{firm_name}}.',
    isSystem: true,
  },
];

// Default configurable compliance rules referencing official statutory calendars (editable in UI)
export const DEFAULT_COMPLIANCE_CONFIGS: Array<
  Omit<ComplianceConfig, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
> = [
  {
    configType: 'due_date_rule',
    name: 'GSTR-1 Monthly Return (Regular Taxpayers)',
    category: 'GST',
    returnSubType: 'GSTR-1',
    frequency: 'monthly',
    dueDay: 11,
    dueMonth: 0,
    shiftOnHoliday: true,
    officialSourceRef: 'CBIC Notification No. 83/2020-CT (Verify latest CBIC portal updates)',
    lastVerifiedDate: '2026-12-01',
    description: 'Outward supplies return for regular monthly taxpayers due on the 11th of the succeeding month.',
    active: true,
  },
  {
    configType: 'due_date_rule',
    name: 'GSTR-3B Monthly Return & Tax Payment',
    category: 'GST',
    returnSubType: 'GSTR-3B',
    frequency: 'monthly',
    dueDay: 20,
    dueMonth: 0,
    shiftOnHoliday: true,
    officialSourceRef: 'CBIC Rule 61(1) CGST Rules (Verify state-wise QRMP / monthly notifications)',
    lastVerifiedDate: '2026-12-01',
    description: 'Monthly summary GST return and self-assessed tax payment due on the 20th of the succeeding month.',
    active: true,
  },
  {
    configType: 'due_date_rule',
    name: 'GSTR-9 & GSTR-9C Annual Return & Reconciliation',
    category: 'GST',
    returnSubType: 'GSTR-9',
    frequency: 'yearly',
    dueDay: 31,
    dueMonth: 12,
    shiftOnHoliday: false,
    officialSourceRef: 'Sec 44 CGST Act & CBIC Annual Return Circulars (Configurable per FY)',
    lastVerifiedDate: '2026-12-01',
    description: 'Annual GST return (GSTR-9) and self-certified reconciliation statement (GSTR-9C) for eligible turnover.',
    active: true,
  },
  {
    configType: 'due_date_rule',
    name: 'TDS Monthly Challan Deposit (ITNS 281)',
    category: 'TDS',
    returnSubType: 'TDS Challan ITNS 281',
    frequency: 'monthly',
    dueDay: 7,
    dueMonth: 0,
    shiftOnHoliday: true,
    officialSourceRef: 'Rule 30 Income-tax Rules, 1962 (7th of succeeding month; 30 Apr for March)',
    lastVerifiedDate: '2026-12-01',
    description: 'Monthly deposit of tax deducted at source for non-government deductors.',
    active: true,
  },
  {
    configType: 'due_date_rule',
    name: 'Quarterly TDS Return (Form 24Q / 26Q / 27Q)',
    category: 'TDS',
    returnSubType: 'Form 26Q',
    frequency: 'quarterly',
    dueDay: 31,
    dueMonth: 0,
    shiftOnHoliday: true,
    officialSourceRef: 'Rule 31A Income-tax Rules (31 Jul, 31 Oct, 31 Jan, 31 May)',
    lastVerifiedDate: '2026-12-01',
    description: 'Quarterly e-TDS return filing with TRACES challan validation.',
    active: true,
  },
  {
    configType: 'due_date_rule',
    name: 'Advance Tax Quarterly Installments',
    category: 'Advance Tax',
    returnSubType: 'Q3 Installment (75%)',
    frequency: 'quarterly',
    dueDay: 15,
    dueMonth: 0,
    shiftOnHoliday: true,
    officialSourceRef: 'Sec 211 Income-tax Act (15 Jun 15%, 15 Sep 45%, 15 Dec 75%, 15 Mar 100%)',
    lastVerifiedDate: '2026-12-01',
    description: 'Quarterly advance tax payment schedule for taxpayers with estimated tax liability >= INR 10,000.',
    active: true,
  },
  {
    configType: 'due_date_rule',
    name: 'Tax Audit Report (Form 3CA/3CB-3CD)',
    category: 'Audit',
    returnSubType: 'Tax Audit (Form 3CD)',
    frequency: 'yearly',
    dueDay: 30,
    dueMonth: 9,
    shiftOnHoliday: false,
    officialSourceRef: 'Sec 44AB Income-tax Act (Configurable if CBDT extends due date)',
    lastVerifiedDate: '2026-12-01',
    description: 'Annual tax audit report upload on e-Filing portal one month prior to ITR audit due date.',
    active: true,
  },
  {
    configType: 'due_date_rule',
    name: 'ROC Annual Filing (AOC-4 & MGT-7)',
    category: 'ROC',
    returnSubType: 'AOC-4',
    frequency: 'yearly',
    dueDay: 29,
    dueMonth: 10,
    shiftOnHoliday: false,
    officialSourceRef: 'Sec 137 & Sec 92 Companies Act, 2013 (30 / 60 days from AGM)',
    lastVerifiedDate: '2026-12-01',
    description: 'Annual financial statements (AOC-4) and annual return (MGT-7/7A) on MCA V3 portal.',
    active: true,
  },
  {
    configType: 'holiday',
    name: 'Christmas (National Bank Holiday)',
    category: 'Holiday',
    holidayDate: '2026-12-25',
    holidayScope: 'All India',
    shiftOnHoliday: true,
    officialSourceRef: 'RBI Negotiable Instruments Act Holiday List 2026',
    lastVerifiedDate: '2026-12-01',
    description: 'Gazetted public holiday; statutory payments due on this date roll forward to next working day.',
    active: true,
  },
  {
    configType: 'holiday',
    name: 'Republic Day',
    category: 'Holiday',
    holidayDate: '2027-01-26',
    holidayScope: 'All India',
    shiftOnHoliday: true,
    officialSourceRef: 'Gazette of India National Holiday List 2027',
    lastVerifiedDate: '2026-12-01',
    description: 'National holiday across all states and banking channels.',
    active: true,
  },
  {
    configType: 'holiday',
    name: 'Maha Shivaratri / Bank Holiday',
    category: 'Holiday',
    holidayDate: '2027-03-06',
    holidayScope: 'Maharashtra & Gujarat',
    shiftOnHoliday: true,
    officialSourceRef: 'State Bank Holiday Schedule 2027',
    lastVerifiedDate: '2026-12-01',
    description: 'Regional banking holiday.',
    active: true,
  },
  {
    configType: 'custom_type',
    name: 'PT / Professional Tax Monthly Return',
    category: 'Custom',
    returnSubType: 'Professional Tax',
    frequency: 'monthly',
    dueDay: 30,
    dueMonth: 0,
    shiftOnHoliday: true,
    officialSourceRef: 'State Commercial Tax Dept Circular (MH / KA / GJ)',
    lastVerifiedDate: '2026-12-01',
    description: 'State-level employer professional tax deduction & monthly return.',
    active: true,
  },
  {
    configType: 'custom_type',
    name: 'PF & ESIC Monthly ECR Challan',
    category: 'Custom',
    returnSubType: 'PF / ESIC ECR',
    frequency: 'monthly',
    dueDay: 15,
    dueMonth: 0,
    shiftOnHoliday: true,
    officialSourceRef: 'EPFO & ESIC Statutory Payment Calendar',
    lastVerifiedDate: '2026-12-01',
    description: 'Monthly EPF & ESIC contribution upload and challan payment.',
    active: true,
  },
];

/**
 * Adjusts a YYYY-MM-DD due date forward if it falls on a Sunday or configured active holiday.
 */
export function adjustDueDateForHolidays(
  dateStr: string,
  holidays: ComplianceConfig[],
  shiftOnHoliday = true
): { adjustedDate: string; wasAdjusted: boolean; reason: string } {
  if (!dateStr || !shiftOnHoliday) {
    return { adjustedDate: dateStr, wasAdjusted: false, reason: '' };
  }
  const holidayMap = new Map<string, string>();
  for (const h of holidays) {
    if (h.configType === 'holiday' && h.active && h.holidayDate) {
      holidayMap.set(h.holidayDate, h.name);
    }
  }

  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return { adjustedDate: dateStr, wasAdjusted: false, reason: '' };
  }

  const reasons: string[] = [];
  let guard = 0;
  while (guard < 10) {
    const iso = parsed.toISOString().slice(0, 10);
    const dayOfWeek = parsed.getDay();
    if (holidayMap.has(iso)) {
      reasons.push(holidayMap.get(iso) || 'Holiday');
      parsed.setDate(parsed.getDate() + 1);
      guard += 1;
    } else if (dayOfWeek === 0) {
      reasons.push('Sunday');
      parsed.setDate(parsed.getDate() + 1);
      guard += 1;
    } else {
      break;
    }
  }

  const adjusted = parsed.toISOString().slice(0, 10);
  return {
    adjustedDate: adjusted,
    wasAdjusted: adjusted !== dateStr,
    reason: reasons.length > 0 ? `Shifted from ${dateStr} (${reasons.join(', ')})` : '',
  };
}

export function advanceDateByRecurrence(
  dateStr: string,
  recurrence: ComplianceRecurrence | TaskRecurrence
): string {
  const base = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(base.getTime())) return dateStr;
  switch (recurrence) {
    case 'weekly':
      base.setDate(base.getDate() + 7);
      break;
    case 'monthly':
      base.setMonth(base.getMonth() + 1);
      break;
    case 'quarterly':
      base.setMonth(base.getMonth() + 3);
      break;
    case 'half_yearly':
      base.setMonth(base.getMonth() + 6);
      break;
    case 'yearly':
      base.setFullYear(base.getFullYear() + 1);
      break;
    default:
      return dateStr;
  }
  return base.toISOString().slice(0, 10);
}
