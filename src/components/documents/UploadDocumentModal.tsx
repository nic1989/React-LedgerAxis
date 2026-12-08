import React, { useState } from 'react';
import { X, Upload, FileText, Sparkles, AlertTriangle } from 'lucide-react';
import { uploadFileToServer, analyzeDocumentWithAi } from '../../lib/api';
import {
  EMPTY_AI_ANALYSIS,
  FINANCIAL_YEARS,
  MONTHS,
  type AiDocumentAnalysis,
  type Client,
  type ClientDocument,
  type DocumentDirection,
  type DocumentRequest,
} from '../../types';
import { formatFileSize } from '../../lib/formatters';

interface UploadDocumentModalProps {
  clients: Client[];
  requests: DocumentRequest[];
  existingDocuments: ClientDocument[];
  lockedClient?: Client | null;
  preselectedRequest?: DocumentRequest | null;
  preselectedItemId?: string;
  replaceVersionDoc?: ClientDocument | null;
  actorRole: 'ca' | 'client';
  onClose: () => void;
  onComplete: (params: {
    client: Client;
    request?: DocumentRequest;
    requestItemId?: string;
    replaceDoc?: ClientDocument | null;
    direction: DocumentDirection;
    category: string;
    documentType: string;
    financialYear: string;
    month: string;
    uploadedFiles: Array<{
      storagePath: string;
      originalName: string;
      fileName: string;
      mimeType: string;
      fileSize: number;
      sha256: string;
      aiAnalysis: AiDocumentAnalysis;
    }>;
  }) => Promise<void>;
}

const DOC_CATEGORIES = ['GST', 'ITR', 'TDS', 'Audit', 'ROC', 'KYC', 'Bank', 'Report', 'Other'];

