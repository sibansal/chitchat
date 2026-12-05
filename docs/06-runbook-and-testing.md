# Runbook and Testing

This document gives commands to deploy with Docker, seed PostgreSQL, and run tests.

## 1. Prerequisites

- Docker and Docker Compose (`docker compose version`).
- Node.js `v22+` or `v24+` for local development without Docker.
- Optional local **LM Studio** server on port `1234` with one loaded chat model.
- Optional local **Draw Things** app with HTTP Server turned on at port `7860`.

## 2. Deploy Locally with Docker Compose

1. Start PostgreSQL, run the seed script, and start the app container:
   ```bash
   docker compose up -d --build
   ```
2. Check container status:
   ```bash
   docker compose ps
   ```
3. Open the app in a browser at `http://localhost:3001`.
4. Check API and PostgreSQL health:
   ```bash
   curl http://localhost:3001/api/health
   ```
5. Re-run the seed script inside Docker anytime:
   ```bash
   docker compose run --rm db-seed
   ```
6. Stop all containers (keep database volume):
   ```bash
   docker compose down
   ```

> **Note for macOS Docker**: Inside the `app` container, `LM_STUDIO_URL` defaults to `http://host.docker.internal:1234` and `DRAW_THINGS_URL` defaults to `http://host.docker.internal:7860` so the container reaches services on your Mac host.

## 3. Local Development Without Docker App Container

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start only PostgreSQL in Docker:
   ```bash
   docker compose up -d postgres
   ```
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
6. Run the automated test suite (uses `pg-mem`):
   ```bash
   npm test
   ```

## 4. Default Seed Accounts

When `scripts/db-seed.ts` runs, it creates two test accounts and one sample chat for `alex`:

| Role | Username | Password | Gender |
| :--- | :--- | :--- | :--- |
| `admin` | `admin` | `admin1234` | `prefer_not_to_say` |
| `user` | `alex` | `user1234` | `man` |

Change default passwords after first login in production.

## 5. Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `3001` | Express server port. |
| `JWT_SECRET` | Dev fallback secret | Secret key for signing session tokens. |
| `DATABASE_URL` | `postgres://chitchat:chitchat@localhost:5432/chitchat` | PostgreSQL connection URL. |
| `LM_STUDIO_URL` | `http://localhost:1234` | Initial LM Studio base URL (`host.docker.internal` in Docker). |
| `LM_STUDIO_API_KEY` | Empty string | Initial bearer token for authenticated LM Studio servers. |
| `DRAW_THINGS_URL` | `http://localhost:7860` | Initial Draw Things base URL (`host.docker.internal` in Docker). |
