import type { Timestamp } from 'firebase/firestore';

export function clampStr(val: unknown, maxLen: number): string {
  if (val === null || val === undefined) return '';
  return String(val).trim().slice(0, maxLen);
}

export function generateSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function generateAccessToken(): string {
  const arr = new Uint8Array(18);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function formatCurrencyINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDateShort(input?: string | Timestamp | null): string {
  if (!input) return '—';
  let date: Date;
  if (typeof input === 'string') {
    date = new Date(input);
  } else if (typeof (input as Timestamp).toDate === 'function') {
    date = (input as Timestamp).toDate();
  } else {
    return '—';
  }
  if (Number.isNaN(date.getTime())) return typeof input === 'string' ? input : '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTimeShort(input?: string | Timestamp | null): string {
  if (!input) return '—';
  let date: Date;
  if (typeof input === 'string') {
    date = new Date(input);
  } else if (typeof (input as Timestamp).toDate === 'function') {
    date = (input as Timestamp).toDate();
  } else {
    return '—';
  }
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function daysUntil(dateStr: string): number {
  const target = new Date(dateStr);
  if (Number.isNaN(target.getTime())) return 0;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function normalizeEmailList(emails: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const e of emails) {
    const clean = e.trim().toLowerCase().slice(0, 160);
    if (clean && clean.includes('@') && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
    if (out.length >= 20) break;
  }
  return out;
}

export function detectClientDuplicates<
  T extends { id?: string; name: string; pan: string; cin?: string; primaryEmail: string; gstRegistrations?: Array<{ gstin: string }> }
>(
  candidate: { pan?: string; cin?: string; primaryEmail?: string; gstins?: string[]; id?: string },
  existingClients: T[]
): Array<{ clientName: string; field: string; value: string }> {
  const matches: Array<{ clientName: string; field: string; value: string }> = [];
  const candPan = (candidate.pan || '').trim().toUpperCase();
  const candCin = (candidate.cin || '').trim().toUpperCase();
  const candEmail = (candidate.primaryEmail || '').trim().toLowerCase();
  const candGstins = (candidate.gstins || []).map((g) => g.trim().toUpperCase()).filter(Boolean);

  for (const existing of existingClients) {
    if (candidate.id && existing.id === candidate.id) continue;
    if (candPan && existing.pan && existing.pan.trim().toUpperCase() === candPan) {
      matches.push({ clientName: existing.name, field: 'PAN', value: candPan });
    }
    if (candCin && existing.cin && existing.cin.trim().toUpperCase() === candCin) {
      matches.push({ clientName: existing.name, field: 'CIN', value: candCin });
    }
    if (candEmail && existing.primaryEmail && existing.primaryEmail.trim().toLowerCase() === candEmail) {
      matches.push({ clientName: existing.name, field: 'Email', value: candEmail });
    }
    const existingGstins = (existing.gstRegistrations || []).map((g) => g.gstin.trim().toUpperCase());
    for (const g of candGstins) {
      if (existingGstins.includes(g)) {
        matches.push({ clientName: existing.name, field: 'GSTIN', value: g });
      }
    }
  }

  return matches;
}

export function getStatusTextClass(status: string): string {
  switch (status) {
    case 'approved':
    case 'filed':
    case 'paid':
    case 'resolved':
    case 'active':
    case 'completed':
    case 'delivered':
    case 'read':
    case 'replied':
    case 'sent':
      return 'text-emerald-700 font-medium';
    case 'pending':
    case 'partial':
    case 'upcoming':
    case 'in_progress':
    case 'in_review':
    case 'pending_approval':
    case 'partially_paid':
    case 'submitted':
    case 'open':
    case 'unpaid':
    case 'queued':
    case 'medium':
    case 'high':
    case 'changes_requested':
      return 'text-amber-700 font-medium';
    case 'rejected':
    case 'overdue':
    case 'missing':
    case 'pending_docs':
    case 'additional_requested':
    case 'failed':
    case 'consent_skipped':
    case 'urgent':
    case 'blocked':
      return 'text-red-700 font-medium';
    default:
      return 'text-slate-600 font-medium';
  }
}

export function formatStatusLabel(status: string): string {
  return status
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}
