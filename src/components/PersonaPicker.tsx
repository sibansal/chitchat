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
  userAge: number;
  existingChats?: ChatSummary[];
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

const COLOR_SWATCHES = ['#00a884', '#38bdf8', '#f59e0b', '#f43f5e', '#ec4899', '#a855f7', '#6366f1'];

export const PersonaPicker: React.FC<PersonaPickerProps> = ({
  userId,
  userGender,
  userAge,
  existingChats = [],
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
  const [newAge, setNewAge] = useState(24);
  const [newIsRRated, setNewIsRRated] = useState(false);
  const [newTagline, setNewTagline] = useState('');
  const [newBio, setNewBio] = useState('');
  const [newTraits, setNewTraits] = useState('');
  const [newFaceDesc, setNewFaceDesc] = useState('');
  const [newOpener, setNewOpener] = useState('');
  const [newEmoji, setNewEmoji] = useState('✨');
  const [newColor, setNewColor] = useState('#00a884');
  const [submittingCustom, setSubmittingCustom] = useState(false);
  const [confirmDeletePersona, setConfirmDeletePersona] = useState<Persona | null>(null);
  const [pendingPrivatePersona, setPendingPrivatePersona] = useState<Persona | null>(null);

  const existingChatByPersona = new Map<string, ChatSummary>();
  for (const chat of existingChats) {
    if (!existingChatByPersona.has(chat.persona_id)) {
      existingChatByPersona.set(chat.persona_id, chat);
    }
  }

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

  async function createChatForPersona(persona: Persona, targetMode: ChatMode) {
    setCreatingId(persona.id);
    setError(null);
    try {
      const res = await chatsApi.create({
        persona_id: persona.id,
        mode: targetMode,
        title: `${persona.name}${targetMode === 'private' ? ' (Private)' : ''}`,
        scenario: scenario.trim() || undefined,
      });
      onChatCreated(res.chat);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start chat.');
    } finally {
      setCreatingId(null);
    }
  }

  async function startWithPersona(persona: Persona) {
    if (persona.is_r_rated && userAge < 18) {
      setError(`${persona.name} is R-rated (18+). Users under 18 cannot chat with R-rated personalities.`);
      return;
    }

    const existing = existingChatByPersona.get(persona.id);
    if (existing) {
      onChatCreated(existing);
      return;
    }

    if (mode === 'private' && (persona.age ?? 24) < 18) {
      setError(`${persona.name} is under 18. Private mode is disabled; starting in Safe mode.`);
      setMode('censored');
      await createChatForPersona(persona, 'censored');
      return;
    }

    if (mode === 'private') {
      setPendingPrivatePersona(persona);
      return;
    }

    await createChatForPersona(persona, mode);
  }

  async function pickRandomPersona() {
    setError(null);
    try {
      const freshPool = personas.filter(
        (p) => !existingChatByPersona.has(p.id) && !(p.is_r_rated && userAge < 18)
      );
      if (freshPool.length > 0) {
        const picked = freshPool[Math.floor(Math.random() * freshPool.length)];
        await startWithPersona(picked);
        return;
      }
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

      const safeCustomAge = Math.max(13, Math.min(120, Math.round(newAge || 24)));
      await personasApi.create({
        name: newName.trim(),
        persona_gender: newGender,
        age: safeCustomAge,
        is_r_rated: userAge >= 18 && safeCustomAge >= 18 ? newIsRRated : false,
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
      setNewAge(24);
      setNewIsRRated(false);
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
    <div className="fixed inset-0 z-50 bg-[#0b141a]/90 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4">
      <div className="w-full h-[100dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-4xl bg-[#111b21] border-0 sm:border sm:border-[#2a3942] rounded-none sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-[#202c33] border-b border-[#2a3942] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#e9edef] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#00a884] shrink-0" />
              <span className="truncate">
                {createMode ? 'New Custom Contact' : 'New Chat'}
              </span>
            </h2>
            <p className="text-[11px] sm:text-xs text-[#8696a0] mt-0.5 truncate">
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
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#00a884]/20 border border-[#00a884]/40 text-xs font-semibold text-[#00a884] hover:bg-[#00a884]/30"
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
                className="p-2 rounded-full text-[#aebac1] hover:text-white hover:bg-[#2a3942]"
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
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[#aebac1] mb-1">Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Riya Verma"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#202c33] border border-[#2a3942] text-sm sm:text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#aebac1] mb-1">Persona Gender</label>
                <select
                  value={newGender}
                  onChange={(e) =>
                    setNewGender(e.target.value as 'woman' | 'man' | 'trans' | 'non_binary')
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-[#202c33] border border-[#2a3942] text-sm sm:text-xs text-[#e9edef] focus:outline-none focus:border-[#00a884]"
                >
                  <option value="woman">Woman</option>
                  <option value="man">Man</option>
                  <option value="trans">Trans</option>
                  <option value="non_binary">Non-binary</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#aebac1] mb-1">
                  Age {newAge < 18 ? '(Safe only)' : ''}
                </label>
                <input
                  type="number"
                  required
                  min={13}
                  max={120}
                  value={newAge}
                  onChange={(e) => {
                    const nextVal = Number(e.target.value);
                    setNewAge(nextVal);
                    if (nextVal < 18) setNewIsRRated(false);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#202c33] border border-[#2a3942] text-sm sm:text-xs text-[#e9edef] focus:outline-none focus:border-[#00a884]"
                />
              </div>
            </div>

            {userAge >= 18 && (
              <label className="flex items-center gap-2 text-xs text-[#e9edef] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={newAge < 18}
                  checked={newAge >= 18 && newIsRRated}
                  onChange={(e) => setNewIsRRated(e.target.checked)}
                  className="accent-rose-500"
                />
                <span>
                  Mark as R-Rated (18+ users only)
                  {newAge < 18 ? ' — unavailable under 18' : ''}
                </span>
              </label>
            )}

            <div>
              <label className="block text-xs text-[#aebac1] mb-1">Short Tagline</label>
              <input
                type="text"
                required
                minLength={2}
                value={newTagline}
                onChange={(e) => setNewTagline(e.target.value)}
                placeholder="e.g. Delhi rooftop filmmaker & coffee snob"
                className="w-full px-3 py-2.5 rounded-xl bg-[#202c33] border border-[#2a3942] text-sm sm:text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#aebac1] mb-1">Personality & Backstory</label>
              <textarea
                rows={3}
                required
                minLength={4}
                value={newBio}
                onChange={(e) => setNewBio(e.target.value)}
                placeholder="Describe how they talk, their city, quirks, and hobbies..."
                className="w-full px-3 py-2.5 rounded-xl bg-[#202c33] border border-[#2a3942] text-sm sm:text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#aebac1] mb-1">
                  Traits (comma separated)
                </label>
                <input
                  type="text"
                  value={newTraits}
                  onChange={(e) => setNewTraits(e.target.value)}
                  placeholder="Delhi, Witty, Night Owl"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#202c33] border border-[#2a3942] text-sm sm:text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#aebac1] mb-1">
                  Face / Look Description (optional, used for photos)
                </label>
                <input
                  type="text"
                  value={newFaceDesc}
                  onChange={(e) => setNewFaceDesc(e.target.value)}
                  placeholder="e.g. 26-year-old Indian woman, curly hair, warm smile"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#202c33] border border-[#2a3942] text-sm sm:text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#aebac1] mb-1">
                Opening Greeting Message (optional)
              </label>
              <input
                type="text"
                value={newOpener}
                onChange={(e) => setNewOpener(e.target.value)}
                placeholder="Hey! Just got home, how was your day?"
                className="w-full px-3 py-2.5 rounded-xl bg-[#202c33] border border-[#2a3942] text-sm sm:text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div>
                <label className="block text-xs text-[#aebac1] mb-1">Badge Emoji</label>
                <input
                  type="text"
                  value={newEmoji}
                  onChange={(e) => setNewEmoji(e.target.value)}
                  className="w-20 px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942] text-center text-base text-[#e9edef]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#aebac1] mb-1">Accent Color</label>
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
                className="px-4 py-2.5 rounded-full bg-[#2a3942] text-xs font-semibold text-[#e9edef]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingCustom}
                className="px-5 py-2.5 rounded-full bg-[#00a884] hover:bg-[#029070] text-xs font-semibold text-[#111b21] disabled:opacity-50"
              >
                {submittingCustom ? 'Creating...' : 'Save Personality'}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="px-4 sm:px-6 py-3 bg-[#111b21] border-b border-[#2a3942] grid grid-cols-1 md:grid-cols-3 gap-2.5 items-center">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMode('censored')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold border transition ${
                    mode === 'censored'
                      ? 'bg-[#00a884]/20 border-[#00a884] text-[#00a884]'
                      : 'bg-[#202c33] border-[#2a3942] text-[#8696a0] hover:text-[#e9edef]'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  Safe
                </button>
                <button
                  type="button"
                  onClick={() => setMode('private')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold border transition ${
                    mode === 'private'
                      ? 'bg-[#00a884]/20 border-[#00a884] text-[#00a884]'
                      : 'bg-[#202c33] border-[#2a3942] text-[#8696a0] hover:text-[#e9edef]'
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
                className="px-3 py-2.5 rounded-xl bg-[#202c33] border border-[#2a3942] text-sm sm:text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
              />

              <div className="grid grid-cols-2 md:flex md:items-center md:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAll((prev) => !prev)}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-full text-xs font-medium bg-[#202c33] border border-[#2a3942] text-[#e9edef] hover:bg-[#2a3942] transition"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {showAll ? 'Matched Only' : 'Show Anyone'}
                </button>
                <button
                  type="button"
                  onClick={pickRandomPersona}
                  className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-semibold bg-[#00a884] hover:bg-[#029070] text-[#111b21] transition shadow"
                >
                  <Dices className="w-4 h-4" />
                  Random
                </button>
              </div>
            </div>

            <div className="px-4 sm:px-6 py-2 bg-[#0b141a]/60 border-b border-[#202c33] text-[11px] text-[#8696a0]">
              {mode === 'censored'
                ? 'Safe Mode: Friendly PG-13 chat. First photo you ask for becomes their DP in your browser.'
                : 'Private Mode: Unfiltered mature creative chat inside hard safety rules.'}
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {loading ? (
                <div className="col-span-full py-12 text-center text-sm text-[#8696a0]">
                  Loading personalities...
                </div>
              ) : (
                personas.map((p) => {
                  const customDp = getUserPersonaDp(userId, p.id);
                  const existingChat = existingChatByPersona.get(p.id);
                  return (
                    <div
                      key={p.id}
                      className="group bg-[#202c33]/70 border border-[#2a3942] hover:border-[#00a884]/70 rounded-2xl p-4 flex flex-col justify-between transition"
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
                              roundedClass="rounded-full"
                            />
                            <div className="min-w-0">
                              <h3 className="text-sm font-bold text-[#e9edef] truncate">
                                {p.name}{' '}
                                <span className="text-[11px] font-normal text-[#8696a0]">
                                  ({p.age}y)
                                </span>
                              </h3>
                              <p className="text-[11px] text-[#8696a0] leading-snug">{p.tagline}</p>
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            {p.age < 18 && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-300">
                                Safe only (&lt;18)
                              </span>
                            )}
                            {p.is_r_rated && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/20 text-rose-300">
                                R-Rated (18+)
                              </span>
                            )}
                            {existingChat && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#2a3942] text-[#e9edef]">
                                Existing chat
                              </span>
                            )}
                            {p.is_custom ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#00a884]/20 text-[#00a884]">
                                Custom
                              </span>
                            ) : p.recommended ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#005c4b] text-[#e9edef]">
                                Match
                              </span>
                            ) : null}
                            {customDp && (
                              <button
                                type="button"
                                onClick={() => resetUserPersonaDp(userId, p.id)}
                                className="inline-flex items-center gap-1 text-[10px] text-[#8696a0] hover:text-[#e9edef]"
                                title="Reset to default avatar"
                              >
                                <RotateCcw className="w-2.5 h-2.5" />
                                Reset DP
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="text-xs text-[#aebac1] leading-relaxed mb-3">{p.bio}</p>

                        <div className="flex flex-wrap gap-1.5 mb-4">
                          {p.traits.map((trait) => (
                            <span
                              key={trait}
                              className="px-2 py-0.5 rounded-full text-[10px] bg-[#111b21] border border-[#2a3942] text-[#8696a0]"
                            >
                              {trait}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex gap-2">
                        {p.is_r_rated && userAge < 18 ? (
                          <button
                            type="button"
                            disabled
                            className="flex-1 py-2.5 rounded-full text-xs font-semibold bg-[#111b21] border border-rose-500/30 text-rose-300/80 cursor-not-allowed inline-flex items-center justify-center gap-1.5"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            18+ Only (Locked)
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={creatingId === p.id}
                            onClick={() => startWithPersona(p)}
                            className="flex-1 py-2.5 rounded-full text-xs font-semibold bg-[#2a3942] hover:bg-[#00a884] hover:text-[#111b21] text-[#e9edef] transition disabled:opacity-50"
                          >
                            {creatingId === p.id
                              ? 'Opening...'
                              : existingChat
                                ? `Open Chat with ${p.name}`
                                : `Message ${p.name}`}
                          </button>
                        )}
                        {p.is_custom && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePersona(p)}
                            className="p-2.5 rounded-full bg-[#111b21] border border-[#2a3942] text-[#8696a0] hover:text-rose-400"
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

      {pendingPrivatePersona && (
        <ConfirmDialog
          title="Start Temporary Private Chat?"
          message={`Private chat sessions with ${pendingPrivatePersona.name} are temporary. All private messages will be deleted when you exit, switch back to Safe mode, or sign out.`}
          confirmLabel="Yes, Enter Private"
          cancelLabel="Cancel"
          onConfirm={() => {
            const target = pendingPrivatePersona;
            setPendingPrivatePersona(null);
            void createChatForPersona(target, 'private');
          }}
          onCancel={() => setPendingPrivatePersona(null)}
        />
      )}
    </div>
  );
};
