import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';

export type StoredCode = {
  code: string;
  clientId: string;
  codeChallenge: string;
  redirectUri: string;
  resource: string;
  scopes: string[];
  expiresAt: number;
};

export type StoredRefresh = {
  token: string;
  clientId: string;
  resource: string;
  scopes: string[];
  expiresAt: number;
};

export interface AuthStore {
  saveClient(c: OAuthClientInformationFull): void;
  getClient(id: string): OAuthClientInformationFull | undefined;
  saveCode(code: StoredCode): void;
  /** Single use: the code is deleted when read. Expired codes are never returned. */
  takeCode(code: string): StoredCode | undefined;
  saveRefresh(r: StoredRefresh): void;
  /** Atomically revokes `old` and stores `next`. Returns the old record, or undefined when `old` is unknown, revoked or expired. */
  rotateRefresh(old: string, next: StoredRefresh): StoredRefresh | undefined;
  recordLoginFailure(ip: string, at?: number): void;
  failuresSince(ip: string, sinceMs: number): number;
  clearFailures(ip: string): void;
  close(): void;
}

type CodeRow = {
  code: string;
  client_id: string;
  code_challenge: string;
  redirect_uri: string;
  resource: string;
  scopes: string;
  expires_at: number;
};

type RefreshRow = {
  token: string;
  client_id: string;
  resource: string;
  scopes: string;
  expires_at: number;
  revoked: number;
};

export function openAuthStore(dataDir: string): AuthStore {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(join(dataDir, 'auth.db'));
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS clients (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS auth_codes (
      code TEXT PRIMARY KEY, client_id TEXT NOT NULL, code_challenge TEXT NOT NULL,
      redirect_uri TEXT NOT NULL, resource TEXT NOT NULL, scopes TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      token TEXT PRIMARY KEY, client_id TEXT NOT NULL, resource TEXT NOT NULL, scopes TEXT NOT NULL,
      expires_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS login_failures (ip TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS login_failures_ip ON login_failures (ip, at);
  `);

  const insertRefresh = db.prepare(
    'INSERT INTO refresh_tokens (token, client_id, resource, scopes, expires_at) VALUES (?, ?, ?, ?, ?)',
  );
  const saveRefresh = (r: StoredRefresh) => {
    insertRefresh.run(r.token, r.clientId, r.resource, JSON.stringify(r.scopes), r.expiresAt);
  };

  const rotate = db.transaction((old: string, next: StoredRefresh): StoredRefresh | undefined => {
    const row = db.prepare('SELECT * FROM refresh_tokens WHERE token = ?').get(old) as
      RefreshRow | undefined;
    if (!row || row.revoked || row.expires_at < Date.now()) return undefined;
    db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE token = ?').run(old);
    saveRefresh(next);
    return {
      token: row.token,
      clientId: row.client_id,
      resource: row.resource,
      scopes: JSON.parse(row.scopes) as string[],
      expiresAt: row.expires_at,
    };
  });

  const take = db.transaction((code: string): StoredCode | undefined => {
    const row = db.prepare('SELECT * FROM auth_codes WHERE code = ?').get(code) as
      CodeRow | undefined;
    if (!row) return undefined;
    db.prepare('DELETE FROM auth_codes WHERE code = ?').run(code);
    if (row.expires_at < Date.now()) return undefined;
    return {
      code: row.code,
      clientId: row.client_id,
      codeChallenge: row.code_challenge,
      redirectUri: row.redirect_uri,
      resource: row.resource,
      scopes: JSON.parse(row.scopes) as string[],
      expiresAt: row.expires_at,
    };
  });

  return {
    saveClient(c) {
      db.prepare('INSERT OR REPLACE INTO clients (id, data) VALUES (?, ?)').run(
        c.client_id,
        JSON.stringify(c),
      );
    },
    getClient(id) {
      const row = db.prepare('SELECT data FROM clients WHERE id = ?').get(id) as
        { data: string } | undefined;
      return row ? (JSON.parse(row.data) as OAuthClientInformationFull) : undefined;
    },
    saveCode(c) {
      db.prepare(
        'INSERT INTO auth_codes (code, client_id, code_challenge, redirect_uri, resource, scopes, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(
        c.code,
        c.clientId,
        c.codeChallenge,
        c.redirectUri,
        c.resource,
        JSON.stringify(c.scopes),
        c.expiresAt,
      );
    },
    takeCode: (code) => take(code),
    saveRefresh,
    rotateRefresh: (old, next) => rotate(old, next),
    recordLoginFailure(ip, at = Date.now()) {
      db.prepare('INSERT INTO login_failures (ip, at) VALUES (?, ?)').run(ip, at);
    },
    failuresSince(ip, sinceMs) {
      const row = db
        .prepare('SELECT COUNT(*) AS n FROM login_failures WHERE ip = ? AND at >= ?')
        .get(ip, sinceMs) as { n: number };
      return row.n;
    },
    clearFailures(ip) {
      db.prepare('DELETE FROM login_failures WHERE ip = ?').run(ip);
    },
    close() {
      db.close();
    },
  };
}
