export const config = {
  port: Number(process.env.PORT ?? 3001),
  logLevel: process.env.LOG_LEVEL ?? (process.env.VITEST ? 'warn' : 'debug'),
  jwtSecret: process.env.JWT_SECRET ?? 'chitchat-dev-secret-change-in-prod',
  databaseUrl:
    process.env.DATABASE_URL ?? 'postgres://chitchat:chitchat@localhost:5432/chitchat',
  defaultLmStudioUrl: process.env.LM_STUDIO_URL ?? 'http://localhost:1234',
  defaultLmStudioApiKey: process.env.LM_STUDIO_API_KEY ?? '',
  defaultDrawThingsUrl: process.env.DRAW_THINGS_URL ?? 'http://localhost:7860',
};
