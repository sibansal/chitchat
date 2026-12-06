import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  KeyRound,
  Menu,
  Palette,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Save,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { adminApi, personasApi, type SaveApiConfigPayload } from '../api/client';
import type {
  AiApiConfig,
  ApiConfigKind,
  ApiProviderType,
  ApiTokenItem,
  AppBranding,
  AppTheme,
  ChatMode,
  Gender,
  LmStudioModel,
  Persona,
  User,
} from '../types';
import { AdminPersonasTab } from './AdminPersonasTab';
import { ConfirmDialog } from './ConfirmDialog';

interface AdminPanelProps {
  defaultTheme: AppTheme;
  branding: AppBranding;
  onDefaultThemeChanged: (theme: AppTheme) => void;
  onBrandingChanged: (branding: AppBranding) => void;
  onBackToChat: () => void;
  onOpenMobileMenu: () => void;
  desktopSidebarHidden?: boolean;
  onShowSidebarDesktop?: () => void;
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

const inputCls =
  'w-full px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]';

export const AdminPanel: React.FC<AdminPanelProps> = ({
  defaultTheme,
  branding,
  onDefaultThemeChanged,
  onBrandingChanged,
  onBackToChat,
  onOpenMobileMenu,
  desktopSidebarHidden,
  onShowSidebarDesktop,
}) => {
  const [tab, setTab] = useState<'apis' | 'personas' | 'tokens' | 'users'>('apis');
  const [configs, setConfigs] = useState<AiApiConfig[]>([]);
  const [savingTheme, setSavingTheme] = useState(false);
  const [themeMsg, setThemeMsg] = useState<string | null>(null);
  const [brandForm, setBrandForm] = useState<AppBranding>(branding);
  const [savingBrand, setSavingBrand] = useState(false);
  const [brandMsg, setBrandMsg] = useState<string | null>(null);
  const [brandErr, setBrandErr] = useState<string | null>(null);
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
    const [cRes, uRes, tRes, pRes, sRes] = await Promise.all([
      adminApi.listConfigs(),
      adminApi.listUsers(),
      adminApi.getTokensDashboard(),
      personasApi.list(false),
      adminApi.getSettings(),
    ]);
    if (sRes.settings.default_theme) {
      onDefaultThemeChanged(sRes.settings.default_theme);
    }
    const loadedBrand: AppBranding = {
      app_name: sRes.settings.app_name?.trim() || 'Chitchat',
      app_tagline: sRes.settings.app_tagline ?? 'I am all ears',
      app_logo_url: sRes.settings.app_logo_url ?? '',
      app_favicon_url: sRes.settings.app_favicon_url ?? '',
    };
    setBrandForm(loadedBrand);
    onBrandingChanged(loadedBrand);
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

  async function handleSaveDefaultTheme(nextTheme: AppTheme) {
    setSavingTheme(true);
    setThemeMsg(null);
    try {
      const res = await adminApi.updateSettings({ default_theme: nextTheme });
      const saved = res.settings.default_theme ?? nextTheme;
      onDefaultThemeChanged(saved);
      setThemeMsg(
        `Default theme on app open set to ${saved === 'apple_liquid' ? 'Liquid Glass' : 'WhatsApp Dark'}.`
      );
    } catch (err) {
      setThemeMsg(err instanceof Error ? err.message : 'Failed to save default theme.');
    } finally {
      setSavingTheme(false);
    }
  }

  function handleBrandFileUpload(field: 'app_logo_url' | 'app_favicon_url', file?: File | null) {
    if (!file) return;
    if (file.size > 1_200_000) {
      setBrandErr('Image file is too large (max 1.2 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (result) {
        setBrandErr(null);
        setBrandForm((prev) => ({ ...prev, [field]: result }));
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveBranding(e: React.FormEvent) {
    e.preventDefault();
    setSavingBrand(true);
    setBrandMsg(null);
    setBrandErr(null);
    try {
      const payload = {
        app_name: brandForm.app_name.trim() || 'Chitchat',
        app_tagline: brandForm.app_tagline.trim(),
        app_logo_url: brandForm.app_logo_url.trim(),
        app_favicon_url: brandForm.app_favicon_url.trim(),
      };
      const res = await adminApi.updateSettings(payload);
      const nextBrand: AppBranding = {
        app_name: res.settings.app_name?.trim() || payload.app_name,
        app_tagline: res.settings.app_tagline ?? payload.app_tagline,
        app_logo_url: res.settings.app_logo_url ?? payload.app_logo_url,
        app_favicon_url: res.settings.app_favicon_url ?? payload.app_favicon_url,
      };
      setBrandForm(nextBrand);
      onBrandingChanged(nextBrand);
      setBrandMsg('App branding updated.');
    } catch (err) {
      setBrandErr(err instanceof Error ? err.message : 'Failed to save branding.');
    } finally {
      setSavingBrand(false);
    }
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
          {desktopSidebarHidden && onShowSidebarDesktop && (
            <button
              type="button"
              onClick={onShowSidebarDesktop}
              className="hidden md:inline-flex p-2 rounded-full bg-[#2a3942] text-[#e9edef] hover:bg-[#3b4a54] shrink-0"
              title="Show sidebar"
              aria-label="Show sidebar"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}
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
          { id: 'personas', label: 'AI Personas', icon: Sparkles },
          { id: 'tokens', label: 'Tokens & Quotas', icon: KeyRound },
          { id: 'users', label: 'Users & Guardrails', icon: Users },
        ].map((item) => {
          const Icon = item.icon;
          async function handleSaveDefaultTheme(nextTheme: AppTheme) {
    setSavingTheme(true);
    setThemeMsg(null);
    try {
      const res = await adminApi.updateSettings({ default_theme: nextTheme });
      const saved = res.settings.default_theme ?? nextTheme;
      onDefaultThemeChanged(saved);
      setThemeMsg(
        `Default theme on app open set to ${saved === 'apple_liquid' ? 'Liquid Glass' : 'WhatsApp Dark'}.`
      );
    } catch (err) {
      setThemeMsg(err instanceof Error ? err.message : 'Failed to save default theme.');
    } finally {
      setSavingTheme(false);
    }
  }

  function handleBrandFileUpload(field: 'app_logo_url' | 'app_favicon_url', file?: File | null) {
    if (!file) return;
    if (file.size > 1_200_000) {
      setBrandErr('Image file is too large (max 1.2 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (result) {
        setBrandErr(null);
        setBrandForm((prev) => ({ ...prev, [field]: result }));
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveBranding(e: React.FormEvent) {
    e.preventDefault();
    setSavingBrand(true);
    setBrandMsg(null);
    setBrandErr(null);
    try {
      const payload = {
        app_name: brandForm.app_name.trim() || 'Chitchat',
        app_tagline: brandForm.app_tagline.trim(),
        app_logo_url: brandForm.app_logo_url.trim(),
        app_favicon_url: brandForm.app_favicon_url.trim(),
      };
      const res = await adminApi.updateSettings(payload);
      const nextBrand: AppBranding = {
        app_name: res.settings.app_name?.trim() || payload.app_name,
        app_tagline: res.settings.app_tagline ?? payload.app_tagline,
        app_logo_url: res.settings.app_logo_url ?? payload.app_logo_url,
        app_favicon_url: res.settings.app_favicon_url ?? payload.app_favicon_url,
      };
      setBrandForm(nextBrand);
      onBrandingChanged(nextBrand);
      setBrandMsg('App branding updated.');
    } catch (err) {
      setBrandErr(err instanceof Error ? err.message : 'Failed to save branding.');
    } finally {
      setSavingBrand(false);
    }
  }

  return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as 'apis' | 'personas' | 'tokens' | 'users')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition ${
                tab === item.id
                  ? 'border-[#00a884] text-[#00a884]'
                  : 'border-transparent text-[#8696a0] hover:text-[#e9edef]'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
        {tab === 'apis' && (
          <div className="max-w-6xl space-y-6">
            <div className="p-4 rounded-2xl bg-[#111b21] border border-[#2a3942] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#00a884]">
                  <Palette className="w-4 h-4" />
                  Default Theme on App Open
                </div>
                <p className="text-xs text-[#8696a0] mt-0.5">
                  Choose which interface greets visitors on app launch unless a user overrides it in Settings.
                </p>
                {themeMsg && <p className="text-[11px] text-[#00a884] mt-1">{themeMsg}</p>}
              </div>
              <div className="flex gap-2 shrink-0">
                {(
                  [
                    { id: 'whatsapp' as const, label: 'WhatsApp Dark' },
                    { id: 'apple_liquid' as const, label: 'Liquid Glass' },
                  ] as const
                ).map((item) => {
                  const active = defaultTheme === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={savingTheme}
                      onClick={() => void handleSaveDefaultTheme(item.id)}
                      className={`px-3.5 py-2 rounded-full text-xs font-semibold border transition disabled:opacity-60 ${
                        active
                          ? 'bg-[#00a884] border-[#00a884] text-[#111b21]'
                          : 'bg-[#202c33] border-[#2a3942] text-[#e9edef] hover:border-[#3b4a54]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={handleSaveBranding}
              className="p-4 rounded-2xl bg-[#111b21] border border-[#2a3942] space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#00a884]">
                    <Sparkles className="w-4 h-4" />
                    App Branding (Name, Tagline, Logo & Favicon)
                  </div>
                  <p className="text-xs text-[#8696a0] mt-0.5">
                    Customize the browser title, favicon, and logo shown on sign-in, sidebar, and home screen.
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={savingBrand}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#00a884] hover:bg-[#029070] text-xs font-semibold text-[#111b21] disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingBrand ? 'Saving...' : 'Save Branding'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#8696a0] mb-1">App Name</label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={brandForm.app_name}
                    onChange={(e) => setBrandForm({ ...brandForm, app_name: e.target.value })}
                    placeholder="Chitchat"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#8696a0] mb-1">Tagline</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={brandForm.app_tagline}
                    onChange={(e) => setBrandForm({ ...brandForm, app_tagline: e.target.value })}
                    placeholder="I am all ears"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-2">
                  <label className="block text-xs text-[#8696a0]">Logo URL or Upload</label>
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-full bg-[#202c33] border border-[#2a3942] flex items-center justify-center overflow-hidden shrink-0">
                      {brandForm.app_logo_url ? (
                        <img
                          src={brandForm.app_logo_url}
                          alt="Logo preview"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Sparkles className="w-4 h-4 text-[#00a884]" />
                      )}
                    </div>
                    <input
                      type="text"
                      value={brandForm.app_logo_url}
                      onChange={(e) => setBrandForm({ ...brandForm, app_logo_url: e.target.value })}
                      placeholder="https://... or upload image"
                      className={inputCls}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#2a3942] hover:bg-[#3b4a54] text-[11px] font-medium text-[#e9edef] cursor-pointer">
                      <Upload className="w-3 h-3" />
                      Upload Logo
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleBrandFileUpload('app_logo_url', e.target.files?.[0])}
                      />
                    </label>
                    {brandForm.app_logo_url && (
                      <button
                        type="button"
                        onClick={() => setBrandForm({ ...brandForm, app_logo_url: '' })}
                        className="px-2.5 py-1 rounded-full bg-[#202c33] text-[11px] text-[#aebac1] hover:text-white"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs text-[#8696a0]">Favicon URL or Upload</label>
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-lg bg-[#202c33] border border-[#2a3942] flex items-center justify-center overflow-hidden shrink-0">
                      {brandForm.app_favicon_url ? (
                        <img
                          src={brandForm.app_favicon_url}
                          alt="Favicon preview"
                          className="w-6 h-6 object-contain"
                        />
                      ) : (
                        <Sparkles className="w-4 h-4 text-[#8696a0]" />
                      )}
                    </div>
                    <input
                      type="text"
                      value={brandForm.app_favicon_url}
                      onChange={(e) =>
                        setBrandForm({ ...brandForm, app_favicon_url: e.target.value })
                      }
                      placeholder="https://.../favicon.ico or upload"
                      className={inputCls}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#2a3942] hover:bg-[#3b4a54] text-[11px] font-medium text-[#e9edef] cursor-pointer">
                      <Upload className="w-3 h-3" />
                      Upload Favicon
                      <input
                        type="file"
                        accept="image/*,.ico,.svg"
                        className="hidden"
                        onChange={(e) =>
                          handleBrandFileUpload('app_favicon_url', e.target.files?.[0])
                        }
                      />
                    </label>
                    {brandForm.app_favicon_url && (
                      <button
                        type="button"
                        onClick={() => setBrandForm({ ...brandForm, app_favicon_url: '' })}
                        className="px-2.5 py-1 rounded-full bg-[#202c33] text-[11px] text-[#aebac1] hover:text-white"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {brandMsg && <p className="text-[11px] text-[#00a884]">{brandMsg}</p>}
              {brandErr && <p className="text-[11px] text-rose-300">{brandErr}</p>}
            </form>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#e9edef]">Stored API Configurations</h2>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => startNewConfig('chat')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#00a884] hover:bg-[#029070] text-[11px] font-semibold text-[#111b21]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Chat API
                  </button>
                  <button
                    type="button"
                    onClick={() => startNewConfig('image')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#005c4b] hover:bg-[#00745f] text-[11px] font-semibold text-[#e9edef]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Image API
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {configs.map((c) => {
                  const isEditing = editingId === c.id;
                  async function handleSaveDefaultTheme(nextTheme: AppTheme) {
    setSavingTheme(true);
    setThemeMsg(null);
    try {
      const res = await adminApi.updateSettings({ default_theme: nextTheme });
      const saved = res.settings.default_theme ?? nextTheme;
      onDefaultThemeChanged(saved);
      setThemeMsg(
        `Default theme on app open set to ${saved === 'apple_liquid' ? 'Liquid Glass' : 'WhatsApp Dark'}.`
      );
    } catch (err) {
      setThemeMsg(err instanceof Error ? err.message : 'Failed to save default theme.');
    } finally {
      setSavingTheme(false);
    }
  }

  function handleBrandFileUpload(field: 'app_logo_url' | 'app_favicon_url', file?: File | null) {
    if (!file) return;
    if (file.size > 1_200_000) {
      setBrandErr('Image file is too large (max 1.2 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (result) {
        setBrandErr(null);
        setBrandForm((prev) => ({ ...prev, [field]: result }));
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveBranding(e: React.FormEvent) {
    e.preventDefault();
    setSavingBrand(true);
    setBrandMsg(null);
    setBrandErr(null);
    try {
      const payload = {
        app_name: brandForm.app_name.trim() || 'Chitchat',
        app_tagline: brandForm.app_tagline.trim(),
        app_logo_url: brandForm.app_logo_url.trim(),
        app_favicon_url: brandForm.app_favicon_url.trim(),
      };
      const res = await adminApi.updateSettings(payload);
      const nextBrand: AppBranding = {
        app_name: res.settings.app_name?.trim() || payload.app_name,
        app_tagline: res.settings.app_tagline ?? payload.app_tagline,
        app_logo_url: res.settings.app_logo_url ?? payload.app_logo_url,
        app_favicon_url: res.settings.app_favicon_url ?? payload.app_favicon_url,
      };
      setBrandForm(nextBrand);
      onBrandingChanged(nextBrand);
      setBrandMsg('App branding updated.');
    } catch (err) {
      setBrandErr(err instanceof Error ? err.message : 'Failed to save branding.');
    } finally {
      setSavingBrand(false);
    }
  }

  return (
                    <div
                      key={c.id}
                      onClick={() => selectConfigForEdit(c)}
                      className={`p-3.5 rounded-2xl border cursor-pointer transition ${
                        isEditing
                          ? 'bg-[#202c33] border-[#00a884]'
                          : 'bg-[#111b21] border-[#2a3942] hover:bg-[#202c33]/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-[#e9edef]">{c.name}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                                c.kind === 'chat'
                                  ? 'bg-[#005c4b] text-[#e9edef]'
                                  : 'bg-[#2a3942] text-[#aebac1]'
                              }`}
                            >
                              {c.provider_type}
                            </span>
                            {c.is_active === 1 && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#00a884]/20 text-[#00a884]">
                                Active
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#8696a0] truncate mt-1">
                            {c.base_url}
                            {c.endpoint_path}
                          </div>
                          {c.kind === 'image' && (
                            <div className="text-[10px] text-[#8696a0] mt-0.5">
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
                            className="px-2.5 py-1 rounded-full bg-[#00a884]/20 border border-[#00a884]/40 text-[11px] font-medium text-[#00a884] hover:bg-[#00a884]/30"
                          >
                            Set Active
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleTestConfig(c.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2a3942] hover:bg-[#3b4a54] text-[11px] text-[#e9edef]"
                        >
                          <Activity className="w-3 h-3" />
                          Test
                        </button>
                        <button
                          type="button"
                          onClick={() => requestDeleteConfig(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2a3942] hover:bg-rose-950 text-[11px] text-rose-300"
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
              className="lg:col-span-7 bg-[#111b21] border border-[#2a3942] rounded-2xl p-5 space-y-4 h-fit"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#e9edef]">
                  {editingId ? `Edit "${form.name}"` : `Create ${form.kind.toUpperCase()} API Config`}
                </h2>
                <label className="inline-flex items-center gap-2 text-xs text-[#aebac1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                    className="accent-[#00a884]"
                  />
                  Active default for {form.kind}
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#8696a0] mb-1">Config Name</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#8696a0] mb-1">Provider Type</label>
                  <select
                    value={form.provider_type}
                    onChange={(e) => handleProviderChange(e.target.value as ApiProviderType)}
                    className={inputCls}
                  >
                    <option value="lmstudio">LM Studio (Chat)</option>
                    <option value="generic_chat">Generic Chat API (OpenAI / Custom)</option>
                    <option value="drawthings">Draw Things (HTTP)</option>
                    <option value="drawthings_grpc">Draw Things (gRPC)</option>
                    <option value="generic_image">Generic Image API (REST / HTTP)</option>
                    <option value="generic_grpc">Generic Image API (gRPC)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#8696a0] mb-1">Base URL / gRPC Target</label>
                  <input
                    type="text"
                    required
                    value={form.base_url}
                    onChange={(e) => setForm({ ...form, base_url: e.target.value })}
                    placeholder="http://localhost:1234 or grpc://localhost:7859"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#8696a0] mb-1">Endpoint Path</label>
                  <input
                    type="text"
                    value={form.endpoint_path}
                    onChange={(e) => setForm({ ...form, endpoint_path: e.target.value })}
                    placeholder="/v1/chat/completions"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#8696a0] mb-1">API Key / Bearer Token</label>
                  <input
                    type="password"
                    value={form.api_key}
                    onChange={(e) => setForm({ ...form, api_key: e.target.value })}
                    placeholder="Optional secret token"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#8696a0] mb-1">Model Name</label>
                  <input
                    type="text"
                    value={form.model}
                    onChange={(e) => setForm({ ...form, model: e.target.value })}
                    placeholder="Leave empty for server default"
                    className={inputCls}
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
                      className={`px-2.5 py-0.5 rounded-full text-[11px] border ${
                        form.model === m.id
                          ? 'bg-[#00a884] text-[#111b21] border-[#00a884] font-semibold'
                          : 'bg-[#202c33] text-[#e9edef] border-[#2a3942]'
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
                    <label className="block text-xs text-[#8696a0] mb-1">Temperature</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="2"
                      value={form.temperature}
                      onChange={(e) => setForm({ ...form, temperature: Number(e.target.value) })}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#8696a0] mb-1">Max Tokens</label>
                    <input
                      type="number"
                      min="32"
                      max="16384"
                      value={form.max_tokens}
                      onChange={(e) => setForm({ ...form, max_tokens: Number(e.target.value) })}
                      className={inputCls}
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs text-[#8696a0] mb-1.5">Image Size Presets</label>
                    <div className="flex flex-wrap gap-1.5">
                      {IMAGE_SIZE_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setForm({ ...form, width: p.w, height: p.h })}
                          className={`px-2.5 py-1 rounded-full text-[11px] border ${
                            form.width === p.w && form.height === p.h
                              ? 'bg-[#00a884]/20 border-[#00a884] text-[#00a884]'
                              : 'bg-[#202c33] border-[#2a3942] text-[#aebac1]'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs text-[#8696a0] mb-1">Width (px)</label>
                      <input
                        type="number"
                        step="64"
                        min="128"
                        max="4096"
                        value={form.width}
                        onChange={(e) => setForm({ ...form, width: Number(e.target.value) })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#8696a0] mb-1">Height (px)</label>
                      <input
                        type="number"
                        step="64"
                        min="128"
                        max="4096"
                        value={form.height}
                        onChange={(e) => setForm({ ...form, height: Number(e.target.value) })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#8696a0] mb-1">Steps</label>
                      <input
                        type="number"
                        min="1"
                        max="150"
                        value={form.steps}
                        onChange={(e) => setForm({ ...form, steps: Number(e.target.value) })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#8696a0] mb-1">CFG Scale</label>
                      <input
                        type="number"
                        step="0.5"
                        min="1"
                        max="30"
                        value={form.cfg_scale}
                        onChange={(e) => setForm({ ...form, cfg_scale: Number(e.target.value) })}
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-[#8696a0] mb-1">
                        Safe Chat Prompt Append (Censored)
                      </label>
                      <textarea
                        rows={2}
                        value={form.prompt_append_safe}
                        onChange={(e) =>
                          setForm({ ...form, prompt_append_safe: e.target.value })
                        }
                        placeholder="e.g. candid natural light, modest casual outfit"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#8696a0] mb-1">
                        NSFW / Private Chat Prompt Append
                      </label>
                      <textarea
                        rows={2}
                        value={form.prompt_append_private}
                        onChange={(e) =>
                          setForm({ ...form, prompt_append_private: e.target.value })
                        }
                        placeholder="e.g. moody intimate lighting, cinematic portrait"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-[#8696a0] mb-1">
                        Safe Chat Negative Prompt (Censored Mode)
                      </label>
                      <textarea
                        rows={2}
                        value={form.negative_prompt_safe}
                        onChange={(e) =>
                          setForm({ ...form, negative_prompt_safe: e.target.value })
                        }
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#8696a0] mb-1">
                        Private Chat Negative Prompt (Private Mode)
                      </label>
                      <textarea
                        rows={2}
                        value={form.negative_prompt_private}
                        onChange={(e) =>
                          setForm({ ...form, negative_prompt_private: e.target.value })
                        }
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-4 pt-1">
                    <label className="flex items-center gap-2 text-xs text-[#e9edef] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.include_persona}
                        onChange={(e) => setForm({ ...form, include_persona: e.target.checked })}
                        className="accent-[#00a884]"
                      />
                      Allow Persona in Image API
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[#e9edef] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.keep_face_same}
                        onChange={(e) => setForm({ ...form, keep_face_same: e.target.checked })}
                        className="accent-[#00a884]"
                      />
                      Keep Face Same (Consistent Identity)
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[#e9edef] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.use_phi_beauty_ratio}
                        onChange={(e) =>
                          setForm({ ...form, use_phi_beauty_ratio: e.target.checked })
                        }
                        className="accent-[#00a884]"
                      />
                      Apply Phi 1.618 Beauty Ratio to Face
                    </label>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#8696a0] mb-1">
                    Custom Body Params (JSON)
                  </label>
                  <textarea
                    rows={3}
                    value={form.custom_params_json}
                    onChange={(e) => setForm({ ...form, custom_params_json: e.target.value })}
                    placeholder='{"sampler_name": "UniPC", "seed": -1}'
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#8696a0] mb-1">
                    Custom HTTP Headers (JSON)
                  </label>
                  <textarea
                    rows={3}
                    value={form.custom_headers_json}
                    onChange={(e) => setForm({ ...form, custom_headers_json: e.target.value })}
                    placeholder='{"X-Custom-Auth": "..."}'
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              {testResult && (
                <div
                  className={`flex items-center gap-2 text-xs px-3 py-2 rounded-xl border ${
                    testResult.ok
                      ? 'bg-[#00a884]/15 border-[#00a884]/40 text-[#00a884]'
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
                <div className="text-xs px-3 py-2 rounded-xl bg-[#00a884]/15 border border-[#00a884]/40 text-[#00a884]">
                  {saveMsg}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                {editingId && (
                  <button
                    type="button"
                    onClick={() => handleTestConfig(editingId)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#2a3942] hover:bg-[#3b4a54] text-xs font-semibold text-[#e9edef]"
                  >
                    <Activity className="w-4 h-4" />
                    Test Saved
                  </button>
                )}
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#00a884] hover:bg-[#029070] text-xs font-semibold text-[#111b21]"
                >
                  <Save className="w-4 h-4" />
                  {editingId ? 'Save Changes' : 'Create Config'}
                </button>
              </div>
            </form>
          </div>
          </div>
        )}

        {tab === 'personas' && (
          <AdminPersonasTab
            inputCls={inputCls}
            onPersonasChanged={() => {
              void loadAll();
            }}
            onRequestConfirm={(opts) => {
              setConfirmState({
                title: opts.title,
                message: opts.message,
                onConfirm: async () => {
                  setConfirmState(null);
                  await opts.onConfirm();
                },
              });
            }}
          />
        )}

        {tab === 'tokens' && (
          <div className="max-w-5xl space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-[#111b21] border border-[#2a3942] rounded-2xl p-4">
                <div className="text-xs text-[#8696a0]">Total Tokens Consumed</div>
                <div className="text-2xl font-bold text-[#e9edef] mt-1">
                  {usageSummary.total_tokens.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#111b21] border border-[#2a3942] rounded-2xl p-4">
                <div className="text-xs text-[#8696a0]">Chat Tokens</div>
                <div className="text-2xl font-bold text-[#00a884] mt-1">
                  {usageSummary.chat_tokens.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#111b21] border border-[#2a3942] rounded-2xl p-4">
                <div className="text-xs text-[#8696a0]">Images Created</div>
                <div className="text-2xl font-bold text-[#e9edef] mt-1">
                  {usageSummary.image_count}
                </div>
              </div>
            </div>

            <div className="bg-[#111b21] border border-[#2a3942] rounded-2xl p-5">
              <h2 className="text-sm font-bold text-[#e9edef] mb-4">User Token & Image Quotas</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[#8696a0] border-b border-[#2a3942]">
                    <tr>
                      <th className="py-2 pr-4">User</th>
                      <th className="py-2 pr-4">Tokens Used</th>
                      <th className="py-2 pr-4">Token Quota</th>
                      <th className="py-2 pr-4">Images Used</th>
                      <th className="py-2 pr-4">Image Quota</th>
                      <th className="py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#202c33]">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="py-3 pr-4 font-medium text-[#e9edef]">
                          {u.display_name} <span className="text-[#8696a0]">(@{u.username})</span>
                        </td>
                        <td className="py-3 pr-4 font-mono text-[#aebac1]">
                          {u.tokens_used.toLocaleString()}
                        </td>
                        <td className="py-3 pr-4">
                          <input
                            type="number"
                            defaultValue={u.token_quota}
                            onBlur={(e) =>
                              handleUpdateQuota(u, Number(e.target.value), u.image_credits_quota)
                            }
                            className="w-28 px-2 py-1 rounded bg-[#202c33] border border-[#2a3942] text-[#e9edef] font-mono focus:outline-none focus:border-[#00a884]"
                          />
                        </td>
                        <td className="py-3 pr-4 font-mono text-[#aebac1]">{u.image_credits_used}</td>
                        <td className="py-3 pr-4">
                          <input
                            type="number"
                            defaultValue={u.image_credits_quota}
                            onBlur={(e) =>
                              handleUpdateQuota(u, u.token_quota, Number(e.target.value))
                            }
                            className="w-20 px-2 py-1 rounded bg-[#202c33] border border-[#2a3942] text-[#e9edef] font-mono focus:outline-none focus:border-[#00a884]"
                          />
                        </td>
                        <td className="py-3">
                          <button
                            type="button"
                            onClick={() => handleResetUsage(u.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2a3942] hover:bg-[#3b4a54] text-[#e9edef]"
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

            <div className="bg-[#111b21] border border-[#2a3942] rounded-2xl p-5 space-y-4">
              <h2 className="text-sm font-bold text-[#e9edef]">API Access Tokens (cc_...)</h2>
              <form onSubmit={handleIssueToken} className="flex flex-wrap gap-2">
                <select
                  value={newTokenUserId}
                  onChange={(e) => setNewTokenUserId(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef] focus:outline-none focus:border-[#00a884]"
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
                  className="flex-1 min-w-48 px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef] placeholder-[#8696a0] focus:outline-none focus:border-[#00a884]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#00a884] hover:bg-[#029070] text-xs font-semibold text-[#111b21]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Issue Token
                </button>
              </form>

              {createdSecret && (
                <div className="p-3 rounded-xl bg-[#005c4b] border border-[#00a884]/50 text-xs text-[#e9edef]">
                  Copy this API token now (shown once):{' '}
                  <code className="font-mono font-bold text-white select-all">{createdSecret}</code>
                </div>
              )}

              <div className="space-y-2">
                {tokens.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#202c33] border border-[#2a3942] text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#e9edef]">{t.name}</span>{' '}
                      <span className="text-[#8696a0]">(@{t.username})</span> •{' '}
                      <code className="text-[#00a884]">{t.token_prefix}...</code>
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
              <div className="bg-[#111b21] border border-[#2a3942] rounded-2xl p-5">
                <h2 className="text-sm font-bold text-[#e9edef] mb-3">Recent Token Usage Logs</h2>
                <div className="space-y-1.5 text-xs">
                  {recentLogs.slice(0, 10).map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#202c33] border border-[#2a3942]"
                    >
                      <span>
                        <strong className="text-[#e9edef]">@{log.username}</strong> • {log.kind} •{' '}
                        <span className="text-[#8696a0]">{log.model}</span>
                      </span>
                      <span className="font-mono text-[#00a884]">+{log.total_tokens} tokens</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'users' && (
          <div className="max-w-5xl space-y-6">
            <div className="bg-[#111b21] border border-[#2a3942] rounded-2xl p-5">
              <h2 className="text-sm font-bold text-[#e9edef] mb-4">Registered Users</h2>
              <div className="space-y-2">
                {users.map((u) => (
                  <div
                    key={u.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#202c33] border border-[#2a3942] text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[#e9edef]">
                        {u.display_name} (@{u.username})
                      </div>
                      <div className="text-[#8696a0]">
                        {u.email} • Gender: <span className="text-[#00a884]">{u.gender}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleRole(u)}
                        className="px-3 py-1.5 rounded-full bg-[#2a3942] hover:bg-[#3b4a54] text-[#e9edef] font-medium"
                      >
                        Role: {u.role}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(u)}
                        className={`px-3 py-1.5 rounded-full font-medium ${
                          u.is_active
                            ? 'bg-[#00a884]/20 text-[#00a884] border border-[#00a884]/40'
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

            <div className="bg-[#111b21] border border-[#2a3942] rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#00a884]" />
                <h2 className="text-sm font-bold text-[#e9edef]">
                  Guardrail & Playful Deflection Tester
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={guardMode}
                  onChange={(e) => setGuardMode(e.target.value as ChatMode)}
                  className={inputCls}
                >
                  <option value="censored">Safe Mode</option>
                  <option value="private">Private Mode</option>
                </select>
                <select
                  value={guardGender}
                  onChange={(e) => setGuardGender(e.target.value as Gender)}
                  className={inputCls}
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
                  className={inputCls}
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
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={handleGuardrailTest}
                  className="px-4 py-2 rounded-full bg-[#00a884] hover:bg-[#029070] text-xs font-semibold text-[#111b21] shrink-0"
                >
                  Test Rule
                </button>
              </div>
              {guardResult && (
                <div className="p-3 rounded-xl bg-[#202c33] border border-[#2a3942] text-xs text-[#e9edef]">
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
