import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  KeyRound,
  ScrollText,
  DatabaseBackup,
  UserCog,
  Download,
  Lock,
  Copy,
  Check,
  X,
  Search,
  RefreshCw,
  Archive,
  FileKey2,
  Trash2,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../ui/DataTable';
import {
  createFirmBackupSnapshot,
  disableTotp2fa,
  downloadFirmBackup,
  exportClientFullDataZip,
  fetchTotpStatus,
  listFirmBackups,
  startTotpSetup,
  verifyTotpSetupCode,
  type BackupSnapshotMeta,
  type TotpSetupPayload,
  type TotpStatus,
} from '../../lib/api';
import { formatDateTimeShort, formatFileSize } from '../../lib/formatters';
import {
  type AdminAccessRecord,
  type Client,
  type ClientDocument,
  type ClientQuery,
  type ComplianceItem,
  type DocumentAccessLevel,
  type DocumentPermissions,
  type DocumentRequest,
  type FirmAccessRole,
  type FirmSettings,
  type Invoice,
  type LoginSession,
  type SecurityAuditLog,
  type UserProfile,
} from '../../types';

type AdminTab = 'rbac' | 'security_2fa' | 'audit' | 'backups_isolation';

interface AdminSecurityViewProps {
  currentUserUid: string;
  currentSessionId: string;
  firmId: string;
  isFirmAdmin: boolean;
  isBootstrapAdmin: boolean;
  clients: Client[];
  documents: ClientDocument[];
  requests: DocumentRequest[];
  complianceItems: ComplianceItem[];
  invoices: Invoice[];
  queries: ClientQuery[];
  adminRecords: AdminAccessRecord[];
  registeredUsers: UserProfile[];
  firmSettings: FirmSettings | null;
  auditLogs: SecurityAuditLog[];
  loginSessions: LoginSession[];
  onUpsertAdminAccess: (params: {
    uid: string;
    email: string;
    name: string;
    role: FirmAccessRole;
    firmId: string;
    allowedClientIds: string[];
    documentPermissions: DocumentPermissions;
    isExisting: boolean;
  }) => Promise<void>;
  onDeleteAdminAccess: (uid: string) => Promise<void>;
  onUpdateDocumentAccessLevel: (docId: string, level: DocumentAccessLevel) => Promise<void>;
  onSaveFirmSettings: (
    firmId: string,
    settings: Omit<FirmSettings, 'id' | 'firmId' | 'updatedBy' | 'updatedAt'>
  ) => Promise<void>;
  onRevokeSession: (sessionId: string) => Promise<void>;
  onLogAudit: (params: {
    category: SecurityAuditLog['category'];
    action: string;
    severity?: SecurityAuditLog['severity'];
    targetType?: string;
    targetId?: string;
    description: string;
  }) => Promise<void>;
  onNotify: (msg: string, type?: 'info' | 'error') => void;
}

const ROLE_LABELS: Record<FirmAccessRole, string> = {
  owner: 'Firm Owner',
  admin: 'Administrator',
  ca: 'Chartered Accountant (CA)',
  manager: 'Manager',
  employee: 'Employee / Article',
};

const DOC_ACCESS_LABELS: Record<DocumentAccessLevel, string> = {
  all_staff: 'All Firm Staff',
  managers_only: 'Managers, Admins & Owner',
  owner_only: 'Owner & Admins Only',
};

const DEFAULT_DOC_PERMS: DocumentPermissions = {
  canViewSensitive: false,
  canApprove: true,
  canDelete: false,
  canShare: true,
};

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

