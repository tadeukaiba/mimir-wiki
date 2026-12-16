import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as z from 'zod';
import { packageRoot } from '../package-root.js';
import type { Lang } from '../vault/types.js';

type PromptDef = {
  name: string;
  description: string;
  args: { name: string; description: string; required: boolean }[];
  template: string;
};

const cache = new Map<Lang, PromptDef[]>();

function load(lang: Lang): PromptDef[] {
  let defs = cache.get(lang);
  if (!defs) {
    defs = JSON.parse(
      readFileSync(join(packageRoot(), 'prompts', `${lang}.json`), 'utf8'),
    ) as PromptDef[];
    cache.set(lang, defs);
  }
  return defs;
}

/** Registers the language's prompts (shortcuts in clients that support MCP prompts). */
export function registerPrompts(server: McpServer, lang: Lang): void {
  for (const def of load(lang)) {
    const shape: Record<string, z.ZodType<string | undefined>> = {};
    for (const a of def.args) {
      shape[a.name] = a.required
        ? z.string().describe(a.description)
        : z.string().optional().describe(a.description);
    }
    (server.registerPrompt as (...a: unknown[]) => unknown)(
      def.name,
      { description: def.description, argsSchema: shape },
      (args: Record<string, unknown>) => {
        let text = def.template;
        for (const a of def.args)
          text = text.replaceAll(`{${a.name}}`, String(args?.[a.name] ?? ''));
        return { messages: [{ role: 'user', content: { type: 'text', text } }] };
      },
    );
  }
}
