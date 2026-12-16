import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createHttpApp } from '../http/app.js';
import { resourceUrl, serverConfigFromEnv } from '../http/env.js';
import { createMcpServer, type McpDeps } from '../mcp/server.js';

export async function serve(args: string[]): Promise<void> {
  const deps: McpDeps = {};
  if (args.includes('--stdio')) {
    const server = createMcpServer(deps);
    await server.connect(new StdioServerTransport());
    return;
  }
  const cfg = serverConfigFromEnv();
  const app = await createHttpApp(cfg, deps);
  const server = app.listen(cfg.port, cfg.host, () => {
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        msg: 'mimir listening',
        host: cfg.host,
        port: cfg.port,
        auth: cfg.auth,
        resource: resourceUrl(cfg).href,
      }),
    );
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
