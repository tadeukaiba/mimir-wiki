import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createHttpApp } from '../http/app.js';
import { resourceUrl, serverConfigFromEnv } from '../http/env.js';
import { createMcpServer, mcpDepsFor } from '../mcp/server.js';
import { openVaultFromEnv } from '../vault/open.js';

export async function serve(args: string[]): Promise<void> {
  const stdio = args.includes('--stdio');
  const cfg = stdio ? undefined : serverConfigFromEnv();
  const { vault, git } = await openVaultFromEnv();
  const deps = await mcpDepsFor(vault);
  let closing = false;
  const shutdown = async (close?: () => Promise<void>) => {
    if (closing) return;
    closing = true;
    await close?.().catch(() => undefined);
    await git.stop(); // final push
    process.exit(0);
  };

  if (stdio) {
    const server = createMcpServer(deps);
    const transport = new StdioServerTransport();
    transport.onclose = () => void shutdown();
    await server.connect(transport);
    process.on('SIGTERM', () => void shutdown(() => server.close()));
    process.on('SIGINT', () => void shutdown(() => server.close()));
    return;
  }

  const app = await createHttpApp(cfg!, deps);
  const server = app.listen(cfg!.port, cfg!.host, () => {
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        msg: 'mimir listening',
        host: cfg!.host,
        port: cfg!.port,
        auth: cfg!.auth,
        resource: resourceUrl(cfg!).href,
        vault: vault.root,
      }),
    );
  });
  const closeHttp = () => new Promise<void>((r) => server.close(() => r()));
  process.on('SIGTERM', () => void shutdown(closeHttp));
  process.on('SIGINT', () => void shutdown(closeHttp));
}
