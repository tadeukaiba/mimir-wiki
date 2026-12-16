#!/usr/bin/env node
import { authServe, authSetup } from './cli/auth.js';
import { hook, init } from './cli/init.js';
import { serve } from './cli/serve.js';

const USAGE = `Usage: mimir-wiki <command>

Commands:
  init [dir] [--lang pt-BR|en] [--yes]
                    Create a vault and set up Claude Code (asks before touching anything else)
  hook session-start
                    Print the top of the vault index (Claude Code SessionStart hook)
  serve [--stdio]   Start the MCP server (HTTP by default, MIMIR_* env vars)
  auth-setup        Generate the password hash and TOTP secret for the auth server
  auth-serve        Start the OAuth authorization server (AUTH_* env vars)
`;

async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  switch (command) {
    case 'init':
      return init(rest);
    case 'hook':
      return hook(rest);
    case 'serve':
      return serve(rest);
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
