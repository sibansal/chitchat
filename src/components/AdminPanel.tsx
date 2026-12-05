import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  KeyRound,
  Menu,
  Plus,
  RefreshCw,
  Save,
  Shield,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { adminApi, personasApi } from '../api/client';
import type { AiSettings, ApiTokenItem, ChatMode, Gender, LmStudioModel, Persona, User } from '../types';

interface AdminPanelProps {
  onBackToChat: () => void;
  onOpenMobileMenu: () => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({ onBackToChat, onOpenMobileMenu }) => {
  const [tab, setTab] = useState<'apis' | 'tokens' | 'users'>('apis');
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [tokens, setTokens] = useState<ApiTokenItem[]>([]);
  const [usageSummary, setUsageSummary] = useState({ total_tokens: 0, chat_tokens: 0, image_count: 0 });
  const [recentLogs, setRecentLogs] = useState<
    Array<{ id: string; username: string; kind: string; model: string; total_tokens: number; created_at: string }>
  >([]);
  const [lmModels, setLmModels] = useState<LmStudioModel[]>([]);
  const [lmTestResult, setLmTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [dtTestResult, setDtTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const [newTokenUserId, setNewTokenUserId] = useState('');
  const [newTokenName, setNewTokenName] = useState('');
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  const [personas, setPersonas] = useState<Persona[]>([]);
  const [guardPrompt, setGuardPrompt] = useState('Let us do uncensored spicy chat');
  const [guardMode, setGuardMode] = useState<ChatMode>('censored');
  const [guardGender, setGuardGender] = useState<Gender>('man');
  const [guardPersonaId, setGuardPersonaId] = useState('aanya-sharma');
  const [guardResult, setGuardResult] = useState<string | null>(null);

  async function loadAll() {
    const [sRes, uRes, tRes, pRes] = await Promise.all([
      adminApi.getSettings(),
      adminApi.listUsers(),
      adminApi.getTokensDashboard(),
      personasApi.list(false),
    ]);
    setSettings(sRes.settings);
    setUsers(uRes.users);
    if (uRes.users.length > 0 && !newTokenUserId) {
      setNewTokenUserId(uRes.users[0].id);
    }
    setTokens(tRes.tokens);
    setUsageSummary(tRes.usageSummary);
    setRecentLogs(tRes.recentLogs);
    setPersonas(pRes.personas);
  }

  useEffect(() => {
    loadAll().catch(() => {});
  }, []);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaveMsg(null);
    const res = await adminApi.updateSettings(settings);
    setSettings(res.settings);
    setSaveMsg('AI API settings saved.');
  }

  async function handleTestLmStudio() {
    if (!settings) return;
    setLmTestResult(null);
    const res = await adminApi.testLmStudio(settings.lm_studio_url, settings.lm_studio_api_key);
    if (res.ok) {
      setLmModels(res.models);
      setLmTestResult({
        ok: true,
        msg: `Connected via ${res.source}. Found ${res.models.length} model(s).`,
      });
    } else {
      setLmTestResult({ ok: false, msg: res.error || 'Connection failed.' });
    }
  }

  async function handleTestDrawThings() {
    if (!settings) return;
    setDtTestResult(null);
    const res = await adminApi.testDrawThings(settings.draw_things_url);
    setDtTestResult({
      ok: res.ok,
      msg: res.ok ? 'Draw Things HTTP Server is reachable.' : res.error || 'Connection failed.',
    });
  }

  async function handleUpdateQuota(user: User, tokenQuota: number, imageQuota: number) {
    const res = await adminApi.updateUser(user.id, {
      token_quota: tokenQuota,
      image_credits_quota: imageQuota,
    });
    setUsers((prev) => prev.map((u) => (u.id === user.id ? res.user : u)));
  }

  async function handleResetUsage(userId: string) {
    const res = await adminApi.resetUserUsage(userId);
    setUsers((prev) => prev.map((u) => (u.id === userId ? res.user : u)));
  }

  async function handleToggleRole(user: User) {
    const nextRole = user.role === 'admin' ? 'user' : 'admin';
    const res = await adminApi.updateUser(user.id, { role: nextRole });
    setUsers((prev) => prev.map((u) => (u.id === user.id ? res.user : u)));
  }

  async function handleToggleActive(user: User) {
    const res = await adminApi.updateUser(user.id, { is_active: user.is_active === 0 });
    setUsers((prev) => prev.map((u) => (u.id === user.id ? res.user : u)));
  }

  async function handleIssueToken(e: React.FormEvent) {
    e.preventDefault();
    if (!newTokenUserId || !newTokenName.trim()) return;
    const res = await adminApi.createTokenForUser(newTokenUserId, newTokenName.trim());
    setCreatedSecret(res.token.raw_token);
    setNewTokenName('');
    const tRes = await adminApi.getTokensDashboard();
    setTokens(tRes.tokens);
  }

  async function handleRevokeToken(id: string) {
    await adminApi.revokeToken(id);
    setTokens((prev) => prev.map((t) => (t.id === id ? { ...t, is_revoked: 1 } : t)));
  }

  async function handleGuardrailTest() {
    const res = await adminApi.testGuardrail({
      text: guardPrompt,
      mode: guardMode,
      gender: guardGender,
      persona_id: guardPersonaId,
    });
    setGuardResult(
      `Allowed: ${res.decision.allowed} | Trigger: ${res.decision.trigger}${
        res.decision.reply ? ` | Reply: "${res.decision.reply}"` : ''
      }`
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-slate-950 overflow-hidden">
      <header className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 bg-slate-900/80 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="p-2 rounded-xl bg-slate-800/80 text-slate-200 md:hidden shrink-0"
            aria-label="Open menu"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-white truncate">Admin Panel</h1>
            <p className="text-[11px] sm:text-xs text-slate-400 truncate">
              Manage LM Studio, Draw Things, user tokens, and guardrails
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onBackToChat}
          className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white shrink-0"
        >
          Back
        </button>
      </header>

      <div className="px-4 sm:px-6 pt-2 border-b border-slate-800 bg-slate-900/40 flex gap-2 overflow-x-auto whitespace-nowrap">
        {[
          { id: 'apis', label: 'AI API Management', icon: Cpu },
          { id: 'tokens', label: 'Token & Key Management', icon: KeyRound },
          { id: 'users', label: 'Users & Guardrails', icon: Users },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as 'apis' | 'tokens' | 'users')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition ${
                tab === item.id
                  ? 'border-indigo-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {tab === 'apis' && settings && (
          <form onSubmit={handleSaveSettings} className="max-w-4xl space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">LM Studio (Chat API)</h2>
                  <button
                    type="button"
                    onClick={handleTestLmStudio}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600/20 border border-indigo-500/40 text-xs text-indigo-300 hover:bg-indigo-600/30"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    Test & List Models
                  </button>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Base URL</label>
                  <input
                    type="url"
                    value={settings.lm_studio_url}
                    onChange={(e) => setSettings({ ...settings, lm_studio_url: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">API Key (optional)</label>
                  <input
                    type="password"
                    value={settings.lm_studio_api_key}
                    onChange={(e) => setSettings({ ...settings, lm_studio_api_key: e.target.value })}
                    placeholder="lm-studio"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Active Chat Model</label>
                  <input
                    type="text"
                    value={settings.lm_studio_model}
                    onChange={(e) => setSettings({ ...settings, lm_studio_model: e.target.value })}
                    placeholder="local-model or exact model key"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                  {lmModels.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {lmModels.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSettings({ ...settings, lm_studio_model: m.id })}
                          className={`px-2 py-0.5 rounded text-[11px] border ${
                            settings.lm_studio_model === m.id
                              ? 'bg-indigo-600 text-white border-indigo-500'
                              : 'bg-slate-950 text-slate-300 border-slate-700'
                          }`}
                        >
                          {m.id} ({m.state})
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Temperature</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="2"
                      value={settings.lm_temperature}
                      onChange={(e) =>
                        setSettings({ ...settings, lm_temperature: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Max Tokens</label>
                    <input
                      type="number"
                      min="64"
                      max="16384"
                      value={settings.lm_max_tokens}
                      onChange={(e) =>
                        setSettings({ ...settings, lm_max_tokens: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>
                </div>

                {lmTestResult && (
                  <div
                    className={`flex items-center gap-2 text-xs px-3 py-2 rounded-xl border ${
                      lmTestResult.ok
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                    }`}
                  >
                    {lmTestResult.ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                    <span>{lmTestResult.msg}</span>
                  </div>
                )}
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">Draw Things (Image API)</h2>
                  <button
                    type="button"
                    onClick={handleTestDrawThings}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-fuchsia-600/20 border border-fuchsia-500/40 text-xs text-fuchsia-300 hover:bg-fuchsia-600/30"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    Test Server
                  </button>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Base URL</label>
                  <input
                    type="url"
                    value={settings.draw_things_url}
                    onChange={(e) => setSettings({ ...settings, draw_things_url: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Checkpoint / Model (optional)</label>
                  <input
                    type="text"
                    value={settings.draw_things_model}
                    onChange={(e) => setSettings({ ...settings, draw_things_model: e.target.value })}
                    placeholder="Leave empty to use active Draw Things model"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Steps</label>
                    <input
                      type="number"
                      value={settings.draw_things_steps}
                      onChange={(e) =>
                        setSettings({ ...settings, draw_things_steps: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">CFG Scale</label>
                    <input
                      type="number"
                      step="0.5"
                      value={settings.draw_things_cfg_scale}
                      onChange={(e) =>
                        setSettings({ ...settings, draw_things_cfg_scale: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Width (px)</label>
                    <input
                      type="number"
                      step="64"
                      value={settings.draw_things_width}
                      onChange={(e) =>
                        setSettings({ ...settings, draw_things_width: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Height (px)</label>
                    <input
                      type="number"
                      step="64"
                      value={settings.draw_things_height}
                      onChange={(e) =>
                        setSettings({ ...settings, draw_things_height: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>
                </div>

                {dtTestResult && (
                  <div
                    className={`flex items-center gap-2 text-xs px-3 py-2 rounded-xl border ${
                      dtTestResult.ok
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                    }`}
                  >
                    {dtTestResult.ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                    <span>{dtTestResult.msg}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <div className="text-xs text-emerald-300">{saveMsg}</div>
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
              >
                <Save className="w-4 h-4" />
                Save AI API Settings
              </button>
            </div>
          </form>
        )}

        {tab === 'tokens' && (
          <div className="max-w-5xl space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="text-xs text-slate-400">Total Tokens Consumed</div>
                <div className="text-2xl font-bold text-white mt-1">
                  {usageSummary.total_tokens.toLocaleString()}
                </div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="text-xs text-slate-400">LM Studio Chat Tokens</div>
                <div className="text-2xl font-bold text-indigo-300 mt-1">
                  {usageSummary.chat_tokens.toLocaleString()}
                </div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="text-xs text-slate-400">Draw Things Images Created</div>
                <div className="text-2xl font-bold text-fuchsia-300 mt-1">
                  {usageSummary.image_count}
                </div>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
              <h2 className="text-sm font-bold text-white mb-4">User Token & Image Quotas</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2 pr-4">User</th>
                      <th className="py-2 pr-4">Tokens Used</th>
                      <th className="py-2 pr-4">Token Quota</th>
                      <th className="py-2 pr-4">Images Used</th>
                      <th className="py-2 pr-4">Image Quota</th>
                      <th className="py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="py-3 pr-4 font-medium text-white">
                          {u.display_name} <span className="text-slate-500">(@{u.username})</span>
                        </td>
                        <td className="py-3 pr-4 font-mono text-slate-300">
                          {u.tokens_used.toLocaleString()}
                        </td>
                        <td className="py-3 pr-4">
                          <input
                            type="number"
                            defaultValue={u.token_quota}
                            onBlur={(e) =>
                              handleUpdateQuota(u, Number(e.target.value), u.image_credits_quota)
                            }
                            className="w-28 px-2 py-1 rounded bg-slate-950 border border-slate-800 text-white font-mono"
                          />
                        </td>
                        <td className="py-3 pr-4 font-mono text-slate-300">{u.image_credits_used}</td>
                        <td className="py-3 pr-4">
                          <input
                            type="number"
                            defaultValue={u.image_credits_quota}
                            onBlur={(e) =>
                              handleUpdateQuota(u, u.token_quota, Number(e.target.value))
                            }
                            className="w-20 px-2 py-1 rounded bg-slate-950 border border-slate-800 text-white font-mono"
                          />
                        </td>
                        <td className="py-3">
                          <button
                            type="button"
                            onClick={() => handleResetUsage(u.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Reset
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <h2 className="text-sm font-bold text-white">API Access Tokens (cc_...)</h2>
              <form onSubmit={handleIssueToken} className="flex flex-wrap gap-2">
                <select
                  value={newTokenUserId}
                  onChange={(e) => setNewTokenUserId(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      @{u.username}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={newTokenName}
                  onChange={(e) => setNewTokenName(e.target.value)}
                  placeholder="Token label (e.g. CLI integration)"
                  className="flex-1 min-w-48 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Issue Token
                </button>
              </form>

              {createdSecret && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200">
                  Copy this API token now (shown once):{' '}
                  <code className="font-mono font-bold text-white select-all">{createdSecret}</code>
                </div>
              )}

              <div className="space-y-2">
                {tokens.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-white">{t.name}</span>{' '}
                      <span className="text-slate-500">(@{t.username})</span> •{' '}
                      <code className="text-indigo-300">{t.token_prefix}...</code>
                    </div>
                    {t.is_revoked ? (
                      <span className="text-rose-400">Revoked</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRevokeToken(t.id)}
                        className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {recentLogs.length > 0 && (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
                <h2 className="text-sm font-bold text-white mb-3">Recent Token Usage Logs</h2>
                <div className="space-y-1.5 text-xs">
                  {recentLogs.slice(0, 10).map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-950 border border-slate-800/80"
                    >
                      <span>
                        <strong className="text-white">@{log.username}</strong> • {log.kind} •{' '}
                        <span className="text-slate-400">{log.model}</span>
                      </span>
                      <span className="font-mono text-indigo-300">+{log.total_tokens} tokens</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'users' && (
          <div className="max-w-5xl space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
              <h2 className="text-sm font-bold text-white mb-4">Registered Users</h2>
              <div className="space-y-2">
                {users.map((u) => (
                  <div
                    key={u.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-white">
                        {u.display_name} (@{u.username})
                      </div>
                      <div className="text-slate-400">
                        {u.email} • Gender: <span className="text-indigo-300">{u.gender}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleRole(u)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
                      >
                        Role: {u.role}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(u)}
                        className={`px-3 py-1.5 rounded-lg font-medium ${
                          u.is_active
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                        }`}
                      >
                        {u.is_active ? 'Active' : 'Disabled'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-amber-400" />
                <h2 className="text-sm font-bold text-white">Guardrail & Playful Deflection Tester</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={guardMode}
                  onChange={(e) => setGuardMode(e.target.value as ChatMode)}
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                >
                  <option value="censored">Censored Mode</option>
                  <option value="private">Private Uncensored Mode</option>
                </select>
                <select
                  value={guardGender}
                  onChange={(e) => setGuardGender(e.target.value as Gender)}
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                >
                  <option value="man">User Gender: Man</option>
                  <option value="woman">User Gender: Woman</option>
                  <option value="non_binary">User Gender: Non-binary</option>
                  <option value="prefer_not_to_say">User Gender: Unspecified</option>
                </select>
                <select
                  value={guardPersonaId}
                  onChange={(e) => setGuardPersonaId(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                >
                  {personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={guardPrompt}
                  onChange={(e) => setGuardPrompt(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={handleGuardrailTest}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white"
                >
                  Test Rule
                </button>
              </div>
              {guardResult && (
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200">
                  {guardResult}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
