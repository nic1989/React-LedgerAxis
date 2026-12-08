import React, { useEffect, useState } from 'react';
import {
  X,
  Edit3,
  Archive,
  RotateCcw,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  FolderArchive,
} from 'lucide-react';
import { fetchActivityLogs } from '../../services/firestoreService';
import { exportDocumentsAsZip } from '../../lib/api';
import {
  formatDateTimeShort,
  generateAccessToken,
  getStatusTextClass,
  formatStatusLabel,
} from '../../lib/formatters';
import type { ActivityLog, Client, ClientDocument } from '../../types';

interface ClientDetailDrawerProps {
  client: Client;
  documents: ClientDocument[];
  onClose: () => void;
  onEdit: (client: Client) => void;
  onToggleArchive: (client: Client) => Promise<void>;
  onRotatePortalToken: (client: Client, nextToken: string) => Promise<void>;
  onOpenClientPortal: (client: Client) => void;
}

type DetailTab = 'overview' | 'gst' | 'fy' | 'portal' | 'activity';

export function ClientDetailDrawer({
  client,
  documents,
  onClose,
  onEdit,
  onToggleArchive,
  onRotatePortalToken,
  onOpenClientPortal,
}: ClientDetailDrawerProps) {
  const [tab, setTab] = useState<DetailTab>('overview');
  const [activities, setActivities] = useState<ActivityLog[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);

  const clientDocs = documents.filter((d) => d.clientId === client.id);

  useEffect(() => {
    if (tab !== 'activity') return;
    let active = true;
    setLoadingActivity(true);
    fetchActivityLogs({ isStaff: true, userEmail: '', clientId: client.id, max: 50 })
      .then((logs) => {
        if (active) setActivities(logs);
      })
      .catch(console.error)
      .finally(() => {
        if (active) setLoadingActivity(false);
      });
    return () => {
      active = false;
    };
  }, [tab, client.id]);

  const portalUrl = `${window.location.origin}/?portal=${encodeURIComponent(client.portalAccessToken)}`;

  const handleCopyLink = async () => {
    await navigator.clipboard.writeText(portalUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleExportClientZip = async () => {
    if (clientDocs.length === 0) return;
    setExportingZip(true);
    try {
      await exportDocumentsAsZip(
        `${client.clientCode}_${client.name}_Documents.zip`,
        clientDocs.map((d) => ({
          storagePath: d.storagePath,
          folderPath: `${d.financialYear}/${d.category}`,
          fileName: d.fileName,
        }))
      );
    } finally {
      setExportingZip(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/40 flex justify-end">
      <div className="bg-white w-full max-w-2xl h-full border-l border-slate-200 flex flex-col">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
              <span className="font-mono">{client.clientCode}</span>
              <span aria-hidden="true">·</span>
              <span>{client.entityType}</span>
              <span aria-hidden="true">·</span>
              <span>{client.category}</span>
              <span aria-hidden="true">·</span>
              <span className={getStatusTextClass(client.status)}>{formatStatusLabel(client.status)}</span>
            </div>
            <h2 className="text-lg font-semibold text-slate-900 truncate">{client.name}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Strip */}
        <div className="px-6 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onEdit(client)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Edit3 className="w-3.5 h-3.5" />
            Edit Profile
          </button>
          <button
            type="button"
            onClick={() => onOpenClientPortal(client)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Preview Client Portal
          </button>
          <button
            type="button"
            disabled={clientDocs.length === 0 || exportingZip}
            onClick={handleExportClientZip}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FolderArchive className="w-3.5 h-3.5" />
            {exportingZip ? 'Packaging...' : `Export ZIP (${clientDocs.length})`}
          </button>
          <button
            type="button"
            onClick={() => onToggleArchive(client)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 ml-auto cursor-pointer whitespace-nowrap shrink-0"
          >
            {client.status === 'active' ? (
              <>
                <Archive className="w-3.5 h-3.5" />
                Archive
              </>
            ) : (
              <>
                <RotateCcw className="w-3.5 h-3.5" />
                Restore
              </>
            )}
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-6 pt-3 border-b border-slate-200 overflow-x-auto">
          {[
            { id: 'overview', label: 'Overview & Notes' },
            { id: 'gst', label: `GSTINs (${client.gstRegistrations.length})` },
            { id: 'fy', label: `FY Records (${client.fyRecords.length})` },
            { id: 'portal', label: `Portal & Access (${client.portalUsers.length})` },
            { id: 'activity', label: 'Activity History' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as DetailTab)}
              className={`px-3 py-2 text-xs font-medium border-b-2 whitespace-nowrap shrink-0 cursor-pointer ${
                tab === t.id
                  ? 'border-teal-700 text-teal-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {tab === 'overview' && (
            <>
              <div>
                <h3 className="text-xs font-semibold text-slate-500 mb-3">Statutory Registrations</h3>
                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 border-t border-slate-100 pt-3 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">PAN</dt>
                    <dd className="font-mono font-medium text-slate-900 mt-0.5">{client.pan || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">TAN</dt>
                    <dd className="font-mono font-medium text-slate-900 mt-0.5">{client.tan || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">CIN / LLPIN</dt>
                    <dd className="font-mono font-medium text-slate-900 mt-0.5 break-all">{client.cin || '—'}</dd>
                  </div>
                  <div className="col-span-2 sm:col-span-3">
                    <dt className="text-xs text-slate-500">Other Registrations</dt>
                    <dd className="text-sm text-slate-800 mt-0.5">{client.otherRegistrations || '—'}</dd>
                  </div>
                </dl>
              </div>

              <div className="pt-5 border-t border-slate-200">
                <h3 className="text-xs font-semibold text-slate-500 mb-3">Contact & Assignment</h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Primary Email</dt>
                    <dd className="text-slate-900 mt-0.5">{client.primaryEmail}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Phone</dt>
                    <dd className="font-mono text-slate-900 mt-0.5">{client.phone || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Responsible CA / RM</dt>
                    <dd className="text-slate-900 font-medium mt-0.5">{client.responsibleCaName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Location</dt>
                    <dd className="text-slate-800 mt-0.5">
                      {[client.city, client.state].filter(Boolean).join(', ') || '—'}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-slate-500">Registered Address</dt>
                    <dd className="text-slate-800 mt-0.5">{client.address || '—'}</dd>
                  </div>
                </dl>
              </div>

              {client.authorizedReps.length > 0 && (
                <div className="pt-5 border-t border-slate-200">
                  <h3 className="text-xs font-semibold text-slate-500 mb-3">Authorized Representatives</h3>
                  <div className="divide-y divide-slate-100">
                    {client.authorizedReps.map((rep, idx) => (
                      <div key={idx} className="py-2.5 flex items-center justify-between gap-4 text-sm">
                        <div>
                          <p className="font-medium text-slate-900">{rep.name}</p>
                          <p className="text-xs text-slate-500">
                            {rep.designation}
                            {rep.din ? ` · DIN ${rep.din}` : ''}
                          </p>
                        </div>
                        <div className="text-right text-xs text-slate-600">
                          <div>{rep.email}</div>
                          <div className="font-mono">{rep.phone}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-5 border-t border-slate-200 space-y-4">
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-1.5">Client Notes</h3>
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {client.notes || 'No internal notes recorded.'}
                  </p>
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-1.5">Standing Instructions</h3>
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {client.instructions || 'No standing filing instructions recorded.'}
                  </p>
                </div>
              </div>
            </>
          )}

          {tab === 'gst' && (
            <div>
              {client.gstRegistrations.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">
                  No GST registrations on file for this client.
                </p>
              ) : (
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2 pr-3">GSTIN</th>
                      <th className="py-2 px-3">State</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 pl-3 text-right">Filing Frequency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {client.gstRegistrations.map((g, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 pr-3 font-mono font-medium text-slate-900">{g.gstin}</td>
                        <td className="py-2.5 px-3 text-slate-700">{g.state}</td>
                        <td className="py-2.5 px-3 text-slate-600">{g.registrationType}</td>
                        <td className="py-2.5 pl-3 text-right text-slate-700">{g.frequency}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {tab === 'fy' && (
            <div>
              {client.fyRecords.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">No financial year records logged yet.</p>
              ) : (
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2 pr-3">FY</th>
                      <th className="py-2 px-3">ITR</th>
                      <th className="py-2 px-3">GST</th>
                      <th className="py-2 px-3">ROC</th>
                      <th className="py-2 px-3">Audit</th>
                      <th className="py-2 pl-3 text-right">Turnover</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {client.fyRecords.map((fy, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 pr-3 font-mono font-medium text-slate-900">{fy.fy}</td>
                        <td className="py-2.5 px-3 text-slate-700">{fy.itrStatus}</td>
                        <td className="py-2.5 px-3 text-slate-700">{fy.gstStatus}</td>
                        <td className="py-2.5 px-3 text-slate-700">{fy.rocStatus}</td>
                        <td className="py-2.5 px-3 text-slate-700">{fy.auditApplicable ? 'Applicable' : 'No'}</td>
                        <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-slate-900">
                          {fy.turnoverBand || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {tab === 'portal' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-xs font-semibold text-slate-500 mb-2">Unique Client Portal Access Link</h3>
                <p className="text-xs text-slate-600 mb-3">
                  Share this link with authorized users of {client.name}. Users sign in with their approved Google account to land directly in their mobile-friendly portal.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={portalUrl}
                    className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedLink ? 'Copied' : 'Copy Link'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRotatePortalToken(client, generateAccessToken())}
                    title="Rotate unique access token"
                    className="p-2 text-slate-600 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="pt-5 border-t border-slate-200">
                <h3 className="text-xs font-semibold text-slate-500 mb-3">Authorized Portal Users</h3>
                <div className="divide-y divide-slate-100">
                  {client.portalUsers.map((pu, idx) => (
                    <div key={idx} className="py-2.5 flex items-center justify-between text-sm">
                      <div>
                        <p className="font-medium text-slate-900">{pu.name}</p>
                        <p className="text-xs text-slate-500">{pu.email}</p>
                      </div>
                      <div className="text-right text-xs text-slate-600">
                        <div>{pu.role}</div>
                        <div className={pu.active ? 'text-emerald-700' : 'text-slate-400'}>
                          {pu.active ? 'Active' : 'Disabled'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'activity' && (
            <div>
              {loadingActivity ? (
                <p className="text-sm text-slate-500 py-8 text-center">Loading activity history...</p>
              ) : activities.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">No activity logged yet for this client.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {activities.map((log) => (
                    <div key={log.id} className="py-3">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1">
                        <span className="font-medium text-slate-900">{log.action}</span>
                        <span className="font-mono tabular-nums">{formatDateTimeShort(log.createdAt)}</span>
                      </div>
                      <p className="text-sm text-slate-600 leading-relaxed">{log.description}</p>
                      <p className="text-xs text-slate-400 mt-1">
                        By {log.actorName} · {log.actorRole === 'ca' ? 'CA Firm' : 'Client Portal'}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
