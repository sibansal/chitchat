import React, { useEffect, useState } from 'react';
import {
  Dices,
  Eye,
  Lock,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { chatsApi, personasApi } from '../api/client';
import type { ChatMode, ChatSummary, Gender, Persona } from '../types';
import { getUserPersonaDp, resetUserPersonaDp, subscribeDpUpdates } from '../utils/dpCache';
import { ConfirmDialog } from './ConfirmDialog';
import { PersonaAvatar } from './PersonaAvatar';

interface PersonaPickerProps {
  userId: string;
  userGender: Gender;
  onClose?: () => void;
  onChatCreated: (chat: ChatSummary) => void;
}

const GENDER_LABEL: Record<Gender, string> = {
  woman: 'Woman (Men matched)',
  man: 'Man (Women matched)',
  trans: 'Trans (Men shown by default)',
  non_binary: 'Non-binary (All)',
  prefer_not_to_say: 'All Genders',
};

const COLOR_SWATCHES = ['#f59e0b', '#38bdf8', '#10b981', '#f43f5e', '#ec4899', '#a855f7', '#6366f1'];

export const PersonaPicker: React.FC<PersonaPickerProps> = ({
  userId,
  userGender,
  onClose,
  onChatCreated,
}) => {
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [mode, setMode] = useState<ChatMode>('censored');
  const [scenario, setScenario] = useState('');
  const [loading, setLoading] = useState(true);
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setDpTick] = useState(0);

  const [createMode, setCreateMode] = useState(false);
  const [newName, setNewName] = useState('');
  const [newGender, setNewGender] = useState<'woman' | 'man' | 'trans' | 'non_binary'>('woman');
  const [newTagline, setNewTagline] = useState('');
  const [newBio, setNewBio] = useState('');
  const [newTraits, setNewTraits] = useState('');
  const [newFaceDesc, setNewFaceDesc] = useState('');
  const [newOpener, setNewOpener] = useState('');
  const [newEmoji, setNewEmoji] = useState('✨');
  const [newColor, setNewColor] = useState('#6366f1');
  const [submittingCustom, setSubmittingCustom] = useState(false);
  const [confirmDeletePersona, setConfirmDeletePersona] = useState<Persona | null>(null);

  useEffect(() => subscribeDpUpdates(() => setDpTick((t) => t + 1)), []);

  async function loadPersonas() {
    setLoading(true);
    try {
      const res = await personasApi.list(!showAll);
      setPersonas(res.personas);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load personas.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPersonas().catch(() => {});
  }, [userGender, showAll]);

  async function startWithPersona(persona: Persona) {
    setCreatingId(persona.id);
    setError(null);
    try {
      const res = await chatsApi.create({
        persona_id: persona.id,
        mode,
        title: `${persona.name}${mode === 'private' ? ' (Private)' : ''}`,
        scenario: scenario.trim() || undefined,
      });
      onChatCreated(res.chat);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start chat.');
    } finally {
      setCreatingId(null);
    }
  }

  async function pickRandomPersona() {
    setError(null);
    try {
      const res = await personasApi.random(showAll);
      await startWithPersona(res.persona);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not pick random persona.');
    }
  }

  async function handleCreateCustom(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmittingCustom(true);
    try {
      const traits = newTraits
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 6);

      await personasApi.create({
        name: newName.trim(),
        persona_gender: newGender,
        tagline: newTagline.trim(),
        bio: newBio.trim(),
        traits,
        face_description: newFaceDesc.trim(),
        opener_message: newOpener.trim(),
        avatar_emoji: newEmoji.trim() || '✨',
        accent_color: newColor,
      });

      setCreateMode(false);
      setNewName('');
      setNewTagline('');
      setNewBio('');
      setNewTraits('');
      setNewFaceDesc('');
      setNewOpener('');
      await loadPersonas();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create custom persona.');
    } finally {
      setSubmittingCustom(false);
    }
  }

  async function handleDeleteCustom(id: string) {
    setError(null);
    try {
      await personasApi.remove(id);
      setPersonas((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete custom persona.');
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-0 sm:p-4">
      <div className="w-full h-[100dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-4xl bg-slate-900 border-0 sm:border sm:border-slate-800 rounded-none sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-fuchsia-400 shrink-0" />
              <span className="truncate">
                {createMode ? 'Create Custom Personality' : 'Choose Who to Chat With'}
              </span>
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 truncate">
              {createMode
                ? 'Design your own AI friend with custom voice and look'
                : `${GENDER_LABEL[userGender]} • Choose matched or anyone`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCreateMode((prev) => !prev);
                setError(null);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600/20 border border-indigo-500/40 text-xs font-semibold text-indigo-200 hover:bg-indigo-600/30"
            >
              {createMode ? (
                'Back to List'
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  Create
                </>
              )}
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="mx-4 sm:mx-6 mt-3 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
            {error}
          </div>
        )}

        {createMode ? (
          <form
            onSubmit={handleCreateCustom}
            className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Riya Verma"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm sm:text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Persona Gender</label>
                <select
                  value={newGender}
                  onChange={(e) =>
                    setNewGender(e.target.value as 'woman' | 'man' | 'trans' | 'non_binary')
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm sm:text-xs text-white"
                >
                  <option value="woman">Woman</option>
                  <option value="man">Man</option>
                  <option value="trans">Trans</option>
                  <option value="non_binary">Non-binary</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Short Tagline</label>
              <input
                type="text"
                required
                minLength={2}
                value={newTagline}
                onChange={(e) => setNewTagline(e.target.value)}
                placeholder="e.g. Delhi rooftop filmmaker & coffee snob"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm sm:text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Personality & Backstory</label>
              <textarea
                rows={3}
                required
                minLength={4}
                value={newBio}
                onChange={(e) => setNewBio(e.target.value)}
                placeholder="Describe how they talk, their city, quirks, and hobbies..."
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm sm:text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Traits (comma separated)
                </label>
                <input
                  type="text"
                  value={newTraits}
                  onChange={(e) => setNewTraits(e.target.value)}
                  placeholder="Delhi, Witty, Night Owl"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm sm:text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Face / Look Description (optional, used for photos)
                </label>
                <input
                  type="text"
                  value={newFaceDesc}
                  onChange={(e) => setNewFaceDesc(e.target.value)}
                  placeholder="e.g. 26-year-old Indian woman, curly hair, warm smile"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm sm:text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Opening Greeting Message (optional)
              </label>
              <input
                type="text"
                value={newOpener}
                onChange={(e) => setNewOpener(e.target.value)}
                placeholder="Hey! Just got home, how was your day?"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm sm:text-xs text-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Badge Emoji</label>
                <input
                  type="text"
                  value={newEmoji}
                  onChange={(e) => setNewEmoji(e.target.value)}
                  className="w-20 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-center text-base text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Accent Color</label>
                <div className="flex gap-2 pt-1">
                  {COLOR_SWATCHES.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setNewColor(col)}
                      className={`w-7 h-7 rounded-full border-2 ${
                        newColor === col ? 'border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: col }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateMode(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 text-xs font-semibold text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingCustom}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-xs font-semibold text-white disabled:opacity-50"
              >
                {submittingCustom ? 'Creating...' : 'Save Personality'}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="px-4 sm:px-6 py-3 bg-slate-950/60 border-b border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-2.5 items-center">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMode('censored')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold border transition ${
                    mode === 'censored'
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  Censored
                </button>
                <button
                  type="button"
                  onClick={() => setMode('private')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold border transition ${
                    mode === 'private'
                      ? 'bg-fuchsia-500/15 border-fuchsia-500 text-fuchsia-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <Lock className="w-4 h-4" />
                  Private
                </button>
              </div>

              <input
                type="text"
                value={scenario}
                onChange={(e) => setScenario(e.target.value)}
                placeholder="Optional scenario (e.g. Bandra chai date)"
                className="px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm sm:text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />

              <div className="grid grid-cols-2 md:flex md:items-center md:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAll((prev) => !prev)}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-medium bg-slate-900 border border-slate-700 text-slate-300 hover:text-white transition"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {showAll ? 'Matched Only' : 'Show Anyone'}
                </button>
                <button
                  type="button"
                  onClick={pickRandomPersona}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-white hover:opacity-90 transition shadow"
                >
                  <Dices className="w-4 h-4" />
                  Random Pick
                </button>
              </div>
            </div>

            <div className="px-4 sm:px-6 py-2 bg-slate-900/50 border-b border-slate-800/70 text-[11px] text-slate-400">
              {mode === 'censored'
                ? 'Censored Mode: Safe PG-13 chat. First photo you ask for becomes their DP in your browser.'
                : 'Private Mode: Unfiltered mature creative chat inside hard safety rules.'}
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {loading ? (
                <div className="col-span-full py-12 text-center text-sm text-slate-400">
                  Loading personalities...
                </div>
              ) : (
                personas.map((p) => {
                  const customDp = getUserPersonaDp(userId, p.id);
                  return (
                    <div
                      key={p.id}
                      className="group bg-slate-950/70 border border-slate-800 hover:border-indigo-500/60 rounded-2xl p-4 flex flex-col justify-between transition"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2 mb-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <PersonaAvatar
                              name={p.name}
                              avatarUrl={customDp ?? p.avatar_url}
                              avatarEmoji={p.avatar_emoji}
                              accentColor={p.accent_color}
                              sizeClass="w-14 h-14"
                              textClass="text-2xl"
                              roundedClass="rounded-2xl"
                            />
                            <div className="min-w-0">
                              <h3 className="text-sm font-bold text-white truncate">{p.name}</h3>
                              <p className="text-[11px] text-slate-400 leading-snug">{p.tagline}</p>
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            {p.is_custom ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/30">
                                Custom
                              </span>
                            ) : p.recommended ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                                Match
                              </span>
                            ) : null}
                            {customDp && (
                              <button
                                type="button"
                                onClick={() => resetUserPersonaDp(userId, p.id)}
                                className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-white"
                                title="Reset to default avatar"
                              >
                                <RotateCcw className="w-2.5 h-2.5" />
                                Reset DP
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="text-xs text-slate-300 leading-relaxed mb-3">{p.bio}</p>

                        <div className="flex flex-wrap gap-1.5 mb-4">
                          {p.traits.map((trait) => (
                            <span
                              key={trait}
                              className="px-2 py-0.5 rounded-md text-[10px] bg-slate-900 border border-slate-800 text-slate-400"
                            >
                              {trait}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={creatingId === p.id}
                          onClick={() => startWithPersona(p)}
                          className="flex-1 py-2.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-indigo-600 text-white transition disabled:opacity-50"
                        >
                          {creatingId === p.id ? 'Opening...' : `Chat with ${p.name}`}
                        </button>
                        {p.is_custom && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePersona(p)}
                            className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-400"
                            title="Delete custom persona"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>

      {confirmDeletePersona && (
        <ConfirmDialog
          title="Delete Custom Personality?"
          message={`Are you sure you want to delete "${confirmDeletePersona.name}" and its chat prompt?`}
          confirmLabel="Yes, Delete"
          cancelLabel="No"
          onConfirm={() => {
            const id = confirmDeletePersona.id;
            setConfirmDeletePersona(null);
            void handleDeleteCustom(id);
          }}
          onCancel={() => setConfirmDeletePersona(null)}
        />
      )}
    </div>
  );
};
