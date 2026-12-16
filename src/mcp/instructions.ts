import { sectionLines } from '../vault/markdown.js';
import type { VaultConfig } from '../vault/types.js';

const PREAMBLE =
  "This is the user's long-term memory vault. Consult it before answering about the user; record anything durable. Rules are enforced by the server; a refused write explains why.";

/** Fixed preamble + the agent section of the vault's SCHEMA.md. */
export function buildInstructions(vaultSchema: string, cfg: VaultConfig): string {
  const section = sectionLines(vaultSchema, cfg.agentSectionHeading).join('\n').trim();
  return section ? `${PREAMBLE}\n\n${cfg.agentSectionHeading}\n\n${section}\n` : `${PREAMBLE}\n`;
}
