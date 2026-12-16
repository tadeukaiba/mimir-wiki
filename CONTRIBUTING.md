# Contributing

Thanks for helping! Mimir is small on purpose; please open an issue before large changes.

```bash
npm install
npm test          # vitest
npm run lint && npm run typecheck && npm run build
```

- Tests first: every rule or tool change comes with a test that fails without it.
- No language- or deployment-specific strings in `src/`: folder roles and labels come from the
  vault's `mimir.config.json`, prompt texts from `prompts/<lang>.json`.
- Code, identifiers, tool descriptions and error messages are in English.
- Never add a way to delete files or to bypass an integrity rule.
- Commits are checked by Husky + lint-staged (Prettier, ESLint, related tests).
