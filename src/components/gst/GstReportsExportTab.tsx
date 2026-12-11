import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  PenTool,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  GST_REPORT_CATALOG,
  type Client,
  type FirmSettings,
  type GstImportBatch,
  type GstItcAdjustment,
  type GstItcClarification,
  type GstItcReviewRecord,
  type Gstr1ReconciliationResult,
  type Gstr3bSnapshotRecord,
  type GstReconciliationResult,
  type GstReportBrandingProfile,
  type GstReportKind,
  type GstSupplierFollowUpCase,
} from '../../types';
import {
  exportBrandedGstReportExcel,
  exportBrandedGstReportPdf,
  fetchStoredFileBlobUrl,
  uploadFileToServer,
} from '../../lib/api';
import {
  buildDefaultBrandingState,
  buildGstReportPayload,
  fmtInr,
} from '../../lib/gstReportBuilder';

interface GstReportsExportTabProps {
  clients: Client[];
  firmSettings: FirmSettings | null;
  reportProfile: GstReportBrandingProfile | null;
  selectedClientId: string;
  onSelectClientId: (clientId: string) => void;
  selectedFy: string;
  onSelectFy: (fy: string) => void;
  recon2b: GstReconciliationResult | null;
  reconGstr1: Gstr1ReconciliationResult | null;
  gstBatches: GstImportBatch[];
  gst3bSnapshots: Gstr3bSnapshotRecord[];
  itcAdjustments: GstItcAdjustment[];
  itcReviews: GstItcReviewRecord[];
  itcClarifications: GstItcClarification[];
  supplierCases: GstSupplierFollowUpCase[];
  runningQuickRecon: boolean;
  onRunQuickReconciliation: (forceSample: boolean) => Promise<void>;
  onRunQuickGstr1Reconciliation: (forceSample: boolean) => Promise<void>;
  runningQuickGstr1: boolean;
  onSaveReportProfile: (
    input: Omit<
      GstReportBrandingProfile,
      'id' | 'firmId' | 'updatedBy' | 'updatedByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
}

const FINANCIAL_YEARS = ['2026-27', '2025-26', '2024-25', '2023-24'];

const RETURN_PERIODS = [
  '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09',
  '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03',
];

const ACCENT_SWATCHES = [
  { hex: '#0F766E', label: 'Deep Teal' },
  { hex: '#1E3A5F', label: 'Executive Navy' },
  { hex: '#1E293B', label: 'Slate Charcoal' },
  { hex: '#166534', label: 'Audit Forest' },
  { hex: '#881337', label: 'Advisory Burgundy' },
];

export const GstReportsExportTab: React.FC<GstReportsExportTabProps> = ({
  clients,
  firmSettings,
  reportProfile,
  selectedClientId,
  onSelectClientId,
  selectedFy,
  onSelectFy,
  recon2b,
  reconGstr1,
  gstBatches,
  gst3bSnapshots,
  itcAdjustments,
  itcReviews,
  itcClarifications,
  supplierCases,
  runningQuickRecon,
  onRunQuickReconciliation,
  onRunQuickGstr1Reconciliation,
  runningQuickGstr1,
  onSaveReportProfile,
}) => {
  const [selectedKind, setSelectedKind] = useState<GstReportKind>('complete_reconciliation');
  const [returnPeriod, setReturnPeriod] = useState<string>('2026-04');
  const [selectedGstin, setSelectedGstin] = useState<string>('');
  const [showBrandingConfig, setShowBrandingConfig] = useState<boolean>(false);

  const activeClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || clients[0] || null,
    [clients, selectedClientId]
  );

  useEffect(() => {
    const primary = activeClient?.gstRegistrations?.[0]?.gstin || '';
    setSelectedGstin(primary);
  }, [activeClient?.id]);

  // Branding & CA Signature form state
  const [branding, setBranding] = useState(() =>
    buildDefaultBrandingState(reportProfile, firmSettings)
  );
  const [logoFileName, setLogoFileName] = useState<string>(reportProfile?.logoFileName || '');
  const [signatureFileName, setSignatureFileName] = useState<string>(
    reportProfile?.signatureFileName || ''
  );

  useEffect(() => {
    setBranding(buildDefaultBrandingState(reportProfile, firmSettings));
    setLogoFileName(reportProfile?.logoFileName || '');
    setSignatureFileName(reportProfile?.signatureFileName || '');
  }, [reportProfile, firmSettings]);

