import qrcode from 'qrcode-terminal';
import { createAuthApp } from '../auth/app.js';
import { hashPassword, newTotpSecret, totpUri } from '../auth/credentials.js';
import { authConfigFromEnv, authPortFromEnv } from '../auth/env.js';
import { promptHidden } from './prompt.js';

export async function authSetup(): Promise<void> {
  const password = await promptHidden('Choose a password (min 12 chars): ');
  if (password.length < 12) throw new Error('Password must have at least 12 characters');
  const again = await promptHidden('Repeat the password: ');
  if (again !== password) throw new Error('Passwords do not match');
  const hash = await hashPassword(password);
  const secret = newTotpSecret();
  const uri = totpUri(secret, 'owner');
  console.log('\nScan this QR code with your authenticator app:\n');
  qrcode.generate(uri, { small: true });
  console.log(`\nOr enter the secret manually: ${secret}\n`);
  console.log(
    'Store these as secret environment variables of the auth server (never commit them):\n',
  );
  console.log(`AUTH_PASSWORD_HASH=${hash}`);
  console.log(`AUTH_TOTP_SECRET=${secret}`);
}

export async function authServe(): Promise<void> {
  const cfg = authConfigFromEnv();
  const port = authPortFromEnv();
  const app = await createAuthApp(cfg, { trustProxy: process.env.AUTH_TRUST_PROXY || undefined });
  const server = app.listen(port, process.env.AUTH_HOST ?? '0.0.0.0', () => {
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        msg: 'auth server listening',
        port,
        issuer: cfg.issuer.href,
      }),
    );
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
