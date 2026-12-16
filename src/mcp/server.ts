import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { VERSION } from '../version.js';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export type McpDeps = {};

export function createMcpServer(_deps: McpDeps): McpServer {
  const server = new McpServer({ name: 'mimir', version: VERSION });
  server.registerTool('ping', { description: 'Health check. Returns "pong".' }, async () => ({
    content: [{ type: 'text', text: 'pong' }],
  }));
  return server;
}
