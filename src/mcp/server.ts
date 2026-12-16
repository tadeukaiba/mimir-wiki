import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Vault } from '../vault/vault.js';
import { VERSION } from '../version.js';
import { buildInstructions } from './instructions.js';
import { registerPrompts } from './prompts.js';
import { registerTools } from './tools.js';

export type McpDeps = { vault?: Vault; instructions?: string };

/** Precomputes what every server instance needs (instructions come from the vault's SCHEMA.md). */
export async function mcpDepsFor(vault: Vault): Promise<McpDeps> {
  const schema = await readFile(join(vault.root, vault.cfg.roles.schema), 'utf8').catch(() => '');
  return { vault, instructions: buildInstructions(schema, vault.cfg) };
}

export function createMcpServer(deps: McpDeps): McpServer {
  const server = new McpServer(
    { name: 'mimir', version: VERSION },
    deps.instructions ? { instructions: deps.instructions } : undefined,
  );
  server.registerTool('ping', { description: 'Health check. Returns "pong".' }, async () => ({
    content: [{ type: 'text', text: 'pong' }],
  }));
  if (deps.vault) {
    registerTools(server, deps.vault);
    registerPrompts(server, deps.vault.cfg.lang);
  }
  return server;
}
