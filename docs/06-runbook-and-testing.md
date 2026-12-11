# Runbook and Testing

This document gives commands to deploy with Docker, seed PostgreSQL, and run tests.

## 1. Prerequisites

- Docker and Docker Compose (`docker compose version`).
- External PostgreSQL server (`v17` recommended) reachable via `DATABASE_URL`.
- Node.js `v22+` or `v24+` for local development without Docker.
- Optional external or local Chat AI endpoint configured in Admin Panel (`lmstudio` or `generic_chat`).
- Optional external or local Image AI endpoint configured in Admin Panel (`drawthings` or `generic_image`).

## 2. Deploy Locally with Docker Compose

1. Set `DATABASE_URL` in `.env` or your shell environment to point to your external PostgreSQL database:
   ```bash
   export DATABASE_URL=postgres://chitchat:chitchat@host.docker.internal:5432/chitchat
   ```
2. Run the seed script and start the `app` container:
   ```bash
   docker compose up -d --build
   ```
3. Check container status:
   ```bash
   docker compose ps
   ```
4. Open the app in a browser at `http://localhost:3001`.
5. Check API and external PostgreSQL health:
   ```bash
   curl http://localhost:3001/api/health
   ```
6. Re-run the seed script inside Docker anytime:
   ```bash
   docker compose run --rm db-seed
   ```
7. Rebuild only the `app` container without touching external database users or AI configs:
   ```bash
   docker compose up -d --build app
   ```
8. View live backend `INFO` and `DEBUG` logs (including final crafted Chat and Image prompts):
   ```bash
   docker compose logs -f app
   ```
   Set `LOG_LEVEL=info` to hide `DEBUG` prompt logs.
9. Stop all containers:
   ```bash
   docker compose down
   ```

> **Note for Docker Host Services**: Inside `app` and `db-seed` containers, `DATABASE_URL` defaults to `postgres://chitchat:chitchat@host.docker.internal:5432/chitchat`, `LM_STUDIO_URL` defaults to `http://host.docker.internal:1234`, and `DRAW_THINGS_URL` defaults to `http://host.docker.internal:7860`. Use `host.docker.internal` instead of `localhost` when external PostgreSQL or AI services run on your host machine.

## 3. Local Development Without Docker App Container

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start your external PostgreSQL server and set `DATABASE_URL` (defaults to `postgres://chitchat:chitchat@localhost:5432/chitchat`).
3. Run schema migration and seed scripts against PostgreSQL:
   ```bash
   npm run db:migrate
   npm run db:seed
   ```
4. Start both backend API (`:3001`) and Vite frontend (`:5173`):
   ```bash
   npm run dev
   ```
5. Build the frontend bundle and TypeScript server:
   ```bash
   npm run build
   ```
6. Run the automated Vitest suite (`app.test.ts`, `guardrails.test.ts`, `jsonPayload.test.ts`, and `logger.test.ts`):
   ```bash
   npm test
   ```

## 4. Default Seed Accounts

When `scripts/db-seed.ts` runs on an empty database, it seeds two starter accounts (`admin` and `alex`) and one sample chat for `alex`. The sign-in screen shows only the standard email/username and password form (`Chitchat - I am all ears` branding, no demo login buttons).

| Role | Username | Password | Gender |
| :--- | :--- | :--- | :--- |
| `admin` | `admin` | `admin1234` | `prefer_not_to_say` |
| `user` | `alex` | `user1234` | `man` |

Change starter passwords after first login in production. Do not wipe or overwrite existing users or API configs during updates.

## 5. Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `3001` | Express server port. |
| `LOG_LEVEL` | `debug` (`warn` in tests) | Backend log level (`debug`, `info`, `warn`, `error`, `silent`). |
| `JWT_SECRET` | Dev fallback secret | Secret key for signing session tokens. |
| `DATABASE_URL` | `postgres://chitchat:chitchat@localhost:5432/chitchat` (`@host.docker.internal:5432` in Docker) | External PostgreSQL connection URL. |
| `LM_STUDIO_URL` | `http://localhost:1234` | Initial LM Studio base URL (`host.docker.internal` in Docker). |
| `LM_STUDIO_API_KEY` | Empty string | Initial bearer token for authenticated LM Studio servers. |
| `DRAW_THINGS_URL` | `http://localhost:7860` | Initial Draw Things base URL (`host.docker.internal` in Docker). |
