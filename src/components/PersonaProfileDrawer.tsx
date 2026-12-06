import React from 'react';
import { BookOpen, Lock, RotateCcw, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { ChatMode, Persona } from '../types';
import { getUserPersonaDp, resetUserPersonaDp } from '../utils/dpCache';
import { PersonaAvatar } from './PersonaAvatar';

interface PersonaProfileDrawerProps {
  userId: string;
  persona: Persona;
  chatMode: ChatMode;
  onClose: () => void;
  onZoomPhoto: (url: string) => void;
  onOpenContext: () => void;
}

const GENDER_BADGE: Record<Persona['persona_gender'], string> = {
  woman: 'Woman',
  man: 'Man',
  trans: 'Trans',
  non_binary: 'Non-binary',
};

export const PersonaProfileDrawer: React.FC<PersonaProfileDrawerProps> = ({
  userId,
  persona,
  chatMode,
  onClose,
  onZoomPhoto,
  onOpenContext,
}) => {
  const customDp = getUserPersonaDp(userId, persona.id);
  const effectiveAvatarUrl = customDp ?? persona.avatar_url;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex justify-end">
      <div className="w-full sm:max-w-md h-full bg-[#0b141a] border-l border-[#2a3942] flex flex-col shadow-2xl">
        {/* WhatsApp Contact Info Top Bar */}
        <div className="px-4 py-3.5 bg-[#202c33] border-b border-[#2a3942] flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-[#aebac1] hover:bg-[#2a3942] hover:text-white transition"
            aria-label="Close contact info"
          >
            <X className="w-5 h-5" />
          </button>
          <h2 className="text-[15px] font-medium text-[#e9edef]">Contact info</h2>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2.5 pb-8">
          {/* Avatar + Identity Card */}
          <div className="bg-[#111b21] px-6 py-7 flex flex-col items-center text-center border-b border-[#202c33]">
            <button
              type="button"
              onClick={() => {
                if (effectiveAvatarUrl) onZoomPhoto(effectiveAvatarUrl);
              }}
              className={`rounded-full focus:outline-none ${
                effectiveAvatarUrl ? 'cursor-zoom-in hover:opacity-95 transition' : 'cursor-default'
              }`}
              title={effectiveAvatarUrl ? 'View photo' : undefined}
              aria-label={`View ${persona.name} photo`}
            >
              <PersonaAvatar
                name={persona.name}
                avatarUrl={effectiveAvatarUrl}
                avatarEmoji={persona.avatar_emoji}
                accentColor={persona.accent_color}
                sizeClass="w-36 h-36"
                textClass="text-5xl"
                roundedClass="rounded-full"
              />
            </button>

            <h3 className="mt-4 text-xl font-semibold text-[#e9edef]">{persona.name}</h3>
            <p className="text-xs text-[#8696a0] mt-1">{persona.tagline}</p>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
              <span className="px-2.5 py-0.5 rounded-full bg-[#202c33] border border-[#2a3942] text-[11px] text-[#aebac1]">
                {GENDER_BADGE[persona.persona_gender]} • {persona.age} yrs
              </span>
              {persona.age < 18 && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[11px] font-medium">
                  Under 18 • Safe only
                </span>
              )}
              {persona.is_custom && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#00a884]/20 text-[#00a884] text-[11px] font-medium">
                  <Sparkles className="w-3 h-3" />
                  Custom contact
                </span>
              )}
            </div>

            {customDp && (
              <button
                type="button"
                onClick={() => resetUserPersonaDp(userId, persona.id)}
                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#202c33] border border-[#2a3942] text-[11px] text-[#aebac1] hover:text-[#e9edef] transition"
              >
                <RotateCcw className="w-3 h-3" />
                Reset custom DP
              </button>
            )}
          </div>

          {/* About / Bio */}
          <div className="bg-[#111b21] px-6 py-4 border-y border-[#202c33] space-y-2">
            <div className="text-xs font-medium text-[#8696a0]">About</div>
            <p className="text-sm text-[#e9edef] leading-relaxed">{persona.bio}</p>
          </div>

          {/* Personality Traits */}
          {persona.traits && persona.traits.length > 0 && (
            <div className="bg-[#111b21] px-6 py-4 border-y border-[#202c33] space-y-2.5">
              <div className="text-xs font-medium text-[#8696a0]">Personality</div>
              <div className="flex flex-wrap gap-1.5">
                {persona.traits.map((trait) => (
                  <span
                    key={trait}
                    className="px-2.5 py-1 rounded-full bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef]"
                  >
                    {trait}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Chat Mode & Context Action */}
          <div className="bg-[#111b21] border-y border-[#202c33] divide-y divide-[#202c33]">
            <div className="px-6 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                {chatMode === 'private' ? (
                  <Lock className="w-4 h-4 text-[#00a884]" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-[#00a884]" />
                )}
                <div>
                  <div className="text-sm text-[#e9edef]">
                    {chatMode === 'private' ? 'Private Chat' : 'Safe Chat'}
                  </div>
                  <div className="text-xs text-[#8696a0]">
                    {chatMode === 'private'
                      ? 'Unfiltered mature mode within safety rules'
                      : 'Family-safe mode with playful deflection'}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenContext();
              }}
              className="w-full px-6 py-3.5 flex items-center gap-3 text-left hover:bg-[#202c33] transition"
            >
              <BookOpen className="w-4 h-4 text-[#00a884]" />
              <div>
                <div className="text-sm text-[#e9edef]">Context & Memory</div>
                <div className="text-xs text-[#8696a0]">Edit scenario, pinned facts, and notes</div>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
