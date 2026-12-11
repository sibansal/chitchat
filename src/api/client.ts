import type {
  AdminPersona,
  AiApiConfig,
  AiSettings,
  ApiTokenItem,
  AppBranding,
  AppTheme,
  ChatContext,
  ChatMessage,
  ChatMode,
  ChatSummary,
  Gender,
  GeneratedPersonaDraft,
  GuardrailTrigger,
  LmStudioModel,
  Persona,
  PinnedFact,
  User,
} from '../types';

const TOKEN_STORAGE_KEY = 'chitchat_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const authApi = {
  getTheme() {
    return apiFetch<{ defaultTheme: AppTheme; branding?: AppBranding }>('/api/auth/theme');
  },
  register(payload: {
    username: string;
    email: string;
    password: string;
    display_name: string;
    gender: Gender;
    age: number;
  }) {
    return apiFetch<{
      token: string;
      user: User;
      defaultTheme?: AppTheme;
      branding?: AppBranding;
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  login(identifier: string, password: string) {
    return apiFetch<{
      token: string;
      user: User;
      defaultTheme?: AppTheme;
      branding?: AppBranding;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
  },
  me() {
    return apiFetch<{ user: User; defaultTheme?: AppTheme; branding?: AppBranding }>(
      '/api/auth/me'
    );
  },
  updateProfile(payload: {
    display_name?: string;
    gender?: Gender;
    age?: number;
    preferred_theme?: AppTheme | null;
  }) {
    return apiFetch<{ user: User }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  listMyTokens() {
    return apiFetch<{ tokens: ApiTokenItem[] }>('/api/auth/tokens');
  },
  createMyToken(name: string) {
    return apiFetch<{ token: ApiTokenItem & { raw_token: string } }>('/api/auth/tokens', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  },
  revokeMyToken(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/auth/tokens/${id}`, { method: 'DELETE' });
  },
  logout() {
    return apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  },
};

export const personasApi = {
  list(onlyRecommended = false) {
    return apiFetch<{ userGender: Gender; personas: Persona[] }>(
      `/api/personas?onlyRecommended=${onlyRecommended ? 'true' : 'false'}`
    );
  },
  random(all = false) {
    return apiFetch<{ persona: Persona }>(`/api/personas/random?all=${all ? 'true' : 'false'}`);
  },
  create(payload: {
    name: string;
    persona_gender: 'woman' | 'man' | 'trans' | 'non_binary';
    age?: number;
    is_r_rated?: boolean;
    tagline: string;
    bio: string;
    traits: string[];
    face_description?: string;
    system_prompt?: string;
    opener_message?: string;
    avatar_emoji?: string;
    accent_color?: string;
  }) {
    return apiFetch<{ persona: Persona }>('/api/personas', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  remove(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/personas/${id}`, { method: 'DELETE' });
  },
};

export const chatsApi = {
  getImageProgress() {
    return apiFetch<{
      supported: boolean;
      isGrpc?: boolean;
      progress: number;
      previewDataUrl: string | null;
    }>('/api/chats/image-progress');
  },
  list() {
    return apiFetch<{ chats: ChatSummary[] }>('/api/chats');
  },
  create(payload: {
    persona_id: string;
    mode: ChatMode;
    interactive_mode?: boolean;
    title?: string;
    scenario?: string;
  }) {
    return apiFetch<{ chat: ChatSummary; existing?: boolean }>('/api/chats', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  get(chatId: string) {
    return apiFetch<{
      chat: ChatSummary;
      persona: Persona;
      context: ChatContext;
      messages: ChatMessage[];
    }>(`/api/chats/${chatId}`);
  },
  update(chatId: string, payload: { title?: string; mode?: ChatMode; interactive_mode?: boolean }) {
    return apiFetch<{ chat: ChatSummary; privateCleared?: boolean }>(`/api/chats/${chatId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  clearPrivate(chatId: string) {
    const token = getStoredToken();
    return fetch(`/api/chats/${chatId}/clear-private`, {
      method: 'POST',
      keepalive: true,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }).catch(() => {});
  },
  remove(chatId: string) {
    return apiFetch<{ ok: boolean }>(`/api/chats/${chatId}`, { method: 'DELETE' });
  },
  deleteMessage(chatId: string, messageId: string) {
    return apiFetch<{ ok: boolean }>(`/api/chats/${chatId}/messages/${messageId}`, {
      method: 'DELETE',
    });
  },
  saveContext(
    chatId: string,
    payload: { scenario: string; pinned_facts: PinnedFact[]; reference_notes: string }
  ) {
    return apiFetch<{ context: ChatContext }>(`/api/chats/${chatId}/context`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  generateImage(chatId: string, prompt: string) {
    return apiFetch<{
      blocked: boolean;
      suppressReply?: boolean;
      trigger?: GuardrailTrigger;
      warning?: string;
      userMessage: ChatMessage | null;
      assistantMessage: ChatMessage | null;
      creditsUsed?: number;
      creditsQuota?: number;
    }>(`/api/chats/${chatId}/image`, {
      method: 'POST',
      body: JSON.stringify({ prompt }),
    });
  },
  idlePing(
    chatId: string,
    payload?: { trigger?: 'idle' | 'interactive' | 'typing_too_long' }
  ) {
    return apiFetch<{
      skipped: boolean;
      reason?: string;
      conversationStopped?: boolean;
      assistantMessage?: ChatMessage;
      tokensUsed?: number;
    }>(`/api/chats/${chatId}/idle-ping`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  },
  async streamMessage(
    chatId: string,
    content: string,
    handlers: {
      onStart?: (data: { userMessageId: string; assistantMessageId: string }) => void;
      onGeneratingImage?: (data: { prompt: string }) => void;
      onDelta: (delta: string) => void;
      onWarning?: (warning: string) => void;
      onDone: (data: {
        guardrailTriggered: GuardrailTrigger;
        conversationStopped?: boolean;
        assistantMessage: ChatMessage;
        tokensUsed: number;
        tokenQuota: number;
        creditsUsed?: number;
        creditsQuota?: number;
      }) => void;
      onError: (errMsg: string) => void;
    }
  ): Promise<void> {
    const token = getStoredToken();
    const res = await fetch(`/api/chats/${chatId}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ content }),
    });

    if (!res.ok || !res.body) {
      const errBody = await res.json().catch(() => ({}));
      handlers.onError((errBody as { error?: string }).error || `Request failed (${res.status})`);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const currentEvent = 'message';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';

      for (const block of blocks) {
        const lines = block.split('\n');
        let eventName = currentEvent;
        let dataLine = '';

        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLine += line.slice(5).trim();
          }
        }

        if (!dataLine) continue;
        const parsed = JSON.parse(dataLine);

        if (eventName === 'start') {
          handlers.onStart?.(parsed);
        } else if (eventName === 'generating_image') {
          handlers.onGeneratingImage?.(parsed);
        } else if (eventName === 'delta') {
          handlers.onDelta(parsed.content ?? '');
        } else if (eventName === 'warning') {
          handlers.onWarning?.(
            parsed.warning ??
              'Warning: This personality is under 18. Adult, sexual, explicit, or private-mode topics are not allowed.'
          );
        } else if (eventName === 'done') {
          handlers.onDone(parsed);
        } else if (eventName === 'error') {
          handlers.onError(parsed.error ?? 'Unknown stream error.');
        }
      }
    }
  },
};

