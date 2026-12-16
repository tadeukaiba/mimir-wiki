import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { calculateJwkThumbprint, exportJWK, generateKeyPair, importJWK, type JWK } from 'jose';

export type SigningKey = {
  privateKey: CryptoKey;
  publicJwk: JWK & { kid: string };
};

const FILE = 'signing-key.json';

/** Loads the ES256 signing key from `<dataDir>/signing-key.json`, creating it (mode 0600) on first use. */
export async function loadOrCreateSigningKey(dataDir: string): Promise<SigningKey> {
  mkdirSync(dataDir, { recursive: true });
  const path = join(dataDir, FILE);
  let privateJwk: JWK;
  if (existsSync(path)) {
    privateJwk = JSON.parse(readFileSync(path, 'utf8')) as JWK;
  } else {
    const { privateKey } = await generateKeyPair('ES256', { extractable: true });
    privateJwk = await exportJWK(privateKey);
    writeFileSync(path, JSON.stringify(privateJwk), { mode: 0o600 });
    chmodSync(path, 0o600);
  }
  const { d: _d, ...pub } = privateJwk;
  const kid = await calculateJwkThumbprint(pub);
  const privateKey = (await importJWK(privateJwk, 'ES256')) as CryptoKey;
  return { privateKey, publicJwk: { ...pub, kid, alg: 'ES256', use: 'sig' } };
}
