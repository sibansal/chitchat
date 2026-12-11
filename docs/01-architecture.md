# System Architecture

This document explains the architecture, directory structure, and request flow of ChitChat.

## 1. High-Level Architecture

ChitChat uses a client-server architecture inside Docker containers with one PostgreSQL database and two host AI services.

```text
+-----------------------+        HTTP / SSE        +-------------------------+
|   React + Vite UI     | <----------------------> |   Express API Server    |
|  - WhatsApp Chat UI   |                          |  - Auth & JWT Sessions  |
|  - Simple Img Loader  |                          |  - Guardrail Engine     |
|  - Context Binder     |                          |  - Token Meter          |
|  - Admin Panel        |                          |  - Admin Controller     |
+-----------------------+                          +----+--------+--------+--+
                                                        |        |        |
                         +------------------------------+        |        +------------------------+
                         v                                       v                                 v
              +--------------------+                  +---------------------+           +-------------------+
              | PostgreSQL 17 DB   |                  | Chat AI Provider(s) |           | Image Provider(s) |
              | chitchat-postgres  |                  | lmstudio / generic  |           | drawthings/generic|
              +--------------------+                  +---------------------+           +-------------------+
```

## 2. Directory Structure

```text
chitchat/
├── docs/                   # ASD-STE100 reference documents
├── docker/
│   └── postgres/
│       └── init.sql        # Initial PostgreSQL DDL for container boot
├── scripts/
│   ├── db-migrate.ts       # CLI schema migration script (npm run db:migrate)
│   └── db-seed.ts          # CLI idempotent seed script (npm run db:seed)
├── Dockerfile              # Multi-stage production container build
├── docker-compose.yml      # Local stack: postgres, db-seed, and app
├── server/
│   ├── index.ts            # Express startup entry point
│   ├── app.ts              # Express app factory and static build server
│   ├── config.ts           # Environment and default configuration
│   ├── types.ts            # Shared backend TypeScript interfaces
│   ├── utils/
│   │   ├── crypto.ts       # Scrypt password hashing and SHA-256 API token helpers
│   │   ├── httpConfig.ts   # Custom JSON params, headers, and endpoint URL builder
│   │   ├── logger.ts       # Structured debug/info/warn/error logger and HTTP middleware
│   │   └── text.ts         # UTF-16 safe truncation and JSON string sanitization
│   ├── db/
│   │   ├── database.ts     # PostgreSQL pool wrapper and schema definition
│   │   ├── queries.ts      # Shared typed PostgreSQL lookup helpers
│   │   └── seed.ts         # Default admin user, AI settings, and personas
│   ├── middleware/
│   │   └── auth.ts         # JWT cookie/header auth and admin role check
│   ├── services/
│   │   ├── guardrails.ts   # Safety checks and playful gender deflection
│   │   ├── interactive.ts  # Conversation stopper detection and interactive prompt builder
│   │   ├── intent.ts       # Auto photo-vs-text intent classifier and [[PHOTO:]] extractor
│   │   ├── memory.ts       # Auto fact extraction and older-turn recap
│   │   ├── lmstudio.ts     # LM Studio chat stream and model client
│   │   ├── drawthings.ts   # Image API client (HTTP + gRPC router) and status client
│   │   ├── drawthingsGrpc.ts # Draw Things gRPC and generic gRPC streaming client
│   │   ├── drawthingsTensor.ts # fpzip WASM and float16 tensor-to-PNG decoder
│   │   ├── promptBuilder.ts# Persona, context, and mode prompt assembly
│   │   └── tokens.ts       # Token quota check and usage logging
│   └── routes/
│       ├── auth.ts         # Register, login, profile, and gender update
│       ├── personas.ts     # Gender-filtered and random persona endpoints
│       ├── chats.ts        # Chat threads, context binder, messages, and images
│       └── admin.ts        # AI API config, token quotas, API keys, and users
├── public/
│   ├── loading-image.gif   # Simple fallback GIF for image generation loading
│   └── avatars/            # AI-generated Indian persona portrait photos
├── src/
│   ├── main.tsx            # React mount entry
│   ├── App.tsx             # Root router and auth state
│   ├── api/                # Typed fetch and SSE helpers
│   ├── types/              # Shared TypeScript interfaces
│   ├── utils/
│   │   └── dpCache.ts      # Per-user browser cache for 1st generated persona DP
│   └── components/
│       ├── AuthView.tsx            # Sign in and sign up with gender picker
│       ├── PersonaAvatar.tsx       # Portrait photo with emoji fallback badge
│       ├── PersonaPicker.tsx       # Gender-matched persona grid and randomizer
│       ├── ChatSidebar.tsx         # WhatsApp thread list, search, mode filters, hide toggle, and settings
│       ├── ChatWindow.tsx          # WhatsApp chat bubbles, doodle wallpaper, message delete, and photos
│       ├── ConfirmDialog.tsx       # Yes/No modal before deleting configs, messages, or prompts
│       ├── ImageLightbox.tsx       # Click-to-open photo zoom and pan modal
│       ├── ImageLoadingCard.tsx    # Compact WhatsApp circular ring loader or live blurred preview
│       ├── PersonaProfileDrawer.tsx# WhatsApp Contact Info drawer opened from AI DP
│       ├── ContextBinderDrawer.tsx # Scenario, pinned facts, and notes panel
│       ├── UserSettingsModal.tsx   # User account, locked gender notice, and token/image quotas
│       ├── AdminPersonasTab.tsx    # Admin AI personality list, dice AI generator, and create form
│       └── AdminPanel.tsx          # WhatsApp-themed AI API settings, persona, token, and user admin UI
└── tests/                  # Vitest unit and integration tests
```

