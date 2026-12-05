# AI API Integrations

This document defines the HTTP endpoints and payloads for LM Studio and Draw Things.

## 1. LM Studio API

ChitChat reads the base URL from `ai_settings.lm_studio_url` (default `http://localhost:1234`).
All requests include `Authorization: Bearer <lm_studio_api_key>` when `lm_studio_api_key` is set.

### List Models
1. First try `GET <base_url>/api/v1/models` for detailed model status.
2. Fall back to `GET <base_url>/v1/models` for standard OpenAI-compatible servers.
3. Return a normalized list of `{ id, state, architecture }` to the Admin Panel.

### Stream Chat Completions
Send `POST <base_url>/v1/chat/completions` with JSON body:

```json
{
  "model": "<selected_or_loaded_model>",
  "messages": [
    { "role": "system", "content": "<persona + mode + bound context>" },
    { "role": "user", "content": "Hey, how is your day going?" }
  ],
  "temperature": 0.85,
  "max_tokens": 600,
  "presence_penalty": 0.45,
  "frequency_penalty": 0.35,
  "stream": true,
  "stream_options": { "include_usage": true }
}
```

- Before sending to LM Studio, `rememberFactsFromMessage` extracts personal user facts into `chat_contexts`, and `buildOlderTurnsRecap` summarizes turns older than the 24-message window.
- `normalizeMessagesForLlm` folds leading `assistant` opener turns into the `system` prompt and merges adjacent same-role turns so Mistral and Jinja templates see strict `user` / `assistant` alternation.
- The backend parses `data: {...}` SSE chunks from LM Studio.
- Each delta token forwards immediately to the frontend over SSE.
- If LM Studio does not return `usage`, the backend estimates tokens from character length (`ceil(chars / 4)`).
- If LM Studio is unreachable, the backend sends a clear `error` SSE event with setup tips.

## 2. Draw Things API

ChitChat reads the base URL from `ai_settings.draw_things_url` (default `http://localhost:7860`).

### Check Server Status
- Send `GET <base_url>/` with a 4-second timeout.
- A `200 OK` JSON response confirms that the Draw Things HTTP server is active.

### Create Image (`txt2img`)
Send `POST <base_url>/sdapi/v1/txt2img` with JSON body:

```json
{
  "prompt": "<user prompt with style hints>",
  "negative_prompt": "blurry, low quality, deformed, watermark",
  "width": 768,
  "height": 768,
  "steps": 20,
  "cfg_scale": 7.0,
  "seed": -1
}
```

- If `ai_settings.draw_things_model` is non-empty, include `"model": "<model_name>"`.
- Draw Things returns `{ "images": ["<base64_png>"], "parameters": {...}, "info": "..." }`.
- The backend prefixes the first image with `data:image/png;base64,` before saving and returning it.
- In `censored` mode, the backend appends `nsfw, nude, explicit` to `negative_prompt` and filters unsafe prompts first.
