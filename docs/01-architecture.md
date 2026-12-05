# System Architecture

This document explains the architecture, directory structure, and request flow of ChitChat.

## 1. High-Level Architecture

ChitChat uses a client-server architecture inside Docker containers with one PostgreSQL database and two host AI services.

```text
+-----------------------+        HTTP / SSE        +-------------------------+
|   React + Vite UI     | <----------------------> |   Express API Server    |
|  - Chat Workspace     |                          |  - Auth & JWT Sessions  |
|  - Interactive Loader |                          |  - Guardrail Engine     |
|  - Context Binder     |                          |  - Token Meter          |
|  - Admin Panel        |                          |  - Admin Controller     |
+-----------------------+                          +----+--------+--------+--+
                                                        |        |        |
                         +------------------------------+        |        +------------------------+
                         v                                       v                                 v
              +--------------------+                  +---------------------+           +-------------------+
              | PostgreSQL 17 DB   |                  |  LM Studio Server   |           | Draw Things Server|
              | chitchat-postgres  |                  | host.docker.internal|           | host.docker.internal|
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
│   │   └── httpConfig.ts   # Custom JSON params, headers, and endpoint URL builder
│   ├── db/
│   │   ├── database.ts     # PostgreSQL pool wrapper and schema definition
│   │   ├── queries.ts      # Shared typed PostgreSQL lookup helpers
│   │   └── seed.ts         # Default admin user, AI settings, and personas
│   ├── middleware/
│   │   └── auth.ts         # JWT cookie/header auth and admin role check
│   ├── services/
│   │   ├── guardrails.ts   # Safety checks and playful gender deflection
│   │   ├── memory.ts       # Auto fact extraction and older-turn recap
│   │   ├── lmstudio.ts     # LM Studio chat stream and model client
│   │   ├── drawthings.ts   # Draw Things txt2img and status client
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
│       ├── ChatSidebar.tsx         # Thread list, mode badges, and token meter
│       ├── ChatWindow.tsx          # Natural human chat stream and photo requests
│       ├── ConfirmDialog.tsx       # Yes/No modal before deleting configs or prompts
│       ├── ImageLightbox.tsx       # Click-to-open photo zoom and pan modal
│       ├── ImageLoadingCard.tsx    # Simple GIF or live blurred preview loader with bar
│       ├── ContextBinderDrawer.tsx # Scenario, pinned facts, and notes panel
│       └── AdminPanel.tsx          # AI API settings, token, and user admin UI
└── tests/                  # Vitest unit and integration tests
```

## 3. Chat Request Lifecycle

1. The user sends a message in the React chat window.
2. The Express route checks the user session and checks the user token quota.
3. The guardrail service inspects the message text and chat mode (`censored` or `private`).
4. If the message violates hard safety rules, the server blocks it and returns a refusal.
5. If the chat is `censored` and the message asks for uncensored content, the server returns a playful reply tailored to user gender.
6. If the message passes, the memory service extracts user facts and the prompt builder prepares context and older-turn recap.
7. The LM Studio service streams completions to the browser over SSE.
8. When the stream stops, the token service records prompt and completion tokens in PostgreSQL.

## 4. Image Request Lifecycle

1. The user enters an image prompt or uses `/imagine <prompt>`.
2. The browser shows `ImageLoadingCard` (`public/loading-image.gif` or blurred live preview) with a progress bar.
3. The backend checks hard safety guardrails and mode rules on the image prompt.
4. The backend calls `POST /sdapi/v1/txt2img` on the configured Draw Things URL.
5. Draw Things returns a Base64 PNG string.
6. The backend stores the message and image metadata, deducts image token credits, and returns the image.
7. The browser reveals the final image when the API finishes.
