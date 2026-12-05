import React, { useEffect, useState } from 'react';
import { BookOpen, Plus, Save, Trash2, X } from 'lucide-react';
import { chatsApi } from '../api/client';
import type { ChatContext, PinnedFact } from '../types';
import { ConfirmDialog } from './ConfirmDialog';

interface ContextBinderDrawerProps {
  chatId: string;
  initialContext: ChatContext;
  onClose: () => void;
  onSaved: (next: ChatContext) => void;
}

export const ContextBinderDrawer: React.FC<ContextBinderDrawerProps> = ({
  chatId,
  initialContext,
  onClose,
  onSaved,
}) => {
  const [scenario, setScenario] = useState(initialContext.scenario);
  const [facts, setFacts] = useState<PinnedFact[]>(initialContext.pinned_facts);
  const [notes, setNotes] = useState(initialContext.reference_notes);
  const [newLabel, setNewLabel] = useState('');
  const [newValue, setNewValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [confirmFact, setConfirmFact] = useState<PinnedFact | null>(null);

  useEffect(() => {
    setScenario(initialContext.scenario);
    setFacts(initialContext.pinned_facts);
    setNotes(initialContext.reference_notes);
  }, [initialContext]);

  function addFact() {
    if (!newLabel.trim() || !newValue.trim()) return;
    setFacts((prev) => [
      ...prev,
      { id: crypto.randomUUID(), label: newLabel.trim(), value: newValue.trim() },
    ]);
    setNewLabel('');
    setNewValue('');
  }

  function removeFact(id: string) {
    setFacts((prev) => prev.filter((f) => f.id !== id));
  }

  async function handleSave() {
    setSaving(true);
    setStatus(null);
    try {
      const res = await chatsApi.saveContext(chatId, {
        scenario,
        pinned_facts: facts,
        reference_notes: notes,
      });
      onSaved(res.context);
      setStatus('Bound context saved to this chat.');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Failed to save context.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-y-0 right-0 z-40 w-full max-w-md bg-[#111b21] border-l border-[#2a3942] shadow-2xl flex flex-col">
      <div className="px-5 py-4 bg-[#202c33] border-b border-[#2a3942] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BookOpen className="w-5 h-5 text-[#00a884]" />
          <div>
            <h3 className="text-sm font-bold text-[#e9edef]">Contact & Context Info</h3>
            <p className="text-[11px] text-[#8696a0]">
              Remembered across every reply in this chat
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        <div>
          <label className="block text-xs font-semibold text-slate-200 mb-1.5">
            Scenario / Shared Setting
          </label>
          <textarea
            rows={3}
            value={scenario}
            onChange={(e) => setScenario(e.target.value)}
            placeholder="Example: We are sharing shelter under an awning during a Tokyo downpour after a concert."
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-200 mb-1.5">
            Pinned Memory Facts
          </label>
          <div className="space-y-2 mb-3">
            {facts.length === 0 ? (
              <div className="text-xs text-slate-500 italic">No pinned facts yet.</div>
            ) : (
              facts.map((fact) => (
                <div
                  key={fact.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-indigo-300">{fact.label}:</span>{' '}
                    <span className="text-slate-200">{fact.value}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmFact(fact)}
                    className="p-1 text-slate-500 hover:text-rose-400 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="grid grid-cols-5 gap-2">
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Key (e.g. Pet)"
              className="col-span-2 px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
            <input
              type="text"
              value={newValue}
              onChange={(e) => setNewValue(e.target.value)}
              placeholder="Value (e.g. Husky named Sky)"
              className="col-span-2 px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              onClick={addFact}
              className="flex items-center justify-center rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white"
              title="Pin Fact"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-200 mb-1.5">
            Reference Notes / Backstory
          </label>
          <textarea
            rows={5}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Paste notes, character lore, or project context that the AI should remember..."
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>

        {status && (
          <div className="px-3 py-2 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs">
            {status}
          </div>
        )}
      </div>

      <div className="p-4 border-t border-slate-800 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-xl text-xs font-medium bg-slate-800 text-slate-300 hover:text-white"
        >
          Close
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-[#00a884] hover:bg-[#029070] text-[#111b21] disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving...' : 'Save Context'}
        </button>
      </div>

      {confirmFact && (
        <ConfirmDialog
          title="Delete Pinned Fact?"
          message={`Remove "${confirmFact.label}: ${confirmFact.value}" from this chat context?`}
          confirmLabel="Yes, Delete"
          cancelLabel="No"
          onConfirm={() => {
            removeFact(confirmFact.id);
            setConfirmFact(null);
          }}
          onCancel={() => setConfirmFact(null)}
        />
      )}
    </div>
  );
};