export interface SaveApiConfigPayload {
  name: string;
  kind: 'chat' | 'image';
  provider_type:
    | 'lmstudio'
    | 'generic_chat'
    | 'drawthings'
    | 'generic_image'
    | 'drawthings_grpc'
    | 'generic_grpc';
  base_url: string;
  endpoint_path: string;
  api_key: string;
  model: string;
  temperature: number;
  max_tokens: number;
  width: number;
  height: number;
  steps: number;
  cfg_scale: number;
  negative_prompt: string;
  negative_prompt_safe: string;
  negative_prompt_private: string;
  prompt_append_safe: string;
  prompt_append_private: string;
  include_persona: boolean;
  keep_face_same: boolean;
  use_phi_beauty_ratio: boolean;
  custom_params_json: string;
  custom_headers_json: string;
  is_active: boolean;
}

export const adminApi = {
  listConfigs() {
    return apiFetch<{ configs: AiApiConfig[] }>('/api/admin/configs');
  },
  createConfig(payload: SaveApiConfigPayload) {
    return apiFetch<{ config: AiApiConfig }>('/api/admin/configs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateConfig(id: string, payload: Partial<SaveApiConfigPayload>) {
    return apiFetch<{ config: AiApiConfig }>(`/api/admin/configs/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  activateConfig(id: string) {
    return apiFetch<{ config: AiApiConfig }>(`/api/admin/configs/${id}/activate`, {
      method: 'POST',
    });
  },
  testConfig(id: string) {
    return apiFetch<{
      ok: boolean;
      models?: LmStudioModel[];
      source?: string;
      info?: unknown;
      error?: string;
    }>(`/api/admin/configs/${id}/test`, { method: 'POST' });
  },
  deleteConfig(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/admin/configs/${id}`, { method: 'DELETE' });
  },
  getSettings() {
    return apiFetch<{ settings: AiSettings }>('/api/admin/settings');
  },
  updateSettings(payload: Partial<AiSettings>) {
    return apiFetch<{ settings: AiSettings }>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  testLmStudio(lm_studio_url?: string, lm_studio_api_key?: string) {
    return apiFetch<{ ok: boolean; models: LmStudioModel[]; source?: string; error?: string }>(
      '/api/admin/test-lmstudio',
      {
        method: 'POST',
        body: JSON.stringify({ lm_studio_url, lm_studio_api_key }),
      }
    );
  },
  testDrawThings(draw_things_url?: string) {
    return apiFetch<{ ok: boolean; info?: unknown; error?: string }>('/api/admin/test-drawthings', {
      method: 'POST',
      body: JSON.stringify({ draw_things_url }),
    });
  },
  listUsers() {
    return apiFetch<{ users: User[] }>('/api/admin/users');
  },
  updateUser(
    userId: string,
    payload: {
      role?: 'user' | 'admin';
      is_active?: boolean;
      token_quota?: number;
      image_credits_quota?: number;
      gender?: Gender;
    }
  ) {
    return apiFetch<{ user: User }>(`/api/admin/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  resetUserUsage(userId: string) {
    return apiFetch<{ user: User }>(`/api/admin/users/${userId}/reset-usage`, {
      method: 'POST',
    });
  },
  getTokensDashboard() {
    return apiFetch<{
      tokens: ApiTokenItem[];
      usageSummary: { total_tokens: number; chat_tokens: number; image_count: number };
      recentLogs: Array<{
        id: string;
        username: string;
        kind: string;
        model: string;
        prompt_tokens: number;
        completion_tokens: number;
        total_tokens: number;
        created_at: string;
      }>;
    }>('/api/admin/tokens');
  },
  createTokenForUser(user_id: string, name: string) {
    return apiFetch<{ token: ApiTokenItem & { raw_token: string } }>('/api/admin/tokens', {
      method: 'POST',
      body: JSON.stringify({ user_id, name }),
    });
  },
  revokeToken(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/admin/tokens/${id}`, { method: 'DELETE' });
  },
  testGuardrail(payload: { text: string; mode: ChatMode; gender: Gender; persona_id?: string }) {
    return apiFetch<{
      decision: { allowed: boolean; trigger: GuardrailTrigger; reply?: string; reason?: string };
    }>('/api/admin/guardrail-check', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listPersonas() {
    return apiFetch<{ personas: AdminPersona[] }>('/api/admin/personas');
  },
  createPersona(payload: {
    name: string;
    persona_gender: 'woman' | 'man' | 'trans' | 'non_binary';
    age?: number;
    is_r_rated?: boolean;
    tagline: string;
    bio: string;
    traits: string[];
    face_description: string;
    system_prompt: string;
    opener_message: string;
    avatar_emoji: string;
    accent_color: string;
    avatar_url: string;
  }) {
    return apiFetch<{ persona: AdminPersona }>('/api/admin/personas', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updatePersona(
    id: string,
    payload: Partial<{
      name: string;
      persona_gender: 'woman' | 'man' | 'trans' | 'non_binary';
      age: number;
      is_r_rated: boolean;
      tagline: string;
      bio: string;
      traits: string[];
      face_description: string;
      system_prompt: string;
      opener_message: string;
      avatar_emoji: string;
      accent_color: string;
      avatar_url: string;
    }>
  ) {
    return apiFetch<{ persona: AdminPersona }>(`/api/admin/personas/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  deletePersona(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/admin/personas/${id}`, { method: 'DELETE' });
  },
  generatePersona(prompt?: string) {
    return apiFetch<{ draft: GeneratedPersonaDraft; imageError: string | null }>(
      '/api/admin/personas/generate',
      {
        method: 'POST',
        body: JSON.stringify({ prompt: prompt?.trim() || undefined }),
      }
    );
  },
  generatePersonaImage(payload: {
    prompt?: string;
    name?: string;
    persona_gender: 'woman' | 'man' | 'trans' | 'non_binary';
    tagline?: string;
    face_description?: string;
  }) {
    return apiFetch<{ avatar_url: string }>('/api/admin/personas/generate-image', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
