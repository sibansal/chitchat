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
import { adminApi, personasApi, type SaveApiConfigPayload } from '../api/client';
import type {
  AiApiConfig,
  ApiConfigKind,
  ApiProviderType,
  ApiTokenItem,
  ChatMode,
  Gender,
  LmStudioModel,
  Persona,
  User,
} from '../types';
import { ConfirmDialog } from './ConfirmDialog';

interface AdminPanelProps {
  onBackToChat: () => void;
  onOpenMobileMenu: () => void;
}

const IMAGE_SIZE_PRESETS = [
  { label: '512 x 512', w: 512, h: 512 },
  { label: '768 x 768', w: 768, h: 768 },
  { label: '1024 x 1024', w: 1024, h: 1024 },
  { label: '768 x 1024', w: 768, h: 1024 },
  { label: '1024 x 576', w: 1024, h: 576 },
];

function emptyConfigForm(kind: ApiConfigKind): SaveApiConfigPayload {
  if (kind === 'chat') {
    return {
      name: 'New Chat API',
      kind: 'chat',
      provider_type: 'lmstudio',
      base_url: 'http://localhost:1234',
      endpoint_path: '/v1/chat/completions',
      api_key: '',
      model: '',
      temperature: 0.85,
      max_tokens: 600,
      width: 768,
      height: 768,
      steps: 20,
      cfg_scale: 7.0,
      negative_prompt: '',
      negative_prompt_safe: '',
      negative_prompt_private: '',
      prompt_append_safe: '',
      prompt_append_private: '',
      include_persona: false,
      keep_face_same: false,
      use_phi_beauty_ratio: false,
      custom_params_json: '{}',
      custom_headers_json: '{}',
      is_active: false,
    };
  }
  return {
    name: 'New Image API',
    kind: 'image',
    provider_type: 'drawthings',
    base_url: 'http://localhost:7860',
    endpoint_path: '/sdapi/v1/txt2img',
    api_key: '',
    model: '',
    temperature: 0.85,
    max_tokens: 600,
    width: 768,
    height: 768,
    steps: 20,
    cfg_scale: 7.0,
    negative_prompt: 'blurry, low quality, deformed, watermark',
    negative_prompt_safe:
      'blurry, low quality, deformed, watermark, extra limbs, nsfw, nude, explicit',
    negative_prompt_private: 'blurry, low quality, deformed, watermark, extra limbs',
    prompt_append_safe: '',
    prompt_append_private: '',
    include_persona: true,
    keep_face_same: true,
    use_phi_beauty_ratio: false,
    custom_params_json: '{}',
    custom_headers_json: '{}',
    is_active: false,
  };
}

function configToForm(c: AiApiConfig): SaveApiConfigPayload {
  return {
    name: c.name,
    kind: c.kind,
    provider_type: c.provider_type,
    base_url: c.base_url,
    endpoint_path: c.endpoint_path,
    api_key: c.api_key,
    model: c.model,
    temperature: c.temperature,
    max_tokens: c.max_tokens,
    width: c.width,
    height: c.height,
    steps: c.steps,
    cfg_scale: c.cfg_scale,
    negative_prompt: c.negative_prompt,
    negative_prompt_safe: c.negative_prompt_safe,
    negative_prompt_private: c.negative_prompt_private,
    prompt_append_safe: c.prompt_append_safe,
    prompt_append_private: c.prompt_append_private,
    include_persona: c.include_persona === 1,
    keep_face_same: c.keep_face_same === 1,
    use_phi_beauty_ratio: c.use_phi_beauty_ratio === 1,
    custom_params_json: c.custom_params_json,
    custom_headers_json: c.custom_headers_json,
    is_active: c.is_active === 1,
  };
}

