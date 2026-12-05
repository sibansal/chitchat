# ASD-STE100 Project Terminology

This document defines the approved Technical Nouns and Technical Verbs for this project.
Use only these terms when you write code comments, API documents, and development notes.

## Approved Technical Nouns

| Term | Meaning |
| :--- | :--- |
| `Admin Panel` | The protected interface where an admin manages AI endpoints, users, and tokens. |
| `API key` | A secret string that authenticates requests to an AI service or application route. |
| `chat thread` | A single conversation record between a user and one AI persona. |
| `context binder` | The tool that attaches scenario text, pinned facts, and notes to a chat thread. |
| `Docker` | The container runtime that packages the app server and PostgreSQL database. |
| `Docker Compose` | The multi-container tool (`docker-compose.yml`) that starts `postgres`, `db-seed`, and `app`. |
| `Draw Things` | The local HTTP server on port `7860` that creates images from text prompts. |
| `endpoint` | A URL path on the backend server or an external AI server. |
| `guardrail` | A safety rule check that filters or deflects unsafe or restricted user prompts. |
| `interactive loader` | The canvas visual that lets users interact while an image renders. |
| `LM Studio` | The local HTTP server on port `1234` that runs chat language models. |
| `persona` | An AI character profile with a voice, bio, traits, and gender affinity. |
| `private chat` | A chat thread mode that allows uncensored mature replies within hard safety limits. |
| `censored chat` | The default chat thread mode that enforces family-safe content rules. |
| `quota` | The maximum number of chat tokens or image credits assigned to a user. |
| `PostgreSQL` | The relational database engine (`postgres:17-alpine`) that stores all application data. |
| `seed script` | The CLI script (`scripts/db-seed.ts`) that writes initial settings, personas, and accounts. |
| `token` | A unit of text processed by an LLM, or an authentication string for API access. |

## Approved Technical Verbs

| Approved Verb | Do Not Use | Meaning |
| :--- | :--- | :--- |
| `bind` | `attach`, `associate`, `link` | Save context data to a specific chat thread. |
| `check` | `verify`, `validate`, `inspect` | Test a condition, rule, or server status. |
| `create` | `generate`, `instantiate`, `spawn` | Make a new record, user, chat thread, or image. |
| `deflect` | `redirect`, `evade`, `bypass` | Answer a restricted prompt in a playful, safe way. |
| `send` | `transmit`, `dispatch`, `submit` | Transfer a request or message to a server or user. |
| `show` | `display`, `render`, `present` | Make UI elements, lists, or images visible to the user. |
| `start` | `commence`, `initialize`, `boot` | Run a server, process, or chat session. |
| `stop` | `terminate`, `halt`, `kill` | End a server, stream, or process. |
| `store` | `persist`, `save`, `cache` | Write data into PostgreSQL or local state. |
| `stream` | `pipe`, `trickle` | Send chat text chunks in real time over SSE. |
| `use` | `utilize`, `employ`, `leverage` | Operate a tool, endpoint, or setting. |