export function AdminSecurityView({
  currentUserUid,
  currentSessionId,
  firmId,
  isFirmAdmin,
  isBootstrapAdmin,
  clients,
  documents,
  requests,
  complianceItems,
  invoices,
  queries,
  adminRecords,
  registeredUsers,
  firmSettings,
  auditLogs,
  loginSessions,
  onUpsertAdminAccess,
  onDeleteAdminAccess,
  onUpdateDocumentAccessLevel,
  onSaveFirmSettings,
  onRevokeSession,
  onLogAudit,
  onNotify,
}: AdminSecurityViewProps) {
  const [tab, setTab] = useState<AdminTab>('rbac');

  // Role editor modal state
  const [editingAccess, setEditingAccess] = useState<{
    uid: string;
    email: string;
    name: string;
    role: FirmAccessRole;
    firmId: string;
    restrictClients: boolean;
    allowedClientIds: string[];
    documentPermissions: DocumentPermissions;
    isExisting: boolean;
  } | null>(null);
  const [savingAccess, setSavingAccess] = useState(false);

  // 2FA TOTP state
  const [totpStatus, setTotpStatus] = useState<TotpStatus | null>(null);
  const [totpSetup, setTotpSetup] = useState<TotpSetupPayload | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpError, setTotpError] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Audit filter state
  const [auditSearch, setAuditSearch] = useState('');
  const [auditCat, setAuditCat] = useState('all');

  // Firm Settings & Retention Form
  const [firmName, setFirmName] = useState(firmSettings?.firmName || 'LedgerAxis Chartered Accountants');
  const [firmGstin, setFirmGstin] = useState(firmSettings?.firmGstin || '27AADFL4821K1Z8');
  const [firmPan, setFirmPan] = useState(firmSettings?.firmPan || 'AADFL4821K');
  const [firmAddress, setFirmAddress] = useState(
    firmSettings?.firmAddress || '704 Peninsula Business Park, Lower Parel'
  );
  const [firmCity, setFirmCity] = useState(firmSettings?.firmCity || 'Mumbai');
  const [firmState, setFirmState] = useState(firmSettings?.firmState || 'Maharashtra');
  const [firmEmail, setFirmEmail] = useState(firmSettings?.firmEmail || 'billing@ledgeraxis.in');
  const [firmPhone, setFirmPhone] = useState(firmSettings?.firmPhone || '+91 22 4890 1200');
  const [bankDetails, setBankDetails] = useState(
    firmSettings?.bankDetails ||
      'HDFC Bank, Lower Parel | A/C: 50200048192041 | IFSC: HDFC0000143 | UPI: ledgeraxis@hdfcbank'
  );
  const [invoicePrefix, setInvoicePrefix] = useState(firmSettings?.invoicePrefix || 'LA/26-27/');
  const [defaultGstRate, setDefaultGstRate] = useState(String(firmSettings?.defaultGstRate ?? 18));
  const [require2fa, setRequire2fa] = useState(Boolean(firmSettings?.require2faForStaff));
  const [sessionTimeout, setSessionTimeout] = useState(
    String(firmSettings?.sessionTimeoutMinutes ?? 60)
  );
  const [retentionYears, setRetentionYears] = useState(String(firmSettings?.dataRetentionYears ?? 8));
  const [autoDeleteDays, setAutoDeleteDays] = useState(
    String(firmSettings?.autoDeleteArchivedAfterDays ?? 365)
  );
  const [backupFreq, setBackupFreq] = useState<'daily' | 'weekly' | 'manual'>(
    firmSettings?.backupFrequency || 'daily'
  );
  const [savingSettings, setSavingSettings] = useState(false);

  // Backups & Export state
  const [backups, setBackups] = useState<BackupSnapshotMeta[]>([]);
  const [backupEncrypted, setBackupEncrypted] = useState(true);
  const [backupBusy, setBackupBusy] = useState(false);
  const [exportClientId, setExportClientId] = useState(clients[0]?.id || '');
  const [exportBusy, setExportBusy] = useState(false);

  useEffect(() => {
    if (firmSettings) {
      setFirmName(firmSettings.firmName);
      setFirmGstin(firmSettings.firmGstin);
      setFirmPan(firmSettings.firmPan);
      setFirmAddress(firmSettings.firmAddress);
      setFirmCity(firmSettings.firmCity);
      setFirmState(firmSettings.firmState);
      setFirmEmail(firmSettings.firmEmail);
      setFirmPhone(firmSettings.firmPhone);
      setBankDetails(firmSettings.bankDetails);
      setInvoicePrefix(firmSettings.invoicePrefix);
      setDefaultGstRate(String(firmSettings.defaultGstRate));
      setRequire2fa(firmSettings.require2faForStaff);
      setSessionTimeout(String(firmSettings.sessionTimeoutMinutes));
      setRetentionYears(String(firmSettings.dataRetentionYears));
      setAutoDeleteDays(String(firmSettings.autoDeleteArchivedAfterDays));
      setBackupFreq(firmSettings.backupFrequency);
    }
  }, [firmSettings]);

  useEffect(() => {
    fetchTotpStatus().then(setTotpStatus).catch(() => {});
    listFirmBackups().then(setBackups).catch(() => {});
  }, []);

  useEffect(() => {
    if (!exportClientId && clients[0]?.id) {
      setExportClientId(clients[0].id);
    }
  }, [clients, exportClientId]);

  const adminUidSet = useMemo(() => new Set(adminRecords.map((a) => a.uid)), [adminRecords]);
  const nonAdminUsers = useMemo(
    () => registeredUsers.filter((u) => !adminUidSet.has(u.uid)),
    [registeredUsers, adminUidSet]
  );

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (auditCat !== 'all' && l.category !== auditCat) return false;
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        l.description.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditCat, auditSearch]);

  // Handlers
  const handleSaveRoleAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccess) return;
    setSavingAccess(true);
    try {
      await onUpsertAdminAccess({
        uid: editingAccess.uid,
        email: editingAccess.email,
        name: editingAccess.name.trim() || editingAccess.email.split('@')[0],
        role: editingAccess.role,
        firmId: editingAccess.firmId.trim() || firmId,
        allowedClientIds: editingAccess.restrictClients ? editingAccess.allowedClientIds : [],
        documentPermissions: editingAccess.documentPermissions,
        isExisting: editingAccess.isExisting,
      });
      setEditingAccess(null);
    } finally {
      setSavingAccess(false);
    }
  };

  const handleStart2fa = async () => {
    setTotpBusy(true);
    setTotpError('');
    try {
      const payload = await startTotpSetup();
      setTotpSetup(payload);
      setTotpCode('');
    } catch (err) {
      setTotpError(err instanceof Error ? err.message : 'Unable to start 2FA enrollment.');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setTotpError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setTotpBusy(true);
    setTotpError('');
    try {
      const res = await verifyTotpSetupCode(totpCode.trim());
      setTotpStatus((prev) => ({
        enabled: res.enabled,
        verifiedAt: res.verifiedAt,
        persistentKeyConfigured: prev?.persistentKeyConfigured ?? false,
      }));
      setTotpSetup(null);
      setTotpCode('');
      await onLogAudit({
        category: 'security',
        action: '2FA Enabled (TOTP)',
        severity: 'info',
        targetType: 'user',
        targetId: currentUserUid,
        description: 'Enrolled and verified RFC 6238 TOTP two-factor authentication.',
      });
      onNotify('Two-factor authentication verified and enabled.');
    } catch (err) {
      setTotpError(err instanceof Error ? err.message : 'Invalid 6-digit code.');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleDisable2fa = async () => {
    setTotpBusy(true);
    try {
      await disableTotp2fa();
      setTotpStatus((prev) => ({
        enabled: false,
        verifiedAt: '',
        persistentKeyConfigured: prev?.persistentKeyConfigured ?? false,
      }));
      setTotpSetup(null);
      await onLogAudit({
        category: 'security',
        action: '2FA Disabled',
        severity: 'warning',
        targetType: 'user',
        targetId: currentUserUid,
        description: 'Disabled TOTP two-factor authentication on account.',
      });
      onNotify('Two-factor authentication disabled.');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleSaveSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await onSaveFirmSettings(firmId, {
        firmName: firmName.trim() || 'LedgerAxis Chartered Accountants',
        firmGstin: firmGstin.trim().toUpperCase(),
        firmPan: firmPan.trim().toUpperCase(),
        firmAddress: firmAddress.trim(),
        firmCity: firmCity.trim(),
        firmState: firmState.trim(),
        firmEmail: firmEmail.trim(),
        firmPhone: firmPhone.trim(),
        bankDetails: bankDetails.trim(),
        invoicePrefix: invoicePrefix.trim() || 'LA/26-27/',
        defaultGstRate: Number(defaultGstRate) || 18,
        require2faForStaff: require2fa,
        sessionTimeoutMinutes: Math.max(5, Number(sessionTimeout) || 60),
        dataRetentionYears: Math.max(1, Number(retentionYears) || 8),
        autoDeleteArchivedAfterDays: Math.max(0, Number(autoDeleteDays) || 365),
        backupFrequency: backupFreq,
        lastBackupAt: firmSettings?.lastBackupAt || '',
        encryptionMode: 'TLS 1.3 + AES-256-GCM',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateBackup = async () => {
    setBackupBusy(true);
    try {
      const created = await createFirmBackupSnapshot({
        firmId,
        firmName,
        encrypted: backupEncrypted,
        snapshot: {
          firmSettings,
          counts: {
            clients: clients.length,
            documents: documents.length,
            requests: requests.length,
            complianceItems: complianceItems.length,
            invoices: invoices.length,
            queries: queries.length,
          },
          clients,
          documents,
          requests,
          complianceItems,
          invoices,
          queries,
        },
      });
      const updatedList = await listFirmBackups();
      setBackups(updatedList);
      if (isFirmAdmin) {
        await onSaveFirmSettings(firmId, {
          firmName: firmName.trim() || 'LedgerAxis Chartered Accountants',
          firmGstin: firmGstin.trim().toUpperCase(),
          firmPan: firmPan.trim().toUpperCase(),
          firmAddress: firmAddress.trim(),
          firmCity: firmCity.trim(),
          firmState: firmState.trim(),
          firmEmail: firmEmail.trim(),
          firmPhone: firmPhone.trim(),
          bankDetails: bankDetails.trim(),
          invoicePrefix: invoicePrefix.trim() || 'LA/26-27/',
          defaultGstRate: Number(defaultGstRate) || 18,
          require2faForStaff: require2fa,
          sessionTimeoutMinutes: Math.max(5, Number(sessionTimeout) || 60),
          dataRetentionYears: Math.max(1, Number(retentionYears) || 8),
          autoDeleteArchivedAfterDays: Math.max(0, Number(autoDeleteDays) || 365),
          backupFrequency: backupFreq,
          lastBackupAt: created.createdAt,
          encryptionMode: 'TLS 1.3 + AES-256-GCM',
        });
      }
      await onLogAudit({
        category: 'backup',
        action: 'Firm Backup Snapshot Created',
        severity: 'info',
        targetType: 'backup',
        targetId: created.fileName,
        description: `Created ${created.encrypted ? 'AES-256-GCM encrypted' : 'JSON'} backup ${created.fileName} (${formatFileSize(created.sizeBytes)}).`,
      });
      onNotify(`Backup snapshot ${created.fileName} created.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backup creation failed.', 'error');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleExportClientZip = async () => {
    const client = clients.find((c) => c.id === exportClientId);
    if (!client) return;
    setExportBusy(true);
    try {
      const cDocs = documents.filter((d) => d.clientId === client.id);
      const cReqs = requests.filter((r) => r.clientId === client.id);
      const cComp = complianceItems.filter((c) => c.clientId === client.id);
      const cInvs = invoices.filter((i) => i.clientId === client.id);
      const cQrys = queries.filter((q) => q.clientId === client.id);

      await exportClientFullDataZip({
        client: client as unknown as Record<string, unknown>,
        documents: cDocs,
        requests: cReqs,
        complianceItems: cComp,
        invoices: cInvs,
        queries: cQrys,
        fileItems: cDocs.map((d) => ({
          storagePath: d.storagePath,
          fileName: d.fileName,
          financialYear: d.financialYear,
        })),
      });
      await onLogAudit({
        category: 'export',
        action: 'Client Data Exported (ZIP)',
        severity: 'info',
        targetType: 'client',
        targetId: client.id,
        description: `Exported complete client archive for ${client.name} (${cDocs.length} documents, ${cInvs.length} invoices).`,
      });
      onNotify(`Exported full data archive for ${client.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Client data export failed.', 'error');
    } finally {
      setExportBusy(false);
    }
  };

  // Columns
  const sessionColumns: ColumnDef<LoginSession>[] = [
    {
      key: 'user',
      header: 'User & Role',
      sortable: true,
      sortValue: (s) => s.email,
      render: (s) => (
        <div>
          <div className="font-medium text-slate-900">
            {s.displayName}
            {s.id === currentSessionId && (
              <span className="ml-2 text-[11px] font-normal text-teal-700">· Current session</span>
            )}
          </div>
          <div className="text-xs text-slate-500">
            {s.email} · {s.role}
          </div>
        </div>
      ),
    },
    {
      key: 'device',
      header: 'Device & Browser',
      render: (s) => (
        <div className="text-xs text-slate-700">
          {s.deviceLabel} · {s.browser}
        </div>
      ),
    },
    {
      key: 'twoFactor',
      header: '2FA',
      render: (s) => (
        <span className={`text-xs font-medium ${s.twoFactorVerified ? 'text-emerald-700' : 'text-slate-500'}`}>
          {s.twoFactorVerified ? 'Verified' : 'Standard'}
        </span>
      ),
    },
    {
      key: 'loginAt',
      header: 'Signed In',
      sortable: true,
      sortValue: (s) => s.loginAt?.toMillis() || 0,
      render: (s) => (
        <span className="font-mono text-xs text-slate-600">{formatDateTimeShort(s.loginAt)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (s) => (
        <span
          className={`text-xs font-medium capitalize ${
            s.status === 'active'
              ? 'text-emerald-700'
              : s.status === 'revoked'
                ? 'text-red-700'
                : 'text-slate-500'
          }`}
        >
          {s.status.replace('_', ' ')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (s) =>
        s.status === 'active' && (isFirmAdmin || s.uid === currentUserUid) ? (
          <button
            type="button"
            onClick={() => onRevokeSession(s.id)}
            className="px-2.5 py-1 text-xs font-medium text-red-700 border border-red-200 rounded hover:bg-red-50 cursor-pointer whitespace-nowrap"
          >
            Revoke
          </button>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
  ];

  const auditColumns: ColumnDef<SecurityAuditLog>[] = [
    {
      key: 'createdAt',
      header: 'Timestamp',
      sortable: true,
      sortValue: (l) => l.createdAt?.toMillis() || 0,
      render: (l) => (
        <span className="font-mono text-xs text-slate-600 whitespace-nowrap">
          {formatDateTimeShort(l.createdAt)}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      sortable: true,
      sortValue: (l) => l.actorName,
      render: (l) => (
        <div>
          <div className="text-xs font-medium text-slate-900">{l.actorName}</div>
          <div className="text-[11px] text-slate-500">
            {l.actorEmail} · {l.actorRole}
          </div>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action & Category',
      sortable: true,
      sortValue: (l) => l.action,
      render: (l) => (
        <div>
          <div className="text-xs font-semibold text-slate-900">{l.action}</div>
          <div className="text-[11px] text-slate-500 uppercase">
            {l.category} ·{' '}
            <span
              className={
                l.severity === 'critical'
                  ? 'text-red-700 font-semibold'
                  : l.severity === 'warning'
                    ? 'text-amber-800 font-medium'
                    : 'text-slate-500'
              }
            >
              {l.severity}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Details',
      render: (l) => <span className="text-xs text-slate-600">{l.description}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Admin &amp; Security Controls
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Role-based access control, client &amp; document permissions, TOTP two-factor authentication, session governance, audit logs, firm isolation, and encrypted backups.
          </p>
        </div>
        <div className="text-xs text-slate-500 font-mono">
          Tenant Scope: <span className="text-slate-900 font-semibold">{firmId}</span>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="border-b border-slate-200 flex items-center gap-6 overflow-x-auto">
        {(
          [
            { id: 'rbac', label: 'Roles & Permissions', icon: UserCog },
            { id: 'security_2fa', label: '2FA & Login Sessions', icon: KeyRound },
            { id: 'audit', label: `Security Audit Logs (${auditLogs.length})`, icon: ScrollText },
            { id: 'backups_isolation', label: 'Firm Isolation, Backups & Retention', icon: DatabaseBackup },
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

      {/* TAB 1: ROLES, CLIENT-SPECIFIC & DOCUMENT-LEVEL PERMISSIONS */}
      {tab === 'rbac' && (
        <div className="space-y-6">
          {!isFirmAdmin && (
            <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              You are viewing security controls in read-only mode. Only <strong>Firm Owners</strong> and{' '}
              <strong>Administrators</strong> can modify staff roles or client-level access policies.
            </div>
          )}

          {/* Active Firm Staff Access Matrix */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Firm Staff Roles &amp; Client-Specific Access Permissions
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Assign Owner, Administrator, CA, Manager, or Employee roles and scope staff to specific clients and document actions.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-5">Staff Account</th>
                    <th className="py-2.5 px-4">Access Role</th>
                    <th className="py-2.5 px-4">Client Scope</th>
                    <th className="py-2.5 px-4">Document Permissions</th>
                    <th className="py-2.5 px-5 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {adminRecords.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                        Managing Partner bootstrap access is active. Promote registered team members below to grant role-scoped access.
                      </td>
                    </tr>
                  ) : (
                    adminRecords.map((rec) => {
                      const perms = rec.documentPermissions || DEFAULT_DOC_PERMS;
                      const clientScopeLabel =
                        !rec.allowedClientIds || rec.allowedClientIds.length === 0
                          ? 'All Firm Clients'
                          : `${rec.allowedClientIds.length} assigned client${rec.allowedClientIds.length === 1 ? '' : 's'}`;
                      return (
                        <tr key={rec.uid} className="hover:bg-slate-50/60">
                          <td className="py-3 px-5">
                            <div className="font-medium text-slate-900">{rec.name}</div>
                            <div className="text-xs text-slate-500 font-mono">{rec.email}</div>
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-800">
                            {ROLE_LABELS[rec.role] || rec.role}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">{clientScopeLabel}</td>
                          <td className="py-3 px-4 text-xs text-slate-600">
                            {[
                              perms.canApprove ? 'Approve' : null,
                              perms.canShare ? 'Share' : null,
                              perms.canViewSensitive ? 'Sensitive Docs' : null,
                              perms.canDelete ? 'Delete' : null,
                            ]
                              .filter(Boolean)
                              .join(' · ') || 'View Only'}
                          </td>
                          <td className="py-3 px-5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={!isFirmAdmin}
                                onClick={() =>
                                  setEditingAccess({
                                    uid: rec.uid,
                                    email: rec.email,
                                    name: rec.name,
                                    role: rec.role,
                                    firmId: rec.firmId || firmId,
                                    restrictClients: Boolean(
                                      rec.allowedClientIds && rec.allowedClientIds.length > 0
                                    ),
                                    allowedClientIds: rec.allowedClientIds || [],
                                    documentPermissions: { ...DEFAULT_DOC_PERMS, ...rec.documentPermissions },
                                    isExisting: true,
                                  })
                                }
                                className="px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                              >
                                Permissions
                              </button>
                              {isFirmAdmin && (rec.role !== 'owner' || isBootstrapAdmin) && rec.uid !== currentUserUid && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteAdminAccess(rec.uid)}
                                  title="Revoke firm staff access"
                                  className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Registered Users Available to Grant Firm Role */}
          {isFirmAdmin && nonAdminUsers.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Registered Verified Accounts (Grant Firm Role)
                </h2>
              </div>
              <div className="divide-y divide-slate-100">
                {nonAdminUsers.slice(0, 15).map((u) => (
                  <div key={u.uid} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-slate-900">
                        {u.displayName}{' '}
                        {u.requestedRole === 'ca' && (
                          <span className="text-xs font-medium text-teal-700">· Requested Staff Access</span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {u.email} · {u.designation || 'Registered User'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingAccess({
                          uid: u.uid,
                          email: u.email,
                          name: u.displayName || u.email.split('@')[0],
                          role: 'ca',
                          firmId,
                          restrictClients: false,
                          allowedClientIds: [],
                          documentPermissions: { ...DEFAULT_DOC_PERMS },
                          isExisting: false,
                        })
                      }
                      className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                    >
                      Assign Firm Role
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Document-Level Access Permissions */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
              <FileKey2 className="w-4 h-4 text-teal-700" />
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Document-Level Access Permissions
                </h2>
                <p className="text-xs text-slate-500">
                  Restrict confidential audit reports, tax workpapers, or partner files to Managers or Firm Owners only.
                </p>
              </div>
            </div>
            <DataTable
              data={documents.slice(0, 100)}
              columns={[
                {
                  key: 'fileName',
                  header: 'Document & Client',
                  sortable: true,
                  sortValue: (d) => d.fileName,
                  render: (d) => (
                    <div>
                      <div className="font-medium text-slate-900">{d.fileName}</div>
                      <div className="text-xs text-slate-500">
                        {d.clientName} · {d.category} · FY {d.financialYear}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'direction',
                  header: 'Source',
                  render: (d) => (
                    <span className="text-xs text-slate-600">
                      {d.direction === 'firm_report' ? 'CA Report' : 'Client Upload'}
                    </span>
                  ),
                },
                {
                  key: 'accessLevel',
                  header: 'Access Restriction',
                  align: 'right',
                  render: (d) => (
                    <select
                      aria-label={`Access level for ${d.fileName}`}
                      disabled={!isFirmAdmin}
                      value={d.accessLevel || 'all_staff'}
                      onChange={(e) =>
                        onUpdateDocumentAccessLevel(d.id, e.target.value as DocumentAccessLevel)
                      }
                      className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {(['all_staff', 'managers_only', 'owner_only'] as DocumentAccessLevel[]).map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {DOC_ACCESS_LABELS[lvl]}
                        </option>
                      ))}
                    </select>
                  ),
                },
              ]}
              defaultPageSize={10}
              emptyTitle="No documents uploaded"
              emptyDescription="Uploaded client files and CA reports will appear here for document-level access control."
            />
          </div>
        </div>
      )}

      {/* TAB 2: TWO-FACTOR AUTHENTICATION & LOGIN SESSIONS */}
      {tab === 'security_2fa' && (
        <div className="space-y-6">
          {/* 2FA Card */}
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5 text-teal-700" />
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Two-Factor Authentication (TOTP Authenticator)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 max-w-xl">
                    Protect your CA account using any RFC 6238 authenticator app (Google Authenticator, Microsoft Authenticator, Authy, or 1Password). Secrets are encrypted server-side with AES-256-GCM.
                  </p>
                </div>
              </div>
              <div className="text-xs font-medium">
                {totpStatus?.enabled ? (
                  <span className="text-emerald-700">Enabled · Verified</span>
                ) : (
                  <span className="text-amber-800">Not Enrolled</span>
                )}
              </div>
            </div>

            {totpStatus?.enabled && !totpSetup && (
              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
                <div className="text-xs text-slate-600">
                  Verified on <span className="font-mono">{totpStatus.verifiedAt?.slice(0, 19).replace('T', ' ')} UTC</span>
                </div>
                <button
                  type="button"
                  disabled={totpBusy}
                  onClick={handleDisable2fa}
                  className="px-3.5 py-2 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Disable 2FA
                </button>
              </div>
            )}

            {!totpStatus?.enabled && !totpSetup && (
              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={totpBusy}
                  onClick={handleStart2fa}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {totpBusy ? 'Generating Secret...' : 'Set Up Authenticator 2FA'}
                </button>
              </div>
            )}

            {totpSetup && (
              <form noValidate onSubmit={handleVerify2fa} className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-4">
                <div className="text-xs text-slate-700 space-y-2">
                  <p className="font-medium text-slate-900">
                    Step 1: Add this account to your Authenticator App (Time-based, 6 digits, 30s)
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="px-3 py-1.5 bg-white border border-slate-300 rounded font-mono text-xs text-slate-900 tracking-wider">
                      {totpSetup.secretBase32}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(totpSetup.secretBase32);
                        setCopiedSecret(true);
                        setTimeout(() => setCopiedSecret(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                    >
                      {copiedSecret ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedSecret ? 'Copied' : 'Copy Key'}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 break-all font-mono">
                    URI: {totpSetup.otpauthUri}
                  </p>
                </div>

                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Step 2: Enter 6-digit verification code
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="123456"
                      className="w-40 px-3 py-2 text-sm font-mono tracking-widest border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={totpBusy || totpCode.length !== 6}
                    className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {totpBusy ? 'Verifying...' : 'Verify & Enable 2FA'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTotpSetup(null)}
                    className="px-3 py-2 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                {totpError && <p className="text-xs text-red-700">{totpError}</p>}
              </form>
            )}
          </div>

          {/* Login Activity History & Session Management */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Login Activity History &amp; Active Session Management
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Monitor authenticated sessions across devices and remotely revoke compromised or idle sessions.
              </p>
            </div>
            <DataTable
              data={loginSessions}
              columns={sessionColumns}
              defaultSortKey="loginAt"
              defaultSortDir="desc"
              emptyTitle="No login sessions recorded"
              emptyDescription="Verified logins are logged automatically with device and browser details."
            />
          </div>
        </div>
      )}

      {/* TAB 3: IMMUTABLE SECURITY AUDIT LOGS */}
      {tab === 'audit' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search audit action, actor, or details..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                />
              </div>
              <select
                aria-label="Filter audit logs by category"
                value={auditCat}
                onChange={(e) => setAuditCat(e.target.value)}
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md cursor-pointer"
              >
                <option value="all">All Categories</option>
                <option value="auth">Auth</option>
                <option value="rbac">RBAC / Roles</option>
                <option value="billing">Billing &amp; Fees</option>
                <option value="document">Documents</option>
                <option value="client">Clients</option>
                <option value="security">Security &amp; 2FA</option>
                <option value="backup">Backups</option>
                <option value="export">Data Exports</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  `Security_Audit_Logs_${new Date().toISOString().slice(0, 10)}.csv`,
                  ['Timestamp', 'Actor', 'Email', 'Role', 'Category', 'Severity', 'Action', 'Description'],
                  filteredAuditLogs.map((l) => [
                    formatDateTimeShort(l.createdAt),
                    l.actorName,
                    l.actorEmail,
                    l.actorRole,
                    l.category,
                    l.severity,
                    l.action,
                    l.description,
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" /> Export Audit CSV
            </button>
          </div>

          <DataTable
            data={filteredAuditLogs}
            columns={auditColumns}
            defaultSortKey="createdAt"
            defaultSortDir="desc"
            emptyTitle="No security audit events yet"
            emptyDescription="Role changes, 2FA enrollments, invoices, backups, and exports are recorded immutably here."
          />
        </div>
      )}

      {/* TAB 4: FIRM ISOLATION, ENCRYPTION, BACKUPS, CLIENT EXPORT & RETENTION */}
      {tab === 'backups_isolation' && (
        <div className="space-y-6">
          {/* Encryption & Cloud Storage Security Posture */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="flex items-start gap-3">
              <Lock className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-slate-900">Encrypted Transmission &amp; Storage</div>
                <p className="text-xs text-slate-500 mt-1">
                  HTTPS/TLS 1.3 in transit, AES-256-GCM encrypted backup snapshots &amp; 2FA keys, and SHA-256 checksums on every uploaded document.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-slate-900">Separate CA Firm Data Isolation</div>
                <p className="text-xs text-slate-500 mt-1">
                  Tenant scope <span className="font-mono text-slate-800">{firmId}</span> isolates firm settings, role policies, audit logs, and backup archives per CA firm.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Archive className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-slate-900">Statutory Retention Compliance</div>
                <p className="text-xs text-slate-500 mt-1">
                  Configured for {retentionYears}-year record retention (aligns with Income Tax Act Sec. 44AA &amp; GST Sec. 36) and archived purge window.
                </p>
              </div>
            </div>
          </div>

          {/* Firm Profile, Isolation & Retention Policy Form */}
          <form
            noValidate
            onSubmit={handleSaveSettingsSubmit}
            className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Firm Profile, Billing Identity &amp; Data Retention Policies
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Used on generated GST PDF invoices and enforced across practice retention and backup schedules.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">CA Firm Legal Name</label>
                <input
                  type="text"
                  disabled={!isFirmAdmin}
                  value={firmName}
                  onChange={(e) => setFirmName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Prefix</label>
                <input
                  type="text"
                  disabled={!isFirmAdmin}
                  value={invoicePrefix}
                  onChange={(e) => setInvoicePrefix(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-50 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Firm GSTIN</label>
                <input
                  type="text"
                  disabled={!isFirmAdmin}
                  value={firmGstin}
                  onChange={(e) => setFirmGstin(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-50 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Firm PAN</label>
                <input
                  type="text"
                  disabled={!isFirmAdmin}
                  value={firmPan}
                  onChange={(e) => setFirmPan(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-50 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Default GST Rate (%)</label>
                <input
                  type="number"
                  disabled={!isFirmAdmin}
                  value={defaultGstRate}
                  onChange={(e) => setDefaultGstRate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-50 disabled:cursor-not-allowed"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Office Address</label>
                <input
                  type="text"
                  disabled={!isFirmAdmin}
                  value={firmAddress}
                  onChange={(e) => setFirmAddress(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">City / State</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    disabled={!isFirmAdmin}
                    value={firmCity}
                    onChange={(e) => setFirmCity(e.target.value)}
                    placeholder="City"
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md disabled:bg-slate-50"
                  />
                  <input
                    type="text"
                    disabled={!isFirmAdmin}
                    value={firmState}
                    onChange={(e) => setFirmState(e.target.value)}
                    placeholder="State"
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md disabled:bg-slate-50"
                  />
                </div>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Bank &amp; UPI Details (Printed on PDF Invoices)</label>
                <input
                  type="text"
                  disabled={!isFirmAdmin}
                  value={bankDetails}
                  onChange={(e) => setBankDetails(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50 disabled:cursor-not-allowed"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-4 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Data Retention (Years)
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  disabled={!isFirmAdmin}
                  value={retentionYears}
                  onChange={(e) => setRetentionYears(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Purge Archived After (Days)
                </label>
                <input
                  type="number"
                  min={0}
                  max={3650}
                  disabled={!isFirmAdmin}
                  value={autoDeleteDays}
                  onChange={(e) => setAutoDeleteDays(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Session Timeout (Mins)
                </label>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  disabled={!isFirmAdmin}
                  value={sessionTimeout}
                  onChange={(e) => setSessionTimeout(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Automated Backup Schedule
                </label>
                <select
                  disabled={!isFirmAdmin}
                  value={backupFreq}
                  onChange={(e) => setBackupFreq(e.target.value as 'daily' | 'weekly' | 'manual')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white disabled:bg-slate-50"
                >
                  <option value="daily">Daily Automated</option>
                  <option value="weekly">Weekly Automated</option>
                  <option value="manual">Manual Only</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isFirmAdmin}
                  checked={require2fa}
                  onChange={(e) => setRequire2fa(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                Enforce Two-Factor Authentication policy for all CA firm staff
              </label>
              <button
                type="submit"
                disabled={!isFirmAdmin || savingSettings}
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {savingSettings ? 'Saving Policies...' : 'Save Firm & Retention Settings'}
              </button>
            </div>
          </form>

          {/* Automated Backups & Client Data Export Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Automated / On-Demand Backups */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    Encrypted Firm Backups
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Generate SHA-256 verified full-firm backup snapshots stored in persistent server storage.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => listFirmBackups().then(setBackups)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  title="Refresh backup list"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-md bg-slate-50 border border-slate-200">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={backupEncrypted}
                    onChange={(e) => setBackupEncrypted(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  Encrypt snapshot (AES-256-GCM)
                </label>
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={handleCreateBackup}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  <DatabaseBackup className="w-3.5 h-3.5" />
                  {backupBusy ? 'Creating Backup...' : 'Create Backup Now'}
                </button>
              </div>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-md max-h-60 overflow-y-auto">
                {backups.length === 0 ? (
                  <p className="p-5 text-xs text-slate-500 text-center">
                    No backup snapshots created yet. Click &ldquo;Create Backup Now&rdquo; to generate one.
                  </p>
                ) : (
                  backups.map((b) => (
                    <div key={b.fileName} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-medium text-slate-900 truncate">
                          {b.fileName}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {formatFileSize(b.sizeBytes)} · {b.encrypted ? 'AES-256-GCM' : 'Plain JSON'} · SHA-256 {b.sha256.slice(0, 10)}…
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => downloadFirmBackup(b.fileName)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-800 border border-teal-200 rounded hover:bg-teal-50 cursor-pointer shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" /> Download
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Client Data Export */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Client Data Portability &amp; Full Archive Export
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Export a client&apos;s complete regulatory dossier (profile, document metadata, requests, compliance history, invoices, queries, and all stored files) as a single ZIP package.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Select Client to Export
                  </label>
                  <select
                    value={exportClientId}
                    onChange={(e) => setExportClientId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    {clients.length === 0 ? (
                      <option value="">No clients available</option>
                    ) : (
                      clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.clientCode}) — {documents.filter((d) => d.clientId === c.id).length} files
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={!exportClientId || exportBusy}
                  onClick={handleExportClientZip}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportBusy ? 'Packaging Client Archive...' : 'Export Complete Client ZIP'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EDIT STAFF ROLE, CLIENT-SPECIFIC & DOCUMENT PERMISSIONS */}
      {editingAccess && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Configure Role &amp; Access Scope
              </h2>
              <button type="button" onClick={() => setEditingAccess(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveRoleAccess} className="p-6 space-y-4">
              <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs">
                <div className="font-medium text-slate-900">{editingAccess.name}</div>
                <div className="font-mono text-slate-500">{editingAccess.email}</div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Firm Access Role</label>
                  <select
                    value={editingAccess.role}
                    onChange={(e) =>
                      setEditingAccess({ ...editingAccess, role: e.target.value as FirmAccessRole })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    {(['owner', 'admin', 'ca', 'manager', 'employee'] as FirmAccessRole[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Isolated Firm ID</label>
                  <input
                    type="text"
                    value={editingAccess.firmId}
                    onChange={(e) => setEditingAccess({ ...editingAccess, firmId: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              {/* Client-Specific Access */}
              <div className="space-y-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingAccess.restrictClients}
                    onChange={(e) =>
                      setEditingAccess({ ...editingAccess, restrictClients: e.target.checked })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  Restrict access to specific clients only
                </label>
                {editingAccess.restrictClients && (
                  <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-md p-2.5 space-y-1.5">
                    {clients.map((c) => {
                      const checked = editingAccess.allowedClientIds.includes(c.id);
                      return (
                        <label key={c.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...editingAccess.allowedClientIds, c.id]
                                : editingAccess.allowedClientIds.filter((id) => id !== c.id);
                              setEditingAccess({ ...editingAccess, allowedClientIds: next });
                            }}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                          />
                          <span>
                            {c.name} <span className="text-slate-400 font-mono">({c.clientCode})</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Document-Level Permissions */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="text-xs font-semibold text-slate-800">Document-Level Permissions</div>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-700">
                  {(
                    [
                      ['canViewSensitive', 'View Restricted / Sensitive Docs'],
                      ['canApprove', 'Approve / Reject Client Docs'],
                      ['canShare', 'Generate Secure Share Links'],
                      ['canDelete', 'Delete Stored Documents'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingAccess.documentPermissions[key]}
                        onChange={(e) =>
                          setEditingAccess({
                            ...editingAccess,
                            documentPermissions: {
                              ...editingAccess.documentPermissions,
                              [key]: e.target.checked,
                            },
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingAccess(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAccess}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {savingAccess ? 'Saving...' : 'Save Role & Permissions'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
