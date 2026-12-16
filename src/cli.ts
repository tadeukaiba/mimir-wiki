#!/usr/bin/env node
import { authServe, authSetup } from './cli/auth.js';

const USAGE = `Usage: mimir-wiki <command>

Commands:
  auth-setup        Generate the password hash and TOTP secret for the auth server
  auth-serve        Start the OAuth authorization server (AUTH_* env vars)
`;

async function main(argv: string[]): Promise<void> {
  const [command] = argv;
  switch (command) {
    case 'auth-setup':
      return authSetup();
    case 'auth-serve':
      return authServe();
    case undefined:
    case '-h':
    case '--help':
      process.stdout.write(USAGE);
      return;
    default:
      process.stderr.write(`Unknown command: ${command}\n\n${USAGE}`);
      process.exitCode = 2;
  }
}

main(process.argv.slice(2)).catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
