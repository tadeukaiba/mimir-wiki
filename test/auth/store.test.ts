import { describe, expect, test } from 'vitest';
import { openAuthStore, type StoredCode, type StoredRefresh } from '../../src/auth/store.js';
import { tempDir } from '../helpers.js';

function code(overrides: Partial<StoredCode> = {}): StoredCode {
  return {
    code: 'c1',
    clientId: 'client',
    codeChallenge: 'chal',
    redirectUri: 'https://claude.ai/api/mcp/auth_callback',
    resource: 'https://mcp.example.com/vault',
    scopes: [],
    expiresAt: Date.now() + 60_000,
    ...overrides,
  };
}

function refresh(token: string): StoredRefresh {
  return {
    token,
    clientId: 'client',
    resource: 'https://mcp.example.com/vault',
    scopes: ['vault'],
    expiresAt: Date.now() + 86_400_000,
  };
}

describe('AuthStore', () => {
  test('takeCode returns the code once then undefined', () => {
    const store = openAuthStore(tempDir());
    store.saveCode(code());
    expect(store.takeCode('c1')).toMatchObject({ clientId: 'client', scopes: [] });
    expect(store.takeCode('c1')).toBeUndefined();
  });

  test('expired code is not returned', () => {
    const store = openAuthStore(tempDir());
    store.saveCode(code({ expiresAt: Date.now() - 1 }));
    expect(store.takeCode('c1')).toBeUndefined();
  });

  test('rotateRefresh returns undefined for an already-rotated token', () => {
    const store = openAuthStore(tempDir());
    store.saveRefresh(refresh('r1'));
    expect(store.rotateRefresh('r1', 'client', () => refresh('r2'))).toMatchObject({ token: 'r2' });
    expect(store.rotateRefresh('r1', 'client', () => refresh('r3'))).toBeUndefined();
    expect(store.rotateRefresh('r2', 'client', () => refresh('r4'))).toMatchObject({ token: 'r4' });
  });

  test('rotateRefresh refuses another client and leaves the token usable', () => {
    const store = openAuthStore(tempDir());
    store.saveRefresh(refresh('r1'));
    expect(store.rotateRefresh('r1', 'intruder', () => refresh('x'))).toBeUndefined();
    expect(store.rotateRefresh('r1', 'client', () => refresh('r2'))).toMatchObject({ token: 'r2' });
  });

  test('failuresSince counts only failures in the window', () => {
    const store = openAuthStore(tempDir());
    store.recordLoginFailure('1.2.3.4', Date.now() - 20 * 60_000);
    store.recordLoginFailure('1.2.3.4');
    store.recordLoginFailure('1.2.3.4');
    store.recordLoginFailure('5.6.7.8');
    expect(store.failuresSince('1.2.3.4', Date.now() - 15 * 60_000)).toBe(2);
    store.clearFailures('1.2.3.4');
    expect(store.failuresSince('1.2.3.4', 0)).toBe(0);
  });

  test('clients round-trip', () => {
    const store = openAuthStore(tempDir());
    store.saveClient({ client_id: 'abc', redirect_uris: ['https://x.test/cb'] });
    expect(store.getClient('abc')?.redirect_uris).toEqual(['https://x.test/cb']);
    expect(store.getClient('nope')).toBeUndefined();
  });
});
