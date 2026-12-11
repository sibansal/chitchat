# Project Plan: ChitChat AI-to-Human App

This document records the project plan, scope, and implementation status.

## 1. Core Requirements

1. **Human-Like AI Chat**: The AI writes natural messages like a real person with WhatsApp chat bubbles and conversational pacing.
2. **Multi-Provider Chat APIs**: The backend connects to `lmstudio` or `generic_chat` endpoints (`/v1/chat/completions`, `/v1/models`, `/api/v1/models`, custom JSON endpoints).
3. **Multi-Provider Image APIs**: The backend connects to `drawthings` or `generic_image` endpoints (`/sdapi/v1/txt2img`, `/v1/images/generations`).
4. **Compact Image Loader**: The UI shows `ImageLoadingCard` as a compact WhatsApp circular progress ring bubble (or compact blurred live preview) while an image generates.
5. **Multi-User System**: Users sign up, sign in, and keep separate chat threads and token quotas.
6. **User Age and Gender Onboarding**: The app asks the user for their age (`13` to `120`) and gender at signup, locks both after signup, and filters AI personas based on gender.
7. **Random AI Personas**: The app offers distinct AI characters and a random picker button.
8. **Context Binding**: Users bind scenario descriptions, pinned facts, and reference notes to each chat thread.
9. **Guardrails and Modes**: Every chat enforces hard safety guardrails. Users pick `censored` mode or `private` (uncensored) mode.
10. **Playful Gender-Based Deflection**: If a user asks for uncensored content in a `censored` chat, the AI answers playfully based on user gender.
11. **Admin Panel**: Admins manage AI API endpoints, models, users, token quotas, and API tokens.
12. **ASD-STE100 Documentation**: All files in `docs/` follow ASD-STE100 rules for future AI reference.

## 2. Technology Stack

- **Runtime**: Node.js `v24` with TypeScript (`tsx` in dev, `tsc` for production).
- **Backend**: Express 5 REST API with Server-Sent Events (SSE) for chat streams.
- **Database**: PostgreSQL 17 (`pg` pool in runtime, `pg-mem` in unit tests).
- **Containers**: Multi-stage `Dockerfile` and `docker-compose.yml` (`postgres`, `db-seed`, `app`).
- **Frontend**: React 19, Vite, Tailwind CSS, and Lucide icons.
- **Tests**: Vitest and Supertest for backend logic, API routes, and guardrails.

## 3. Execution Milestones

| Phase | Scope | Target Files | Status |
| :--- | :--- | :--- | :--- |
| Phase 1 | Write plan and ASD-STE100 reference docs | `docs/*.md` | Done |
| Phase 2 | Set up Node project, PostgreSQL schema, auth, and seed data | `package.json`, `server/db/*`, `server/middleware/*` | Done |
| Phase 3 | Build Chat and Image clients, guardrails, personas, contexts, and admin routes | `server/services/*`, `server/routes/*` | Done |
| Phase 4 | Build WhatsApp Dark Mode React UI, Simple Image Loader, Context Binder, and Admin Panel | `src/*` | Done |
| Phase 5 | Write and run automated tests and production build check | `tests/*` | Done |
| Phase 6 | Update `docs/` to match final paths and test results | `docs/*.md` | Done |

## 4. Verification Checklist

- [x] User can register with permanent age and gender selection (note shown; age and gender locked after signup) and sign in.
- [x] Persona picker filters by user gender, supports random pick, and redirects to the existing chat instead of creating duplicate chats with the same AI.
- [x] Desktop sidebar can be hidden and shown cleanly; token details live in User Settings; clicking AI DP opens WhatsApp-style Contact Info; messages can be deleted one by one.
- [x] Chat streams natural replies from active Chat AI provider (`lmstudio` or `generic_chat`) with clear offline error messages.
- [x] Every chat supports user-toggleable **Interactive Mode** (`chats.interactive_mode`) with 5s idle follow-ups, >15s typing nudges, and farewell stopper pauses (`by`, `bye`, `good night`).
- [x] Chat sends image requests to active Image API (`drawthings` or `generic_image`) and shows the simple GIF or live blurred preview loader.
- [x] Context binder saves scenario, pinned facts, and notes per chat thread.
- [x] Hard safety guardrail blocks severe harm in both `censored` and `private` modes.
- [x] Uncensored request inside `censored` chat triggers a playful, gender-tailored response.
- [x] Private chat mode permits mature creative chat inside hard safety limits.
- [x] Admin panel manages multiple Chat and Image API configs, AI personalities (create, edit with R-rated toggle, delete, Random Dice + optional prompt AI generation, and portrait photos), tokens, and guardrails.
- [x] Under-18 user accounts do not see R-rated personalities, cannot access Private Mode, and are blocked from opening threads, sending messages, or creating images with R-rated personalities.
- [x] All screens, forms, tabs, inputs, and Admin Panel match WhatsApp Dark Mode colors and `Chitchat - I am all ears` branding with no demo login buttons.
- [x] Yes/No confirmation modal (`ConfirmDialog`) protects delete actions on API configs, custom personas, facts, chats, and tokens.
- [x] All 11 Vitest tests pass and Vite + TypeScript production build succeeds.
- [x] Docker Compose builds and deploys `postgres`, `db-seed`, and `app` containers locally while keeping `chitchat_pgdata` intact.
- [x] India-based personas show AI portrait photos, auto-remember facts, allow custom user personas, match gender rules, and cache 1st generated photo as per-user DP.
