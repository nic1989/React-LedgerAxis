import React, { useState } from 'react';
import { X, Plus, Trash2 } from 'lucide-react';
import {
  REQUEST_CATEGORIES,
  type RequestCategory,
  type TemplateChecklistItem,
} from '../../types';

interface TemplateModalProps {
  onClose: () => void;
  onSave: (payload: {
    name: string;
    category: RequestCategory;
    description: string;
    isSystem: boolean;
    items: TemplateChecklistItem[];
  }) => Promise<void>;
}

export function TemplateModal({ onClose, onSave }: TemplateModalProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<RequestCategory>('Custom');
  const [description, setDescription] = useState('');
  const [items, setItems] = useState<TemplateChecklistItem[]>([
    { title: '', docType: 'Supporting Document', required: true, instructions: '' },
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Template name is required.');
      return;
    }
    const cleanItems = items.filter((i) => i.title.trim().length > 0);
    if (cleanItems.length === 0) {
      setError('Add at least one document item.');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        category,
        description: description.trim(),
        isSystem: false,
        items: cleanItems,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save template.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">New Custom Document Request Template</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Save reusable checklists for FEMA, Transfer Pricing, Bank CMA, or Startup Due Diligence.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Template Name *</label>
              <input
                type="text"
                required
                maxLength={160}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Startup Seed Round Financial Due Diligence"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as RequestCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                {REQUEST_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <input
              type="text"
              maxLength={600}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="When should team members use this checklist?"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div className="pt-3 border-t border-slate-200">
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-sm font-semibold text-slate-900">Checklist Items</h3>
              <button
                type="button"
                onClick={() =>
                  setItems([...items, { title: '', docType: 'Supporting Document', required: true, instructions: '' }])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Row
              </button>
            </div>

            <div className="space-y-2.5">
              {items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, title: e.target.value };
                      setItems(next);
                    }}
                    placeholder="Document title"
                    className="col-span-6 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                  />
                  <input
                    type="text"
                    value={item.docType}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, docType: e.target.value };
                      setItems(next);
                    }}
                    placeholder="Type"
                    className="col-span-3 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                  />
                  <label className="col-span-2 flex items-center gap-1 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={item.required}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx] = { ...item, required: e.target.checked };
                        setItems(next);
                      }}
                    />
                    Required
                  </label>
                  <button
                    type="button"
                    onClick={() => setItems(items.filter((_, i) => i !== idx))}
                    className="col-span-1 p-1.5 text-slate-400 hover:text-red-700 justify-self-end cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </form>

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
            disabled={saving}
            onClick={handleSubmit}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Template'}
          </button>
        </div>
      </div>
    </div>
  );
}