  // Image Blob URL previews for uploaded CA logo & signature
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string>('');
  const [signaturePreviewUrl, setSignaturePreviewUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    if (!branding.logoStoragePath) {
      setLogoPreviewUrl('');
      return;
    }
    fetchStoredFileBlobUrl(branding.logoStoragePath, logoFileName || 'firm-logo.png')
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setLogoPreviewUrl(url);
      })
      .catch(() => {
        if (active) setLogoPreviewUrl('');
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [branding.logoStoragePath, logoFileName]);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    if (!branding.signatureStoragePath) {
      setSignaturePreviewUrl('');
      return;
    }
    fetchStoredFileBlobUrl(branding.signatureStoragePath, signatureFileName || 'ca-signature.png')
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setSignaturePreviewUrl(url);
      })
      .catch(() => {
        if (active) setSignaturePreviewUrl('');
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [branding.signatureStoragePath, signatureFileName]);

  const logoInputRef = useRef<HTMLInputElement>(null);
  const sigInputRef = useRef<HTMLInputElement>(null);

  const [uploadingAsset, setUploadingAsset] = useState<'logo' | 'signature' | null>(null);
  const [savingBranding, setSavingBranding] = useState<boolean>(false);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'excel' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const reportPayload = useMemo(
    () =>
      buildGstReportPayload({
        reportKind: selectedKind,
        client: activeClient,
        selectedGstin,
        financialYear: selectedFy,
        returnPeriod,
        branding,
        recon2b,
        reconGstr1,
        gstBatches,
        gst3bSnapshots,
        itcAdjustments,
        itcReviews,
        itcClarifications,
        supplierCases,
      }),
    [
      selectedKind,
      activeClient,
      selectedGstin,
      selectedFy,
      returnPeriod,
      branding,
      recon2b,
      reconGstr1,
      gstBatches,
      gst3bSnapshots,
      itcAdjustments,
      itcReviews,
      itcClarifications,
      supplierCases,
    ]
  );

  const handleAssetUpload = async (kind: 'logo' | 'signature', file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(file.type)) {
      setFeedback({ type: 'error', text: 'Please upload a PNG or JPEG image (max 2 MB).' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setFeedback({ type: 'error', text: 'Image must be 2 MB or smaller for report embedding.' });
      return;
    }
    setUploadingAsset(kind);
    setFeedback(null);
    try {
      const uploaded = await uploadFileToServer(file, 'firm_branding');
      if (kind === 'logo') {
        setBranding((prev) => ({ ...prev, logoStoragePath: uploaded.storagePath }));
        setLogoFileName(uploaded.originalName);
      } else {
        setBranding((prev) => ({ ...prev, signatureStoragePath: uploaded.storagePath }));
        setSignatureFileName(uploaded.originalName);
      }
      setFeedback({
        type: 'success',
        text: `${kind === 'logo' ? 'CA Firm Logo' : 'CA Partner Signature'} uploaded. Click "Save Branding Profile" to persist across reports.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to upload branding image.',
      });
    } finally {
      setUploadingAsset(null);
    }
  };

  const handleSaveBranding = async () => {
    if (!branding.firmName.trim()) {
      setFeedback({ type: 'error', text: 'CA Firm Name is required.' });
      return;
    }
    setSavingBranding(true);
    setFeedback(null);
    try {
      await onSaveReportProfile({
        firmName: branding.firmName,
        firmTagline: branding.firmTagline,
        firmFrn: branding.firmFrn,
        firmAddress: branding.firmAddress,
        firmEmail: branding.firmEmail,
        firmPhone: branding.firmPhone,
        logoStoragePath: branding.logoStoragePath,
        logoFileName,
        signatureStoragePath: branding.signatureStoragePath,
        signatureFileName,
        signatoryName: branding.signatoryName,
        signatoryDesignation: branding.signatoryDesignation,
        membershipNumber: branding.membershipNumber,
        udin: branding.udin,
        signingPlace: branding.signingPlace,
        accentColor: branding.accentColor,
        showClientBrandHeader: branding.showClientBrandHeader,
        clientBannerNote: branding.clientBannerNote,
        footerDisclaimer: branding.footerDisclaimer,
      });
      setFeedback({ type: 'success', text: 'CA Firm branding, logo, and signatory profile saved.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save branding profile.',
      });
    } finally {
      setSavingBranding(false);
    }
  };

  const handleExport = async (format: 'pdf' | 'excel') => {
    setExportingFormat(format);
    setFeedback(null);
    try {
      if (format === 'pdf') {
        await exportBrandedGstReportPdf(reportPayload);
      } else {
        await exportBrandedGstReportExcel(reportPayload);
      }
      setFeedback({
        type: 'success',
        text: `${reportPayload.reportTitle} exported as ${format.toUpperCase()}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : `Failed to export ${format.toUpperCase()} report.`,
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const groupedCatalog = useMemo(() => {
    const categories: Array<'Reconciliation' | 'ITC & Returns' | 'Working Papers'> = [
      'Reconciliation',
      'ITC & Returns',
      'Working Papers',
    ];
    return categories.map((cat) => ({
      category: cat,
      items: GST_REPORT_CATALOG.filter((item) => item.category === cat),
    }));
  }, []);

  const needs2bData =
    !recon2b &&
    [
      'complete_reconciliation',
      'matched_invoices',
      'unmatched_invoices',
      'partial_matches',
      'supplier_mismatch',
      'itc_difference',
      'credit_note_report',
      'monthly_working_paper',
      'management_summary',
    ].includes(selectedKind);

  const needsGstr1Data =
    !reconGstr1 &&
    ['gstr1_comparison', 'credit_note_report', 'monthly_working_paper'].includes(selectedKind);

  return (
    <div className="space-y-5">
      {/* Scope & Data Readiness Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              GST Report Center &amp; Client-Branded Exports
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              12 audit-ready GST schedules with client branding, CA firm letterhead, logo, and partner signature block in PDF &amp; Excel.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowBrandingConfig((prev) => !prev)}
              className={`px-3 py-2 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                showBrandingConfig
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {showBrandingConfig ? 'Hide Firm Branding' : 'Branding, Logo & Signature'}
            </button>
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => handleExport('excel')}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
              {exportingFormat === 'excel' ? 'Generating Excel...' : 'Export Excel'}
            </button>
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => handleExport('pdf')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingFormat === 'pdf' ? 'Generating PDF...' : 'Export Branded PDF'}
            </button>
          </div>
        </div>

        {/* Selectors Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Client</label>
            <select
              value={activeClient?.id || ''}
              onChange={(e) => onSelectClientId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {clients.length === 0 ? (
                <option value="">Sample GST Client</option>
              ) : (
                clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Client GSTIN</label>
            <select
              value={selectedGstin}
              onChange={(e) => setSelectedGstin(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {(activeClient?.gstRegistrations || []).length === 0 ? (
                <option value="">Primary GSTIN</option>
              ) : (
                (activeClient?.gstRegistrations || []).map((g) => (
                  <option key={g.gstin} value={g.gstin}>
                    {g.gstin} ({g.state})
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Financial Year</label>
            <select
              value={selectedFy}
              onChange={(e) => onSelectFy(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {FINANCIAL_YEARS.map((fy) => (
                <option key={fy} value={fy}>
                  FY {fy}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Return Period</label>
            <select
              value={returnPeriod}
              onChange={(e) => setReturnPeriod(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {RETURN_PERIODS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Live Data Sync Helper Strip */}
        {(needs2bData || needsGstr1Data) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
            <span>
              Load live or sample reconciliation results so invoice-level rows populate automatically in this report.
            </span>
            <div className="flex items-center gap-2">
              {needs2bData && (
                <button
                  type="button"
                  disabled={runningQuickRecon}
                  onClick={() => onRunQuickReconciliation(false)}
                  className="px-3 py-1.5 rounded-md bg-amber-800 text-white font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed hover:bg-amber-900"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${runningQuickRecon ? 'animate-spin' : ''}`} />
                  {runningQuickRecon ? 'Running GSTR-2B...' : 'Load GSTR-2B Data'}
                </button>
              )}
              {needsGstr1Data && (
                <button
                  type="button"
                  disabled={runningQuickGstr1}
                  onClick={() => onRunQuickGstr1Reconciliation(false)}
                  className="px-3 py-1.5 rounded-md border border-amber-700 bg-white text-amber-900 font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed hover:bg-amber-100"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${runningQuickGstr1 ? 'animate-spin' : ''}`} />
                  {runningQuickGstr1 ? 'Running GSTR-1...' : 'Load GSTR-1 Data'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {feedback.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />}
            {feedback.text}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="font-medium underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Collapsible Firm Branding, Logo, Client Styling & CA Signature Configuration */}
      {showBrandingConfig && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Client Branding, CA Firm Logo &amp; Partner Signature Configuration
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Embedded directly into every exported PDF and Excel report across your CA practice.
              </p>
            </div>
            <button
              type="button"
              disabled={savingBranding}
              onClick={handleSaveBranding}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Save className="w-3.5 h-3.5" />
              {savingBranding ? 'Saving...' : 'Save Branding Profile'}
            </button>
          </div>

          {/* Image Uploaders: Firm Logo & CA Signature */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-lg border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <ImageIcon className="w-4 h-4 text-teal-700" />
                  CA Firm Logo (PNG / JPEG)
                </div>
                {branding.logoStoragePath && (
                  <button
                    type="button"
                    onClick={() => {
                      setBranding((p) => ({ ...p, logoStoragePath: '' }));
                      setLogoFileName('');
                    }}
                    className="text-xs text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                )}
              </div>
              <div className="flex items-center gap-4">
                <div className="w-24 h-14 rounded-lg border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                  {logoPreviewUrl ? (
                    <img
                      src={logoPreviewUrl}
                      alt="CA Firm Logo preview"
                      referrerPolicy="no-referrer"
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400">No Logo</span>
                  )}
                </div>
                <div className="space-y-1.5 min-w-0">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg"
                    className="hidden"
                    onChange={(e) => {
                      handleAssetUpload('logo', e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingAsset !== null}
                    onClick={() => logoInputRef.current?.click()}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingAsset === 'logo' ? 'Uploading...' : 'Upload Firm Logo'}
                  </button>
                  <p className="text-[11px] text-slate-500 truncate">
                    {logoFileName || 'Recommended: horizontal transparent PNG, max 2 MB'}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <PenTool className="w-4 h-4 text-teal-700" />
                  CA Partner Signature / Stamp (PNG / JPEG)
                </div>
                {branding.signatureStoragePath && (
                  <button
                    type="button"
                    onClick={() => {
                      setBranding((p) => ({ ...p, signatureStoragePath: '' }));
                      setSignatureFileName('');
                    }}
                    className="text-xs text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                )}
              </div>
              <div className="flex items-center gap-4">
                <div className="w-28 h-14 rounded-lg border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                  {signaturePreviewUrl ? (
                    <img
                      src={signaturePreviewUrl}
                      alt="CA Signature preview"
                      referrerPolicy="no-referrer"
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400">No Signature</span>
                  )}
                </div>
                <div className="space-y-1.5 min-w-0">
                  <input
                    ref={sigInputRef}
                    type="file"
                    accept="image/png,image/jpeg"
                    className="hidden"
                    onChange={(e) => {
                      handleAssetUpload('signature', e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingAsset !== null}
                    onClick={() => sigInputRef.current?.click()}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingAsset === 'signature' ? 'Uploading...' : 'Upload Signature'}
                  </button>
                  <p className="text-[11px] text-slate-500 truncate">
                    {signatureFileName || 'Rendered cleanly in PDF & Excel certification blocks'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Firm Letterhead & CA Signatory Form Fields */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">CA Firm Name</label>
              <input
                type="text"
                value={branding.firmName}
                onChange={(e) => setBranding((p) => ({ ...p, firmName: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Firm Tagline</label>
              <input
                type="text"
                value={branding.firmTagline}
                onChange={(e) => setBranding((p) => ({ ...p, firmTagline: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">ICAI FRN</label>
              <input
                type="text"
                value={branding.firmFrn}
                onChange={(e) => setBranding((p) => ({ ...p, firmFrn: e.target.value }))}
                placeholder="e.g. 128490W"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Signatory CA Name</label>
              <input
                type="text"
                value={branding.signatoryName}
                onChange={(e) => setBranding((p) => ({ ...p, signatoryName: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Designation</label>
              <input
                type="text"
                value={branding.signatoryDesignation}
                onChange={(e) => setBranding((p) => ({ ...p, signatoryDesignation: e.target.value }))}
                placeholder="Partner, FCA"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">ICAI Membership No.</label>
              <input
                type="text"
                value={branding.membershipNumber}
                onChange={(e) => setBranding((p) => ({ ...p, membershipNumber: e.target.value }))}
                placeholder="e.g. 142891"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">UDIN (Optional)</label>
              <input
                type="text"
                value={branding.udin}
                onChange={(e) => setBranding((p) => ({ ...p, udin: e.target.value.toUpperCase() }))}
                placeholder="18-character UDIN"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Signing Place</label>
              <input
                type="text"
                value={branding.signingPlace}
                onChange={(e) => setBranding((p) => ({ ...p, signingPlace: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Signing Date</label>
              <input
                type="date"
                value={branding.signingDate}
                onChange={(e) => setBranding((p) => ({ ...p, signingDate: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          {/* Client Brand Styling & Disclaimer */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Client / Report Brand Accent Color
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENT_SWATCHES.map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => setBranding((p) => ({ ...p, accentColor: sw.hex }))}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer ${
                        branding.accentColor.toUpperCase() === sw.hex
                          ? 'border-slate-900 bg-slate-50 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-sm shrink-0"
                        style={{ backgroundColor: sw.hex }}
                      />
                      {sw.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={branding.showClientBrandHeader}
                  onChange={(e) =>
                    setBranding((p) => ({ ...p, showClientBrandHeader: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                Include Client-Branded Identification Strip on Cover &amp; PDF Header
              </label>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Client Banner Subtitle / Engagement Reference
                </label>
                <input
                  type="text"
                  value={branding.clientBannerNote}
                  onChange={(e) => setBranding((p) => ({ ...p, clientBannerNote: e.target.value }))}
                  placeholder="e.g. Monthly GST Retainer · Prepared for Board & Audit Committee Review"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Statutory Verification &amp; Footer Disclaimer
              </label>
              <textarea
                rows={4}
                value={branding.footerDisclaimer}
                onChange={(e) => setBranding((p) => ({ ...p, footerDisclaimer: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>
        </div>
      )}

      {/* Main 2-Zone Split: 12-Report Catalog Rail + Branded Live Preview */}
      <div className="flex flex-col lg:flex-row items-start gap-5">
        {/* Left Catalog Rail */}
        <aside className="w-full lg:w-72 shrink-0 rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
          <div className="px-4 py-3">
            <h3 className="text-xs font-semibold text-slate-900">12 GST Reports</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Select a report to preview &amp; export in PDF or Excel.
            </p>
          </div>
          {groupedCatalog.map((group) => (
            <div key={group.category} className="p-2.5 space-y-1">
              <div className="px-2 py-1 text-[11px] font-semibold text-slate-500">
                {group.category}
              </div>
              {group.items.map((item) => {
                const active = selectedKind === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedKind(item.id)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-50 text-teal-950'
                        : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs ${active ? 'font-semibold' : 'font-medium'} truncate`}>
                        {item.shortTitle}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {item.primarySource}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ))}
        </aside>

        {/* Right Live Branded Document Preview */}
        <div className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-white overflow-hidden">
          {/* Top Branded Accent Bar */}
          <div className="h-2 w-full" style={{ backgroundColor: branding.accentColor }} />

          <div className="p-6 space-y-6">
            {/* CA Firm Letterhead Preview */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
              <div className="flex items-start gap-4">
                {logoPreviewUrl && (
                  <img
                    src={logoPreviewUrl}
                    alt={branding.firmName}
                    referrerPolicy="no-referrer"
                    className="h-12 w-auto max-w-[120px] object-contain shrink-0"
                  />
                )}
                <div>
                  <h3 className="text-base font-bold text-slate-900">{branding.firmName}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {[branding.firmTagline, branding.firmFrn ? `FRN: ${branding.firmFrn}` : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {[branding.firmAddress, branding.firmEmail, branding.firmPhone]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              </div>

              <div className="sm:text-right shrink-0">
                <div
                  className="text-sm font-bold inline-flex items-center gap-1.5"
                  style={{ color: branding.accentColor }}
                >
                  <FileText className="w-4 h-4 shrink-0" />
                  {reportPayload.reportTitle}
                </div>
                <div className="text-xs text-slate-600 font-mono tabular-nums mt-1">
                  FY {reportPayload.financialYear} · Period {reportPayload.returnPeriod}
                </div>
                <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                  Generated {reportPayload.generatedAt}
                </div>
              </div>
            </div>

            {/* Client-Branded Info Strip */}
            {branding.showClientBrandHeader && (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] font-medium text-slate-500">Prepared for Client</div>
                  <div className="text-sm font-semibold text-slate-900">
                    {reportPayload.client.legalName}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {[reportPayload.client.address, reportPayload.client.state, reportPayload.client.email]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  {branding.clientBannerNote && (
                    <div
                      className="text-xs font-medium mt-1"
                      style={{ color: branding.accentColor }}
                    >
                      {branding.clientBannerNote}
                    </div>
                  )}
                </div>
                <div className="sm:text-right font-mono text-xs text-slate-700 space-y-0.5 shrink-0">
                  <div>
                    <span className="text-slate-400">GSTIN: </span>
                    <span className="font-semibold text-slate-900">{reportPayload.client.gstin || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">PAN: </span>
                    <span>{reportPayload.client.pan || 'N/A'}</span>
                  </div>
                </div>
              </div>
            )}

            {/* KPI Summary Row */}
            {reportPayload.kpis.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
                {reportPayload.kpis.map((kpi) => (
                  <div key={kpi.label} className="rounded-lg border border-slate-200 px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500 truncate">{kpi.label}</div>
                    <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-1 truncate">
                      {kpi.value}
                    </div>
                    {kpi.hint && (
                      <div className="text-[11px] text-slate-400 mt-0.5 truncate">{kpi.hint}</div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Executive Notes */}
            {reportPayload.executiveNotes.length > 0 && (
              <div className="space-y-1.5">
                <h4
                  className="text-xs font-semibold"
                  style={{ color: branding.accentColor }}
                >
                  Key Observations &amp; Audit Notes
                </h4>
                <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                  {reportPayload.executiveNotes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Schedule Tables */}
            <div className="space-y-5">
              {reportPayload.sections.map((section, sIdx) => (
                <div key={sIdx} className="space-y-2">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">{section.title}</h4>
                    {section.subtitle && (
                      <p className="text-xs text-slate-500 mt-0.5">{section.subtitle}</p>
                    )}
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-xs">
                      <thead>
                        <tr style={{ backgroundColor: branding.accentColor }} className="text-white">
                          {section.columns.map((col) => (
                            <th
                              key={col.key}
                              className={`px-3 py-2 font-medium whitespace-nowrap ${
                                col.align === 'right' || col.isCurrency ? 'text-right' : 'text-left'
                              }`}
                            >
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {section.rows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={section.columns.length}
                              className="px-4 py-8 text-center text-slate-500"
                            >
                              No records available in this schedule for the selected client and period.
                            </td>
                          </tr>
                        ) : (
                          section.rows.slice(0, 50).map((row, rIdx) => {
                            const isTotal = String(row[section.columns[0]?.key] || '')
                              .toLowerCase()
                              .startsWith('total');
                            return (
                              <tr
                                key={rIdx}
                                className={isTotal ? 'bg-slate-50 font-semibold' : 'hover:bg-slate-50/70'}
                              >
                                {section.columns.map((col) => {
                                  const raw = row[col.key];
                                  const display =
                                    col.isCurrency && typeof raw === 'number'
                                      ? fmtInr(raw)
                                      : raw === undefined || raw === null
                                      ? '-'
                                      : String(raw);
                                  return (
                                    <td
                                      key={col.key}
                                      className={`px-3 py-2 text-slate-700 ${
                                        col.align === 'right' || col.isCurrency
                                          ? 'text-right font-mono tabular-nums whitespace-nowrap'
                                          : 'text-left'
                                      }`}
                                    >
                                      {display}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                    {section.rows.length > 50 && (
                      <div className="px-3 py-2 text-[11px] text-slate-500 bg-slate-50 border-t border-slate-200">
                        Showing first 50 of {section.rows.length} rows in preview — all rows are included in the PDF and Excel exports.
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* CA Signatory & Certification Footer Preview */}
            <div className="pt-5 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-6 items-end">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-800">Verification &amp; Scope Note</div>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  {branding.footerDisclaimer}
                </p>
                <div className="text-xs text-slate-600 font-mono tabular-nums pt-1">
                  Place: {branding.signingPlace || 'Mumbai'} · Date: {branding.signingDate}
                  {branding.udin ? ` · UDIN: ${branding.udin}` : ''}
                </div>
              </div>

              <div className="md:text-right space-y-1.5">
                <div className="text-xs font-semibold text-slate-900">For {branding.firmName}</div>
                {branding.firmFrn && (
                  <div className="text-[11px] text-slate-500 font-mono">
                    Chartered Accountants · FRN: {branding.firmFrn}
                  </div>
                )}
                <div className="py-2 flex md:justify-end">
                  {signaturePreviewUrl ? (
                    <img
                      src={signaturePreviewUrl}
                      alt="CA Partner Signature"
                      referrerPolicy="no-referrer"
                      className="h-11 w-auto max-w-[160px] object-contain"
                    />
                  ) : (
                    <div className="w-40 border-b border-slate-400 h-8" />
                  )}
                </div>
                <div className="text-xs font-semibold text-slate-900">
                  {branding.signatoryName || 'Authorized Signatory'}
                </div>
                <div className="text-[11px] text-slate-500">
                  {[
                    branding.signatoryDesignation,
                    branding.membershipNumber ? `M. No. ${branding.membershipNumber}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
