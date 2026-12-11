import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  GitCompare,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../ui/DataTable';
import {
  CA_MANAGERS,
  CLIENT_CATEGORIES,
  DEFAULT_GST_TAX_CONFIG,
  ENTITY_TYPES,
  FINANCIAL_YEARS,
  INDIAN_GST_STATES,
  MONTHS,
  type Client,
  type ClientCategory,
  type EntityType,
  type GstImportBatch,
  type GstReconciliationRun,
  type GstRegistration,
  type GstTaxConfig,
} from '../../types';
import {
  downloadGstClientExcelTemplate,
  parseGstClientExcelImport,
  type ImportedGstClientExcelRow,
} from '../../lib/api';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const REGISTRATION_TYPES: GstRegistration['registrationType'][] = [
  'Regular',
  'Composition',
  'ISD',
  'SEZ',
  'Casual',
  'Non-Resident',
  'TDS',
  'TCS',
];

const RECONCILIATION_TYPES: GstReconciliationRun['reconciliationType'][] = [
  'GSTR-2B vs Purchase Register',
  'GSTR-2A vs Purchase Register',
  'GSTR-1 vs Sales Register',
  'GSTR-3B vs GSTR-1 & 2B',
  'E-Invoice vs GSTR-1',
];

function stateFromGstin(gstin: string): { code: string; name: string } | null {
  const clean = gstin.trim().toUpperCase();
  if (clean.length < 2) return null;
  const code = clean.slice(0, 2);
  const found = INDIAN_GST_STATES.find((s) => s.code === code);
  return found ? { code: found.code, name: found.name } : null;
}

