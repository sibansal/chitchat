import React, { useState } from 'react';
import { Lock, Mail, Sparkles, User as UserIcon } from 'lucide-react';
import { authApi, setStoredToken } from '../api/client';
import type { AppBranding, AppTheme, Gender, User } from '../types';

interface AuthViewProps {
  branding: AppBranding;
  onAuthenticated: (user: User, defaultTheme?: AppTheme, branding?: AppBranding) => void;
}

const GENDER_OPTIONS: Array<{ value: Gender; label: string; hint: string }> = [
  { value: 'woman', label: 'Woman', hint: 'Matches men by default (or anyone)' },
  { value: 'man', label: 'Man', hint: 'Matches women by default (or anyone)' },
  { value: 'trans', label: 'Trans', hint: 'Shows men by default (or anyone)' },
  { value: 'non_binary', label: 'Non-binary', hint: 'Shows all personalities' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say', hint: 'Shows all personalities' },
];

export const AuthView: React.FC<AuthViewProps> = ({ branding, onAuthenticated }) => {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [gender, setGender] = useState<Gender>('man');
  const [age, setAge] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        tab === 'login'
          ? await authApi.login(identifier, password)
          : await authApi.register({
              username,
              email,
              password,
              display_name: displayName || username,
              gender,
              age: Number(age),
            });
      setStoredToken(res.token);
      onAuthenticated(res.user, res.defaultTheme, res.branding);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[#0b141a] wa-wallpaper flex items-center justify-center p-4 relative overflow-hidden">
      <div className="w-full max-w-md bg-[#111b21] border border-[#2a3942] rounded-2xl shadow-2xl p-6 sm:p-8 relative z-10">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-full bg-[#00a884] flex items-center justify-center shadow-lg overflow-hidden shrink-0">
            {branding.app_logo_url ? (
              <img
                src={branding.app_logo_url}
                alt={branding.app_name}
                className="w-full h-full object-cover"
              />
            ) : (
              <Sparkles className="w-6 h-6 text-[#111b21]" />
            )}
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-[#e9edef] truncate">
              {branding.app_name}
            </h1>
            {branding.app_tagline && (
              <p className="text-xs text-[#8696a0] truncate">{branding.app_tagline}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 bg-[#202c33] rounded-xl mb-6 border border-[#2a3942]">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setError(null);
            }}
            className={`py-2 text-sm font-medium rounded-lg transition ${
              tab === 'login'
                ? 'bg-[#00a884] text-[#111b21] font-semibold shadow'
                : 'text-[#8696a0] hover:text-[#e9edef]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setError(null);
            }}
            className={`py-2 text-sm font-medium rounded-lg transition ${
              tab === 'register'
                ? 'bg-[#00a884] text-[#111b21] font-semibold shadow'
                : 'text-[#8696a0] hover:text-[#e9edef]'
            }`}
          >
            Create Account
          </button>
        </div>

        {error && (
          <div className="mb-4 px-3 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {tab === 'login' ? (
            <div>
              <label className="block text-xs font-medium text-[#aebac1] mb-1.5">
                Username or Email
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-[#8696a0] absolute left-3 top-3" />
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="username or email"
                  className="w-full pl-9 pr-3 py-2.5 bg-[#202c33] border border-[#2a3942] rounded-xl text-base sm:text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
                />
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#aebac1] mb-1.5">Username</label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="jordan"
                    className="w-full px-3 py-2.5 bg-[#202c33] border border-[#2a3942] rounded-xl text-base sm:text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#aebac1] mb-1.5">
                    Display Name
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Jordan"
                    className="w-full px-3 py-2.5 bg-[#202c33] border border-[#2a3942] rounded-xl text-base sm:text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-[#aebac1] mb-1.5">Email</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#8696a0] absolute left-3 top-3" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="jordan@example.com"
                      className="w-full pl-9 pr-3 py-2.5 bg-[#202c33] border border-[#2a3942] rounded-xl text-base sm:text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#aebac1] mb-1.5">Your Age</label>
                  <input
                    type="number"
                    required
                    min={13}
                    max={120}
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                    placeholder="18"
                    className="w-full px-3 py-2.5 bg-[#202c33] border border-[#2a3942] rounded-xl text-base sm:text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#aebac1] mb-1.5">
                  Your Gender (personalizes AI personas &amp; chat style)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {GENDER_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setGender(opt.value)}
                      className={`text-left p-2.5 rounded-xl border transition ${
                        gender === opt.value
                          ? 'bg-[#005c4b] border-[#00a884] text-[#e9edef]'
                          : 'bg-[#202c33] border-[#2a3942] text-[#8696a0] hover:border-[#3b4a54]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#e9edef]">{opt.label}</div>
                      <div className="text-[11px] text-[#aebac1] leading-tight mt-0.5">
                        {opt.hint}
                      </div>
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-[#ffd279]">
                  Note: Age and gender cannot be changed after signup. Users under 18 cannot access R-rated personas.
                </p>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-medium text-[#aebac1] mb-1.5">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#8696a0] absolute left-3 top-3" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-9 pr-3 py-2.5 bg-[#202c33] border border-[#2a3942] rounded-xl text-base sm:text-sm text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-full bg-[#00a884] hover:bg-[#029070] text-[#111b21] font-semibold text-sm shadow-lg transition disabled:opacity-50"
          >
            {loading ? 'Please wait...' : tab === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>
      </div>
    </div>
  );
};
