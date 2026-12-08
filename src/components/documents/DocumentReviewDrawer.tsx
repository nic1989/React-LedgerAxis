import React, { useEffect, useState } from 'react';
import {
  X,
  Download,
  Sparkles,
  CheckCircle2,
  XCircle,
  FilePlus2,
  History,
  Share2,
  Copy,
  Check,
  AlertTriangle,
  Upload,
  Trash2,
} from 'lucide-react';
import {
  analyzeDocumentWithAi,
  createDocumentShareLink,
  downloadStoredFile,
  listDocumentShareLinks,
  revokeDocumentShareLink,
  type DocumentShareLink,
} from '../../lib/api';
import {
  formatDateTimeShort,
  formatFileSize,
  formatStatusLabel,
  getStatusTextClass,
} from '../../lib/formatters';
import type {
  AiDocumentAnalysis,
  Client,
  ClientDocument,
  DocumentStatus,
} from '../../types';

interface DocumentReviewDrawerProps {
  docRecord: ClientDocument;
  client?: Client;
  allClientDocs: ClientDocument[];
  isFirmStaff: boolean;
  onClose: () => void;
  onReviewDecision: (doc: ClientDocument, status: DocumentStatus, note: string) => Promise<void>;
  onRequestAdditionalDoc: (doc: ClientDocument, itemTitle: string) => Promise<void>;
  onSaveAiAnalysis: (doc: ClientDocument, analysis: AiDocumentAnalysis) => Promise<void>;
  onOpenVersionUpload: (doc: ClientDocument) => void;
}