function formatInr(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  return `${sign}₹${Math.abs(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDate(ts: { toDate?: () => Date } | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Just now';
  return ts.toDate().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

interface GstProfilesTabProps {
  clients: Client[];
  gstBatches: GstImportBatch[];
  gstReconciliations: GstReconciliationRun[];
  selectedFy: string;
  onSelectFy: (fy: string) => void;
  onCreateClient: (
    input: Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'portalAccessToken' | 'portalUserEmails'>
  ) => Promise<void>;
  onUpdateClient: (
    clientId: string,
    updates: Partial<Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onCreateReconciliation: (
    client: Client,
    input: Omit<
      GstReconciliationRun,
      'id' | 'clientId' | 'clientName' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'
    >
  ) => Promise<void>;
  onUpdateReconciliationStatus: (
    reconId: string,
    status: GstReconciliationRun['status'],
    summaryNote: string
  ) => Promise<void>;
  onDeleteReconciliation: (reconId: string) => Promise<void>;
  onNavigateToImport?: (clientId: string, gstin?: string) => void;
}

interface GstProfileFormState {
  legalName: string;
  tradeName: string;
  entityType: EntityType;
  category: ClientCategory;
  natureOfBusiness: string;
  pan: string;
  tan: string;
  cin: string;
  primaryEmail: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  responsibleCaName: string;
  responsibleCaEmail: string;
  notes: string;
  gstRegistrations: GstRegistration[];
}

function createBlankRegistration(isPrimary = false): GstRegistration {
  return {
    gstin: '',
    legalName: '',
    tradeName: '',
    state: 'Maharashtra',
    stateCode: '27',
    registrationType: 'Regular',
    frequency: 'Monthly',
    registrationDate: '',
    isPrimary,
    active: true,
  };
}

export const GstProfilesTab: React.FC<GstProfilesTabProps> = ({
  clients,
  gstBatches,
  gstReconciliations,
  selectedFy,
  onSelectFy,
  onCreateClient,
  onUpdateClient,
  onCreateReconciliation,
  onUpdateReconciliationStatus,
  onDeleteReconciliation,
  onNavigateToImport,
}) => {
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('all');
  const [freqFilter, setFreqFilter] = useState<'all' | 'Monthly' | 'Quarterly (QRMP)'>('all');
  const [regTypeFilter, setRegTypeFilter] = useState<string>('all');
  const [reconClientFilter, setReconClientFilter] = useState<string>('all');

  // Modals
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [profileForm, setProfileForm] = useState<GstProfileFormState>(() => ({
    legalName: '',
    tradeName: '',
    entityType: 'Company',
    category: 'Business',
    natureOfBusiness: '',
    pan: '',
    tan: '',
    cin: '',
    primaryEmail: '',
    phone: '',
    address: '',
    city: '',
    state: 'Maharashtra',
    responsibleCaName: CA_MANAGERS[0].name,
    responsibleCaEmail: CA_MANAGERS[0].email,
    notes: '',
    gstRegistrations: [createBlankRegistration(true)],
  }));
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [savingProfile, setSavingProfile] = useState(false);

  // Tax Config Modal
  const [taxConfigClient, setTaxConfigClient] = useState<Client | null>(null);
  const [taxConfigDraft, setTaxConfigDraft] = useState<GstTaxConfig>({ ...DEFAULT_GST_TAX_CONFIG });
  const [savingTaxConfig, setSavingTaxConfig] = useState(false);

  // Excel Bulk Import Modal
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [excelRows, setExcelRows] = useState<ImportedGstClientExcelRow[]>([]);
  const [selectedExcelRows, setSelectedExcelRows] = useState<Set<number>>(new Set());
  const [parsingExcel, setParsingExcel] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const [excelError, setExcelError] = useState('');
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  // Reconciliation Modal
  const [reconModalOpen, setReconModalOpen] = useState(false);
  const [reconClientId, setReconClientId] = useState('');
  const [reconGstin, setReconGstin] = useState('');
  const [reconPeriod, setReconPeriod] = useState<string>('April');
  const [reconType, setReconType] = useState<GstReconciliationRun['reconciliationType']>(
    'GSTR-2B vs Purchase Register'
  );
  const [reconMatched, setReconMatched] = useState('0');
  const [reconMismatched, setReconMismatched] = useState('0');
  const [reconMissingBooks, setReconMissingBooks] = useState('0');
  const [reconMissingPortal, setReconMissingPortal] = useState('0');
  const [reconTaxableVar, setReconTaxableVar] = useState('0');
  const [reconItcVar, setReconItcVar] = useState('0');
  const [reconStatus, setReconStatus] = useState<GstReconciliationRun['status']>('in_review');
  const [reconSummary, setReconSummary] = useState('');
  const [reconSourceBatchIds, setReconSourceBatchIds] = useState<string[]>([]);
  const [reconErrors, setReconErrors] = useState<Record<string, string>>({});
  const [savingRecon, setSavingRecon] = useState(false);

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const activeClients = useMemo(() => clients.filter((c) => c.status !== 'archived'), [clients]);

  // Existing GSTIN & PAN sets for duplicate detection
  const existingGstins = useMemo(() => {
    const set = new Set<string>();
    for (const c of clients) {
      for (const r of c.gstRegistrations || []) {
        if (r.gstin) set.add(r.gstin.toUpperCase());
      }
    }
    return set;
  }, [clients]);

  const existingPans = useMemo(() => {
    const set = new Set<string>();
    for (const c of clients) {
      if (c.pan) set.add(c.pan.toUpperCase());
    }
    return set;
  }, [clients]);

  // Summary metrics
  const metrics = useMemo(() => {
    let totalGstins = 0;
    let monthlyCount = 0;
    let qrmpCount = 0;
    let multiGstinClients = 0;
    const statesCovered = new Set<string>();

    for (const c of activeClients) {
      const regs = c.gstRegistrations || [];
      if (regs.length > 1) multiGstinClients += 1;
      for (const r of regs) {
        totalGstins += 1;
        if (r.frequency === 'Quarterly (QRMP)') qrmpCount += 1;
        else monthlyCount += 1;
        if (r.state) statesCovered.add(r.state);
      }
    }
    const fyRecons = gstReconciliations.filter((r) => r.financialYear === selectedFy);
    const actionRecons = fyRecons.filter((r) => r.status === 'action_required').length;
    const fyBatches = gstBatches.filter((b) => b.financialYear === selectedFy);

    return {
      gstClients: activeClients.filter((c) => (c.gstRegistrations || []).length > 0).length,
      totalClients: activeClients.length,
      totalGstins,
      monthlyCount,
      qrmpCount,
      multiGstinClients,
      statesCount: statesCovered.size,
      fyReconCount: fyRecons.length,
      actionRecons,
      fyBatchCount: fyBatches.length,
    };
  }, [activeClients, gstReconciliations, gstBatches, selectedFy]);

  // Filtered clients for table
  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeClients.filter((c) => {
      const regs = c.gstRegistrations || [];
      if (q) {
        const matchesBasic =
          c.name.toLowerCase().includes(q) ||
          (c.legalName || '').toLowerCase().includes(q) ||
          (c.tradeName || '').toLowerCase().includes(q) ||
          c.pan.toLowerCase().includes(q) ||
          c.clientCode.toLowerCase().includes(q) ||
          (c.state || '').toLowerCase().includes(q);
        const matchesGstin = regs.some(
          (r) =>
            r.gstin.toLowerCase().includes(q) ||
            (r.state || '').toLowerCase().includes(q) ||
            (r.tradeName || '').toLowerCase().includes(q)
        );
        if (!matchesBasic && !matchesGstin) return false;
      }

      if (stateFilter !== 'all') {
        const inState = c.state === stateFilter || regs.some((r) => r.state === stateFilter);
        if (!inState) return false;
      }
      if (freqFilter !== 'all') {
        if (!regs.some((r) => r.frequency === freqFilter)) return false;
      }
      if (regTypeFilter !== 'all') {
        if (!regs.some((r) => r.registrationType === regTypeFilter)) return false;
      }
      return true;
    });
  }, [activeClients, search, stateFilter, freqFilter, regTypeFilter]);

  // Filtered reconciliations
  const filteredReconciliations = useMemo(() => {
    return gstReconciliations.filter((r) => {
      if (r.financialYear !== selectedFy) return false;
      if (reconClientFilter !== 'all' && r.clientId !== reconClientFilter) return false;
      return true;
    });
  }, [gstReconciliations, selectedFy, reconClientFilter]);

  const openAddProfile = () => {
    setEditingClient(null);
    setProfileForm({
      legalName: '',
      tradeName: '',
      entityType: 'Company',
      category: 'Business',
      natureOfBusiness: '',
      pan: '',
      tan: '',
      cin: '',
      primaryEmail: '',
      phone: '',
      address: '',
      city: '',
      state: 'Maharashtra',
      responsibleCaName: CA_MANAGERS[0].name,
      responsibleCaEmail: CA_MANAGERS[0].email,
      notes: '',
      gstRegistrations: [createBlankRegistration(true)],
    });
    setProfileErrors({});
    setProfileModalOpen(true);
  };

  const openEditProfile = (client: Client) => {
    setEditingClient(client);
    const existingRegs =
      client.gstRegistrations && client.gstRegistrations.length > 0
        ? client.gstRegistrations.map((r, idx) => ({
            ...r,
            stateCode: r.stateCode || stateFromGstin(r.gstin)?.code || '',
            isPrimary: r.isPrimary ?? idx === 0,
          }))
        : [createBlankRegistration(true)];

    setProfileForm({
      legalName: client.legalName || client.name,
      tradeName: client.tradeName || '',
      entityType: client.entityType,
      category: client.category,
      natureOfBusiness: client.natureOfBusiness || '',
      pan: client.pan || '',
      tan: client.tan || '',
      cin: client.cin || '',
      primaryEmail: client.primaryEmail || '',
      phone: client.phone || '',
      address: client.address || '',
      city: client.city || '',
      state: client.state || existingRegs[0]?.state || 'Maharashtra',
      responsibleCaName: client.responsibleCaName || CA_MANAGERS[0].name,
      responsibleCaEmail: client.responsibleCaEmail || CA_MANAGERS[0].email,
      notes: client.notes || '',
      gstRegistrations: existingRegs,
    });
    setProfileErrors({});
    setProfileModalOpen(true);
  };

  const handleRegistrationChange = (idx: number, patch: Partial<GstRegistration>) => {
    setProfileForm((prev) => {
      const nextRegs = prev.gstRegistrations.map((r, i) => {
        if (i !== idx) {
          return patch.isPrimary ? { ...r, isPrimary: false } : r;
        }
        const merged = { ...r, ...patch };
        if (patch.gstin !== undefined) {
          const upper = patch.gstin.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15);
          merged.gstin = upper;
          const detected = stateFromGstin(upper);
          if (detected) {
            merged.state = detected.name;
            merged.stateCode = detected.code;
          }
        }
        if (patch.state !== undefined) {
          const found = INDIAN_GST_STATES.find((s) => s.name === patch.state);
          if (found) merged.stateCode = found.code;
        }
        return merged;
      });

      // Auto-extract PAN from first valid-looking GSTIN if PAN is empty
      let nextPan = prev.pan;
      if (!nextPan && patch.gstin) {
        const upper = patch.gstin.toUpperCase().replace(/[^0-9A-Z]/g, '');
        if (upper.length >= 12 && PAN_REGEX.test(upper.slice(2, 12))) {
          nextPan = upper.slice(2, 12);
        }
      }

      return { ...prev, pan: nextPan, gstRegistrations: nextRegs };
    });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const legalName = profileForm.legalName.trim();
    if (legalName.length < 2) errs.legalName = 'Legal name is required (min 2 characters).';

    const email = profileForm.primaryEmail.trim().toLowerCase();
    if (!EMAIL_REGEX.test(email)) errs.primaryEmail = 'Enter a valid primary email address.';

    const pan = profileForm.pan.trim().toUpperCase();
    if (pan && !PAN_REGEX.test(pan)) {
      errs.pan = 'PAN must be 10 characters (e.g. AABCM1234K).';
    }

    const cleanedRegs = profileForm.gstRegistrations
      .map((r) => ({
        ...r,
        gstin: r.gstin.trim().toUpperCase(),
        legalName: (r.legalName || legalName).trim(),
        tradeName: (r.tradeName || profileForm.tradeName).trim(),
        stateCode: r.stateCode || stateFromGstin(r.gstin)?.code || '',
      }))
      .filter((r) => r.gstin.length > 0);

    if (cleanedRegs.length === 0) {
      errs.gstins = 'Add at least one valid 15-character GSTIN.';
    } else {
      const seenInForm = new Set<string>();
      cleanedRegs.forEach((r, idx) => {
        if (!GSTIN_REGEX.test(r.gstin)) {
          errs[`gstin_${idx}`] = `Invalid 15-char GSTIN format (${r.gstin || 'blank'}).`;
        } else if (seenInForm.has(r.gstin)) {
          errs[`gstin_${idx}`] = `Duplicate GSTIN ${r.gstin} in this business profile.`;
        } else {
          seenInForm.add(r.gstin);
          // Check cross-client duplicate
          const conflict = clients.find(
            (c) =>
              c.id !== editingClient?.id &&
              (c.gstRegistrations || []).some((gr) => gr.gstin.toUpperCase() === r.gstin)
          );
          if (conflict) {
            errs[`gstin_${idx}`] = `GSTIN already registered under "${conflict.name}".`;
          }
        }
      });
    }

    if (Object.keys(errs).length > 0) {
      setProfileErrors(errs);
      return;
    }

    // Ensure exactly one primary GSTIN
    if (!cleanedRegs.some((r) => r.isPrimary)) {
      cleanedRegs[0].isPrimary = true;
    }
    const primaryReg = cleanedRegs.find((r) => r.isPrimary) || cleanedRegs[0];
    const derivedPan = pan || primaryReg.gstin.slice(2, 12);

    setSavingProfile(true);
    setProfileErrors({});
    try {
      if (editingClient) {
        await onUpdateClient(editingClient.id, {
          name: legalName,
          legalName,
          tradeName: profileForm.tradeName.trim(),
          natureOfBusiness: profileForm.natureOfBusiness.trim(),
          entityType: profileForm.entityType,
          category: profileForm.category,
          pan: derivedPan,
          tan: profileForm.tan.trim().toUpperCase(),
          cin: profileForm.cin.trim().toUpperCase(),
          primaryEmail: email,
          phone: profileForm.phone.trim(),
          address: profileForm.address.trim(),
          city: profileForm.city.trim(),
          state: profileForm.state || primaryReg.state,
          responsibleCaName: profileForm.responsibleCaName,
          responsibleCaEmail: profileForm.responsibleCaEmail,
          notes: profileForm.notes.trim(),
          gstRegistrations: cleanedRegs,
        });
        setBanner({
          type: 'success',
          text: `Updated GST profile for ${legalName} (${cleanedRegs.length} GSTIN${cleanedRegs.length > 1 ? 's' : ''}).`,
        });
      } else {
        await onCreateClient({
          clientCode: `GST-${Math.floor(1000 + Math.random() * 9000)}`,
          name: legalName,
          legalName,
          tradeName: profileForm.tradeName.trim(),
          natureOfBusiness: profileForm.natureOfBusiness.trim(),
          entityType: profileForm.entityType,
          category: profileForm.category,
          status: 'active',
          pan: derivedPan,
          tan: profileForm.tan.trim().toUpperCase(),
          cin: profileForm.cin.trim().toUpperCase(),
          otherRegistrations: '',
          gstRegistrations: cleanedRegs,
          gstTaxConfig: { ...DEFAULT_GST_TAX_CONFIG },
          primaryEmail: email,
          phone: profileForm.phone.trim(),
          address: profileForm.address.trim(),
          city: profileForm.city.trim(),
          state: profileForm.state || primaryReg.state,
          responsibleCaName: profileForm.responsibleCaName,
          responsibleCaEmail: profileForm.responsibleCaEmail,
          authorizedReps: [],
          portalUsers: [],
          fyRecords: [
            {
              fy: selectedFy,
              itrStatus: 'Pending',
              gstStatus: 'Regular',
              tdsStatus: 'Not Applicable',
              auditApplicable: profileForm.entityType === 'Company' || profileForm.entityType === 'LLP',
              rocStatus: profileForm.entityType === 'Company' || profileForm.entityType === 'LLP' ? 'Pending' : 'Not Applicable',
              turnoverBand: '₹1 Cr – ₹5 Cr',
            },
          ],
          notes: profileForm.notes.trim(),
          instructions: '',
        });
        setBanner({
          type: 'success',
          text: `Created GST client "${legalName}" with ${cleanedRegs.length} GST registration${cleanedRegs.length > 1 ? 's' : ''}.`,
        });
      }
      setProfileModalOpen(false);
    } catch (err) {
      setProfileErrors({
        form: err instanceof Error ? err.message : 'Failed to save GST client profile.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  // Tax config modal handlers
  const openTaxConfig = (client: Client) => {
    setTaxConfigClient(client);
    setTaxConfigDraft({
      ...DEFAULT_GST_TAX_CONFIG,
      ...(client.gstTaxConfig || {}),
    });
  };

  const handleSaveTaxConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taxConfigClient) return;
    setSavingTaxConfig(true);
    try {
      await onUpdateClient(taxConfigClient.id, {
        gstTaxConfig: {
          ...taxConfigDraft,
          amountTolerance: Math.max(0, Number(taxConfigDraft.amountTolerance) || 0),
          dateToleranceDays: Math.max(0, Math.min(90, Number(taxConfigDraft.dateToleranceDays) || 0)),
          eWayBillThreshold: Math.max(0, Number(taxConfigDraft.eWayBillThreshold) || 50000),
          compositionRate: Math.max(0, Math.min(28, Number(taxConfigDraft.compositionRate) || 1)),
        },
      });
      setBanner({
        type: 'success',
        text: `Saved GST tax configuration for ${taxConfigClient.legalName || taxConfigClient.name}.`,
      });
      setTaxConfigClient(null);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save tax configuration.',
      });
    } finally {
      setSavingTaxConfig(false);
    }
  };

  // Excel bulk import handlers
  const handleExcelFileSelected = async (file: File | null) => {
    if (!file) return;
    setParsingExcel(true);
    setExcelError('');
    setExcelRows([]);
    setSelectedExcelRows(new Set());
    try {
      const parsed = await parseGstClientExcelImport(file);
      const annotated = parsed.rows.map((row) => {
        const extraErrors = [...row.validationErrors];
        if (row.pan && existingPans.has(row.pan.toUpperCase())) {
          extraErrors.push(`Duplicate PAN (${row.pan}) already exists`);
        }
        for (const r of row.gstRegistrations) {
          if (existingGstins.has(r.gstin.toUpperCase())) {
            extraErrors.push(`Duplicate GSTIN (${r.gstin}) already exists`);
          }
        }
        return { ...row, validationErrors: extraErrors };
      });
      setExcelRows(annotated);
      const validSet = new Set<number>(
        annotated.filter((r) => r.validationErrors.length === 0).map((r) => r.rowNumber)
      );
      setSelectedExcelRows(validSet);
    } catch (err) {
      setExcelError(err instanceof Error ? err.message : 'Could not read Excel workbook.');
    } finally {
      setParsingExcel(false);
      if (excelInputRef.current) excelInputRef.current.value = '';
    }
  };

  const handleConfirmExcelImport = async () => {
    const toImport = excelRows.filter(
      (r) => selectedExcelRows.has(r.rowNumber) && r.validationErrors.length === 0
    );
    if (toImport.length === 0) return;

    setImportingExcel(true);
    setExcelError('');
    let created = 0;
    try {
      for (const row of toImport) {
        const ca = CA_MANAGERS.find((m) => m.name.toLowerCase() === row.responsibleCaName.toLowerCase()) || CA_MANAGERS[0];
        await onCreateClient({
          clientCode: `GST-${Math.floor(1000 + Math.random() * 9000)}`,
          name: row.legalName,
          legalName: row.legalName,
          tradeName: row.tradeName,
          natureOfBusiness: row.natureOfBusiness,
          entityType: row.entityType,
          category: row.entityType === 'Company' ? 'Company' : row.entityType === 'Individual' ? 'Individual' : 'Business',
          status: 'active',
          pan: row.pan,
          tan: '',
          cin: '',
          otherRegistrations: '',
          gstRegistrations: row.gstRegistrations,
          gstTaxConfig: { ...DEFAULT_GST_TAX_CONFIG },
          primaryEmail: row.primaryEmail,
          phone: row.phone,
          address: '',
          city: row.city,
          state: row.state || row.gstRegistrations[0]?.state || 'Maharashtra',
          responsibleCaName: ca.name,
          responsibleCaEmail: ca.email,
          authorizedReps: [],
          portalUsers: [],
          fyRecords: [
            {
              fy: selectedFy,
              itrStatus: 'Pending',
              gstStatus: 'Regular',
              tdsStatus: 'Not Applicable',
              auditApplicable: row.entityType === 'Company' || row.entityType === 'LLP',
              rocStatus: row.entityType === 'Company' || row.entityType === 'LLP' ? 'Pending' : 'Not Applicable',
              turnoverBand: '₹1 Cr – ₹5 Cr',
            },
          ],
          notes: 'Imported from GST Client Master Excel.',
          instructions: '',
        });
        created += 1;
      }
      setBanner({
        type: 'success',
        text: `Imported ${created} GST client${created === 1 ? '' : 's'} from Excel into your practice directory.`,
      });
      setExcelModalOpen(false);
      setExcelRows([]);
    } catch (err) {
      setExcelError(
        err instanceof Error
          ? `${err.message} (${created} imported before error)`
          : 'Bulk Excel import failed.'
      );
    } finally {
      setImportingExcel(false);
    }
  };

  // Reconciliation modal helper: auto-compute from imported batches
  const openReconciliationModal = (preselectClient?: Client) => {
    const targetClient =
      preselectClient ||
      activeClients.find((c) => (c.gstRegistrations || []).length > 0) ||
      activeClients[0] ||
      null;
    const defaultGstin = targetClient?.gstRegistrations?.[0]?.gstin || '';
    setReconClientId(targetClient?.id || '');
    setReconGstin(defaultGstin);
    setReconPeriod('April');
    setReconType('GSTR-2B vs Purchase Register');
    setReconMatched('0');
    setReconMismatched('0');
    setReconMissingBooks('0');
    setReconMissingPortal('0');
    setReconTaxableVar('0');
    setReconItcVar('0');
    setReconStatus('in_review');
    setReconSummary('');
    setReconSourceBatchIds([]);
    setReconErrors({});
    setReconModalOpen(true);
  };

  const handleAutoComputeRecon = () => {
    if (!reconClientId) return;
    const client = activeClients.find((c) => c.id === reconClientId);
    const tolerance = client?.gstTaxConfig?.amountTolerance ?? 10;

    const matchingBatches = gstBatches.filter(
      (b) =>
        b.clientId === reconClientId &&
        b.financialYear === selectedFy &&
        (!reconGstin || b.gstin === reconGstin) &&
        (b.returnPeriod.toLowerCase() === reconPeriod.toLowerCase() || reconPeriod === 'Annual')
    );

    const datasetPair: [string[], string[]] =
      reconType === 'GSTR-2B vs Purchase Register'
        ? [['gstr_2b'], ['purchase_register']]
        : reconType === 'GSTR-2A vs Purchase Register'
        ? [['gstr_2a'], ['purchase_register']]
        : reconType === 'GSTR-1 vs Sales Register'
        ? [['gstr_1'], ['sales_register']]
        : reconType === 'E-Invoice vs GSTR-1'
        ? [['e_invoice'], ['gstr_1']]
        : [['gstr_3b'], ['gstr_1', 'gstr_2b']];

    const portalBatches = matchingBatches.filter((b) => datasetPair[0].includes(b.datasetType));
    const booksBatches = matchingBatches.filter((b) => datasetPair[1].includes(b.datasetType));

    const portalTaxable = portalBatches.reduce((s, b) => s + b.totalTaxableValue, 0);
    const booksTaxable = booksBatches.reduce((s, b) => s + b.totalTaxableValue, 0);
    const portalTax = portalBatches.reduce(
      (s, b) => s + b.totalIgst + b.totalCgst + b.totalSgst + b.totalCess,
      0
    );
    const booksTax = booksBatches.reduce(
      (s, b) => s + b.totalIgst + b.totalCgst + b.totalSgst + b.totalCess,
      0
    );

    const portalRows = portalBatches.reduce((s, b) => s + b.validRows, 0);
    const booksRows = booksBatches.reduce((s, b) => s + b.validRows, 0);

    // Match sample invoices by documentNumber + counterpartyGstin when available
    const portalSamples = portalBatches.flatMap((b) => b.validRowSamples || []);
    const booksSamples = booksBatches.flatMap((b) => b.validRowSamples || []);
    let matched = 0;
    let mismatched = 0;
    let missingInBooks = 0;
    let missingInPortal = 0;

    if (portalSamples.length > 0 && booksSamples.length > 0) {
      const booksMap = new Map(
        booksSamples.map((r) => [`${r.counterpartyGstin}|${r.documentNumber.toUpperCase()}`, r])
      );
      const seenBookKeys = new Set<string>();
      for (const p of portalSamples) {
        const key = `${p.counterpartyGstin}|${p.documentNumber.toUpperCase()}`;
        const bookRow = booksMap.get(key);
        if (!bookRow) {
          missingInBooks += 1;
        } else {
          seenBookKeys.add(key);
          const diff = Math.abs(p.taxableValue - bookRow.taxableValue);
          if (diff <= tolerance) matched += 1;
          else mismatched += 1;
        }
      }
      for (const key of booksMap.keys()) {
        if (!seenBookKeys.has(key)) missingInPortal += 1;
      }
    } else {
      matched = Math.min(portalRows, booksRows);
      missingInBooks = Math.max(0, portalRows - booksRows);
      missingInPortal = Math.max(0, booksRows - portalRows);
    }

    const taxableVar = Math.round((booksTaxable - portalTaxable) * 100) / 100;
    const itcVar = Math.round((booksTax - portalTax) * 100) / 100;
    const usedIds = [...portalBatches, ...booksBatches].map((b) => b.id);

    setReconMatched(String(matched));
    setReconMismatched(String(mismatched));
    setReconMissingBooks(String(missingInBooks));
    setReconMissingPortal(String(missingInPortal));
    setReconTaxableVar(String(taxableVar));
    setReconItcVar(String(itcVar));
    setReconSourceBatchIds(usedIds);
    setReconStatus(
      mismatched === 0 &&
        missingInBooks === 0 &&
        missingInPortal === 0 &&
        Math.abs(itcVar) <= tolerance &&
        usedIds.length >= 2
        ? 'reconciled'
        : 'action_required'
    );
    setReconSummary(
      usedIds.length > 0
        ? `Auto-computed from ${usedIds.length} imported batch(es) using ±₹${tolerance} client tolerance. Portal taxable: ${formatInr(portalTaxable)}, Books taxable: ${formatInr(booksTaxable)}.`
        : `No matching imported batches found for ${reconPeriod} FY ${selectedFy}. Enter reconciliation figures manually or import files in B2 GST Data Import.`
    );
  };

  const handleSaveReconciliation = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const targetClient = activeClients.find((c) => c.id === reconClientId);
    if (!targetClient) errs.clientId = 'Select a GST client.';
    if (!reconPeriod) errs.period = 'Select a return period.';
    if (Object.keys(errs).length > 0) {
      setReconErrors(errs);
      return;
    }

    setSavingRecon(true);
    setReconErrors({});
    try {
      await onCreateReconciliation(targetClient!, {
        gstin: reconGstin || targetClient!.gstRegistrations?.[0]?.gstin || '',
        financialYear: selectedFy,
        returnPeriod: reconPeriod,
        reconciliationType: reconType,
        sourceBatchIds: reconSourceBatchIds,
        matchedCount: Math.max(0, Number(reconMatched) || 0),
        mismatchedCount: Math.max(0, Number(reconMismatched) || 0),
        missingInBooksCount: Math.max(0, Number(reconMissingBooks) || 0),
        missingInPortalCount: Math.max(0, Number(reconMissingPortal) || 0),
        taxableVariance: Number(reconTaxableVar) || 0,
        itcVariance: Number(reconItcVar) || 0,
        status: reconStatus,
        summaryNote: reconSummary.trim(),
      });
      setBanner({
        type: 'success',
        text: `Logged ${reconType} reconciliation for ${targetClient!.legalName || targetClient!.name} (${reconPeriod} FY ${selectedFy}).`,
      });
      setReconModalOpen(false);
    } catch (err) {
      setReconErrors({
        form: err instanceof Error ? err.message : 'Failed to log reconciliation run.',
      });
    } finally {
      setSavingRecon(false);
    }
  };

  // Columns for GST Client Directory
  const clientColumns = useMemo<ColumnDef<Client>[]>(
    () => [
      {
        key: 'legalName',
        header: 'Legal / Trade Name',
        sortable: true,
        sortValue: (c) => c.legalName || c.name,
        render: (c) => (
          <div className="min-w-[200px]">
            <div className="font-medium text-slate-900">{c.legalName || c.name}</div>
            <div className="text-xs text-slate-500 mt-0.5">
              {c.tradeName && c.tradeName !== (c.legalName || c.name) ? `${c.tradeName} · ` : ''}
              <span>{c.entityType}</span>
              {c.pan ? (
                <>
                  {' · '}
                  <span className="font-mono text-slate-600">{c.pan}</span>
                </>
              ) : null}
            </div>
          </div>
        ),
      },
      {
        key: 'gstins',
        header: 'Registered GSTINs & State',
        sortable: true,
        sortValue: (c) => (c.gstRegistrations || []).length,
        render: (c) => {
          const regs = c.gstRegistrations || [];
          if (regs.length === 0) {
            return <span className="text-xs text-slate-400">No GSTIN linked</span>;
          }
          const primary = regs.find((r) => r.isPrimary) || regs[0];
          const extraCount = regs.length - 1;
          return (
            <div className="min-w-[220px]">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-medium text-slate-900">{primary.gstin}</span>
                {extraCount > 0 && (
                  <span className="text-xs font-medium text-teal-700">
                    +{extraCount} more
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {primary.stateCode ? `${primary.stateCode}-` : ''}
                {primary.state || c.state} · {primary.registrationType} · {primary.frequency}
              </div>
            </div>
          );
        },
      },
      {
        key: 'taxConfig',
        header: 'Tax Config',
        render: (c) => {
          const cfg = { ...DEFAULT_GST_TAX_CONFIG, ...(c.gstTaxConfig || {}) };
          const ruleLabel =
            cfg.itcClaimRule === 'strict_2b'
              ? 'Strict 2B'
              : cfg.itcClaimRule === 'provisional_allowed'
              ? 'Provisional'
              : 'Books Only';
          return (
            <div className="text-xs text-slate-600 min-w-[160px]">
              <div className="font-medium text-slate-800">
                {ruleLabel} · ±₹{cfg.amountTolerance}
              </div>
              <div className="text-slate-500 mt-0.5">
                {cfg.eInvoiceMandatory ? 'E-Invoice ON' : 'E-Invoice OFF'}
                {cfg.reverseChargeApplicable ? ' · RCM' : ''}
                {cfg.flagBlockedCredit17_5 ? ' · 17(5)' : ''}
              </div>
            </div>
          );
        },
      },
      {
        key: 'activity',
        header: `FY ${selectedFy} Activity`,
        align: 'right',
        sortable: true,
        sortValue: (c) =>
          gstBatches.filter((b) => b.clientId === c.id && b.financialYear === selectedFy).length,
        render: (c) => {
          const batchCount = gstBatches.filter(
            (b) => b.clientId === c.id && b.financialYear === selectedFy
          ).length;
          const reconCount = gstReconciliations.filter(
            (r) => r.clientId === c.id && r.financialYear === selectedFy
          ).length;
          return (
            <div className="text-xs tabular-nums text-right">
              <div className="font-medium text-slate-800">{batchCount} imports</div>
              <div className="text-slate-500 mt-0.5">{reconCount} reconciliations</div>
            </div>
          );
        },
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        render: (c) => (
          <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
            {onNavigateToImport && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigateToImport(c.id, c.gstRegistrations?.[0]?.gstin);
                }}
                className="px-2 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded transition-colors cursor-pointer"
                title="Import GST data for this client"
              >
                Import
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openTaxConfig(c);
              }}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
              title="Configure client GST tax rules"
              aria-label={`Tax configuration for ${c.name}`}
            >
              <Settings2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openReconciliationModal(c);
              }}
              className="p-1.5 text-slate-600 hover:text-teal-700 hover:bg-slate-100 rounded transition-colors cursor-pointer"
              title="Run or record reconciliation"
              aria-label={`Record reconciliation for ${c.name}`}
            >
              <GitCompare className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openEditProfile(c);
              }}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
              title="Edit GST profile & multiple GSTINs"
              aria-label={`Edit ${c.name}`}
            >
              <Edit3 className="w-4 h-4" />
            </button>
          </div>
        ),
      },
    ],
    [gstBatches, gstReconciliations, selectedFy, onNavigateToImport]
  );

  // Columns for Reconciliation History Table
  const reconColumns = useMemo<ColumnDef<GstReconciliationRun>[]>(
    () => [
      {
        key: 'client',
        header: 'Client & GSTIN',
        sortable: true,
        sortValue: (r) => r.clientName,
        render: (r) => (
          <div>
            <div className="font-medium text-slate-900">{r.clientName}</div>
            <div className="text-xs font-mono text-slate-500 mt-0.5">
              {r.gstin || 'All GSTINs'} · {r.returnPeriod} ({r.financialYear})
            </div>
          </div>
        ),
      },
      {
        key: 'type',
        header: 'Reconciliation Scope',
        sortable: true,
        sortValue: (r) => r.reconciliationType,
        render: (r) => (
          <div>
            <div className="text-sm font-medium text-slate-800">{r.reconciliationType}</div>
            {r.summaryNote && (
              <div className="text-xs text-slate-500 mt-0.5 max-w-xs truncate" title={r.summaryNote}>
                {r.summaryNote}
              </div>
            )}
          </div>
        ),
      },
      {
        key: 'counts',
        header: 'Match Summary',
        align: 'right',
        render: (r) => (
          <div className="text-xs tabular-nums text-right">
            <span className="text-emerald-700 font-medium">{r.matchedCount} matched</span>
            {' · '}
            <span className={r.mismatchedCount > 0 ? 'text-amber-700 font-medium' : 'text-slate-500'}>
              {r.mismatchedCount} mismatch
            </span>
            <div className="text-slate-500 mt-0.5">
              Missing: {r.missingInBooksCount} books / {r.missingInPortalCount} portal
            </div>
          </div>
        ),
      },
      {
        key: 'variance',
        header: 'ITC / Taxable Variance',
        align: 'right',
        sortable: true,
        sortValue: (r) => Math.abs(r.itcVariance),
        render: (r) => (
          <div className="text-xs font-mono tabular-nums text-right">
            <div className={Math.abs(r.itcVariance) > 0 ? 'text-amber-700 font-medium' : 'text-emerald-700'}>
              ITC: {formatInr(r.itcVariance)}
            </div>
            <div className="text-slate-500 mt-0.5">Taxable: {formatInr(r.taxableVariance)}</div>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (r) => r.status,
        render: (r) => (
          <select
            value={r.status}
            onChange={(e) =>
              onUpdateReconciliationStatus(
                r.id,
                e.target.value as GstReconciliationRun['status'],
                r.summaryNote
              )
            }
            className={`text-xs font-medium bg-white border rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-teal-600 cursor-pointer ${
              r.status === 'reconciled'
                ? 'border-emerald-300 text-emerald-800'
                : r.status === 'action_required'
                ? 'border-amber-300 text-amber-800'
                : 'border-slate-300 text-slate-700'
            }`}
          >
            <option value="reconciled">Reconciled</option>
            <option value="in_review">In Review</option>
            <option value="action_required">Action Required</option>
          </select>
        ),
      },
      {
        key: 'logged',
        header: 'Logged',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.createdAt?.toMillis() || 0,
        render: (r) => (
          <div className="inline-flex items-center gap-2 text-xs text-slate-500">
            <span className="tabular-nums">{formatDate(r.createdAt)}</span>
            <button
              type="button"
              onClick={() => onDeleteReconciliation(r.id)}
              className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer"
              title="Delete reconciliation log"
              aria-label="Delete reconciliation log"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ),
      },
    ],
    [onUpdateReconciliationStatus, onDeleteReconciliation]
  );

  const selectedReconClient = useMemo(
    () => activeClients.find((c) => c.id === reconClientId) || null,
    [activeClients, reconClientId]
  );

  return (
    <div className="space-y-6">
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-lg border text-sm ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-slate-500 hover:text-slate-800 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Toolbar & KPI Summary */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              GST Client Master & Multi-GSTIN Profiles
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Manage legal names, state-wise registrations, filing frequencies, tax tolerances, and reconciliation history.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              <span>FY</span>
              <select
                value={selectedFy}
                onChange={(e) => onSelectFy(e.target.value)}
                className="bg-transparent text-slate-900 font-semibold focus:outline-none cursor-pointer"
              >
                {FINANCIAL_YEARS.map((fy) => (
                  <option key={fy} value={fy}>
                    {fy}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => {
                setExcelRows([]);
                setExcelError('');
                setExcelModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-teal-700" />
              Import Excel
            </button>

            <button
              type="button"
              onClick={() => openReconciliationModal()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <GitCompare className="w-4 h-4 text-slate-600" />
              Log Reconciliation
            </button>

            <button
              type="button"
              onClick={openAddProfile}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add GST Client
            </button>
          </div>
        </div>

        {/* Clean Tabular KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4">
          <div className="border border-slate-200/80 rounded-lg p-3.5 bg-slate-50/40">
            <div className="text-xs font-medium text-slate-500">GST Clients</div>
            <div className="text-2xl font-semibold text-slate-900 tabular-nums mt-1">
              {metrics.gstClients}
              <span className="text-xs font-normal text-slate-500 ml-1.5">
                of {metrics.totalClients} active
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-1">
              {metrics.multiGstinClients} multi-GSTIN businesses
            </div>
          </div>

          <div className="border border-slate-200/80 rounded-lg p-3.5 bg-slate-50/40">
            <div className="text-xs font-medium text-slate-500">Registered GSTINs</div>
            <div className="text-2xl font-semibold text-slate-900 tabular-nums mt-1">
              {metrics.totalGstins}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              {metrics.monthlyCount} Monthly · {metrics.qrmpCount} QRMP · {metrics.statesCount} states
            </div>
          </div>

          <div className="border border-slate-200/80 rounded-lg p-3.5 bg-slate-50/40">
            <div className="text-xs font-medium text-slate-500">FY {selectedFy} Imports</div>
            <div className="text-2xl font-semibold text-teal-800 tabular-nums mt-1">
              {metrics.fyBatchCount}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              GSTR-2B, 2A, 1, 3B & registers
            </div>
          </div>

          <div className="border border-slate-200/80 rounded-lg p-3.5 bg-slate-50/40">
            <div className="text-xs font-medium text-slate-500">FY {selectedFy} Reconciliations</div>
            <div className="text-2xl font-semibold text-slate-900 tabular-nums mt-1">
              {metrics.fyReconCount}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              {metrics.actionRecons > 0 ? (
                <span className="text-amber-700 font-medium">{metrics.actionRecons} require action</span>
              ) : (
                'All logged runs clean'
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Filters + GST Client Table */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2.5 bg-white border border-slate-200 rounded-lg p-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search legal name, trade name, GSTIN, PAN, or state..."
              className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-md px-2.5 py-2 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
          >
            <option value="all">All States</option>
            {INDIAN_GST_STATES.map((s) => (
              <option key={s.code} value={s.name}>
                {s.code} – {s.name}
              </option>
            ))}
          </select>

          <select
            value={freqFilter}
            onChange={(e) => setFreqFilter(e.target.value as 'all' | 'Monthly' | 'Quarterly (QRMP)')}
            className="text-xs border border-slate-300 rounded-md px-2.5 py-2 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
          >
            <option value="all">All Frequencies</option>
            <option value="Monthly">Monthly</option>
            <option value="Quarterly (QRMP)">Quarterly (QRMP)</option>
          </select>

          <select
            value={regTypeFilter}
            onChange={(e) => setRegTypeFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-md px-2.5 py-2 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
          >
            <option value="all">All Reg. Types</option>
            {REGISTRATION_TYPES.map((rt) => (
              <option key={rt} value={rt}>
                {rt}
              </option>
            ))}
          </select>
        </div>

        <DataTable
          data={filteredClients}
          columns={clientColumns}
          defaultSortKey="legalName"
          defaultPageSize={10}
          emptyTitle="No GST clients match your filters"
          emptyDescription="Add a new GST business profile with one or multiple GSTINs, or bulk-import your client master from Excel."
          emptyAction={
            <button
              type="button"
              onClick={openAddProfile}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add GST Client
            </button>
          }
        />
      </div>

      {/* Client-wise Reconciliation History */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Client-wise Reconciliation History · FY {selectedFy}
            </h3>
            <p className="text-xs text-slate-500">
              Track GSTR-2B/2A vs Purchase Register, GSTR-1 vs Sales Register, and GSTR-3B reconciliation outcomes per GSTIN.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={reconClientFilter}
              onChange={(e) => setReconClientFilter(e.target.value)}
              className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="all">All Clients</option>
              {activeClients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.legalName || c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => openReconciliationModal()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <GitCompare className="w-3.5 h-3.5" />
              New Reconciliation Run
            </button>
          </div>
        </div>

        <DataTable
          data={filteredReconciliations}
          columns={reconColumns}
          defaultSortKey="logged"
          defaultSortDir="desc"
          defaultPageSize={10}
          emptyTitle={`No reconciliations logged for FY ${selectedFy}`}
          emptyDescription="Run an automated comparison against imported GST batches or record a reconciliation checkpoint for any client GSTIN."
        />
      </div>

      {/* MODAL 1: ADD / EDIT GST CLIENT & MULTI-GSTIN */}
      {profileModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <Building2 className="w-5 h-5 text-teal-700" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    {editingClient ? 'Edit GST Client Profile' : 'Add GST Client & Registrations'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Store legal/trade name, business details, and multiple state-wise GSTINs under one entity.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} noValidate className="overflow-y-auto p-6 space-y-6">
              {profileErrors.form && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {profileErrors.form}
                </div>
              )}

              {/* Business Details */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Legal Name *
                  </label>
                  <input
                    type="text"
                    value={profileForm.legalName}
                    onChange={(e) => setProfileForm((p) => ({ ...p, legalName: e.target.value }))}
                    placeholder="e.g. Apex Precision Components Pvt Ltd"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  {profileErrors.legalName && (
                    <p className="text-xs text-rose-600 mt-1">{profileErrors.legalName}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Trade Name
                  </label>
                  <input
                    type="text"
                    value={profileForm.tradeName}
                    onChange={(e) => setProfileForm((p) => ({ ...p, tradeName: e.target.value }))}
                    placeholder="e.g. Apex Precision"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nature of Business
                  </label>
                  <input
                    type="text"
                    value={profileForm.natureOfBusiness}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, natureOfBusiness: e.target.value }))
                    }
                    placeholder="Manufacturing / Trading / SaaS"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Entity Type
                  </label>
                  <select
                    value={profileForm.entityType}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, entityType: e.target.value as EntityType }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {ENTITY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={profileForm.category}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, category: e.target.value as ClientCategory }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {CLIENT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    PAN (auto-filled from GSTIN)
                  </label>
                  <input
                    type="text"
                    maxLength={10}
                    value={profileForm.pan}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, pan: e.target.value.toUpperCase() }))
                    }
                    placeholder="AABCA1234K"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  {profileErrors.pan && (
                    <p className="text-xs text-rose-600 mt-1">{profileErrors.pan}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Primary Email *
                  </label>
                  <input
                    type="email"
                    value={profileForm.primaryEmail}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, primaryEmail: e.target.value }))
                    }
                    placeholder="finance@company.in"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  {profileErrors.primaryEmail && (
                    <p className="text-xs text-rose-600 mt-1">{profileErrors.primaryEmail}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Phone
                  </label>
                  <input
                    type="text"
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="+91 98201 00000"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Responsible CA
                  </label>
                  <select
                    value={profileForm.responsibleCaName}
                    onChange={(e) => {
                      const found =
                        CA_MANAGERS.find((m) => m.name === e.target.value) || CA_MANAGERS[0];
                      setProfileForm((p) => ({
                        ...p,
                        responsibleCaName: found.name,
                        responsibleCaEmail: found.email,
                      }));
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {CA_MANAGERS.map((ca) => (
                      <option key={ca.email} value={ca.name}>
                        {ca.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    value={profileForm.city}
                    onChange={(e) => setProfileForm((p) => ({ ...p, city: e.target.value }))}
                    placeholder="Mumbai"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Principal State
                  </label>
                  <select
                    value={profileForm.state}
                    onChange={(e) => setProfileForm((p) => ({ ...p, state: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {INDIAN_GST_STATES.map((s) => (
                      <option key={s.code} value={s.name}>
                        {s.code} – {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    CIN / TAN (optional)
                  </label>
                  <input
                    type="text"
                    value={profileForm.cin}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, cin: e.target.value.toUpperCase() }))
                    }
                    placeholder="U29100MH2020PTC..."
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              {/* Multiple GSTINs Section */}
              <div className="border-t border-slate-200 pt-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">
                      GST Registrations (Multi-GSTIN Support)
                    </h4>
                    <p className="text-xs text-slate-500">
                      Add one or more state-wise GSTINs under this business. State code & state auto-fill from the first 2 digits.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={profileForm.gstRegistrations.length >= 20}
                    onClick={() =>
                      setProfileForm((p) => ({
                        ...p,
                        gstRegistrations: [...p.gstRegistrations, createBlankRegistration(false)],
                      }))
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add GSTIN
                  </button>
                </div>

                {profileErrors.gstins && (
                  <p className="text-xs text-rose-600">{profileErrors.gstins}</p>
                )}

                <div className="space-y-3">
                  {profileForm.gstRegistrations.map((reg, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/60 space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                        <div className="lg:col-span-2">
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            15-Digit GSTIN *
                          </label>
                          <input
                            type="text"
                            maxLength={15}
                            value={reg.gstin}
                            onChange={(e) =>
                              handleRegistrationChange(idx, { gstin: e.target.value })
                            }
                            placeholder="27AABCA1234K1Z5"
                            className="w-full px-2.5 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600"
                          />
                          {profileErrors[`gstin_${idx}`] && (
                            <p className="text-xs text-rose-600 mt-1">
                              {profileErrors[`gstin_${idx}`]}
                            </p>
                          )}
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            State
                          </label>
                          <select
                            value={reg.state}
                            onChange={(e) =>
                              handleRegistrationChange(idx, { state: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600"
                          >
                            {INDIAN_GST_STATES.map((s) => (
                              <option key={s.code} value={s.name}>
                                {s.code} – {s.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Registration Type
                          </label>
                          <select
                            value={reg.registrationType}
                            onChange={(e) =>
                              handleRegistrationChange(idx, {
                                registrationType: e.target.value as GstRegistration['registrationType'],
                              })
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600"
                          >
                            {REGISTRATION_TYPES.map((rt) => (
                              <option key={rt} value={rt}>
                                {rt}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Filing Frequency
                          </label>
                          <select
                            value={reg.frequency}
                            onChange={(e) =>
                              handleRegistrationChange(idx, {
                                frequency: e.target.value as GstRegistration['frequency'],
                              })
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600"
                          >
                            <option value="Monthly">Monthly</option>
                            <option value="Quarterly (QRMP)">Quarterly (QRMP)</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              name="primaryGstin"
                              checked={Boolean(reg.isPrimary)}
                              onChange={() => handleRegistrationChange(idx, { isPrimary: true })}
                              className="text-teal-700 focus:ring-teal-600"
                            />
                            Primary GSTIN
                          </label>

                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={reg.active}
                              onChange={(e) =>
                                handleRegistrationChange(idx, { active: e.target.checked })
                              }
                              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                            />
                            Active Registration
                          </label>

                          <label className="inline-flex items-center gap-1.5">
                            <span className="text-slate-500">Reg. Date:</span>
                            <input
                              type="date"
                              value={reg.registrationDate || ''}
                              onChange={(e) =>
                                handleRegistrationChange(idx, { registrationDate: e.target.value })
                              }
                              className="px-2 py-0.5 text-xs bg-white border border-slate-300 rounded"
                            />
                          </label>
                        </div>

                        {profileForm.gstRegistrations.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setProfileForm((p) => ({
                                ...p,
                                gstRegistrations: p.gstRegistrations.filter((_, i) => i !== idx),
                              }))
                            }
                            className="inline-flex items-center gap-1 text-xs text-rose-600 hover:text-rose-800 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setProfileModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {savingProfile
                    ? 'Saving...'
                    : editingClient
                    ? 'Save GST Profile'
                    : 'Create GST Client'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: CLIENT-WISE TAX CONFIGURATION */}
      {taxConfigClient && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <SlidersHorizontal className="w-5 h-5 text-teal-700" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Client GST Tax Configuration
                  </h3>
                  <p className="text-xs text-slate-500">
                    {taxConfigClient.legalName || taxConfigClient.name} ·{' '}
                    {taxConfigClient.gstRegistrations?.[0]?.gstin || taxConfigClient.pan}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTaxConfigClient(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTaxConfig} noValidate className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    ITC Claim Rule
                  </label>
                  <select
                    value={taxConfigDraft.itcClaimRule}
                    onChange={(e) =>
                      setTaxConfigDraft((d) => ({
                        ...d,
                        itcClaimRule: e.target.value as GstTaxConfig['itcClaimRule'],
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="strict_2b">Strict GSTR-2B Match (Rule 36(4))</option>
                    <option value="provisional_allowed">Allow Provisional ITC with Review</option>
                    <option value="books_only">Purchase Register (Books Only)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    E-Invoice Turnover Band
                  </label>
                  <select
                    value={taxConfigDraft.eInvoiceTurnoverBand}
                    onChange={(e) =>
                      setTaxConfigDraft((d) => ({
                        ...d,
                        eInvoiceTurnoverBand: e.target.value as GstTaxConfig['eInvoiceTurnoverBand'],
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="below_5cr">Below ₹5 Cr (Exempt)</option>
                    <option value="5cr_to_50cr">₹5 Cr – ₹50 Cr (Mandatory B2B IRN)</option>
                    <option value="above_50cr">Above ₹50 Cr (Mandatory IRN + Dynamic QR)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Reconciliation Amount Tolerance (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={taxConfigDraft.amountTolerance}
                    onChange={(e) =>
                      setTaxConfigDraft((d) => ({ ...d, amountTolerance: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Invoice Date Tolerance (Days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={taxConfigDraft.dateToleranceDays}
                    onChange={(e) =>
                      setTaxConfigDraft((d) => ({
                        ...d,
                        dateToleranceDays: Number(e.target.value),
                      }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    E-Way Bill Threshold (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={5000}
                    value={taxConfigDraft.eWayBillThreshold}
                    onChange={(e) =>
                      setTaxConfigDraft((d) => ({
                        ...d,
                        eWayBillThreshold: Number(e.target.value),
                      }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Composition Scheme Rate (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={28}
                    step={0.5}
                    value={taxConfigDraft.compositionRate}
                    onChange={(e) =>
                      setTaxConfigDraft((d) => ({
                        ...d,
                        compositionRate: Number(e.target.value),
                      }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={taxConfigDraft.eInvoiceMandatory}
                    onChange={(e) =>
                      setTaxConfigDraft((d) => ({ ...d, eInvoiceMandatory: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  E-Invoice Mandatory
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={taxConfigDraft.reverseChargeApplicable}
                    onChange={(e) =>
                      setTaxConfigDraft((d) => ({
                        ...d,
                        reverseChargeApplicable: e.target.checked,
                      }))
                    }
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  RCM Applicable
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={taxConfigDraft.flagBlockedCredit17_5}
                    onChange={(e) =>
                      setTaxConfigDraft((d) => ({
                        ...d,
                        flagBlockedCredit17_5: e.target.checked,
                      }))
                    }
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  Flag Sec 17(5) Blocked ITC
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Default HSN / SAC Codes
                  </label>
                  <input
                    type="text"
                    value={taxConfigDraft.defaultHsnCodes}
                    onChange={(e) =>
                      setTaxConfigDraft((d) => ({ ...d, defaultHsnCodes: e.target.value }))
                    }
                    placeholder="e.g. 998221, 8481"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tax Officer / Reconciliation Notes
                  </label>
                  <input
                    type="text"
                    value={taxConfigDraft.notes}
                    onChange={(e) =>
                      setTaxConfigDraft((d) => ({ ...d, notes: e.target.value }))
                    }
                    placeholder="Special ITC reversal or SEZ instructions"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setTaxConfigClient(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTaxConfig}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {savingTaxConfig ? 'Saving...' : 'Save Tax Configuration'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: IMPORT GST CLIENT LIST FROM EXCEL */}
      {excelModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Import GST Client List from Excel
                </h3>
                <p className="text-xs text-slate-500">
                  Supports multiple GSTINs per client row (comma or semicolon separated), automatic state lookup, and duplicate GSTIN/PAN detection.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExcelModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-600">
                  <div className="font-medium text-slate-900 mb-0.5">
                    Step 1: Download template or upload your existing Excel sheet (.xlsx)
                  </div>
                  Columns supported: Legal Name, Trade Name, Entity Type, PAN, GSTINs, State, Registration Type, Filing Frequency, Nature of Business, Primary Email, Phone, City.
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadGstClientExcelTemplate()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Template
                  </button>
                  <button
                    type="button"
                    disabled={parsingExcel}
                    onClick={() => excelInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {parsingExcel ? 'Parsing...' : 'Select Excel (.xlsx)'}
                  </button>
                  <input
                    ref={excelInputRef}
                    type="file"
                    accept=".xlsx,.xls"
                    className="hidden"
                    onChange={(e) => handleExcelFileSelected(e.target.files?.[0] || null)}
                  />
                </div>
              </div>

              {excelError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {excelError}
                </div>
              )}

              {excelRows.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      Parsed {excelRows.length} rows ·{' '}
                      <span className="text-emerald-700">
                        {excelRows.filter((r) => r.validationErrors.length === 0).length} valid
                      </span>{' '}
                      ·{' '}
                      <span className="text-rose-700">
                        {excelRows.filter((r) => r.validationErrors.length > 0).length} with issues
                      </span>
                    </span>
                    <span className="text-slate-500">
                      {selectedExcelRows.size} selected for import
                    </span>
                  </div>
                  <div className="overflow-x-auto max-h-72">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-white text-slate-500">
                          <th className="py-2 px-3 w-8"></th>
                          <th className="py-2 px-3">Row</th>
                          <th className="py-2 px-3">Legal Name & PAN</th>
                          <th className="py-2 px-3">GSTINs</th>
                          <th className="py-2 px-3">Validation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {excelRows.map((row) => {
                          const hasErrors = row.validationErrors.length > 0;
                          return (
                            <tr key={row.rowNumber} className={hasErrors ? 'bg-rose-50/40' : ''}>
                              <td className="py-2 px-3">
                                <input
                                  type="checkbox"
                                  disabled={hasErrors}
                                  checked={selectedExcelRows.has(row.rowNumber)}
                                  onChange={() =>
                                    setSelectedExcelRows((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(row.rowNumber)) next.delete(row.rowNumber);
                                      else next.add(row.rowNumber);
                                      return next;
                                    })
                                  }
                                  className="rounded border-slate-300 text-teal-700 disabled:opacity-40 disabled:cursor-not-allowed"
                                />
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-500">
                                #{row.rowNumber}
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-medium text-slate-900">
                                  {row.legalName || '—'}
                                </div>
                                <div className="text-slate-500 font-mono">
                                  {row.pan || 'No PAN'} · {row.primaryEmail || 'No email'}
                                </div>
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-700">
                                {row.gstRegistrations.map((g) => g.gstin).join(', ') || 'None'}
                              </td>
                              <td className="py-2 px-3">
                                {hasErrors ? (
                                  <span className="text-rose-700">
                                    {row.validationErrors.join(' · ')}
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 font-medium">Ready</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-200 bg-slate-50/60">
              <button
                type="button"
                onClick={() => setExcelModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={importingExcel || selectedExcelRows.size === 0}
                onClick={handleConfirmExcelImport}
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {importingExcel
                  ? 'Importing Clients...'
                  : `Import ${selectedExcelRows.size} Valid Client${selectedExcelRows.size === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: RUN / RECORD RECONCILIATION */}
      {reconModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Run & Log GST Reconciliation · FY {selectedFy}
                </h3>
                <p className="text-xs text-slate-500">
                  Compute match variances from imported GST batches or record a manual audit sign-off.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReconModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveReconciliation} noValidate className="p-6 space-y-4">
              {reconErrors.form && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {reconErrors.form}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    GST Client *
                  </label>
                  <select
                    value={reconClientId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setReconClientId(nextId);
                      const cl = activeClients.find((c) => c.id === nextId);
                      setReconGstin(cl?.gstRegistrations?.[0]?.gstin || '');
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="">Select client...</option>
                    {activeClients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.legalName || c.name}
                      </option>
                    ))}
                  </select>
                  {reconErrors.clientId && (
                    <p className="text-xs text-rose-600 mt-1">{reconErrors.clientId}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    GSTIN
                  </label>
                  <select
                    value={reconGstin}
                    onChange={(e) => setReconGstin(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="">All Client GSTINs</option>
                    {(selectedReconClient?.gstRegistrations || []).map((r) => (
                      <option key={r.gstin} value={r.gstin}>
                        {r.gstin} ({r.state})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Return Period *
                  </label>
                  <select
                    value={reconPeriod}
                    onChange={(e) => setReconPeriod(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {MONTHS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Reconciliation Type
                  </label>
                  <select
                    value={reconType}
                    onChange={(e) =>
                      setReconType(e.target.value as GstReconciliationRun['reconciliationType'])
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {RECONCILIATION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-teal-50/70 border border-teal-200">
                <span className="text-xs text-teal-900">
                  Pull totals & sample invoice matches from imported GST batches for this period.
                </span>
                <button
                  type="button"
                  disabled={!reconClientId}
                  onClick={handleAutoComputeRecon}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Auto-Compute from Imports
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Matched</label>
                  <input
                    type="number"
                    min={0}
                    value={reconMatched}
                    onChange={(e) => setReconMatched(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Mismatched</label>
                  <input
                    type="number"
                    min={0}
                    value={reconMismatched}
                    onChange={(e) => setReconMismatched(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Missing in Books
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={reconMissingBooks}
                    onChange={(e) => setReconMissingBooks(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Missing in Portal
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={reconMissingPortal}
                    onChange={(e) => setReconMissingPortal(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Taxable Variance (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={reconTaxableVar}
                    onChange={(e) => setReconTaxableVar(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    ITC Variance (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={reconItcVar}
                    onChange={(e) => setReconItcVar(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Status</label>
                  <select
                    value={reconStatus}
                    onChange={(e) =>
                      setReconStatus(e.target.value as GstReconciliationRun['status'])
                    }
                    className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white"
                  >
                    <option value="reconciled">Reconciled</option>
                    <option value="in_review">In Review</option>
                    <option value="action_required">Action Required</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Summary Note
                </label>
                <textarea
                  rows={2}
                  value={reconSummary}
                  onChange={(e) => setReconSummary(e.target.value)}
                  placeholder="Observation on supplier non-filings, timing differences, or credit notes..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setReconModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRecon}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {savingRecon ? 'Saving...' : 'Save Reconciliation Run'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
