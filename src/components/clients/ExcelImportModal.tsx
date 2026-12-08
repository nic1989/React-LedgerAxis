import React, { useMemo, useState } from 'react';
import { X, Download, Upload, AlertTriangle, CheckCircle2 } from 'lucide-react';
import {
  downloadClientExcelTemplate,
  parseClientExcelImport,
  type ImportedExcelClientRow,
} from '../../lib/api';
import { detectClientDuplicates } from '../../lib/formatters';
import { CA_MANAGERS, type Client } from '../../types';

interface ExcelImportModalProps {
  existingClients: Client[];
  onClose: () => void;
  onImportClients: (
    clients: Array<
      Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'portalAccessToken' | 'portalUserEmails'>
    >
  ) => Promise<void>;
}

export function ExcelImportModal({
  existingClients,
  onClose,
  onImportClients,
}: ExcelImportModalProps) {
  const [rows, setRows] = useState<ImportedExcelClientRow[]>([]);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');

  const analyzedRows = useMemo(() => {
    const seenPan = new Set<string>();
    const seenEmail = new Set<string>();
    const seenGstin = new Set<string>();

    return rows.map((row) => {
      const reasons: string[] = [];
      if (!row.name) reasons.push('Missing client name');
      if (!row.primaryEmail || !row.primaryEmail.includes('@')) reasons.push('Invalid email');

      const existingDups = detectClientDuplicates(
        {
          pan: row.pan,
          cin: row.cin,
          primaryEmail: row.primaryEmail,
          gstins: row.gstin ? [row.gstin] : [],
        },
        existingClients
      );
      for (const d of existingDups) {
        reasons.push(`Matches existing ${d.clientName} (${d.field}: ${d.value})`);
      }

      if (row.pan && seenPan.has(row.pan)) reasons.push(`Duplicate PAN in sheet (${row.pan})`);
      if (row.primaryEmail && seenEmail.has(row.primaryEmail))
        reasons.push(`Duplicate email in sheet (${row.primaryEmail})`);
      if (row.gstin && seenGstin.has(row.gstin)) reasons.push(`Duplicate GSTIN in sheet (${row.gstin})`);

      if (row.pan) seenPan.add(row.pan);
      if (row.primaryEmail) seenEmail.add(row.primaryEmail);
      if (row.gstin) seenGstin.add(row.gstin);

      const isInvalid = !row.name || !row.primaryEmail.includes('@');
      const isDuplicate = existingDups.length > 0 || reasons.some((r) => r.startsWith('Duplicate '));

      return { row, reasons, isInvalid, isDuplicate };
    });
  }, [rows, existingClients]);

  const readyRows = analyzedRows.filter((r) => !r.isInvalid && (!skipDuplicates || !r.isDuplicate));
  const duplicateCount = analyzedRows.filter((r) => r.isDuplicate).length;

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setFileName(file.name);
    setParsing(true);
    try {
      const result = await parseClientExcelImport(file);
      setRows(result.rows);
      if (result.rows.length === 0) {
        setError('Spreadsheet appears empty. Please check the column headers against the template.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse spreadsheet.');
    } finally {
      setParsing(false);
    }
  };

  const handleCommit = async () => {
    if (readyRows.length === 0) return;
    setImporting(true);
    setError('');
    try {
      const payloads = readyRows.map(({ row }, i) => {
        const caObj = CA_MANAGERS.find((m) => m.name.toLowerCase() === row.responsibleCaName.toLowerCase());
        return {
          clientCode: `LA-2026-${String(existingClients.length + i + 1).padStart(3, '0')}`,
          name: row.name,
          entityType: row.entityType,
          category: row.category,
          status: 'active' as const,
          pan: row.pan,
          tan: row.tan,
          cin: row.cin,
          otherRegistrations: '',
          gstRegistrations: row.gstin
            ? [
                {
                  gstin: row.gstin,
                  state: row.state || 'Maharashtra',
                  registrationType: 'Regular' as const,
                  frequency: 'Monthly' as const,
                  active: true,
                },
              ]
            : [],
          primaryEmail: row.primaryEmail,
          phone: row.phone,
          address: '',
          city: row.city,
          state: row.state || 'Maharashtra',
          responsibleCaName: row.responsibleCaName || CA_MANAGERS[0].name,
          responsibleCaEmail: caObj?.email || CA_MANAGERS[0].email,
          authorizedReps: [],
          portalUsers: [
            {
              name: row.name,
              email: row.primaryEmail,
              role: 'Primary Owner' as const,
              active: true,
            },
          ],
          fyRecords: [
            {
              fy: '2026-27',
              itrStatus: 'Pending' as const,
              gstStatus: row.gstin ? ('Regular' as const) : ('Not Applicable' as const),
              tdsStatus: 'Pending' as const,
              auditApplicable: row.entityType === 'Company',
              rocStatus: row.entityType === 'Company' || row.entityType === 'LLP' ? ('Pending' as const) : ('Not Applicable' as const),
              turnoverBand: '',
            },
          ],
          notes: row.notes,
          instructions: '',
        };
      });

      await onImportClients(payloads);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk import failed.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Bulk Import Clients from Excel</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload an .xlsx, .xls, or .csv sheet with automatic PAN, GSTIN, CIN, and Email duplicate detection.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 flex-1 overflow-y-auto space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 p-4 bg-slate-50 border border-slate-200 rounded-md">
            <div>
              <p className="text-sm font-medium text-slate-900">Step 1: Download standard Excel template</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Includes columns for Entity Type, Category, PAN, TAN, CIN, GSTIN, Email, and Responsible CA.
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadClientExcelTemplate().catch((err) => setError(err.message))}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              Download Template (.xlsx)
            </button>
          </div>

          <div>
            <label className="block border border-dashed border-slate-300 rounded-md p-6 text-center hover:border-teal-600 transition-colors cursor-pointer bg-white">
              <Upload className="w-6 h-6 text-slate-400 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-800">
                {parsing ? 'Reading spreadsheet...' : fileName || 'Click to select Excel (.xlsx / .xls) or CSV file'}
              </p>
              <p className="text-xs text-slate-500 mt-1">Up to 200 client rows per batch</p>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileSelect}
                className="hidden"
              />
            </label>
          </div>

          {error && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">
              {error}
            </div>
          )}

          {analyzedRows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs text-slate-600">
                  <span>Parsed <strong className="text-slate-900">{analyzedRows.length}</strong> rows</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-700 font-medium">{readyRows.length} ready to import</span>
                  {duplicateCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-700 font-medium">{duplicateCount} duplicate(s) flagged</span>
                    </>
                  )}
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  Automatically skip detected duplicates
                </label>
              </div>

              <div className="border border-slate-200 rounded-md overflow-x-auto max-h-64">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 px-3">Row</th>
                      <th className="py-2 px-3">Client Name</th>
                      <th className="py-2 px-3">PAN / GSTIN</th>
                      <th className="py-2 px-3">Email</th>
                      <th className="py-2 px-3">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analyzedRows.map(({ row, reasons, isInvalid, isDuplicate }) => (
                      <tr key={row.rowNumber} className={isInvalid || isDuplicate ? 'bg-amber-50/40' : ''}>
                        <td className="py-2 px-3 font-mono text-slate-500">{row.rowNumber}</td>
                        <td className="py-2 px-3 font-medium text-slate-900">
                          {row.name || '—'}
                          <div className="text-[11px] text-slate-500 font-normal">
                            {row.entityType} · {row.category}
                          </div>
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-700">
                          <div>{row.pan || '—'}</div>
                          {row.gstin && <div className="text-[11px] text-slate-500">{row.gstin}</div>}
                        </td>
                        <td className="py-2 px-3 text-slate-600">{row.primaryEmail || '—'}</td>
                        <td className="py-2 px-3">
                          {reasons.length === 0 ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Ready
                            </span>
                          ) : (
                            <div className="flex items-start gap-1 text-amber-800">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{reasons.join('; ')}</span>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-200 bg-slate-50/70">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={importing || readyRows.length === 0}
            onClick={handleCommit}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            {importing ? 'Importing...' : `Import ${readyRows.length} Client${readyRows.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
