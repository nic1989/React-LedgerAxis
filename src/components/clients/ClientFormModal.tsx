import React, { useMemo, useState } from 'react';
import { X, Plus, Trash2, AlertTriangle } from 'lucide-react';
import {
  CA_MANAGERS,
  CLIENT_CATEGORIES,
  ENTITY_TYPES,
  FINANCIAL_YEARS,
  type AuthorizedRepresentative,
  type Client,
  type ClientCategory,
  type EntityType,
  type FinancialYearRecord,
  type GstRegistration,
  type PortalUser,
} from '../../types';
import { detectClientDuplicates } from '../../lib/formatters';
import {
  validateEmail,
  validateOptionalCinOrLlpin,
  validateOptionalGstin,
  validateOptionalPan,
  validateOptionalPhone,
  validateOptionalTan,
} from '../../lib/validators';

interface ClientFormModalProps {
  existingClients: Client[];
  initialClient?: Client | null;
  onClose: () => void;
  onSave: (
    payload: Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'portalAccessToken' | 'portalUserEmails'>,
    editingId?: string
  ) => Promise<void>;
}

type ModalTab = 'profile' | 'registrations' | 'people' | 'fy' | 'notes';

export function ClientFormModal({
  existingClients,
  initialClient,
  onClose,
  onSave,
}: ClientFormModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('profile');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [clientCode, setClientCode] = useState(
    initialClient?.clientCode || `LA-2026-${String(existingClients.length + 1).padStart(3, '0')}`
  );
  const [name, setName] = useState(initialClient?.name || '');
  const [entityType, setEntityType] = useState<EntityType>(initialClient?.entityType || 'Company');
  const [category, setCategory] = useState<ClientCategory>(initialClient?.category || 'Company');
  const [status, setStatus] = useState<'active' | 'archived'>(initialClient?.status || 'active');
  const [primaryEmail, setPrimaryEmail] = useState(initialClient?.primaryEmail || '');
  const [phone, setPhone] = useState(initialClient?.phone || '');
  const [address, setAddress] = useState(initialClient?.address || '');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [city, setCity] = useState(initialClient?.city || '');
  const [stateName, setStateName] = useState(initialClient?.state || 'Maharashtra');
  const [responsibleCaName, setResponsibleCaName] = useState(
    initialClient?.responsibleCaName || CA_MANAGERS[0].name
  );
  const [responsibleCaEmail, setResponsibleCaEmail] = useState(
    initialClient?.responsibleCaEmail || CA_MANAGERS[0].email
  );

  // Statutory Registrations
  const [pan, setPan] = useState(initialClient?.pan || '');
  const [tan, setTan] = useState(initialClient?.tan || '');
  const [cin, setCin] = useState(initialClient?.cin || '');
  const [otherRegistrations, setOtherRegistrations] = useState(initialClient?.otherRegistrations || '');
  const [gstRegistrations, setGstRegistrations] = useState<GstRegistration[]>(
    initialClient?.gstRegistrations || []
  );

  // People & Multi-User Portal
  const [authorizedReps, setAuthorizedReps] = useState<AuthorizedRepresentative[]>(
    initialClient?.authorizedReps || []
  );
  const [portalUsers, setPortalUsers] = useState<PortalUser[]>(initialClient?.portalUsers || []);

  // FY Records
  const [fyRecords, setFyRecords] = useState<FinancialYearRecord[]>(
    initialClient?.fyRecords && initialClient.fyRecords.length > 0
      ? initialClient.fyRecords
      : [
          {
            fy: '2026-27',
            itrStatus: 'Pending',
            gstStatus: 'Regular',
            tdsStatus: 'Pending',
            auditApplicable: false,
            rocStatus: 'Not Applicable',
            turnoverBand: '',
          },
        ]
  );

  // Notes & Instructions
  const [notes, setNotes] = useState(initialClient?.notes || '');
  const [instructions, setInstructions] = useState(initialClient?.instructions || '');

  // Live Duplicate Client Detection
  const duplicateMatches = useMemo(
    () =>
      detectClientDuplicates(
        {
          id: initialClient?.id,
          pan,
          cin,
          primaryEmail,
          gstins: gstRegistrations.map((g) => g.gstin),
        },
        existingClients
      ),
    [initialClient?.id, pan, cin, primaryEmail, gstRegistrations, existingClients]
  );

  const handleCaChange = (selectedName: string) => {
    setResponsibleCaName(selectedName);
    const found = CA_MANAGERS.find((m) => m.name === selectedName);
    if (found) setResponsibleCaEmail(found.email);
  };

  const addGstRow = () => {
    if (gstRegistrations.length >= 20) return;
    setGstRegistrations([
      ...gstRegistrations,
      { gstin: '', state: stateName || 'Maharashtra', registrationType: 'Regular', frequency: 'Monthly', active: true },
    ]);
  };

  const addRepRow = () => {
    if (authorizedReps.length >= 15) return;
    setAuthorizedReps([
      ...authorizedReps,
      { name: '', designation: 'Director', email: '', phone: '', din: '' },
    ]);
  };

  const addPortalUserRow = () => {
    if (portalUsers.length >= 20) return;
    setPortalUsers([
      ...portalUsers,
      { name: '', email: '', role: 'Finance Manager', active: true },
    ]);
  };

  const addFyRecord = () => {
    const existingFys = new Set(fyRecords.map((f) => f.fy));
    const nextFy = FINANCIAL_YEARS.find((fy) => !existingFys.has(fy)) || '2023-24';
    if (fyRecords.length >= 10) return;
    setFyRecords([
      ...fyRecords,
      {
        fy: nextFy,
        itrStatus: 'Pending',
        gstStatus: 'Regular',
        tdsStatus: 'Not Applicable',
        auditApplicable: false,
        rocStatus: 'Not Applicable',
        turnoverBand: '',
      },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const nextFieldErrors: Record<string, string> = {};

    if (!name.trim() || name.trim().length < 2) {
      nextFieldErrors.name = 'Client / business name must be at least 2 characters.';
    }
    const emailErr = validateEmail(primaryEmail);
    if (emailErr) nextFieldErrors.primaryEmail = emailErr;

    const phoneErr = validateOptionalPhone(phone);
    if (phoneErr) nextFieldErrors.phone = phoneErr;

    if (responsibleCaEmail.trim()) {
      const caEmailErr = validateEmail(responsibleCaEmail);
      if (caEmailErr) nextFieldErrors.responsibleCaEmail = caEmailErr;
    }

    const panErr = validateOptionalPan(pan);
    if (panErr) nextFieldErrors.pan = panErr;

    const tanErr = validateOptionalTan(tan);
    if (tanErr) nextFieldErrors.tan = tanErr;

    const cinErr = validateOptionalCinOrLlpin(cin);
    if (cinErr) nextFieldErrors.cin = cinErr;

    gstRegistrations.forEach((g, idx) => {
      if (g.gstin.trim()) {
        const gErr = validateOptionalGstin(g.gstin);
        if (gErr) nextFieldErrors[`gstin_${idx}`] = gErr;
      }
    });

    authorizedReps.forEach((rep, idx) => {
      if (rep.email.trim()) {
        const rErr = validateEmail(rep.email);
        if (rErr) nextFieldErrors[`rep_email_${idx}`] = rErr;
      }
    });

    portalUsers.forEach((pu, idx) => {
      if (pu.email.trim()) {
        const pErr = validateEmail(pu.email);
        if (pErr) nextFieldErrors[`portal_email_${idx}`] = pErr;
      }
    });

    setFieldErrors(nextFieldErrors);

    if (Object.keys(nextFieldErrors).length > 0) {
      const firstKey = Object.keys(nextFieldErrors)[0];
      setError(nextFieldErrors[firstKey]);
      if (['name', 'primaryEmail', 'phone', 'responsibleCaEmail'].includes(firstKey)) {
        setActiveTab('profile');
      } else if (['pan', 'tan', 'cin'].includes(firstKey) || firstKey.startsWith('gstin_')) {
        setActiveTab('registrations');
      } else if (firstKey.startsWith('rep_') || firstKey.startsWith('portal_')) {
        setActiveTab('people');
      }
      return;
    }

    setSaving(true);
    try {
      const cleanedGst = gstRegistrations
        .map((g) => ({ ...g, gstin: g.gstin.trim().toUpperCase() }))
        .filter((g) => g.gstin.length > 0);
      const cleanedReps = authorizedReps.filter((r) => r.name.trim().length > 0);
      const cleanedPortalUsers = portalUsers
        .map((u) => ({ ...u, email: u.email.trim().toLowerCase() }))
        .filter((u) => u.email.includes('@'));

      if (cleanedPortalUsers.length === 0) {
        cleanedPortalUsers.push({
          name: name.trim(),
          email: primaryEmail.trim().toLowerCase(),
          role: 'Primary Owner',
          active: true,
        });
      }

      await onSave(
        {
          clientCode: clientCode.trim() || `LA-${Date.now().toString().slice(-4)}`,
          name: name.trim(),
          entityType,
          category,
          status,
          pan: pan.trim().toUpperCase(),
          tan: tan.trim().toUpperCase(),
          cin: cin.trim().toUpperCase(),
          otherRegistrations: otherRegistrations.trim(),
          gstRegistrations: cleanedGst,
          primaryEmail: primaryEmail.trim().toLowerCase(),
          phone: phone.trim(),
          address: address.trim(),
          city: city.trim(),
          state: stateName.trim(),
          responsibleCaName,
          responsibleCaEmail,
          authorizedReps: cleanedReps,
          portalUsers: cleanedPortalUsers,
          fyRecords,
          notes: notes.trim(),
          instructions: instructions.trim(),
        },
        initialClient?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save client.');
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{ id: ModalTab; label: string }> = [
    { id: 'profile', label: 'Profile & Contact' },
    { id: 'registrations', label: `Registrations & GST (${gstRegistrations.length})` },
    { id: 'people', label: `Reps & Portal Users (${portalUsers.length})` },
    { id: 'fy', label: `FY Records (${fyRecords.length})` },
    { id: 'notes', label: 'Notes & Instructions' },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {initialClient ? `Edit Client — ${initialClient.name}` : 'Add New Client'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Configure statutory profile, multi-state GSTINs, authorized representatives, and portal access.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Duplicate Warning Banner */}
        {duplicateMatches.length > 0 && (
          <div className="mx-6 mt-4 p-3.5 rounded-md bg-amber-50 border border-amber-200 flex items-start gap-3 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold mb-1">Potential duplicate client detected</p>
              <ul className="space-y-0.5">
                {duplicateMatches.map((m, idx) => (
                  <li key={idx}>
                    {m.field} <span className="font-mono font-medium">{m.value}</span> already belongs to{' '}
                    <strong>{m.clientName}</strong>.
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* Modal Section Tabs */}
        <div className="flex items-center gap-1 px-6 pt-4 border-b border-slate-200 overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === tab.id
                  ? 'border-teal-700 text-teal-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">
              {error}
            </div>
          )}

          {activeTab === 'profile' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Client / Business Name *</label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Meridian Precision Engineering Pvt Ltd"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Client Code</label>
                  <input
                    type="text"
                    maxLength={32}
                    value={clientCode}
                    onChange={(e) => setClientCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'active' | 'archived')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="active">Active</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Entity Structure</label>
                <select
                  value={entityType}
                  onChange={(e) => setEntityType(e.target.value as EntityType)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  {ENTITY_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Client Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ClientCategory)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  {CLIENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Primary Email *</label>
                <input
                  type="email"
                  required
                  maxLength={160}
                  value={primaryEmail}
                  onChange={(e) => {
                    setPrimaryEmail(e.target.value);
                    if (fieldErrors.primaryEmail) setFieldErrors((p) => ({ ...p, primaryEmail: '' }));
                  }}
                  placeholder="finance@company.in"
                  className={`w-full px-3 py-2 text-sm border rounded-md focus:outline-none focus:ring-2 ${
                    fieldErrors.primaryEmail ? 'border-red-400 focus:ring-red-500' : 'border-slate-300 focus:ring-teal-600'
                  }`}
                />
                {fieldErrors.primaryEmail && (
                  <p className="mt-1 text-xs text-red-700">{fieldErrors.primaryEmail}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
                <input
                  type="text"
                  maxLength={32}
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: '' }));
                  }}
                  placeholder="+91 98201 00000"
                  className={`w-full px-3 py-2 text-sm font-mono border rounded-md focus:outline-none focus:ring-2 ${
                    fieldErrors.phone ? 'border-red-400 focus:ring-red-500' : 'border-slate-300 focus:ring-teal-600'
                  }`}
                />
                {fieldErrors.phone && (
                  <p className="mt-1 text-xs text-red-700">{fieldErrors.phone}</p>
                )}
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Registered Address</label>
                <input
                  type="text"
                  maxLength={400}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Building, street, industrial area"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                <input
                  type="text"
                  maxLength={80}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Mumbai"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">State / Jurisdiction</label>
                <input
                  type="text"
                  maxLength={80}
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  placeholder="Maharashtra"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Responsible CA / Relationship Manager</label>
                <select
                  value={responsibleCaName}
                  onChange={(e) => handleCaChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  {CA_MANAGERS.map((m) => (
                    <option key={m.name} value={m.name}>{m.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Responsible CA Email</label>
                <input
                  type="email"
                  maxLength={160}
                  value={responsibleCaEmail}
                  onChange={(e) => setResponsibleCaEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>
          )}

          {activeTab === 'registrations' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">PAN (10-char)</label>
                  <input
                    type="text"
                    maxLength={10}
                    value={pan}
                    onChange={(e) => {
                      setPan(e.target.value.toUpperCase());
                      if (fieldErrors.pan) setFieldErrors((p) => ({ ...p, pan: '' }));
                    }}
                    placeholder="AABCM4821K"
                    className={`w-full px-3 py-2 text-sm font-mono uppercase border rounded-md focus:outline-none focus:ring-2 ${
                      fieldErrors.pan ? 'border-red-400 focus:ring-red-500' : 'border-slate-300 focus:ring-teal-600'
                    }`}
                  />
                  {fieldErrors.pan && <p className="mt-1 text-xs text-red-700">{fieldErrors.pan}</p>}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">TAN (10-char)</label>
                  <input
                    type="text"
                    maxLength={10}
                    value={tan}
                    onChange={(e) => {
                      setTan(e.target.value.toUpperCase());
                      if (fieldErrors.tan) setFieldErrors((p) => ({ ...p, tan: '' }));
                    }}
                    placeholder="MUMM29481C"
                    className={`w-full px-3 py-2 text-sm font-mono uppercase border rounded-md focus:outline-none focus:ring-2 ${
                      fieldErrors.tan ? 'border-red-400 focus:ring-red-500' : 'border-slate-300 focus:ring-teal-600'
                    }`}
                  />
                  {fieldErrors.tan && <p className="mt-1 text-xs text-red-700">{fieldErrors.tan}</p>}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">CIN / LLPIN</label>
                  <input
                    type="text"
                    maxLength={21}
                    value={cin}
                    onChange={(e) => {
                      setCin(e.target.value.toUpperCase());
                      if (fieldErrors.cin) setFieldErrors((p) => ({ ...p, cin: '' }));
                    }}
                    placeholder="U28910MH2019PTC329481"
                    className={`w-full px-3 py-2 text-sm font-mono uppercase border rounded-md focus:outline-none focus:ring-2 ${
                      fieldErrors.cin ? 'border-red-400 focus:ring-red-500' : 'border-slate-300 focus:ring-teal-600'
                    }`}
                  />
                  {fieldErrors.cin && <p className="mt-1 text-xs text-red-700">{fieldErrors.cin}</p>}
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Other Registrations (UDYAM, IEC, DPIIT, FSSAI, PF/ESIC)
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={otherRegistrations}
                    onChange={(e) => setOtherRegistrations(e.target.value)}
                    placeholder="UDYAM-MH-19-0048291 · IEC 0319048219"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Multiple GST Registrations (GSTINs)</h3>
                    <p className="text-xs text-slate-500">Add branch or state-wise GSTINs linked under this single client.</p>
                  </div>
                  <button
                    type="button"
                    onClick={addGstRow}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 border border-teal-200 bg-teal-50/60 rounded-md hover:bg-teal-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add GSTIN
                  </button>
                </div>

                {gstRegistrations.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 border border-dashed border-slate-200 rounded-md text-center">
                    No GST registrations added. Click &ldquo;Add GSTIN&rdquo; if this client is GST-registered.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {gstRegistrations.map((gst, idx) => (
                      <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center pb-3 border-b border-slate-100 last:border-b-0">
                        <input
                          type="text"
                          value={gst.gstin}
                          onChange={(e) => {
                            const next = [...gstRegistrations];
                            next[idx] = { ...gst, gstin: e.target.value.toUpperCase().slice(0, 20) };
                            setGstRegistrations(next);
                          }}
                          placeholder="27AABCM4821K1Z5"
                          className="md:col-span-4 px-2.5 py-1.5 text-xs font-mono uppercase border border-slate-300 rounded-md"
                        />
                        <input
                          type="text"
                          value={gst.state}
                          onChange={(e) => {
                            const next = [...gstRegistrations];
                            next[idx] = { ...gst, state: e.target.value.slice(0, 60) };
                            setGstRegistrations(next);
                          }}
                          placeholder="State"
                          className="md:col-span-3 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                        />
                        <select
                          value={gst.registrationType}
                          onChange={(e) => {
                            const next = [...gstRegistrations];
                            next[idx] = { ...gst, registrationType: e.target.value as GstRegistration['registrationType'] };
                            setGstRegistrations(next);
                          }}
                          className="md:col-span-2 px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        >
                          <option value="Regular">Regular</option>
                          <option value="Composition">Composition</option>
                          <option value="ISD">ISD</option>
                          <option value="SEZ">SEZ</option>
                        </select>
                        <select
                          value={gst.frequency}
                          onChange={(e) => {
                            const next = [...gstRegistrations];
                            next[idx] = { ...gst, frequency: e.target.value as GstRegistration['frequency'] };
                            setGstRegistrations(next);
                          }}
                          className="md:col-span-2 px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        >
                          <option value="Monthly">Monthly</option>
                          <option value="Quarterly (QRMP)">Quarterly (QRMP)</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setGstRegistrations(gstRegistrations.filter((_, i) => i !== idx))}
                          aria-label="Remove GSTIN"
                          className="md:col-span-1 p-1.5 text-slate-400 hover:text-red-700 justify-self-end cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'people' && (
            <div className="space-y-6">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Authorized Representatives</h3>
                    <p className="text-xs text-slate-500">Directors, Designated Partners, Proprietors, or Signatories.</p>
                  </div>
                  <button
                    type="button"
                    onClick={addRepRow}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 border border-teal-200 bg-teal-50/60 rounded-md hover:bg-teal-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Representative
                  </button>
                </div>

                {authorizedReps.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3 border border-dashed border-slate-200 rounded-md text-center">
                    No authorized representatives added yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {authorizedReps.map((rep, idx) => (
                      <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={rep.name}
                          onChange={(e) => {
                            const next = [...authorizedReps];
                            next[idx] = { ...rep, name: e.target.value };
                            setAuthorizedReps(next);
                          }}
                          placeholder="Full Name"
                          className="md:col-span-3 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                        />
                        <input
                          type="text"
                          value={rep.designation}
                          onChange={(e) => {
                            const next = [...authorizedReps];
                            next[idx] = { ...rep, designation: e.target.value };
                            setAuthorizedReps(next);
                          }}
                          placeholder="Designation"
                          className="md:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                        />
                        <input
                          type="email"
                          value={rep.email}
                          onChange={(e) => {
                            const next = [...authorizedReps];
                            next[idx] = { ...rep, email: e.target.value };
                            setAuthorizedReps(next);
                          }}
                          placeholder="Email"
                          className="md:col-span-3 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                        />
                        <input
                          type="text"
                          value={rep.phone}
                          onChange={(e) => {
                            const next = [...authorizedReps];
                            next[idx] = { ...rep, phone: e.target.value };
                            setAuthorizedReps(next);
                          }}
                          placeholder="Phone"
                          className="md:col-span-2 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                        />
                        <input
                          type="text"
                          value={rep.din}
                          onChange={(e) => {
                            const next = [...authorizedReps];
                            next[idx] = { ...rep, din: e.target.value };
                            setAuthorizedReps(next);
                          }}
                          placeholder="DIN"
                          className="md:col-span-1 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                        />
                        <button
                          type="button"
                          onClick={() => setAuthorizedReps(authorizedReps.filter((_, i) => i !== idx))}
                          className="md:col-span-1 p-1.5 text-slate-400 hover:text-red-700 justify-self-end cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-slate-200">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Client Portal Users (Multi-User Access)</h3>
                    <p className="text-xs text-slate-500">
                      Grant multiple finance or leadership team members login access to this client&apos;s self-service portal.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addPortalUserRow}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 border border-teal-200 bg-teal-50/60 rounded-md hover:bg-teal-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Portal User
                  </button>
                </div>

                {portalUsers.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3 border border-dashed border-slate-200 rounded-md text-center">
                    Primary email will be added automatically as Primary Owner if left empty.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {portalUsers.map((pu, idx) => (
                      <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={pu.name}
                          onChange={(e) => {
                            const next = [...portalUsers];
                            next[idx] = { ...pu, name: e.target.value };
                            setPortalUsers(next);
                          }}
                          placeholder="User Name"
                          className="md:col-span-3 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                        />
                        <input
                          type="email"
                          value={pu.email}
                          onChange={(e) => {
                            const next = [...portalUsers];
                            next[idx] = { ...pu, email: e.target.value };
                            setPortalUsers(next);
                          }}
                          placeholder="Google Login Email"
                          className="md:col-span-4 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                        />
                        <select
                          value={pu.role}
                          onChange={(e) => {
                            const next = [...portalUsers];
                            next[idx] = { ...pu, role: e.target.value as PortalUser['role'] };
                            setPortalUsers(next);
                          }}
                          className="md:col-span-3 px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                        >
                          <option value="Primary Owner">Primary Owner</option>
                          <option value="Director">Director</option>
                          <option value="Finance Manager">Finance Manager</option>
                          <option value="Accountant">Accountant</option>
                        </select>
                        <label className="md:col-span-1 flex items-center gap-1 text-xs text-slate-600">
                          <input
                            type="checkbox"
                            checked={pu.active}
                            onChange={(e) => {
                              const next = [...portalUsers];
                              next[idx] = { ...pu, active: e.target.checked };
                              setPortalUsers(next);
                            }}
                          />
                          On
                        </label>
                        <button
                          type="button"
                          onClick={() => setPortalUsers(portalUsers.filter((_, i) => i !== idx))}
                          className="md:col-span-1 p-1.5 text-slate-400 hover:text-red-700 justify-self-end cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'fy' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Financial Year-Wise Compliance Records</h3>
                  <p className="text-xs text-slate-500">Track annual ITR, GST, TDS, Tax Audit, and ROC applicability per financial year.</p>
                </div>
                <button
                  type="button"
                  onClick={addFyRecord}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 border border-teal-200 bg-teal-50/60 rounded-md hover:bg-teal-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Financial Year
                </button>
              </div>

              <div className="space-y-3">
                {fyRecords.map((rec, idx) => (
                  <div key={idx} className="grid grid-cols-2 md:grid-cols-12 gap-2 items-center pb-3 border-b border-slate-100">
                    <select
                      value={rec.fy}
                      onChange={(e) => {
                        const next = [...fyRecords];
                        next[idx] = { ...rec, fy: e.target.value };
                        setFyRecords(next);
                      }}
                      className="md:col-span-2 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                    >
                      {FINANCIAL_YEARS.map((fy) => (
                        <option key={fy} value={fy}>FY {fy}</option>
                      ))}
                    </select>
                    <select
                      value={rec.itrStatus}
                      onChange={(e) => {
                        const next = [...fyRecords];
                        next[idx] = { ...rec, itrStatus: e.target.value as FinancialYearRecord['itrStatus'] };
                        setFyRecords(next);
                      }}
                      className="md:col-span-2 px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      <option value="Pending">ITR: Pending</option>
                      <option value="In Progress">ITR: In Progress</option>
                      <option value="Filed">ITR: Filed</option>
                      <option value="Not Applicable">ITR: N/A</option>
                    </select>
                    <select
                      value={rec.gstStatus}
                      onChange={(e) => {
                        const next = [...fyRecords];
                        next[idx] = { ...rec, gstStatus: e.target.value as FinancialYearRecord['gstStatus'] };
                        setFyRecords(next);
                      }}
                      className="md:col-span-2 px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      <option value="Regular">GST: Regular</option>
                      <option value="Pending">GST: Pending</option>
                      <option value="Reconciled">GST: Reconciled</option>
                      <option value="Not Applicable">GST: N/A</option>
                    </select>
                    <select
                      value={rec.rocStatus}
                      onChange={(e) => {
                        const next = [...fyRecords];
                        next[idx] = { ...rec, rocStatus: e.target.value as FinancialYearRecord['rocStatus'] };
                        setFyRecords(next);
                      }}
                      className="md:col-span-2 px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      <option value="Pending">ROC: Pending</option>
                      <option value="Filed">ROC: Filed</option>
                      <option value="Not Applicable">ROC: N/A</option>
                    </select>
                    <input
                      type="text"
                      value={rec.turnoverBand}
                      onChange={(e) => {
                        const next = [...fyRecords];
                        next[idx] = { ...rec, turnoverBand: e.target.value };
                        setFyRecords(next);
                      }}
                      placeholder="Turnover (e.g. ₹12 Cr)"
                      className="md:col-span-2 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                    />
                    <label className="md:col-span-1 flex items-center gap-1 text-xs text-slate-600 whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={rec.auditApplicable}
                        onChange={(e) => {
                          const next = [...fyRecords];
                          next[idx] = { ...rec, auditApplicable: e.target.checked };
                          setFyRecords(next);
                        }}
                      />
                      Audit
                    </label>
                    <button
                      type="button"
                      onClick={() => setFyRecords(fyRecords.filter((_, i) => i !== idx))}
                      className="md:col-span-1 p-1.5 text-slate-400 hover:text-red-700 justify-self-end cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'notes' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Internal Practice Notes</label>
                <textarea
                  rows={4}
                  maxLength={2000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Key engagement notes, industry specifics, tax risk areas..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Standing Filing & Handling Instructions</label>
                <textarea
                  rows={4}
                  maxLength={2000}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Approval rules, partner sign-off prerequisites, preferred communication cadence..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>
          )}
        </form>

        <div className="flex items-center justify-between px-6 py-4 border-t border-slate-200 bg-slate-50/70">
          <span className="text-xs text-slate-500">
            {duplicateMatches.length > 0
              ? `${duplicateMatches.length} duplicate warning(s) detected`
              : 'All statutory fields validated'}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {saving ? 'Saving...' : initialClient ? 'Save Changes' : 'Create Client'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
