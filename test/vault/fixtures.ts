import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { packageRoot } from '../../src/package-root.js';
import type { VaultConfig } from '../../src/vault/types.js';

export function templateConfig(lang: 'pt-BR' | 'en' = 'pt-BR'): VaultConfig {
  return JSON.parse(
    readFileSync(join(packageRoot(), 'templates', lang, 'mimir.config.json'), 'utf8'),
  ) as VaultConfig;
}

export const WIKI_PAGE = `---
title: Conexo
type: projeto
tags: [trabalho]
created: 2026-12-01
updated: 2026-12-01
aliases: [conexo-alpha]
---

## Estado atual

Em produção.

## Histórico

- 2026-12-01 — decidimos usar Postgres.
- 2026-12-05 — lançamento interno.
`;