## 3. Chat Request Lifecycle

1. The user sends a message in the React chat window.
2. The Express route checks the user session and checks the user token quota.
3. The guardrail service inspects the message text and chat mode (`censored` or `private`).
4. If the message violates hard safety rules, the server blocks it and returns a refusal.
5. If the chat is `censored` and the message asks for uncensored content, the server returns a playful reply tailored to user gender.
6. If the message passes, the memory service extracts user facts and the prompt builder prepares context and older-turn recap.
7. If `detectPhotoIntent` detects a natural photo request or the Chat API starts with `[[PHOTO: ...]]`, the server switches to contextual image generation (`generating_image`) automatically; otherwise the active Chat AI service streams text replies to the browser.
8. When the stream stops, the token service records prompt and completion tokens in PostgreSQL.
9. If Interactive Mode (`chats.interactive_mode = 1`) is off and the chat window stays open and idle for `30` seconds, the browser calls `POST /api/chats/:id/idle-ping` so the AI sends one natural follow-up check-in message.
10. If Interactive Mode is on and the user does not type, the browser sends topic-driven interactive conversation turns every `5` seconds (5s to 25s) and sends a `"still there?"` check-in (`trigger: 'idle'`) after `30` seconds; while typing, it waits until sustained typing passes `15` seconds, and pauses when a farewell stopper (`by`, `bye`, `good night`, `ttyl`) occurs.

## 4. Image Request Lifecycle

1. The user enters an image prompt, taps the camera icon, or sends `/imagine <prompt>`.
2. The browser shows `ImageLoadingCard` as a compact WhatsApp-style circular progress ring bubble (or compact blurred live preview).
3. The backend checks hard safety guardrails and mode rules on the image prompt.
4. The backend attaches bound chat context (`scenario`, pinned facts, notes) and recent chat turns to the image request, then calls the active Image AI endpoint (`drawthings` or `generic_image`).
5. The image service returns a Base64 PNG string or converts a remote image response.
6. The backend calls the active Chat AI API with the chat context and recent turns to write an in-character caption message for the photo (never static `Here you go!`).
7. The backend stores the message and image metadata, deducts image token credits, and returns the image.
8. The browser shows the final photo with the generated reply in the chat bubble and caches a user's first generated photo per persona in `dpCache.ts`.
