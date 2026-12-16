import express from 'express';
import { generateSecret, generate } from 'otplib';
import { hashPassword } from '../../src/auth/credentials.js';
import type { AuthConfig } from '../../src/auth/provider.js';
import { tempDir } from '../helpers.js';

export const RESOURCE = 'https://mcp.example.com/vault';
export const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
export const PASSWORD = 'correct horse battery staple';

let cachedHash: string | undefined;

export async function testConfig(overrides: Partial<AuthConfig> = {}): Promise<AuthConfig> {
  cachedHash ??= await hashPassword(PASSWORD);
  return {
    issuer: new URL('https://mcp.example.com'),
    passwordHash: cachedHash,
    totpSecret: generateSecret(),
    resources: [new URL(RESOURCE)],
    dataDir: tempDir('mimir-auth-'),
    accessTtlSec: 3600,
    refreshTtlDays: 30,
    ...overrides,
  };
}

export function totpNow(secret: string): Promise<string> {
  return generate({ secret });
}

export function formApp(handler: express.RequestHandler): express.Express {
  const app = express();
  app.use(express.urlencoded({ extended: false }));
  app.all('/', handler);
  return app;
}
