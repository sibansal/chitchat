# Database Schema

ChitChat stores all data in an external PostgreSQL database with the `pg` driver (`DbClient` wrapper).
`server/db/database.ts` defines all 9 schema tables and safe additive column updates.

## Seed and Migration Scripts

1. Run `npm run db:migrate` (`scripts/db-migrate.ts`) to create tables.
2. Run `npm run db:seed` (`scripts/db-seed.ts`) to seed AI settings, 8 personas, 2 accounts, and 1 sample chat.
3. Inside Docker Compose, the `db-seed` service runs `dist-server/scripts/db-seed.js` against `DATABASE_URL` before `app` starts.

## 1. Tables Overview

| Table | Purpose |
| :--- | :--- |
| `users` | User accounts, gender selection, role (`user` or `admin`), and token quotas. |
| `api_tokens` | User or admin personal API access tokens (hashed). |
| `ai_api_configs` | Multiple stored Chat and Image API configurations (LM Studio, Draw Things, generic APIs). |
| `ai_settings` | Singleton defaults for user token quotas and legacy settings sync. |
| `personalities` | AI persona catalog with gender affinity, voice prompt, and avatar theme. |
| `chats` | Chat threads owned by a user, linked to a persona and mode (`censored` or `private`). |
| `chat_contexts` | Bound scenario, pinned facts JSON, and reference notes per chat thread. |
| `messages` | Chat messages (`user`, `assistant`, `system`) with optional image data and token counts. |
| `token_usage_logs` | Audit log of chat tokens and image credits used per request. |

## 2. Table Definitions

### `users`
- `id` (TEXT PK): UUID string.
- `username` (TEXT UNIQUE): Login handle.
- `email` (TEXT UNIQUE): User email address.
- `password_hash` (TEXT): Scrypt password hash (`salt:hash`).
- `display_name` (TEXT): Name shown in chats.
- `gender` (TEXT): `woman`, `man`, `trans`, `non_binary`, or `prefer_not_to_say`.
- `age` (INTEGER): User age stored at signup (`13` to `120`, default `18`, locked after signup; accounts under `18` cannot access `private` mode or R-rated personalities).
- `role` (TEXT): `user` or `admin`.
- `preferred_theme` (TEXT): Nullable user theme override (`whatsapp`, `apple_liquid`, or NULL to follow admin default).
- `token_quota` (INTEGER): Maximum monthly/allocated token budget.
- `tokens_used` (INTEGER): Total tokens spent by this user.
- `image_credits_quota` (INTEGER): Maximum image generations allowed.
- `image_credits_used` (INTEGER): Total images created by this user.
- `is_active` (INTEGER): `1` for active, `0` for disabled.
- `created_at` (TEXT): ISO timestamp.

### `api_tokens`
- `id` (TEXT PK): UUID string.
- `user_id` (TEXT FK -> `users.id`): Token owner.
- `name` (TEXT): Label for the token.
- `token_prefix` (TEXT): First 8 characters for display.
- `token_hash` (TEXT): SHA-256 hash of the secret token.
- `is_revoked` (INTEGER): `1` if revoked, `0` if active.
- `last_used_at` (TEXT): ISO timestamp or NULL.
- `created_at` (TEXT): ISO timestamp.

### `ai_api_configs`
- `id` (TEXT PK): UUID or default slug (`default-lmstudio`, `default-drawthings`).
- `name` (TEXT): Display label shown in Admin Panel and Chat selectors.
- `kind` (TEXT): `chat` or `image`.
- `provider_type` (TEXT): `lmstudio`, `generic_chat`, `drawthings`, `generic_image`, `drawthings_grpc`, or `generic_grpc`.
- `base_url` (TEXT): Server base URL.
- `endpoint_path` (TEXT): Request path (example: `/v1/chat/completions`, `/sdapi/v1/txt2img`).
- `api_key` (TEXT): Bearer token or empty string.
- `model` (TEXT): Model name or checkpoint string.
- `temperature` (DOUBLE PRECISION): Sampling temperature for chat configs.
- `max_tokens` (INTEGER): Token output limit for chat configs.
- `width` (INTEGER): Output image width in pixels.
- `height` (INTEGER): Output image height in pixels.
- `steps` (INTEGER): Inference steps for image configs.
- `cfg_scale` (DOUBLE PRECISION): Guidance scale for image configs.
- `negative_prompt` (TEXT): Fallback negative prompt for image configs.
- `negative_prompt_safe` (TEXT): Negative prompt used in `censored` chat mode.
- `negative_prompt_private` (TEXT): Negative prompt used in `private` chat mode.
- `prompt_append_safe` (TEXT): Default prompt text appended in `censored` chat mode.
- `prompt_append_private` (TEXT): Default prompt text appended in `private` chat mode.
- `include_persona` (INTEGER): `1` to send active chatbot persona with image requests, `0` otherwise.
- `keep_face_same` (INTEGER): `1` to inject persona facial description and reference identity, `0` otherwise.
- `use_phi_beauty_ratio` (INTEGER): `1` to add phi `1.618` golden-ratio facial proportions, `0` otherwise.
- `custom_params_json` (TEXT): JSON object of extra body fields merged into API payloads.
- `custom_headers_json` (TEXT): JSON object of extra HTTP headers.
- `is_active` (INTEGER): `1` for the active default config of that `kind`.
- `created_at` (TEXT): ISO timestamp.
- `updated_at` (TEXT): ISO timestamp.

