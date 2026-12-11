export type Gender = 'woman' | 'man' | 'trans' | 'non_binary' | 'prefer_not_to_say';
export type UserRole = 'user' | 'admin';
export type ChatMode = 'censored' | 'private';
export type GuardrailTrigger = 'none' | 'hard_block' | 'playful_deflect';
export type AppTheme = 'whatsapp' | 'apple_liquid';

export interface User {
  id: string;
  username: string;
  email: string;
  display_name: string;
  gender: Gender;
  age?: number;
  role: UserRole;
  preferred_theme?: AppTheme | null;
  token_quota: number;
  tokens_used: number;
  image_credits_quota: number;
  image_credits_used: number;
  is_active: number;
  created_at: string;
}

export interface Persona {
  id: string;
  name: string;
  tagline: string;
  bio: string;
  avatar_emoji: string;
  avatar_url?: string;
  accent_color: string;
  persona_gender: 'woman' | 'man' | 'trans' | 'non_binary';
  age: number;
  is_r_rated?: boolean;
  target_user_genders: string[];
  traits: string[];
  opener_message?: string;
  recommended?: boolean;
  is_custom?: boolean;
}

export interface ChatSummary {
  id: string;
  user_id: string;
  persona_id: string;
  title: string;
  mode: ChatMode;
  interactive_mode?: number;
  created_at: string;
  updated_at: string;
  persona_name: string;
  persona_avatar: string;
  persona_avatar_url?: string;
  persona_color: string;
  persona_tagline: string;
  persona_age?: number;
  last_message: string | null;
}

export interface PinnedFact {
  id: string;
  label: string;
  value: string;
}

export interface ChatContext {
  scenario: string;
  pinned_facts: PinnedFact[];
  reference_notes: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  chat_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  image_data_url: string | null;
  image_prompt: string | null;
  guardrail_triggered: GuardrailTrigger;
  is_private?: number;
  prompt_tokens: number;
  completion_tokens: number;
  created_at: string;
}

export type ApiConfigKind = 'chat' | 'image';
export type ApiProviderType =
  | 'lmstudio'
  | 'generic_chat'
  | 'drawthings'
  | 'generic_image'
  | 'drawthings_grpc'
  | 'generic_grpc';

export interface AiApiConfig {
  id: string;
  name: string;
  kind: ApiConfigKind;
  provider_type: ApiProviderType;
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
  include_persona: number;
  keep_face_same: number;
  use_phi_beauty_ratio: number;
  custom_params_json: string;
  custom_headers_json: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface SafeApiConfig {
  id: string;
  name: string;
  kind: ApiConfigKind;
  provider_type: ApiProviderType;
  model: string;
  width: number;
  height: number;
  include_persona: boolean;
  is_active: boolean;
}

export interface AiSettings {
  id: number;
  lm_studio_url: string;
  lm_studio_api_key: string;
  lm_studio_model: string;
  lm_temperature: number;
  lm_max_tokens: number;
  draw_things_url: string;
  draw_things_model: string;
  draw_things_steps: number;
  draw_things_cfg_scale: number;
  draw_things_width: number;
  draw_things_height: number;
  default_user_token_quota: number;
  default_image_quota: number;
  default_theme?: AppTheme;
  app_name?: string;
  app_tagline?: string;
  app_logo_url?: string;
  app_favicon_url?: string;
  updated_at: string;
}

export interface AppBranding {
  app_name: string;
  app_tagline: string;
  app_logo_url: string;
  app_favicon_url: string;
}

export interface ApiTokenItem {
  id: string;
  user_id?: string;
  username?: string;
  name: string;
  token_prefix: string;
  is_revoked: number;
  last_used_at: string | null;
  created_at: string;
}

export interface LmStudioModel {
  id: string;
  state?: string;
  architecture?: string;
}

export interface AdminPersona {
  id: string;
  name: string;
  tagline: string;
  bio: string;
  avatar_emoji: string;
  avatar_url?: string;
  face_description?: string;
  accent_color: string;
  persona_gender: 'woman' | 'man' | 'trans' | 'non_binary';
  age: number;
  is_r_rated?: boolean;
  traits: string[];
  system_prompt: string;
  opener_message: string;
  created_by_user_id: string | null;
  creator_username: string | null;
}

export interface GeneratedPersonaDraft {
  name: string;
  persona_gender: 'woman' | 'man' | 'trans' | 'non_binary';
  age: number;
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
}
