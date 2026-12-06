# AI API Integrations

This document defines multi-provider Chat and Image API integrations stored in `ai_api_configs`.

## 1. Multi-Config Provider Registry

Admins create, store, and activate multiple `chat` and `image` API configurations in PostgreSQL (`ai_api_configs`).
Only admins view or change API settings; regular users chat and request photos with zero exposed API settings or prompts.

Supported `provider_type` values:
- `lmstudio`: LM Studio native and OpenAI-compatible chat API.
- `generic_chat`: Any OpenAI-compatible or custom JSON chat REST endpoint.
- `drawthings`: Draw Things `/sdapi/v1/txt2img` HTTP API.
- `drawthings_grpc`: Draw Things gRPC streaming API (`ImageGenerationService.GenerateImage` and `Echo`) with real-time progress and preview frames.
- `generic_image`: Any generic HTTP image API returning Base64 JSON, URL JSON, or raw `image/*` bytes.
- `generic_grpc`: Any gRPC streaming image server implementing `GenericImageService.GenerateImage` with live progress and preview bytes.

Every configuration supports:
- `custom_headers_json`: Extra HTTP headers merged case-insensitively with `Content-Type` and `Authorization: Bearer <api_key>`.
- `custom_params_json`: Extra JSON keys merged into the outgoing request body.

## 2. Chat APIs (`lmstudio` and `generic_chat`)

### List Models
1. For `lmstudio`, try `GET <base_url>/api/v1/models` first, then `GET <base_url>/v1/models`.
2. For `generic_chat`, try `GET <base_url>/v1/models` and fall back to probing `<base_url>`.

### Stream or Fetch Completions
Send `POST <base_url><endpoint_path>` (default `/v1/chat/completions`) with:
- `model`, `messages`, `temperature`, `max_tokens`, `presence_penalty` (`0.45`), `frequency_penalty` (`0.35`), `stream: true`, and `...custom_params_json`.
- `rememberFactsFromMessage` extracts personal user facts into `chat_contexts`.
- `buildOlderTurnsRecap` uses `truncateSafe` to summarize turns older than 24 messages without splitting emojis or UTF-16 surrogate pairs.
- `sanitizeJsonValue` strips unpaired UTF-16 surrogates from outbound strings before `JSON.stringify` runs.
- `normalizeMessagesForLlm` folds leading `assistant` opener turns into the `system` prompt and merges adjacent same-role turns so Mistral and Jinja templates see strict `user` / `assistant` alternation.
- Both SSE streams (`text/event-stream`) and single JSON responses (`application/json`) are supported.
- When `LOG_LEVEL=debug`, `lmstudio.ts` logs the final crafted `messages` payload before `fetch` sends the request.

## 3. Image APIs (`drawthings`, `drawthings_grpc`, `generic_image`, and `generic_grpc`)

### Check Server Status
- Send `GET <base_url>/` with a 4-second timeout.

### Create Image
Send `POST <base_url><endpoint_path>` (default `/sdapi/v1/txt2img` for Draw Things, `/v1/images/generations` for generic image APIs) using the active Admin config:
- Configurable `width` and `height` set by the admin.
- `steps`, `cfg_scale`, optional `model`, and `...custom_params_json`.
- Attaches bound `chat_contexts` and recent chat turns only when the AI detects a photo request automatically (`detectPhotoIntent` or `[[PHOTO: ...]]`).
- Manual camera requests (`POST /api/chats/:id/image`) do not attach recent chat context.
- Uses `negative_prompt_safe` and `prompt_append_safe` in `censored` mode.
- Uses `negative_prompt_private` and `prompt_append_private` in `private` mode.
- If `include_persona` is enabled, the prompt includes the active chatbot persona (`name`, `persona_gender`, `tagline`).
- If `keep_face_same` is enabled, the prompt adds `persona.face_description` and identity cues, and `generic_image` payloads also include `keep_face_same: true` and `face_reference_base64`.
- If `use_phi_beauty_ratio` is enabled, the prompt adds `phi 1.618` golden-ratio facial harmony cues.
- Calls the active Chat API after image creation to produce one short single-line caption without echoing any image prompt text (never static `Here you go!`).
- When `LOG_LEVEL=debug`, `drawthings.ts` and `drawthingsGrpc.ts` log the final crafted `finalPrompt` and negative prompt before sending the HTTP or gRPC request.

### Live Preview Progress Polling
- During image generation, the frontend polls `GET /api/chats/image-progress`.
- For `drawthings_grpc` and `generic_grpc`, the backend reads real-time step progress (`ImageGenerationSignpostProto`) and `previewImage` bytes from the active gRPC stream, decoding Draw Things `fpzip`/Float16 tensors to PNG via `drawthingsTensor.ts`.
- For `drawthings_grpc`, `Echo` resolves partial model names (for example `epic_photon` -> `epic_photon_f16.ckpt`) automatically.
- For HTTP configs, the backend queries `GET <base_url>/sdapi/v1/progress?skip_current_image=false` (`isGrpc: false`).
- For `drawthings_grpc` and `generic_grpc`, `GET /api/chats/image-progress` returns `isGrpc: true` with blurred `previewDataUrl` frames and `ImageLoadingCard.tsx` shows only a centered semi-transparent circular loader on the blurred image.
- For HTTP live previews (`isGrpc: false`), `ImageLoadingCard.tsx` shows the progress bar pinned to the top of the blurred image.

## 4. Structured Backend Logging

The backend uses `server/utils/logger.ts` across Express routes, auth middleware, database scripts, Chat APIs, and Image APIs:
- `LOG_LEVEL` controls output (`debug`, `info`, `warn`, `error`, `silent`). Docker defaults to `debug`, and Vitest defaults to `warn`.
- `INFO` logs record HTTP requests, authentication events, chat lifecycle, guardrail actions, and AI completion timing.
- `DEBUG` logs print the final crafted Chat API `messages` array, Image API positive and negative prompts, and health or progress polling.
- `sanitizeLogMeta` redacts API keys, passwords, and tokens, and replaces `data:image/...;base64` strings with byte-length summaries.