### `ai_settings`
- `id` (INTEGER PK): Fixed row `1`.
- `lm_studio_url` (TEXT): Default `http://localhost:1234`.
- `lm_studio_api_key` (TEXT): Optional bearer token for LM Studio.
- `lm_studio_model` (TEXT): Active model identifier.
- `lm_temperature` (DOUBLE PRECISION): Default `0.85`.
- `lm_max_tokens` (INTEGER): Default `600`.
- `draw_things_url` (TEXT): Default `http://localhost:7860` (`http://host.docker.internal:7860` in Docker).
- `draw_things_model` (TEXT): Optional Draw Things checkpoint name.
- `draw_things_steps` (INTEGER): Default `20`.
- `draw_things_cfg_scale` (DOUBLE PRECISION): Default `7.0`.
- `draw_things_width` (INTEGER): Default `768`.
- `draw_things_height` (INTEGER): Default `768`.
- `default_user_token_quota` (INTEGER): Default `100000`.
- `default_image_quota` (INTEGER): Default `50`.
- `default_theme` (TEXT): Default UI theme on app open (`whatsapp` or `apple_liquid`, default `whatsapp`).
- `app_name` (TEXT): Custom application name shown in title, auth screen, and sidebar (default `Chitchat`).
- `app_tagline` (TEXT): Custom tagline text (default `I am all ears`).
- `app_logo_url` (TEXT): Custom logo URL or Base64 image data URL.
- `app_favicon_url` (TEXT): Custom favicon URL or Base64 image data URL.
- `updated_at` (TEXT): ISO timestamp.

### `personalities`
- `id` (TEXT PK): Slug identifier (example: `aanya-sharma`).
- `name` (TEXT): Persona name.
- `tagline` (TEXT): Short summary shown on cards.
- `bio` (TEXT): Character background.
- `avatar_emoji` (TEXT): Fallback badge icon.
- `avatar_url` (TEXT): Path to AI portrait photo (example: `/avatars/aanya-sharma.jpg`).
- `face_description` (TEXT): Consistent physical and facial description used when `keep_face_same` is enabled.
- `created_by_user_id` (TEXT FK -> `users.id`): Creator user ID for custom personas, or NULL for system personas.
- `accent_color` (TEXT): Hex color for UI styling.
- `persona_gender` (TEXT): `woman`, `man`, `trans`, or `non_binary`.
- `age` (INTEGER): Character age (`13` to `120`, default `24`; private mode disabled under `18`).
- `is_r_rated` (INTEGER): `1` when R-rated (blocked for users under `18`), `0` otherwise.
- `target_user_genders` (TEXT): JSON array of recommended user genders.
- `traits_json` (TEXT): JSON array of personality tags.
- `system_prompt` (TEXT): Human-like conversational instructions.
- `opener_message` (TEXT): First greeting message in a new chat.
- `playful_deflections_json` (TEXT): Gender-keyed playful responses for censored mode.

### `chats`
- `id` (TEXT PK): UUID string.
- `user_id` (TEXT FK -> `users.id`): Thread owner.
- `persona_id` (TEXT FK -> `personalities.id`): Active AI character.
- `title` (TEXT): Chat thread title.
- `mode` (TEXT): `censored` or `private`.
- `interactive_mode` (INTEGER): `1` when live interactive mode is enabled for this chat, `0` otherwise.
- `created_at` (TEXT): ISO timestamp.
- `updated_at` (TEXT): ISO timestamp.

### `chat_contexts`
- `chat_id` (TEXT PK FK -> `chats.id`): One context record per chat thread.
- `scenario` (TEXT): Scene, setting, or roleplay backdrop.
- `pinned_facts_json` (TEXT): JSON array of remembered facts (`{id, label, value}`).
- `reference_notes` (TEXT): Extra background notes bound to the chat.
- `updated_at` (TEXT): ISO timestamp.

### `messages`
- `id` (TEXT PK): UUID string.
- `chat_id` (TEXT FK -> `chats.id`): Parent chat thread.
- `role` (TEXT): `user`, `assistant`, or `system`.
- `content` (TEXT): Message text.
- `image_data_url` (TEXT): Base64 PNG data URL if the message includes an image.
- `image_prompt` (TEXT): Prompt sent to Draw Things.
- `guardrail_triggered` (TEXT): `none`, `hard_block`, or `playful_deflect`.
- `is_private` (INTEGER): `1` for temporary private session messages (deleted on mode switch or exit), `0` otherwise.
- `prompt_tokens` (INTEGER): Input token count.
- `completion_tokens` (INTEGER): Output token count.
- `created_at` (TEXT): ISO timestamp.

### `token_usage_logs`
- `id` (TEXT PK): UUID string.
- `user_id` (TEXT FK -> `users.id`): User charged.
- `chat_id` (TEXT): Related chat thread or NULL.
- `kind` (TEXT): `chat` or `image`.
- `model` (TEXT): Model name used.
- `prompt_tokens` (INTEGER): Input tokens.
- `completion_tokens` (INTEGER): Output tokens.
- `total_tokens` (INTEGER): Sum of tokens or image token equivalent.
- `created_at` (TEXT): ISO timestamp.
