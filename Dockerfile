# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json tsconfig.json tsup.config.ts ./
COPY src ./src
COPY templates ./templates
COPY skill ./skill
COPY docs ./docs
COPY prompts ./prompts
# `prepare` builds dist/ during npm ci.
RUN npm ci
RUN test -f dist/cli.js && npm prune --omit=dev

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git openssh-client ca-certificates tini \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production \
    MIMIR_HOST=0.0.0.0 \
    MIMIR_PORT=8080 \
    MIMIR_VAULT_DIR=/data/vault
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/templates ./templates
COPY --from=build /app/skill ./skill
COPY --from=build /app/docs ./docs
COPY --from=build /app/prompts ./prompts
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+(process.env.MIMIR_PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
COPY docker/entrypoint.sh /usr/local/bin/mimir-entrypoint
ENTRYPOINT ["/usr/bin/tini", "--", "mimir-entrypoint"]
CMD ["node", "dist/cli.js", "serve"]