export function DocumentReviewDrawer({
  docRecord,
  client,
  allClientDocs,
  isFirmStaff,
  onClose,
  onReviewDecision,
  onRequestAdditionalDoc,
  onSaveAiAnalysis,
  onOpenVersionUpload,
}: DocumentReviewDrawerProps) {
  const [reviewerNote, setReviewerNote] = useState(docRecord.reviewerNote || '');
  const [additionalDocTitle, setAdditionalDocTitle] = useState('');
  const [showAdditionalForm, setShowAdditionalForm] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [aiError, setAiError] = useState('');

  const [shareLinks, setShareLinks] = useState<DocumentShareLink[]>([]);
  const [shareHours, setShareHours] = useState(72);
  const [creatingShare, setCreatingShare] = useState(false);
  const [copiedToken, setCopiedToken] = useState('');

  useEffect(() => {
    listDocumentShareLinks(docRecord.id).then(setShareLinks).catch(() => {});
  }, [docRecord.id]);

  const handleRunOcr = async () => {
    setAnalyzing(true);
    setAiError('');
    try {
      const result = await analyzeDocumentWithAi({
        storagePath: docRecord.storagePath,
        mimeType: docRecord.mimeType,
        fileName: docRecord.originalName,
        expectedClient: {
          name: client?.name || docRecord.clientName,
          pan: client?.pan || '',
          gstins: (client?.gstRegistrations || []).map((g) => g.gstin),
        },
        existingInvoices: allClientDocs
          .filter((d) => d.id !== docRecord.id && d.aiAnalysis?.extractedInvoiceNumber)
          .map((d) => ({
            docId: d.id,
            fileName: d.fileName,
            invoiceNumber: d.aiAnalysis.extractedInvoiceNumber,
          })),
      });

      const exactHashDup = allClientDocs.find(
        (d) => d.id !== docRecord.id && d.sha256 && d.sha256 === docRecord.sha256
      );
      const merged: AiDocumentAnalysis = {
        ...result,
        isDuplicate: result.isDuplicate || Boolean(exactHashDup),
        duplicateOfDocId: result.duplicateOfDocId || exactHashDup?.id || '',
      };

      await onSaveAiAnalysis(docRecord, merged);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI OCR verification failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDecision = async (status: DocumentStatus) => {
    setSubmittingReview(true);
    try {
      await onReviewDecision(docRecord, status, reviewerNote.trim());
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleAdditionalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!additionalDocTitle.trim()) return;
    setSubmittingReview(true);
    try {
      await onRequestAdditionalDoc(docRecord, additionalDocTitle.trim());
      setAdditionalDocTitle('');
      setShowAdditionalForm(false);
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleCreateShare = async () => {
    setCreatingShare(true);
    try {
      const created = await createDocumentShareLink({
        storagePath: docRecord.storagePath,
        fileName: docRecord.fileName,
        mimeType: docRecord.mimeType,
        clientId: docRecord.clientId,
        documentId: docRecord.id,
        expiresInHours: shareHours,
        allowDownload: true,
      });
      setShareLinks((prev) => [created, ...prev]);
    } finally {
      setCreatingShare(false);
    }
  };

  const handleRevokeShare = async (token: string) => {
    await revokeDocumentShareLink(token);
    setShareLinks((prev) => prev.filter((s) => s.token !== token));
  };

  const copyShareUrl = async (token: string) => {
    const fullUrl = `${window.location.origin}/api/share/${token}`;
    await navigator.clipboard.writeText(fullUrl);
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(''), 2000);
  };

  const ai = docRecord.aiAnalysis;
  const hasAi = ai && ai.status === 'completed';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/40 flex justify-end">
      <div className="bg-white w-full max-w-2xl h-full border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
              <span>{docRecord.clientName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">FY {docRecord.financialYear}</span>
              <span aria-hidden="true">·</span>
              <span>{docRecord.month}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">v{docRecord.version}</span>
              <span aria-hidden="true">·</span>
              <span className={getStatusTextClass(docRecord.status)}>
                {formatStatusLabel(docRecord.status)}
              </span>
            </div>
            <h2 className="text-base font-semibold text-slate-900 break-all">{docRecord.fileName}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document inspector"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Strip */}
        <div className="px-6 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadStoredFile(docRecord.storagePath, docRecord.fileName)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Download ({formatFileSize(docRecord.fileSize)})
          </button>
          <button
            type="button"
            disabled={analyzing}
            onClick={handleRunOcr}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-teal-700" />
            {analyzing ? 'Running AI OCR...' : hasAi ? 'Re-run AI OCR' : 'Run AI OCR & Audit'}
          </button>
          <button
            type="button"
            onClick={() => onOpenVersionUpload(docRecord)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload v{docRecord.version + 1}
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* AI Document Intelligence Section */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-900">AI Document Intelligence & OCR</h3>
              {hasAi && (
                <span className="font-mono tabular-nums text-xs text-slate-600">
                  Completeness: <strong className="text-slate-900">{ai.completenessScore}%</strong> · Clarity:{' '}
                  <strong className="text-slate-900">{ai.clarityScore}%</strong>
                </span>
              )}
            </div>

            {aiError && (
              <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 mb-3">
                {aiError}
              </div>
            )}

            {!hasAi ? (
              <div className="p-4 border border-dashed border-slate-300 rounded-md text-xs text-slate-600">
                No AI OCR report yet. Click <strong>Run AI OCR & Audit</strong> to automatically identify the document type, extract PAN/GSTIN/invoice details, verify client match, and check for blur or missing pages.
              </div>
            ) : (
              <div className="space-y-4">
                {/* Risk & Quality Flags */}
                {(ai.mismatchDetected || ai.isDuplicate || ai.isBlurred || ai.isIncomplete || ai.missingPagesSuspected) && (
                  <div className="p-3.5 rounded-md bg-amber-50 border border-amber-200 space-y-1.5 text-xs text-amber-950">
                    <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                      <AlertTriangle className="w-4 h-4 text-amber-700" />
                      Audit & Verification Flags Detected
                    </div>
                    {ai.mismatchDetected && (
                      <p>• <strong>Client Mismatch:</strong> {ai.mismatchDetails}</p>
                    )}
                    {ai.isDuplicate && (
                      <p>• <strong>Duplicate Upload:</strong> Matches an existing document uploaded for this client.</p>
                    )}
                    {ai.isBlurred && (
                      <p>• <strong>Low Clarity / Blurred Scan:</strong> Clarity score {ai.clarityScore}/100 — request a sharper copy.</p>
                    )}
                    {ai.isIncomplete && (
                      <p>• <strong>Incomplete Document:</strong> Required totals, fields, or signatures appear cut off.</p>
                    )}
                    {ai.missingPagesSuspected && (
                      <p>• <strong>Missing Pages Suspected:</strong> {ai.missingPagesNote || 'Page sequence appears incomplete.'}</p>
                    )}
                  </div>
                )}

                <div className="text-sm text-slate-700 leading-relaxed bg-slate-50 border border-slate-200 rounded-md p-3.5">
                  <p className="text-xs font-semibold text-slate-500 mb-1">AI Summary</p>
                  <p>{ai.summary}</p>
                </div>

                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs border-t border-slate-100 pt-3">
                  <div>
                    <dt className="text-slate-500">Detected Type</dt>
                    <dd className="font-medium text-slate-900 mt-0.5">{ai.detectedType || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Extracted PAN</dt>
                    <dd className="font-mono font-medium text-slate-900 mt-0.5">{ai.extractedPan || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Extracted GSTIN</dt>
                    <dd className="font-mono font-medium text-slate-900 mt-0.5">{ai.extractedGstin || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Invoice / Ref No.</dt>
                    <dd className="font-mono font-medium text-slate-900 mt-0.5">{ai.extractedInvoiceNumber || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Document Date</dt>
                    <dd className="font-mono text-slate-900 mt-0.5">{ai.extractedDate || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Extracted Amount</dt>
                    <dd className="font-mono font-medium text-slate-900 mt-0.5">{ai.extractedAmount || '—'}</dd>
                  </div>
                </dl>
              </div>
            )}
          </section>

          {/* CA Review & Approval Workflow */}
          {isFirmStaff && (
            <section className="pt-5 border-t border-slate-200 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">CA Review & Sign-Off</h3>
              <textarea
                rows={2}
                maxLength={1000}
                value={reviewerNote}
                onChange={(e) => setReviewerNote(e.target.value)}
                placeholder="Add approval remarks or rejection reason visible to client..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={submittingReview}
                  onClick={() => handleDecision('approved')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Approve Document
                </button>
                <button
                  type="button"
                  disabled={submittingReview}
                  onClick={() => handleDecision('rejected')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-red-700 rounded-md hover:bg-red-800 disabled:opacity-50 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Reject & Re-request
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdditionalForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  Request Additional Document
                </button>
              </div>

              {showAdditionalForm && (
                <form onSubmit={handleAdditionalSubmit} className="pt-2 flex items-center gap-2">
                  <input
                    type="text"
                    required
                    value={additionalDocTitle}
                    onChange={(e) => setAdditionalDocTitle(e.target.value)}
                    placeholder="e.g. Supporting E-Way Bill or Signed Credit Note"
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                  />
                  <button
                    type="submit"
                    disabled={submittingReview}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Send Request
                  </button>
                </form>
              )}
            </section>
          )}

          {/* Version History */}
          <section className="pt-5 border-t border-slate-200">
            <div className="flex items-center gap-2 mb-3">
              <History className="w-4 h-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900">
                Version History ({docRecord.versionHistory?.length || 1})
              </h3>
            </div>
            <div className="divide-y divide-slate-100">
              {[...(docRecord.versionHistory || [])]
                .sort((a, b) => b.version - a.version)
                .map((ver) => (
                  <div key={ver.version} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 truncate">
                        <span className="font-mono text-teal-800 mr-1.5">v{ver.version}</span>
                        {ver.fileName}
                      </p>
                      <p className="text-slate-500 mt-0.5">
                        {ver.uploadedByName} · {formatDateTimeShort(ver.uploadedAt)} · {formatFileSize(ver.fileSize)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadStoredFile(ver.storagePath, ver.fileName)}
                      className="text-teal-700 hover:underline font-medium shrink-0 cursor-pointer"
                    >
                      Download
                    </button>
                  </div>
                ))}
            </div>
          </section>

          {/* Secure Expiring Share Links */}
          <section className="pt-5 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Share2 className="w-4 h-4 text-slate-500" />
                <h3 className="text-sm font-semibold text-slate-900">Secure Document Sharing</h3>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={shareHours}
                  onChange={(e) => setShareHours(Number(e.target.value))}
                  className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value={24}>Expires in 24h</option>
                  <option value={72}>Expires in 3 days</option>
                  <option value={168}>Expires in 7 days</option>
                  <option value={720}>Expires in 30 days</option>
                </select>
                <button
                  type="button"
                  disabled={creatingShare}
                  onClick={handleCreateShare}
                  className="px-3 py-1 text-xs font-medium text-white bg-slate-900 rounded hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {creatingShare ? 'Creating...' : 'Create Link'}
                </button>
              </div>
            </div>

            {shareLinks.length === 0 ? (
              <p className="text-xs text-slate-500">
                No active share links. Generate a time-limited token link to share securely with auditors, banks, or directors.
              </p>
            ) : (
              <div className="space-y-2">
                {shareLinks.map((s) => (
                  <div
                    key={s.token}
                    className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-md text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-slate-700 truncate">
                        {`${window.location.origin}/api/share/${s.token}`}
                      </p>
                      <p className="text-slate-500 mt-0.5">
                        Expires {formatDateTimeShort(s.expiresAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyShareUrl(s.token)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs bg-white border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                      >
                        {copiedToken === s.token ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
                        {copiedToken === s.token ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRevokeShare(s.token)}
                        title="Revoke share link"
                        className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
