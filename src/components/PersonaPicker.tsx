import React, { useEffect, useState } from 'react';
import { Dices, Eye, Lock, ShieldCheck, Sparkles, X } from 'lucide-react';
import { chatsApi, personasApi } from '../api/client';
import type { ChatMode, ChatSummary, Gender, Persona } from '../types';
import { PersonaAvatar } from './PersonaAvatar';

interface PersonaPickerProps {
  userGender: Gender;
  onClose?: () => void;
  onChatCreated: (chat: ChatSummary) => void;
}

const GENDER_LABEL: Record<Gender, string> = {
  woman: 'Woman',
  man: 'Man',
  non_binary: 'Non-binary',
  prefer_not_to_say: 'All Genders',
};

export const PersonaPicker: React.FC<PersonaPickerProps> = ({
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

  useEffect(() => {
    let active = true;
    setLoading(true);
    personasApi
      .list(!showAll)
      .then((res) => {
        if (active) setPersonas(res.personas);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load personas.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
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

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-0 sm:p-4">
      <div className="w-full h-[100dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-4xl bg-slate-900 border-0 sm:border sm:border-slate-800 rounded-none sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-fuchsia-400 shrink-0" />
              <span className="truncate">Choose Who to Chat With</span>
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 truncate">
              Matched for <span className="text-indigo-300 font-medium">{GENDER_LABEL[userGender]}</span> • India-based personas
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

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
              {showAll ? 'Matched Only' : 'Show All'}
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
            ? 'Censored Mode: Safe PG-13 chat. Uncensored requests get playful gender-aware replies.'
            : 'Private Mode: Unfiltered mature creative chat inside hard safety rules.'}
        </div>

        {error && (
          <div className="mx-4 sm:mx-6 mt-3 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
            {error}
          </div>
        )}

        <div className="p-4 sm:p-6 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {loading ? (
            <div className="col-span-full py-12 text-center text-sm text-slate-400">
              Loading personalities...
            </div>
          ) : (
            personas.map((p) => (
              <div
                key={p.id}
                className="group bg-slate-950/70 border border-slate-800 hover:border-indigo-500/60 rounded-2xl p-4 flex flex-col justify-between transition"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <PersonaAvatar
                        name={p.name}
                        avatarUrl={p.avatar_url}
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
                    {p.recommended && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 shrink-0">
                        Match
                      </span>
                    )}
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

                <button
                  type="button"
                  disabled={creatingId === p.id}
                  onClick={() => startWithPersona(p)}
                  className="w-full py-2.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-indigo-600 text-white transition disabled:opacity-50"
                >
                  {creatingId === p.id ? 'Opening chat...' : `Chat with ${p.name}`}
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
