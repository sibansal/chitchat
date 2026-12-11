import React, { useState } from 'react';
import {
  Check,
  Coins,
  Image as ImageIcon,
  Lock,
  LogOut,
  Palette,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { authApi } from '../api/client';
import type { AppTheme, Gender, User } from '../types';

interface UserSettingsModalProps {
  user: User;
  defaultTheme: AppTheme;
  onUserUpdated: (user: User) => void;
  onClose: () => void;
  onLogout: () => void;
}

const GENDER_LABELS: Record<Gender, string> = {
  woman: 'Woman',
  man: 'Man',
  trans: 'Trans',
  non_binary: 'Non-binary',
  prefer_not_to_say: 'Prefer not to say',
};

export const UserSettingsModal: React.FC<UserSettingsModalProps> = ({
  user,
  defaultTheme,
  onUserUpdated,
  onClose,
  onLogout,
}) => {
  const [savingTheme, setSavingTheme] = useState(false);
  const [themeError, setThemeError] = useState<string | null>(null);

  const selectedTheme: AppTheme | 'default' = user.preferred_theme ?? 'default';

  async function handleSelectTheme(next: AppTheme | 'default') {
    if (savingTheme || next === selectedTheme) return;
    setSavingTheme(true);
    setThemeError(null);
    try {
      const res = await authApi.updateProfile({
        preferred_theme: next === 'default' ? null : next,
      });
      onUserUpdated(res.user);
    } catch (err) {
      setThemeError(err instanceof Error ? err.message : 'Could not update theme preference.');
    } finally {
      setSavingTheme(false);
    }
  }
  const tokenQuota = Math.max(1, user.token_quota);
  const tokenPct = Math.min(100, Math.round((user.tokens_used / tokenQuota) * 100));
  const tokensRemaining = Math.max(0, user.token_quota - user.tokens_used);

  const imageQuota = Math.max(1, user.image_credits_quota);
  const imagePct = Math.min(100, Math.round((user.image_credits_used / imageQuota) * 100));
  const imagesRemaining = Math.max(0, user.image_credits_quota - user.image_credits_used);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center sm:p-4">
      <div className="w-full h-full sm:h-auto sm:max-w-lg bg-[#111b21] sm:border sm:border-[#2a3942] sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        <div className="px-5 py-4 bg-[#202c33] border-b border-[#2a3942] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#e9edef]">User Settings</h2>
            <p className="text-xs text-[#8696a0]">Account details, gender lock, and token usage</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-[#aebac1] hover:bg-[#2a3942] hover:text-white transition"
            aria-label="Close user settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Account Info */}
          <div className="p-4 rounded-xl bg-[#202c33] border border-[#2a3942] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full bg-[#005c4b] flex items-center justify-center text-[#e9edef] shrink-0">
                  <UserIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#e9edef] truncate">
                    {user.display_name}
                  </div>
                  <div className="text-xs text-[#8696a0] truncate">
                    @{user.username} • {user.email}
                  </div>
                </div>
              </div>
              {user.role === 'admin' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#00a884]/20 text-[#00a884] text-[10px] font-bold shrink-0">
                  <ShieldCheck className="w-3 h-3" />
                  ADMIN
                </span>
              )}
            </div>

            <div className="pt-3 border-t border-[#2a3942] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#aebac1]">Age</span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#111b21] border border-[#2a3942] text-xs font-semibold text-[#e9edef]">
                  <Lock className="w-3 h-3 text-[#8696a0]" />
                  {user.age ?? 18} years
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#aebac1]">Gender</span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#111b21] border border-[#2a3942] text-xs font-semibold text-[#e9edef]">
                  <Lock className="w-3 h-3 text-[#8696a0]" />
                  {GENDER_LABELS[user.gender] ?? user.gender}
                </span>
              </div>
              <p className="text-[11px] text-[#ffd279]">
                Note: Your age and gender are locked and cannot be changed after signup.
              </p>
            </div>
          </div>

          {/* Token & Image Quota Details */}
          <div className="p-4 rounded-xl bg-[#202c33] border border-[#2a3942] space-y-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#00a884]">
              Token & Photo Quotas
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#e9edef]">
                  <Coins className="w-3.5 h-3.5 text-[#00a884]" />
                  Chat Tokens Used
                </span>
                <span className="text-[#aebac1] font-mono">
                  {user.tokens_used.toLocaleString()} / {user.token_quota.toLocaleString()}
                </span>
              </div>
              <div className="h-2 bg-[#111b21] rounded-full overflow-hidden border border-[#2a3942]">
                <div className="h-full bg-[#00a884] transition-all" style={{ width: `${tokenPct}%` }} />
              </div>
              <div className="flex justify-between text-[11px] text-[#8696a0]">
                <span>{tokenPct}% used</span>
                <span>{tokensRemaining.toLocaleString()} tokens remaining</span>
              </div>
            </div>

            <div className="pt-2 border-t border-[#2a3942] space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#e9edef]">
                  <ImageIcon className="w-3.5 h-3.5 text-[#00a884]" />
                  Image Credits Used
                </span>
                <span className="text-[#aebac1] font-mono">
                  {user.image_credits_used.toLocaleString()} /{' '}
                  {user.image_credits_quota.toLocaleString()}
                </span>
              </div>
              <div className="h-2 bg-[#111b21] rounded-full overflow-hidden border border-[#2a3942]">
                <div className="h-full bg-[#00a884] transition-all" style={{ width: `${imagePct}%` }} />
              </div>
              <div className="flex justify-between text-[11px] text-[#8696a0]">
                <span>{imagePct}% used</span>
                <span>{imagesRemaining.toLocaleString()} credits remaining</span>
              </div>
            </div>
          </div>

          {/* Theme Customization */}
          <div className="p-4 rounded-xl bg-[#202c33] border border-[#2a3942] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#00a884]">
                <Palette className="w-3.5 h-3.5" />
                Appearance & Theme
              </span>
              <span className="text-[11px] text-[#8696a0]">Your account view</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    value: 'default' as const,
                    label: 'App Default',
                    desc:
                      defaultTheme === 'apple_liquid'
                        ? 'Follows Liquid Glass'
                        : 'Follows WhatsApp Dark',
                  },
                  {
                    value: 'whatsapp' as const,
                    label: 'WhatsApp Dark',
                    desc: 'Classic dark green bubbles',
                  },
                  {
                    value: 'apple_liquid' as const,
                    label: 'Liquid Glass',
                    desc: 'Translucent Apple HIG glass',
                  },
                ] as const
              ).map((opt) => {
                const active = selectedTheme === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={savingTheme}
                    onClick={() => void handleSelectTheme(opt.value)}
                    className={`text-left p-2.5 rounded-xl border transition disabled:opacity-60 ${
                      active
                        ? 'bg-[#005c4b] border-[#00a884] text-[#e9edef]'
                        : 'bg-[#111b21] border-[#2a3942] text-[#aebac1] hover:border-[#3b4a54]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-xs font-semibold text-[#e9edef]">
                      <span>{opt.label}</span>
                      {active && <Check className="w-3.5 h-3.5 text-[#00a884]" />}
                    </div>
                    <div className="text-[10px] text-[#8696a0] mt-0.5 leading-tight">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
            {themeError && <p className="text-[11px] text-rose-300">{themeError}</p>}
          </div>
        </div>

        <div className="px-5 py-3.5 bg-[#202c33] border-t border-[#2a3942] flex items-center justify-between gap-2 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-[#00a884] hover:bg-[#029070] text-[#111b21] text-xs font-semibold transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