export function UploadDocumentModal({
  clients,
  requests,
  existingDocuments,
  lockedClient,
  preselectedRequest,
  preselectedItemId,
  replaceVersionDoc,
  actorRole,
  onClose,
  onComplete,
}: UploadDocumentModalProps) {
  const [clientId, setClientId] = useState(
    lockedClient?.id || replaceVersionDoc?.clientId || preselectedRequest?.clientId || clients[0]?.id || ''
  );
  const [requestId, setRequestId] = useState(preselectedRequest?.id || replaceVersionDoc?.requestId || '');
  const [requestItemId, setRequestItemId] = useState(
    preselectedItemId || replaceVersionDoc?.requestItemId || ''
  );
  const [direction, setDirection] = useState<DocumentDirection>(
    actorRole === 'client' ? 'client_upload' : replaceVersionDoc?.direction || 'client_upload'
  );
  const [category, setCategory] = useState(
    replaceVersionDoc?.category || preselectedRequest?.category || 'GST'
  );
  const [documentType, setDocumentType] = useState(
    replaceVersionDoc?.documentType || 'Tax Invoice'
  );
  const [financialYear, setFinancialYear] = useState<string>(
    replaceVersionDoc?.financialYear || preselectedRequest?.financialYear || '2026-27'
  );
  const [month, setMonth] = useState<string>(
    replaceVersionDoc?.month || preselectedRequest?.month || 'November'
  );
  const [runAiOcr, setRunAiOcr] = useState(true);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [progressNote, setProgressNote] = useState('');
  const [error, setError] = useState('');
  const [duplicateWarning, setDuplicateWarning] = useState('');

  const activeClient = lockedClient || clients.find((c) => c.id === clientId);
  const clientRequests = requests.filter((r) => r.clientId === clientId);
  const activeRequest = clientRequests.find((r) => r.id === requestId);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (replaceVersionDoc && files.length > 1) {
      setSelectedFiles([files[0]]);
    } else {
      setSelectedFiles(files);
    }
    setDuplicateWarning('');
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient) {
      setError('Please select a client.');
      return;
    }
    if (selectedFiles.length === 0) {
      setError('Select at least one PDF, image, Excel, or Word file.');
      return;
    }

    setUploading(true);
    setError('');
    setDuplicateWarning('');

    try {
      const clientExistingDocs = existingDocuments.filter((d) => d.clientId === activeClient.id);
      const uploadedBatch: Array<{
        storagePath: string;
        originalName: string;
        fileName: string;
        mimeType: string;
        fileSize: number;
        sha256: string;
        aiAnalysis: AiDocumentAnalysis;
      }> = [];

      for (let i = 0; i < selectedFiles.length; i++) {
        const file = selectedFiles[i];
        setProgressNote(`Uploading ${file.name} (${i + 1}/${selectedFiles.length})...`);
        const uploaded = await uploadFileToServer(file, activeClient.id);

        // Exact SHA-256 duplicate upload detection
        const exactDup = clientExistingDocs.find(
          (d) => d.sha256 === uploaded.sha256 && d.id !== replaceVersionDoc?.id
        );

        let aiAnalysis: AiDocumentAnalysis = {
          ...EMPTY_AI_ANALYSIS,
          isDuplicate: Boolean(exactDup),
          duplicateOfDocId: exactDup?.id || '',
        };

        if (exactDup) {
          setDuplicateWarning(`Exact duplicate content detected matching "${exactDup.fileName}".`);
        }

        if (runAiOcr) {
          setProgressNote(`Running AI OCR & verification on ${file.name}...`);
          try {
            const ocr = await analyzeDocumentWithAi({
              storagePath: uploaded.storagePath,
              mimeType: uploaded.mimeType,
              fileName: uploaded.originalName,
              expectedClient: {
                name: activeClient.name,
                pan: activeClient.pan,
                gstins: activeClient.gstRegistrations.map((g) => g.gstin),
              },
              existingInvoices: clientExistingDocs
                .filter((d) => d.id !== replaceVersionDoc?.id && d.aiAnalysis?.extractedInvoiceNumber)
                .map((d) => ({
                  docId: d.id,
                  fileName: d.fileName,
                  invoiceNumber: d.aiAnalysis.extractedInvoiceNumber,
                })),
            });
            aiAnalysis = {
              ...ocr,
              isDuplicate: ocr.isDuplicate || Boolean(exactDup),
              duplicateOfDocId: ocr.duplicateOfDocId || exactDup?.id || '',
            };
          } catch (ocrErr) {
            console.warn('AI OCR warning:', ocrErr);
            aiAnalysis = {
              ...aiAnalysis,
              status: 'error',
              summary: ocrErr instanceof Error ? ocrErr.message : 'AI OCR unavailable during upload.',
            };
          }
        }

        uploadedBatch.push({
          ...uploaded,
          aiAnalysis,
        });
      }

      setProgressNote('Saving document metadata...');
      await onComplete({
        client: activeClient,
        request: activeRequest,
        requestItemId,
        replaceDoc: replaceVersionDoc,
        direction,
        category,
        documentType,
        financialYear,
        month,
        uploadedFiles: uploadedBatch,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      setProgressNote('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {replaceVersionDoc
                ? `Upload Revised Version (v${replaceVersionDoc.version + 1})`
                : 'Upload Documents'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Supports PDF, JPG/PNG/WebP images, Excel (.xlsx/.csv), and Word (.docx) up to 25 MB each.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upload modal"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">
              {error}
            </div>
          )}

          {duplicateWarning && (
            <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{duplicateWarning}</span>
            </div>
          )}

          {!lockedClient && !replaceVersionDoc && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Client *</label>
              <select
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value);
                  setRequestId('');
                  setRequestItemId('');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.clientCode})
                  </option>
                ))}
              </select>
            </div>
          )}

          {actorRole === 'ca' && !replaceVersionDoc && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Document Purpose</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDirection('client_upload')}
                  className={`px-3 py-2 text-xs font-medium border rounded-md transition-colors cursor-pointer ${
                    direction === 'client_upload'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Client Source Document
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDirection('firm_report');
                    setCategory('Report');
                  }}
                  className={`px-3 py-2 text-xs font-medium border rounded-md transition-colors cursor-pointer ${
                    direction === 'firm_report'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  CA Report / Deliverable
                </button>
              </div>
            </div>
          )}

          {!replaceVersionDoc && direction === 'client_upload' && clientRequests.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Link to Request (Optional)</label>
                <select
                  value={requestId}
                  onChange={(e) => {
                    setRequestId(e.target.value);
                    setRequestItemId('');
                    const req = clientRequests.find((r) => r.id === e.target.value);
                    if (req) {
                      setCategory(req.category);
                      setFinancialYear(req.financialYear);
                      setMonth(req.month);
                    }
                  }}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="">Standalone Upload</option>
                  {clientRequests.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title} ({r.financialYear})
                    </option>
                  ))}
                </select>
              </div>

              {activeRequest && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Checklist Item</label>
                  <select
                    value={requestItemId}
                    onChange={(e) => {
                      setRequestItemId(e.target.value);
                      const it = activeRequest.requiredItems.find((x) => x.id === e.target.value);
                      if (it) setDocumentType(it.docType);
                    }}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">General for this request</option>
                    {activeRequest.requiredItems.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.title} ({it.status})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {!replaceVersionDoc && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  {DOC_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Financial Year</label>
                <select
                  value={financialYear}
                  onChange={(e) => setFinancialYear(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white"
                >
                  {FINANCIAL_YEARS.map((fy) => (
                    <option key={fy} value={fy}>{fy}</option>
                  ))}
                </select>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs font-medium text-slate-700 mb-1">Month / Period</label>
                <select
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  {MONTHS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div>
            <label className="block border border-dashed border-slate-300 rounded-md p-6 text-center hover:border-teal-600 transition-colors cursor-pointer bg-slate-50/40">
              <Upload className="w-6 h-6 text-slate-400 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-800">
                {selectedFiles.length > 0
                  ? `${selectedFiles.length} file${selectedFiles.length === 1 ? '' : 's'} ready`
                  : 'Tap or click to choose files'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                PDF, PNG/JPEG/WebP, Excel (.xlsx/.xls/.csv), Word (.docx/.doc), TXT
              </p>
              <input
                type="file"
                multiple={!replaceVersionDoc}
                accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.docx,.doc,.txt"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            {selectedFiles.length > 0 && (
              <div className="mt-3 divide-y divide-slate-100 border border-slate-200 rounded-md">
                {selectedFiles.map((f, idx) => (
                  <div key={idx} className="px-3 py-2 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate text-slate-800 font-medium">{f.name}</span>
                    </div>
                    <span className="font-mono text-slate-500 shrink-0 ml-2">{formatFileSize(f.size)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-md bg-teal-50/60 border border-teal-200 cursor-pointer">
            <input
              type="checkbox"
              checked={runAiOcr}
              onChange={(e) => setRunAiOcr(e.target.checked)}
              className="mt-0.5 rounded border-teal-400 text-teal-700"
            />
            <div className="text-xs">
              <div className="flex items-center gap-1.5 font-medium text-teal-950">
                <Sparkles className="w-3.5 h-3.5 text-teal-700" />
                Run automatic AI OCR & verification on upload
              </div>
              <p className="text-teal-800/80 mt-0.5">
                Auto-classifies document type, extracts PAN/GSTIN/invoice details, flags blur or missing pages, and checks for client mismatches.
              </p>
            </div>
          </label>

          {progressNote && (
            <p className="text-xs font-medium text-teal-800 animate-pulse">{progressNote}</p>
          )}
        </form>

        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-200 bg-slate-50/70">
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={uploading || selectedFiles.length === 0}
            onClick={handleSubmit}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            {uploading ? 'Processing...' : replaceVersionDoc ? 'Upload New Version' : 'Upload & Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