export const AdminPanel: React.FC<AdminPanelProps> = ({ onBackToChat, onOpenMobileMenu }) => {
  const [tab, setTab] = useState<'apis' | 'tokens' | 'users'>('apis');
  const [configs, setConfigs] = useState<AiApiConfig[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SaveApiConfigPayload>(emptyConfigForm('chat'));
  const [discoveredModels, setDiscoveredModels] = useState<LmStudioModel[]>([]);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [users, setUsers] = useState<User[]>([]);
  const [tokens, setTokens] = useState<ApiTokenItem[]>([]);
  const [usageSummary, setUsageSummary] = useState({ total_tokens: 0, chat_tokens: 0, image_count: 0 });
  const [recentLogs, setRecentLogs] = useState<
    Array<{ id: string; username: string; kind: string; model: string; total_tokens: number; created_at: string }>
  >([]);

  const [newTokenUserId, setNewTokenUserId] = useState('');
  const [newTokenName, setNewTokenName] = useState('');
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  const [personas, setPersonas] = useState<Persona[]>([]);
  const [guardPrompt, setGuardPrompt] = useState('Let us do uncensored spicy chat');
  const [guardMode, setGuardMode] = useState<ChatMode>('censored');
  const [guardGender, setGuardGender] = useState<Gender>('man');
  const [guardPersonaId, setGuardPersonaId] = useState('aanya-sharma');
  const [guardResult, setGuardResult] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  async function loadAll() {
    const [cRes, uRes, tRes, pRes] = await Promise.all([
      adminApi.listConfigs(),
      adminApi.listUsers(),
      adminApi.getTokensDashboard(),
      personasApi.list(false),
    ]);
    setConfigs(cRes.configs);
    if (cRes.configs.length > 0 && !editingId) {
      const first = cRes.configs[0];
      setEditingId(first.id);
      setForm(configToForm(first));
    }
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

  function startNewConfig(kind: ApiConfigKind) {
    setEditingId(null);
    setForm(emptyConfigForm(kind));
    setTestResult(null);
    setDiscoveredModels([]);
    setSaveMsg(null);
    setFormError(null);
  }

  function selectConfigForEdit(c: AiApiConfig) {
    setEditingId(c.id);
    setForm(configToForm(c));
    setTestResult(null);
    setDiscoveredModels([]);
    setSaveMsg(null);
    setFormError(null);
  }

  function handleProviderChange(provider: ApiProviderType) {
    const kind: ApiConfigKind =
      provider === 'lmstudio' || provider === 'generic_chat' ? 'chat' : 'image';
    const defaultPath =
      provider === 'lmstudio' || provider === 'generic_chat'
        ? '/v1/chat/completions'
        : provider === 'drawthings'
          ? '/sdapi/v1/txt2img'
          : '/v1/images/generations';

    setForm((prev) => ({
      ...prev,
      kind,
      provider_type: provider,
      endpoint_path: prev.endpoint_path || defaultPath,
    }));
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSaveMsg(null);
    setFormError(null);
    try {
      const res = editingId
        ? await adminApi.updateConfig(editingId, form)
        : await adminApi.createConfig(form);
      const listRes = await adminApi.listConfigs();
      setConfigs(listRes.configs);
      setEditingId(res.config.id);
      setForm(configToForm(res.config));
      setSaveMsg(`Saved "${res.config.name}".`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save config.');
    }
  }

  async function handleActivate(id: string) {
    await adminApi.activateConfig(id);
    const listRes = await adminApi.listConfigs();
    setConfigs(listRes.configs);
    if (editingId === id) {
      const updated = listRes.configs.find((c) => c.id === id);
      if (updated) setForm(configToForm(updated));
    }
  }

  function requestDeleteConfig(cfg: AiApiConfig) {
    setConfirmState({
      title: 'Delete AI API Config?',
      message: `Are you sure you want to delete "${cfg.name}" (${cfg.base_url})?`,
      onConfirm: async () => {
        setConfirmState(null);
        await handleDelete(cfg.id);
      },
    });
  }

  async function handleDelete(id: string) {
    setFormError(null);
    try {
      await adminApi.deleteConfig(id);
      const listRes = await adminApi.listConfigs();
      setConfigs(listRes.configs);
      if (editingId === id && listRes.configs[0]) {
        selectConfigForEdit(listRes.configs[0]);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not delete config.');
    }
  }

  async function handleTestConfig(id: string) {
    setTestResult(null);
    setDiscoveredModels([]);
    try {
      const res = await adminApi.testConfig(id);
      if (res.ok) {
        if (res.models) setDiscoveredModels(res.models);
        const detail = res.models
          ? `Connected (${res.source}). Found ${res.models.length} model(s).`
          : 'Endpoint is reachable.';
        setTestResult({ ok: true, msg: detail });
      } else {
        setTestResult({ ok: false, msg: res.error || 'Connection failed.' });
      }
    } catch (err) {
      setTestResult({ ok: false, msg: err instanceof Error ? err.message : 'Test failed.' });
    }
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

  function requestRevokeToken(tokenItem: ApiTokenItem) {
    setConfirmState({
      title: 'Revoke API Token?',
      message: `Are you sure you want to revoke "${tokenItem.name}" (${tokenItem.token_prefix}...)?`,
      onConfirm: async () => {
        setConfirmState(null);
        await handleRevokeToken(tokenItem.id);
      },
    });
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
    <div className="flex-1 flex flex-col h-full min-w-0 bg-[#0b141a] overflow-hidden">
      <header className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#2a3942] bg-[#202c33] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="p-2 rounded-full bg-[#2a3942] text-[#e9edef] md:hidden shrink-0"
            aria-label="Back to chats"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-[#e9edef] truncate">Admin Panel</h1>
            <p className="text-[11px] sm:text-xs text-[#8696a0] truncate">
              Manage chat and image API configs, sizes, custom params, tokens, and guardrails
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onBackToChat}
          className="px-4 py-2 rounded-full bg-[#00a884] hover:bg-[#029070] text-xs font-semibold text-[#111b21] shrink-0"
        >
          Back
        </button>
      </header>

      <div className="px-4 sm:px-6 pt-2 border-b border-[#2a3942] bg-[#111b21] flex gap-2 overflow-x-auto whitespace-nowrap">
        {[
          { id: 'apis', label: 'AI API Configs', icon: Cpu },
          { id: 'tokens', label: 'Tokens & Quotas', icon: KeyRound },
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

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {tab === 'apis' && (
          <div className="max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white">Stored API Configurations</h2>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => startNewConfig('chat')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-[11px] font-semibold text-white"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Chat API
                  </button>
                  <button
                    type="button"
                    onClick={() => startNewConfig('image')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 text-[11px] font-semibold text-white"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Image API
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {configs.map((c) => {
                  const isEditing = editingId === c.id;
                  return (
                    <div
                      key={c.id}
                      onClick={() => selectConfigForEdit(c)}
                      className={`p-3.5 rounded-2xl border cursor-pointer transition ${
                        isEditing
                          ? 'bg-indigo-600/15 border-indigo-500/60'
                          : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-white">{c.name}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                                c.kind === 'chat'
                                  ? 'bg-indigo-500/20 text-indigo-300'
                                  : 'bg-fuchsia-500/20 text-fuchsia-300'
                              }`}
                            >
                              {c.provider_type}
                            </span>
                            {c.is_active === 1 && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 text-emerald-300">
                                Active
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate mt-1">
                            {c.base_url}
                            {c.endpoint_path}
                          </div>
                          {c.kind === 'image' && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {c.width}x{c.height} • Steps {c.steps} • Persona:{' '}
                              {c.include_persona === 1 ? 'On' : 'Off'} • Face:{' '}
                              {c.keep_face_same === 1 ? 'On' : 'Off'} • Phi:{' '}
                              {c.use_phi_beauty_ratio === 1 ? 'On' : 'Off'}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="mt-2.5 flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
                        {c.is_active === 0 && (
                          <button
                            type="button"
                            onClick={() => handleActivate(c.id)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-[11px] font-medium text-emerald-300 hover:bg-emerald-600/30"
                          >
                            Set Active
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleTestConfig(c.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200"
                        >
                          <Activity className="w-3 h-3" />
                          Test
                        </button>
                        <button
                          type="button"
                          onClick={() => requestDeleteConfig(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-950 text-[11px] text-rose-300"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={handleSaveConfig}
              className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 h-fit"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white">
                  {editingId ? `Edit "${form.name}"` : `Create ${form.kind.toUpperCase()} API Config`}
                </h2>
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                    className="rounded border-slate-700 bg-slate-950"
                  />
                  Active default for {form.kind}
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Config Name</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Provider Type</label>
                  <select
                    value={form.provider_type}
                    onChange={(e) => handleProviderChange(e.target.value as ApiProviderType)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  >
                    <option value="lmstudio">LM Studio (Chat)</option>
                    <option value="generic_chat">Generic Chat API (OpenAI / Custom)</option>
                    <option value="drawthings">Draw Things (Image)</option>
                    <option value="generic_image">Generic Image API (REST / DALL-E)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">Base URL</label>
                  <input
                    type="url"
                    required
                    value={form.base_url}
                    onChange={(e) => setForm({ ...form, base_url: e.target.value })}
                    placeholder="http://localhost:1234"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Endpoint Path</label>
                  <input
                    type="text"
                    value={form.endpoint_path}
                    onChange={(e) => setForm({ ...form, endpoint_path: e.target.value })}
                    placeholder="/v1/chat/completions"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">API Key / Bearer Token</label>
                  <input
                    type="password"
                    value={form.api_key}
                    onChange={(e) => setForm({ ...form, api_key: e.target.value })}
                    placeholder="Optional secret token"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Model Name</label>
                  <input
                    type="text"
                    value={form.model}
                    onChange={(e) => setForm({ ...form, model: e.target.value })}
                    placeholder="Leave empty for server default"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                </div>
              </div>

              {discoveredModels.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {discoveredModels.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setForm({ ...form, model: m.id })}
                      className={`px-2 py-0.5 rounded text-[11px] border ${
                        form.model === m.id
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : 'bg-slate-950 text-slate-300 border-slate-700'
                      }`}
                    >
                      {m.id} ({m.state})
                    </button>
                  ))}
                </div>
              )}

              {form.kind === 'chat' ? (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Temperature</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="2"
                      value={form.temperature}
                      onChange={(e) => setForm({ ...form, temperature: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Max Tokens</label>
                    <input
                      type="number"
                      min="32"
                      max="16384"
                      value={form.max_tokens}
                      onChange={(e) => setForm({ ...form, max_tokens: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">Image Size Presets</label>
                    <div className="flex flex-wrap gap-1.5">
                      {IMAGE_SIZE_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setForm({ ...form, width: p.w, height: p.h })}
                          className={`px-2.5 py-1 rounded-lg text-[11px] border ${
                            form.width === p.w && form.height === p.h
                              ? 'bg-fuchsia-600/25 border-fuchsia-500 text-fuchsia-200'
                              : 'bg-slate-950 border-slate-800 text-slate-300'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Width (px)</label>
                      <input
                        type="number"
                        step="64"
                        min="128"
                        max="4096"
                        value={form.width}
                        onChange={(e) => setForm({ ...form, width: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Height (px)</label>
                      <input
                        type="number"
                        step="64"
                        min="128"
                        max="4096"
                        value={form.height}
                        onChange={(e) => setForm({ ...form, height: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Steps</label>
                      <input
                        type="number"
                        min="1"
                        max="150"
                        value={form.steps}
                        onChange={(e) => setForm({ ...form, steps: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">CFG Scale</label>
                      <input
                        type="number"
                        step="0.5"
                        min="1"
                        max="30"
                        value={form.cfg_scale}
                        onChange={(e) => setForm({ ...form, cfg_scale: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        Safe Chat Prompt Append (Censored)
                      </label>
                      <textarea
                        rows={2}
                        value={form.prompt_append_safe}
                        onChange={(e) =>
                          setForm({ ...form, prompt_append_safe: e.target.value })
                        }
                        placeholder="e.g. candid natural light, modest casual outfit"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        NSFW / Private Chat Prompt Append
                      </label>
                      <textarea
                        rows={2}
                        value={form.prompt_append_private}
                        onChange={(e) =>
                          setForm({ ...form, prompt_append_private: e.target.value })
                        }
                        placeholder="e.g. moody intimate lighting, cinematic portrait"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        Safe Chat Negative Prompt (Censored Mode)
                      </label>
                      <textarea
                        rows={2}
                        value={form.negative_prompt_safe}
                        onChange={(e) =>
                          setForm({ ...form, negative_prompt_safe: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        Private Chat Negative Prompt (Private Mode)
                      </label>
                      <textarea
                        rows={2}
                        value={form.negative_prompt_private}
                        onChange={(e) =>
                          setForm({ ...form, negative_prompt_private: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-4 pt-1">
                    <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.include_persona}
                        onChange={(e) => setForm({ ...form, include_persona: e.target.checked })}
                        className="rounded border-slate-700 bg-slate-950"
                      />
                      Allow Persona in Image API
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.keep_face_same}
                        onChange={(e) => setForm({ ...form, keep_face_same: e.target.checked })}
                        className="rounded border-slate-700 bg-slate-950"
                      />
                      Keep Face Same (Consistent Identity)
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.use_phi_beauty_ratio}
                        onChange={(e) =>
                          setForm({ ...form, use_phi_beauty_ratio: e.target.checked })
                        }
                        className="rounded border-slate-700 bg-slate-950"
                      />
                      Apply Phi 1.618 Beauty Ratio to Face
                    </label>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Custom Body Params (JSON)
                  </label>
                  <textarea
                    rows={3}
                    value={form.custom_params_json}
                    onChange={(e) => setForm({ ...form, custom_params_json: e.target.value })}
                    placeholder='{"sampler_name": "UniPC", "seed": -1}'
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Custom HTTP Headers (JSON)
                  </label>
                  <textarea
                    rows={3}
                    value={form.custom_headers_json}
                    onChange={(e) => setForm({ ...form, custom_headers_json: e.target.value })}
                    placeholder='{"X-Custom-Auth": "..."}'
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white"
                  />
                </div>
              </div>

              {testResult && (
                <div
                  className={`flex items-center gap-2 text-xs px-3 py-2 rounded-xl border ${
                    testResult.ok
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  }`}
                >
                  {testResult.ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                  <span>{testResult.msg}</span>
                </div>
              )}

              {formError && (
                <div className="text-xs px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300">
                  {formError}
                </div>
              )}

              {saveMsg && (
                <div className="text-xs px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                  {saveMsg}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                {editingId && (
                  <button
                    type="button"
                    onClick={() => handleTestConfig(editingId)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
                  >
                    <Activity className="w-4 h-4" />
                    Test Saved
                  </button>
                )}
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                >
                  <Save className="w-4 h-4" />
                  {editingId ? 'Save Changes' : 'Create Config'}
                </button>
              </div>
            </form>
          </div>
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
                <div className="text-xs text-slate-400">Chat Tokens</div>
                <div className="text-2xl font-bold text-indigo-300 mt-1">
                  {usageSummary.chat_tokens.toLocaleString()}
                </div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="text-xs text-slate-400">Images Created</div>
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
                        onClick={() => requestRevokeToken(t)}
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
                  <option value="trans">User Gender: Trans</option>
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

      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel="Yes, Delete"
          cancelLabel="No"
          onConfirm={() => {
            void confirmState.onConfirm();
          }}
          onCancel={() => setConfirmState(null)}
        />
      )}
    </div>
  );
};
