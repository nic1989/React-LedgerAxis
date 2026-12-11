import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  Clock,
  Columns,
  Download,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FileWarning,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../ui/DataTable';
import {
  FINANCIAL_YEARS,
  GST_CANONICAL_FIELDS,
  GST_DATASET_OPTIONS,
  MONTHS,
  type Client,
  type GstDatasetType,
  type GstImportBatch,
  type GstImportTemplate,
} from '../../types';
import {
  downloadGstJobFailedCsv,
  downloadGstJobNormalizedJson,
  downloadSampleGstFile,
  fetchGstBackgroundJob,
  revalidateStagedGstFile,
  startGstBackgroundJob,
  uploadAndPreviewGstFiles,
  type GstBackgroundJobState,
  type StagedGstFilePreview,
} from '../../lib/api';

function formatInr(amount: number): string {
  return `₹${(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(ts: { toDate?: () => Date } | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Just now';
  return ts.toDate().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function datasetLabel(id: GstDatasetType): string {
  return GST_DATASET_OPTIONS.find((d) => d.id === id)?.shortLabel || id;
}

interface StagedFileItem {
  preview: StagedGstFilePreview;
  datasetType: GstDatasetType;
  columnMapping: Record<string, string>;
  templateName: string;
  revalidating: boolean;
}

interface GstDataImportTabProps {
  clients: Client[];
  gstBatches: GstImportBatch[];
  gstTemplates: GstImportTemplate[];
  selectedFy: string;
  onSelectFy: (fy: string) => void;
  preselectedClientId?: string;
  preselectedGstin?: string;
  onCreateGstBatch: (
    client: Client,
    input: Omit<
      GstImportBatch,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onDeleteGstBatch: (batchId: string) => Promise<void>;
  onCreateGstTemplate: (
    input: Omit<
      GstImportTemplate,
      'id' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onDeleteGstTemplate: (templateId: string) => Promise<void>;
}

export const GstDataImportTab: React.FC<GstDataImportTabProps> = ({
  clients,
  gstBatches,
  gstTemplates,
  selectedFy,
  onSelectFy,
  preselectedClientId,
  preselectedGstin,
  onCreateGstBatch,
  onDeleteGstBatch,
  onCreateGstTemplate,
  onDeleteGstTemplate,
}) => {
  const activeClients = useMemo(() => clients.filter((c) => c.status !== 'archived'), [clients]);

  const [selectedClientId, setSelectedClientId] = useState<string>(() => {
    if (preselectedClientId) return preselectedClientId;
    return activeClients[0]?.id || '';
  });
  const [selectedGstin, setSelectedGstin] = useState<string>(preselectedGstin || '');
  const [returnPeriod, setReturnPeriod] = useState<string>('April');

  // Sync external preselection if triggered from B1 Profiles tab
  useEffect(() => {
    if (preselectedClientId) {
      setSelectedClientId(preselectedClientId);
      if (preselectedGstin) {
        setSelectedGstin(preselectedGstin);
      } else {
        const cl = activeClients.find((c) => c.id === preselectedClientId);
        setSelectedGstin(cl?.gstRegistrations?.[0]?.gstin || '');
      }
    }
  }, [preselectedClientId, preselectedGstin, activeClients]);

  // Default GSTIN whenever client changes and current GSTIN doesn't belong to client
  const selectedClient = useMemo(
    () => activeClients.find((c) => c.id === selectedClientId) || null,
    [activeClients, selectedClientId]
  );

  useEffect(() => {
    if (!selectedClient) {
      if (activeClients.length > 0 && !selectedClientId) {
        setSelectedClientId(activeClients[0].id);
        setSelectedGstin(activeClients[0].gstRegistrations?.[0]?.gstin || '');
      }
      return;
    }
    const regs = selectedClient.gstRegistrations || [];
    if (regs.length > 0 && !regs.some((r) => r.gstin === selectedGstin)) {
      const primary = regs.find((r) => r.isPrimary) || regs[0];
      setSelectedGstin(primary.gstin);
    } else if (regs.length === 0 && selectedGstin) {
      setSelectedGstin('');
    }
  }, [selectedClient, activeClients, selectedClientId, selectedGstin]);

  // Drag & drop multi-file upload state
  const [dragActive, setDragActive] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [stagedFiles, setStagedFiles] = useState<StagedFileItem[]>([]);
  const [activeStagedId, setActiveStagedId] = useState<string>('');
  const [inspectorTab, setInspectorTab] = useState<'mapping' | 'valid' | 'failed'>('mapping');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Template saving UI
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplSoftware, setTplSoftware] = useState('TallyPrime');
  const [tplDesc, setTplDesc] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Sample file menu
  const [showSampleMenu, setShowSampleMenu] = useState(false);

  // Background jobs tracking
  const [jobs, setJobs] = useState<GstBackgroundJobState[]>([]);
  const persistedJobIdsRef = useRef<Set<string>>(new Set());
  const [startingJobs, setStartingJobs] = useState(false);

  // Import History filters & drawer
  const [historySearch, setHistorySearch] = useState('');
  const [historyDatasetFilter, setHistoryDatasetFilter] = useState<string>('all');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('all');
  const [inspectBatch, setInspectBatch] = useState<GstImportBatch | null>(null);

  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(
    null
  );

  const activeStaged = useMemo(
    () => stagedFiles.find((f) => f.preview.stagedId === activeStagedId) || stagedFiles[0] || null,
    [stagedFiles, activeStagedId]
  );

  // Check if active staged file matches an already-imported SHA-256 in history
  const duplicateMatchForActive = useMemo(() => {
    if (!activeStaged) return null;
    return (
      gstBatches.find(
        (b) => b.fileSha256 && b.fileSha256 === activeStaged.preview.fileSha256
      ) || null
    );
  }, [activeStaged, gstBatches]);

  // Poll active background jobs every 600ms
  const hasRunningJobs = useMemo(
    () =>
      jobs.some(
        (j) =>
          j.stage === 'queued' ||
          j.stage === 'parsing' ||
          j.stage === 'validating' ||
          j.stage === 'finalizing'
      ),
    [jobs]
  );

  useEffect(() => {
    if (!hasRunningJobs) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      const activeIds = jobs
        .filter(
          (j) =>
            j.stage === 'queued' ||
            j.stage === 'parsing' ||
            j.stage === 'validating' ||
            j.stage === 'finalizing'
        )
        .map((j) => j.jobId);

      for (const jobId of activeIds) {
        try {
          const latest = await fetchGstBackgroundJob(jobId);
          if (cancelled) return;
          setJobs((prev) => prev.map((j) => (j.jobId === jobId ? latest : j)));

          const isTerminal =
            latest.stage === 'completed' ||
            latest.stage === 'completed_with_errors' ||
            latest.stage === 'failed';

          if (isTerminal && !persistedJobIdsRef.current.has(jobId)) {
            persistedJobIdsRef.current.add(jobId);
            const targetClient = activeClients.find((c) => c.id === latest.clientId);
            if (targetClient && latest.stage !== 'failed') {
              const dupBatch = gstBatches.find(
                (b) => b.fileSha256 && b.fileSha256 === latest.fileSha256
              );
              try {
                await onCreateGstBatch(targetClient, {
                  gstin: latest.gstin,
                  financialYear: latest.financialYear,
                  returnPeriod: latest.returnPeriod,
                  datasetType: latest.datasetType,
                  fileName: latest.fileName,
                  fileFormat: latest.fileFormat,
                  fileSize: latest.fileSize,
                  fileSha256: latest.fileSha256,
                  storagePath: latest.storagePath,
                  jobId: latest.jobId,
                  templateName: latest.templateName,
                  status:
                    latest.stage === 'completed_with_errors'
                      ? 'completed_with_errors'
                      : 'completed',
                  isDuplicateFile: Boolean(dupBatch),
                  duplicateOfBatchId: dupBatch?.id || '',
                  totalRows: latest.totalRows,
                  validRows: latest.validRows,
                  failedRowsCount: latest.failedRowsCount,
                  duplicateRowsCount: latest.duplicateRowsCount,
                  totalTaxableValue: latest.totals.taxableValue,
                  totalIgst: latest.totals.igst,
                  totalCgst: latest.totals.cgst,
                  totalSgst: latest.totals.sgst,
                  totalCess: latest.totals.cess,
                  totalInvoiceValue: latest.totals.totalValue,
                  columnMapping: latest.columnMapping,
                  failedRowSamples: latest.failedRowSamples.slice(0, 60),
                  validRowSamples: latest.validRowSamples.slice(0, 30),
                  notes:
                    latest.failedRowsCount > 0
                      ? `Processed via background job with ${latest.failedRowsCount} failed row(s).`
                      : 'Processed cleanly via background job.',
                });
              } catch (persistErr) {
                setBanner({
                  type: 'error',
                  text:
                    persistErr instanceof Error
                      ? `Job finished, but saving import log failed: ${persistErr.message}`
                      : 'Failed to save completed import batch to Firestore.',
                });
              }
            }
          }
        } catch {
          // Transient polling error; retry on next tick
        }
      }
    }, 600);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [hasRunningJobs, jobs, activeClients, gstBatches, onCreateGstBatch]);

  // Upload & stage multiple files for preview + mapping
  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList).slice(0, 10);
    if (arr.length === 0) return;

    const allowedExt = ['.xlsx', '.xls', '.csv', '.json'];
    const invalid = arr.filter(
      (f) => !allowedExt.some((ext) => f.name.toLowerCase().endsWith(ext))
    );
    if (invalid.length > 0) {
      setBanner({
        type: 'error',
        text: `Unsupported file format: ${invalid.map((f) => f.name).join(', ')}. Upload Excel (.xlsx/.xls), CSV (.csv), or GSTN JSON (.json).`,
      });
      return;
    }

    setUploadingFiles(true);
    setBanner(null);
    try {
      const result = await uploadAndPreviewGstFiles(arr);
      const newItems: StagedFileItem[] = result.files.map((preview) => ({
        preview,
        datasetType: preview.detectedDatasetType,
        columnMapping: { ...preview.autoColumnMapping },
        templateName: '',
        revalidating: false,
      }));

      setStagedFiles((prev) => [...prev, ...newItems]);
      if (newItems.length > 0) {
        setActiveStagedId(newItems[0].preview.stagedId);
        // Auto-select detected client/GSTIN if matched
        const detGstin = newItems[0].preview.detectedGstin;
        if (detGstin) {
          const matchedClient = activeClients.find((c) =>
            (c.gstRegistrations || []).some((r) => r.gstin.toUpperCase() === detGstin.toUpperCase())
          );
          if (matchedClient) {
            setSelectedClientId(matchedClient.id);
            setSelectedGstin(detGstin.toUpperCase());
          }
        }
      }

      if (result.errors.length > 0) {
        setBanner({
          type: 'warning',
          text: `Staged ${newItems.length} file(s). Could not parse: ${result.errors
            .map((e) => `${e.fileName} (${e.error})`)
            .join('; ')}`,
        });
      } else {
        setBanner({
          type: 'success',
          text: `Staged ${newItems.length} file${newItems.length === 1 ? '' : 's'} with automatic column detection and row-level validation. Review mapping & preview below before processing.`,
        });
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to parse uploaded GST files.',
      });
    } finally {
      setUploadingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Revalidate a staged file when mapping or dataset type changes
  const revalidateItem = async (
    stagedId: string,
    nextMapping: Record<string, string>,
    nextDatasetType: GstDatasetType,
    nextTemplateName?: string
  ) => {
    setStagedFiles((prev) =>
      prev.map((item) =>
        item.preview.stagedId === stagedId
          ? {
              ...item,
              datasetType: nextDatasetType,
              columnMapping: nextMapping,
              templateName: nextTemplateName !== undefined ? nextTemplateName : item.templateName,
              revalidating: true,
            }
          : item
      )
    );
    try {
      const updated = await revalidateStagedGstFile({
        stagedId,
        columnMapping: nextMapping,
        datasetType: nextDatasetType,
      });
      setStagedFiles((prev) =>
        prev.map((item) =>
          item.preview.stagedId === stagedId
            ? { ...item, preview: updated, revalidating: false }
            : item
        )
      );
    } catch (err) {
      setStagedFiles((prev) =>
        prev.map((item) =>
          item.preview.stagedId === stagedId ? { ...item, revalidating: false } : item
        )
      );
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Revalidation failed.',
      });
    }
  };

  const handleApplyTemplate = (templateId: string) => {
    if (!activeStaged || !templateId) return;
    const tpl = gstTemplates.find((t) => t.id === templateId);
    if (!tpl) return;
    // Keep only columns that exist in the staged file's headers
    const headerSet = new Set(activeStaged.preview.headers);
    const mergedMapping: Record<string, string> = {};
    for (const [canonical, sourceCol] of Object.entries(tpl.columnMapping)) {
      if (headerSet.has(sourceCol)) {
        mergedMapping[canonical] = sourceCol;
      }
    }
    const finalMapping =
      Object.keys(mergedMapping).length > 0 ? mergedMapping : { ...tpl.columnMapping };
    void revalidateItem(
      activeStaged.preview.stagedId,
      finalMapping,
      tpl.datasetType,
      tpl.name
    );
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStaged) return;
    const cleanName = tplName.trim();
    if (cleanName.length < 2) {
      setBanner({ type: 'error', text: 'Enter a template name (at least 2 characters).' });
      return;
    }
    setSavingTemplate(true);
    try {
      await onCreateGstTemplate({
        name: cleanName,
        datasetType: activeStaged.datasetType,
        sourceSoftware: tplSoftware.trim() || 'Custom Excel/CSV',
        description: tplDesc.trim(),
        columnMapping: activeStaged.columnMapping,
      });
      setStagedFiles((prev) =>
        prev.map((item) =>
          item.preview.stagedId === activeStaged.preview.stagedId
            ? { ...item, templateName: cleanName }
            : item
        )
      );
      setShowSaveTemplate(false);
      setTplName('');
      setTplDesc('');
      setBanner({
        type: 'success',
        text: `Saved reusable import template "${cleanName}" for ${datasetLabel(activeStaged.datasetType)}.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save import template.',
      });
    } finally {
      setSavingTemplate(false);
    }
  };

  // Start background processing job(s)
  const handleStartJobs = async (itemsToProcess: StagedFileItem[]) => {
    if (!selectedClient) {
      setBanner({
        type: 'error',
        text: 'Select a GST client in the context bar before processing files.',
      });
      return;
    }
    if (itemsToProcess.length === 0) return;

    setStartingJobs(true);
    setBanner(null);
    const startedStagedIds = new Set<string>();
    try {
      for (const item of itemsToProcess) {
        const jobState = await startGstBackgroundJob({
          stagedId: item.preview.stagedId,
          clientId: selectedClient.id,
          clientName: selectedClient.legalName || selectedClient.name,
          gstin: selectedGstin || item.preview.detectedGstin || '',
          financialYear: selectedFy,
          returnPeriod,
          datasetType: item.datasetType,
          columnMapping: item.columnMapping,
          templateName: item.templateName || 'Auto-Detected',
        });
        startedStagedIds.add(item.preview.stagedId);
        setJobs((prev) => [jobState, ...prev]);
      }

      setStagedFiles((prev) => {
        const remaining = prev.filter((f) => !startedStagedIds.has(f.preview.stagedId));
        if (remaining.length > 0 && startedStagedIds.has(activeStagedId)) {
          setActiveStagedId(remaining[0].preview.stagedId);
        } else if (remaining.length === 0) {
          setActiveStagedId('');
        }
        return remaining;
      });

      setBanner({
        type: 'success',
        text: `Queued ${startedStagedIds.size} background import job${startedStagedIds.size === 1 ? '' : 's'} for ${selectedClient.legalName || selectedClient.name}. Progress updates live below.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to start background import job.',
      });
    } finally {
      setStartingJobs(false);
    }
  };

  const removeStagedFile = (stagedId: string) => {
    setStagedFiles((prev) => {
      const next = prev.filter((f) => f.preview.stagedId !== stagedId);
      if (activeStagedId === stagedId) {
        setActiveStagedId(next[0]?.preview.stagedId || '');
      }
      return next;
    });
  };

  // Filtered import history
  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return gstBatches.filter((b) => {
      if (historyDatasetFilter !== 'all' && b.datasetType !== historyDatasetFilter) return false;
      if (historyStatusFilter !== 'all' && b.status !== historyStatusFilter) return false;
      if (q) {
        const match =
          b.fileName.toLowerCase().includes(q) ||
          b.clientName.toLowerCase().includes(q) ||
          b.gstin.toLowerCase().includes(q) ||
          b.returnPeriod.toLowerCase().includes(q) ||
          b.templateName.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [gstBatches, historySearch, historyDatasetFilter, historyStatusFilter]);

  const historyColumns = useMemo<ColumnDef<GstImportBatch>[]>(
    () => [
      {
        key: 'fileName',
        header: 'File & Dataset',
        sortable: true,
        sortValue: (b) => b.fileName,
        render: (b) => (
          <div className="min-w-[210px]">
            <div className="font-medium text-slate-900 flex items-center gap-1.5">
              <span className="truncate max-w-[220px]" title={b.fileName}>
                {b.fileName}
              </span>
              {b.isDuplicateFile && (
                <span
                  className="text-[11px] font-medium text-amber-700 shrink-0"
                  title="Duplicate SHA-256 file hash detected"
                >
                  · Duplicate
                </span>
              )}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              <span className="font-medium text-slate-700">{datasetLabel(b.datasetType)}</span> ·{' '}
              {b.fileFormat.toUpperCase()} · {formatBytes(b.fileSize)}
              {b.templateName ? ` · ${b.templateName}` : ''}
            </div>
          </div>
        ),
      },
      {
        key: 'client',
        header: 'Client & Period',
        sortable: true,
        sortValue: (b) => b.clientName,
        render: (b) => (
          <div className="min-w-[170px]">
            <div className="font-medium text-slate-900">{b.clientName}</div>
            <div className="text-xs font-mono text-slate-500 mt-0.5">
              {b.gstin || 'No GSTIN'} · {b.returnPeriod} ({b.financialYear})
            </div>
          </div>
        ),
      },
      {
        key: 'rows',
        header: 'Validation Summary',
        align: 'right',
        sortable: true,
        sortValue: (b) => b.totalRows,
        render: (b) => (
          <div className="text-xs tabular-nums text-right">
            <span className="text-emerald-700 font-medium">{b.validRows} valid</span>
            {' / '}
            <span className="text-slate-700">{b.totalRows}</span>
            <div className="mt-0.5">
              {b.failedRowsCount > 0 ? (
                <span className="text-rose-700 font-medium">{b.failedRowsCount} failed</span>
              ) : (
                <span className="text-slate-400">0 failed</span>
              )}
              {b.duplicateRowsCount > 0 ? (
                <span className="text-amber-700"> · {b.duplicateRowsCount} dup rows</span>
              ) : null}
            </div>
          </div>
        ),
      },
      {
        key: 'taxable',
        header: 'Taxable & Total Tax',
        align: 'right',
        sortable: true,
        sortValue: (b) => b.totalTaxableValue,
        render: (b) => {
          const totalTax = b.totalIgst + b.totalCgst + b.totalSgst + b.totalCess;
          return (
            <div className="text-xs font-mono tabular-nums text-right">
              <div className="font-medium text-slate-900">{formatInr(b.totalTaxableValue)}</div>
              <div className="text-slate-500 mt-0.5">Tax: {formatInr(totalTax)}</div>
            </div>
          );
        },
      },
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (b) => b.status,
        render: (b) => (
          <span
            className={`text-xs font-medium whitespace-nowrap ${
              b.status === 'completed'
                ? 'text-emerald-700'
                : b.status === 'completed_with_errors'
                ? 'text-amber-700'
                : b.status === 'failed'
                ? 'text-rose-700'
                : 'text-slate-600'
            }`}
          >
            {b.status === 'completed'
              ? 'Completed'
              : b.status === 'completed_with_errors'
              ? 'With Errors'
              : b.status === 'failed'
              ? 'Failed'
              : 'Processing'}
          </span>
        ),
      },
      {
        key: 'importedAt',
        header: 'Imported',
        align: 'right',
        sortable: true,
        sortValue: (b) => b.createdAt?.toMillis() || 0,
        render: (b) => (
          <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <span className="tabular-nums whitespace-nowrap">{formatDateTime(b.createdAt)}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setInspectBatch(b);
              }}
              className="p-1 text-slate-500 hover:text-teal-700 rounded cursor-pointer"
              title="Inspect import batch details"
              aria-label={`Inspect ${b.fileName}`}
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteGstBatch(b.id);
              }}
              className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
              title="Delete import batch"
              aria-label={`Delete ${b.fileName}`}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ),
      },
    ],
    [onDeleteGstBatch]
  );

  return (
    <div className="space-y-6">
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-lg border text-sm ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : banner.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-slate-500 hover:text-slate-800 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Context Bar + Supported Dataset Guide + Sample Files */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              GST Data Import Workbench
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload GSTR-2B, GSTR-2A, Purchase/Sales Registers, GSTR-1, GSTR-3B, Credit/Debit Notes, or E-Invoice exports in Excel, CSV, or prescribed GSTN JSON.
            </p>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowSampleMenu((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-teal-700" />
              Download Sample GST Files
            </button>
            {showSampleMenu && (
              <div className="absolute right-0 mt-1.5 w-64 bg-white border border-slate-200 rounded-lg shadow-lg z-30 py-1.5">
                <div className="px-3 py-1 text-[11px] font-medium text-slate-400 uppercase tracking-wide">
                  Ready-to-test sample files
                </div>
                {(
                  [
                    { id: 'gstr_2b', label: 'GSTR-2B (GSTN JSON)' },
                    { id: 'purchase_register', label: 'Purchase Register (Excel .xlsx)' },
                    { id: 'sales_register', label: 'Sales Register (CSV)' },
                    { id: 'gstr_1', label: 'GSTR-1 (GSTN JSON)' },
                    { id: 'gstr_3b', label: 'GSTR-3B Summary (GSTN JSON)' },
                    { id: 'cdn_notes', label: 'Credit & Debit Notes (CSV)' },
                    { id: 'e_invoice', label: 'E-Invoice IRN Export (NIC JSON)' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setShowSampleMenu(false);
                      void downloadSampleGstFile(s.id);
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 hover:text-teal-800 flex items-center justify-between cursor-pointer"
                  >
                    <span>{s.label}</span>
                    <Download className="w-3 h-3 text-slate-400" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Client / GSTIN / FY / Period Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Target GST Client *
            </label>
            <select
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="">Select client...</option>
              {activeClients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.legalName || c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Client GSTIN
            </label>
            <select
              value={selectedGstin}
              onChange={(e) => setSelectedGstin(e.target.value)}
              disabled={!selectedClient || (selectedClient.gstRegistrations || []).length === 0}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:bg-slate-100 disabled:cursor-not-allowed"
            >
              {(selectedClient?.gstRegistrations || []).length === 0 ? (
                <option value="">No GSTIN registered</option>
              ) : (
                (selectedClient?.gstRegistrations || []).map((r) => (
                  <option key={r.gstin} value={r.gstin}>
                    {r.gstin} ({r.state} · {r.frequency})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Financial Year
            </label>
            <select
              value={selectedFy}
              onChange={(e) => onSelectFy(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {FINANCIAL_YEARS.map((fy) => (
                <option key={fy} value={fy}>
                  FY {fy}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Return Period
            </label>
            <select
              value={returnPeriod}
              onChange={(e) => setReturnPeriod(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {MONTHS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Drag and Drop Multi-File Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              void handleFilesSelected(e.dataTransfer.files);
            }
          }}
          onClick={() => !uploadingFiles && fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-lg p-7 text-center transition-colors cursor-pointer ${
            dragActive
              ? 'border-teal-600 bg-teal-50/50'
              : 'border-slate-300 hover:border-teal-500 bg-slate-50/50'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".xlsx,.xls,.csv,.json"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void handleFilesSelected(e.target.files);
            }}
          />
          <div className="flex flex-col items-center gap-2">
            {uploadingFiles ? (
              <Loader2 className="w-7 h-7 text-teal-700 animate-spin" />
            ) : (
              <UploadCloud className="w-7 h-7 text-teal-700" />
            )}
            <div className="text-sm font-medium text-slate-900">
              {uploadingFiles
                ? 'Parsing files, detecting schema & validating sample rows...'
                : 'Drag & drop one or multiple GST files here, or click to browse'}
            </div>
            <div className="text-xs text-slate-500 max-w-2xl">
              Accepts up to 10 files per batch (25 MB each) · Excel (.xlsx, .xls), CSV (.csv), and prescribed GSTN / NIC E-Invoice JSON (.json) · Auto-detects GSTR-2B, GSTR-2A, Purchase/Sales Registers, GSTR-1, GSTR-3B, CDNR & E-Invoice.
            </div>
          </div>
        </div>
      </div>

      {/* STAGED FILES INSPECTOR: COLUMN MAPPING, TEMPLATES & PRE-PROCESSING PREVIEW */}
      {stagedFiles.length > 0 && activeStaged && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {/* Staged Batch Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-teal-700" />
              <h3 className="text-sm font-semibold text-slate-900">
                Staged Files Ready for Mapping & Preview ({stagedFiles.length})
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={startingJobs || !selectedClient}
                onClick={() => handleStartJobs([activeStaged])}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-300 hover:bg-teal-50 rounded-md disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Process Selected File
              </button>
              <button
                type="button"
                disabled={startingJobs || !selectedClient}
                onClick={() => handleStartJobs(stagedFiles)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
              >
                {startingJobs ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                Process All ({stagedFiles.length}) in Background
              </button>
            </div>
          </div>

          {/* Multi-file switcher tabs */}
          <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-2 overflow-x-auto">
            {stagedFiles.map((item) => {
              const isSelected = item.preview.stagedId === activeStaged.preview.stagedId;
              const isDup = gstBatches.some(
                (b) => b.fileSha256 && b.fileSha256 === item.preview.fileSha256
              );
              return (
                <div
                  key={item.preview.stagedId}
                  className={`inline-flex items-center gap-2 px-3 py-2 text-xs border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'border-teal-700 text-teal-900 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveStagedId(item.preview.stagedId)}
                    className="inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {item.preview.fileFormat === 'json' ? (
                      <FileCode2 className="w-3.5 h-3.5 text-teal-700" />
                    ) : (
                      <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
                    )}
                    <span className="max-w-[180px] truncate">{item.preview.fileName}</span>
                    <span className="text-slate-400 font-mono">
                      ({item.preview.totalRows})
                    </span>
                    {isDup && (
                      <span className="text-amber-700 font-medium" title="Duplicate file hash">
                        · Dup
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeStagedFile(item.preview.stagedId)}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    aria-label={`Remove ${item.preview.fileName}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="p-5 space-y-5">
            {/* Duplicate File Alert */}
            {duplicateMatchForActive && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Duplicate File Detected (SHA-256 Match):</span>{' '}
                  This exact file was already imported on{' '}
                  <strong>{formatDateTime(duplicateMatchForActive.createdAt)}</strong> for{' '}
                  <strong>{duplicateMatchForActive.clientName}</strong> (
                  {duplicateMatchForActive.returnPeriod} FY {duplicateMatchForActive.financialYear}
                  ). You may remove it from the queue or proceed if re-importing deliberately.
                </div>
              </div>
            )}

            {/* Dataset Type & Reusable Templates Bar */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Dataset Type (Auto-Detected)
                </label>
                <select
                  value={activeStaged.datasetType}
                  onChange={(e) =>
                    void revalidateItem(
                      activeStaged.preview.stagedId,
                      activeStaged.columnMapping,
                      e.target.value as GstDatasetType
                    )
                  }
                  className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  {GST_DATASET_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label} ({opt.formats})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Apply Saved Import Template ({gstTemplates.length})
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    value=""
                    onChange={(e) => handleApplyTemplate(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="">
                      {activeStaged.templateName
                        ? `Applied: ${activeStaged.templateName}`
                        : 'Select reusable template...'}
                    </option>
                    {gstTemplates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({datasetLabel(t.datasetType)} · {t.sourceSoftware})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowSaveTemplate((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 text-teal-700" />
                  Save Mapping as Template
                </button>
              </div>
            </div>

            {/* Inline Save Reusable Template Panel */}
            {showSaveTemplate && (
              <form
                onSubmit={handleSaveTemplate}
                noValidate
                className="p-4 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Template Name *
                  </label>
                  <input
                    type="text"
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder="e.g. TallyPrime Purchase Export"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Source Software
                  </label>
                  <input
                    type="text"
                    value={tplSoftware}
                    onChange={(e) => setTplSoftware(e.target.value)}
                    placeholder="TallyPrime / Zoho Books / Busy"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={tplDesc}
                    onChange={(e) => setTplDesc(e.target.value)}
                    placeholder="Monthly B2B inward register"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div className="flex items-center gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setShowSaveTemplate(false)}
                    className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingTemplate}
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {savingTemplate ? 'Saving...' : 'Save Template'}
                  </button>
                </div>
              </form>
            )}

            {/* Pre-Processing Summary Metrics Strip */}
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div>
                <div className="text-slate-500">Total Rows</div>
                <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                  {activeStaged.preview.totalRows.toLocaleString('en-IN')}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Valid / Failed</div>
                <div className="text-base font-semibold font-mono tabular-nums mt-0.5">
                  <span className="text-emerald-700">{activeStaged.preview.validRows}</span>
                  <span className="text-slate-400"> / </span>
                  <span
                    className={
                      activeStaged.preview.failedRowsCount > 0 ? 'text-rose-700' : 'text-slate-600'
                    }
                  >
                    {activeStaged.preview.failedRowsCount}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-slate-500">Taxable Value</div>
                <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-1">
                  {formatInr(activeStaged.preview.totals.taxableValue)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">IGST</div>
                <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-1">
                  {formatInr(activeStaged.preview.totals.igst)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">CGST + SGST</div>
                <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-1">
                  {formatInr(
                    activeStaged.preview.totals.cgst + activeStaged.preview.totals.sgst
                  )}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Total Invoice Val</div>
                <div className="text-sm font-semibold font-mono tabular-nums text-teal-800 mt-1">
                  {formatInr(activeStaged.preview.totals.totalValue)}
                </div>
              </div>
            </div>

            {/* Sub-tabs: Column Mapping / Valid Preview Rows / Failed Rows */}
            <div className="border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-4 text-xs">
                <button
                  type="button"
                  onClick={() => setInspectorTab('mapping')}
                  className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 cursor-pointer ${
                    inspectorTab === 'mapping'
                      ? 'border-teal-700 text-teal-900 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Columns className="w-3.5 h-3.5" />
                  Column Mapping ({Object.keys(activeStaged.columnMapping).length}/
                  {GST_CANONICAL_FIELDS.length})
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorTab('valid')}
                  className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 cursor-pointer ${
                    inspectorTab === 'valid'
                      ? 'border-teal-700 text-teal-900 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  Preview Valid Rows ({activeStaged.preview.previewValidRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorTab('failed')}
                  className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 cursor-pointer ${
                    inspectorTab === 'failed'
                      ? 'border-teal-700 text-teal-900 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileWarning className="w-3.5 h-3.5" />
                  Failed Rows ({activeStaged.preview.failedRowsCount})
                </button>
              </div>

              {activeStaged.revalidating && (
                <span className="text-xs text-teal-700 inline-flex items-center gap-1.5 pb-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  Revalidating...
                </span>
              )}
            </div>

            {/* TAB 1: COLUMN MAPPING MATRIX */}
            {inspectorTab === 'mapping' && (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2 px-3">Canonical GST Field</th>
                      <th className="py-2 px-3">Mapped File Column</th>
                      <th className="py-2 px-3">Sample Value (Row 1)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {GST_CANONICAL_FIELDS.map((field) => {
                      const mappedHeader = activeStaged.columnMapping[field.key] || '';
                      const sampleVal =
                        mappedHeader && activeStaged.preview.sampleRawRows[0]
                          ? activeStaged.preview.sampleRawRows[0][mappedHeader] || '—'
                          : '—';
                      return (
                        <tr key={field.key} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 font-medium text-slate-800 whitespace-nowrap">
                            {field.label}
                            {field.required && <span className="text-rose-600 ml-1">*</span>}
                          </td>
                          <td className="py-2 px-3 min-w-[220px]">
                            <select
                              value={mappedHeader}
                              onChange={(e) => {
                                const next = { ...activeStaged.columnMapping };
                                if (e.target.value) next[field.key] = e.target.value;
                                else delete next[field.key];
                                void revalidateItem(
                                  activeStaged.preview.stagedId,
                                  next,
                                  activeStaged.datasetType
                                );
                              }}
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600"
                            >
                              <option value="">— Not Mapped —</option>
                              {activeStaged.preview.headers.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-600 max-w-[260px] truncate">
                            {sampleVal}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* TAB 2: PREVIEW VALID ROWS */}
            {inspectorTab === 'valid' && (
              <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-80">
                {activeStaged.preview.previewValidRows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No valid rows detected with the current column mapping. Map Invoice Number, Date, and Taxable Value in the Column Mapping tab.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-2.5">Row</th>
                        <th className="py-2 px-2.5">Counterparty GSTIN</th>
                        <th className="py-2 px-2.5">Party Name</th>
                        <th className="py-2 px-2.5">Doc No.</th>
                        <th className="py-2 px-2.5">Date</th>
                        <th className="py-2 px-2.5 text-right">Taxable</th>
                        <th className="py-2 px-2.5 text-right">IGST</th>
                        <th className="py-2 px-2.5 text-right">CGST</th>
                        <th className="py-2 px-2.5 text-right">SGST</th>
                        <th className="py-2 px-2.5 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {activeStaged.preview.previewValidRows.map((row) => (
                        <tr key={row.rowNumber} className="hover:bg-slate-50">
                          <td className="py-1.5 px-2.5 text-slate-400">#{row.rowNumber}</td>
                          <td className="py-1.5 px-2.5 text-slate-800">
                            {row.counterpartyGstin || '—'}
                          </td>
                          <td className="py-1.5 px-2.5 font-sans text-slate-700 max-w-[160px] truncate">
                            {row.partyName || '—'}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-900 font-medium">
                            {row.documentNumber}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-600">{row.documentDate}</td>
                          <td className="py-1.5 px-2.5 text-right tabular-nums">
                            {formatInr(row.taxableValue)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right tabular-nums">
                            {formatInr(row.igst)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right tabular-nums">
                            {formatInr(row.cgst)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right tabular-nums">
                            {formatInr(row.sgst)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right tabular-nums font-medium text-slate-900">
                            {formatInr(row.totalValue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* TAB 3: FAILED ROWS IDENTIFICATION */}
            {inspectorTab === 'failed' && (
              <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-80">
                {activeStaged.preview.previewFailedRows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-emerald-700">
                    All previewed rows passed GST format, date, and tax validation checks.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-rose-50/70 border-b border-rose-200 text-rose-900">
                      <tr>
                        <th className="py-2 px-3">Row</th>
                        <th className="py-2 px-3">Invoice / Doc No.</th>
                        <th className="py-2 px-3">GSTIN</th>
                        <th className="py-2 px-3">Validation Errors</th>
                        <th className="py-2 px-3">Raw Data Snippet</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeStaged.preview.previewFailedRows.map((err) => (
                        <tr key={err.rowNumber} className="hover:bg-rose-50/30">
                          <td className="py-2 px-3 font-mono text-slate-500">#{err.rowNumber}</td>
                          <td className="py-2 px-3 font-mono text-slate-800">
                            {err.invoiceNumber || '—'}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-700">
                            {err.counterpartyGstin || '—'}
                          </td>
                          <td className="py-2 px-3 text-rose-700 font-medium">
                            {err.errors.join(' · ')}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-500 max-w-xs truncate">
                            {err.rawSnippet}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* BACKGROUND JOBS QUEUE PANEL */}
      {jobs.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-teal-700" />
              <h3 className="text-sm font-semibold text-slate-900">
                Background Import Jobs ({jobs.length})
              </h3>
            </div>
            <span className="text-xs text-slate-500">
              Chunked server-side processing for large GST workbooks & JSON files
            </span>
          </div>

          <div className="space-y-2.5">
            {jobs.map((job) => {
              const isDone =
                job.stage === 'completed' ||
                job.stage === 'completed_with_errors' ||
                job.stage === 'failed';
              return (
                <div
                  key={job.jobId}
                  className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-semibold text-slate-900">{job.fileName}</span>
                      <span className="text-slate-500">
                        {' '}
                        · {datasetLabel(job.datasetType)} · {job.clientName} ({job.returnPeriod}{' '}
                        {job.financialYear})
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-medium capitalize ${
                          job.stage === 'completed'
                            ? 'text-emerald-700'
                            : job.stage === 'completed_with_errors'
                            ? 'text-amber-700'
                            : job.stage === 'failed'
                            ? 'text-rose-700'
                            : 'text-teal-700'
                        }`}
                      >
                        {job.stage.replace(/_/g, ' ')}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {job.processedRows.toLocaleString('en-IN')} /{' '}
                        {job.totalRows.toLocaleString('en-IN')} rows ({job.progressPct}%)
                      </span>
                    </div>
                  </div>

                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        job.stage === 'failed'
                          ? 'bg-rose-600'
                          : job.stage === 'completed_with_errors'
                          ? 'bg-amber-600'
                          : 'bg-teal-700'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(4, job.progressPct))}%` }}
                    />
                  </div>

                  {isDone && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <div className="text-slate-600 font-mono tabular-nums">
                        {job.stage === 'failed' ? (
                          <span className="text-rose-700 font-sans">{job.errorMessage}</span>
                        ) : (
                          <>
                            Valid: <strong className="text-emerald-700">{job.validRows}</strong> ·
                            Failed:{' '}
                            <strong
                              className={
                                job.failedRowsCount > 0 ? 'text-rose-700' : 'text-slate-700'
                              }
                            >
                              {job.failedRowsCount}
                            </strong>{' '}
                            · Taxable: <strong>{formatInr(job.totals.taxableValue)}</strong>
                          </>
                        )}
                      </div>

                      {job.stage !== 'failed' && (
                        <div className="flex items-center gap-2">
                          {job.failedRowsCount > 0 && (
                            <button
                              type="button"
                              onClick={() => void downloadGstJobFailedCsv(job.jobId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              Failed Rows CSV
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void downloadGstJobNormalizedJson(job.jobId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            Normalized JSON
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* REUSABLE SAVED TEMPLATES STRIP */}
      {gstTemplates.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wide">
              Saved Reusable Import Templates ({gstTemplates.length})
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {gstTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex items-start justify-between gap-2 p-3 rounded-md border border-slate-200 bg-slate-50/40 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 truncate">{tpl.name}</div>
                  <div className="text-slate-500 mt-0.5">
                    {datasetLabel(tpl.datasetType)} · {tpl.sourceSoftware} ·{' '}
                    {Object.keys(tpl.columnMapping || {}).length} fields
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteGstTemplate(tpl.id)}
                  className="p-1 text-slate-400 hover:text-rose-600 rounded shrink-0 cursor-pointer"
                  title="Delete import template"
                  aria-label={`Delete template ${tpl.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PERSISTENT IMPORT HISTORY TABLE */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">GST Data Import History</h3>
            <p className="text-xs text-slate-500">
              Audit trail of uploaded returns & accounting registers with SHA-256 duplicate tracking and failed-row inspection.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 bg-white border border-slate-200 rounded-lg p-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Search filename, client, GSTIN, period, or template..."
              className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <select
            value={historyDatasetFilter}
            onChange={(e) => setHistoryDatasetFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-md px-2.5 py-2 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
          >
            <option value="all">All Dataset Types</option>
            {GST_DATASET_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={historyStatusFilter}
            onChange={(e) => setHistoryStatusFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-md px-2.5 py-2 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
          >
            <option value="all">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="completed_with_errors">With Errors</option>
            <option value="failed">Failed</option>
          </select>
        </div>

        <DataTable
          data={filteredHistory}
          columns={historyColumns}
          defaultSortKey="importedAt"
          defaultSortDir="desc"
          defaultPageSize={10}
          onRowClick={(b) => setInspectBatch(b)}
          emptyTitle="No GST datasets imported yet"
          emptyDescription="Drop GSTR-2B, Purchase/Sales Registers, GSTR-1, GSTR-3B, or E-Invoice files above — or download a sample file to test the import pipeline."
        />
      </div>

      {/* BATCH INSPECTION MODAL */}
      {inspectBatch && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {inspectBatch.fileName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {inspectBatch.clientName} ·{' '}
                  <span className="font-mono">{inspectBatch.gstin || 'No GSTIN'}</span> ·{' '}
                  {datasetLabel(inspectBatch.datasetType)} · {inspectBatch.returnPeriod} FY{' '}
                  {inspectBatch.financialYear}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectBatch(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200 font-mono tabular-nums">
                <div>
                  <div className="font-sans text-slate-500">Rows Processed</div>
                  <div className="text-sm font-semibold text-slate-900 mt-0.5">
                    {inspectBatch.validRows} valid / {inspectBatch.totalRows} total
                  </div>
                </div>
                <div>
                  <div className="font-sans text-slate-500">Taxable Value</div>
                  <div className="text-sm font-semibold text-slate-900 mt-0.5">
                    {formatInr(inspectBatch.totalTaxableValue)}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-slate-500">IGST / CGST / SGST</div>
                  <div className="text-xs font-semibold text-slate-800 mt-0.5">
                    {formatInr(inspectBatch.totalIgst)} / {formatInr(inspectBatch.totalCgst)} /{' '}
                    {formatInr(inspectBatch.totalSgst)}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-slate-500">SHA-256 Digest</div>
                  <div className="text-xs text-slate-700 truncate mt-0.5" title={inspectBatch.fileSha256}>
                    {inspectBatch.fileSha256.slice(0, 18)}...
                  </div>
                </div>
              </div>

              {inspectBatch.jobId && (
                <div className="flex flex-wrap items-center gap-2">
                  {inspectBatch.failedRowsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void downloadGstJobFailedCsv(inspectBatch.jobId)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-md cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download Failed Rows CSV
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void downloadGstJobNormalizedJson(inspectBatch.jobId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Normalized JSON
                  </button>
                </div>
              )}

              {inspectBatch.failedRowSamples && inspectBatch.failedRowSamples.length > 0 && (
                <div>
                  <h4 className="font-semibold text-rose-800 mb-2">
                    Failed Rows Sample ({inspectBatch.failedRowSamples.length} of{' '}
                    {inspectBatch.failedRowsCount})
                  </h4>
                  <div className="border border-rose-200 rounded-lg overflow-x-auto max-h-52">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-rose-50 text-rose-900 border-b border-rose-200">
                        <tr>
                          <th className="py-1.5 px-2.5">Row</th>
                          <th className="py-1.5 px-2.5">Doc No.</th>
                          <th className="py-1.5 px-2.5">GSTIN</th>
                          <th className="py-1.5 px-2.5">Errors</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {inspectBatch.failedRowSamples.map((fr) => (
                          <tr key={fr.rowNumber}>
                            <td className="py-1.5 px-2.5 font-mono">#{fr.rowNumber}</td>
                            <td className="py-1.5 px-2.5 font-mono">{fr.invoiceNumber || '—'}</td>
                            <td className="py-1.5 px-2.5 font-mono">{fr.counterpartyGstin || '—'}</td>
                            <td className="py-1.5 px-2.5 text-rose-700">{fr.errors.join(' · ')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {inspectBatch.validRowSamples && inspectBatch.validRowSamples.length > 0 && (
                <div>
                  <h4 className="font-semibold text-slate-800 mb-2">
                    Normalized Valid Rows Sample ({inspectBatch.validRowSamples.length})
                  </h4>
                  <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-56">
                    <table className="w-full text-left border-collapse font-mono">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 font-sans">
                        <tr>
                          <th className="py-1.5 px-2.5">GSTIN</th>
                          <th className="py-1.5 px-2.5">Doc No.</th>
                          <th className="py-1.5 px-2.5">Date</th>
                          <th className="py-1.5 px-2.5 text-right">Taxable</th>
                          <th className="py-1.5 px-2.5 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {inspectBatch.validRowSamples.map((vr) => (
                          <tr key={vr.rowNumber}>
                            <td className="py-1.5 px-2.5">{vr.counterpartyGstin || '—'}</td>
                            <td className="py-1.5 px-2.5">{vr.documentNumber}</td>
                            <td className="py-1.5 px-2.5">{vr.documentDate}</td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums">
                              {formatInr(vr.taxableValue)}
                            </td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums">
                              {formatInr(vr.totalValue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
