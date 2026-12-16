import type { RequestHandler } from 'express';

function toolOf(body: unknown): string | undefined {
  const msgs = Array.isArray(body) ? body : [body];
  const names = msgs
    .filter(
      (m): m is { method: string; params?: { name?: unknown } } =>
        !!m && typeof m === 'object' && (m as { method?: unknown }).method === 'tools/call',
    )
    .map((m) => m.params?.name)
    .filter((n): n is string => typeof n === 'string');
  return names.length ? names.join(',') : undefined;
}

/** One JSON line per request: ts, method, path, status, ms and the MCP tool name. Never bodies. */
export function accessLog(log: (line: string) => void): RequestHandler {
  return (req, res, next) => {
    const start = performance.now();
    res.on('finish', () => {
      const entry: Record<string, unknown> = {
        ts: new Date().toISOString(),
        method: req.method,
        path: req.path,
        status: res.statusCode,
        ms: Math.round(performance.now() - start),
      };
      const tool = toolOf(req.body);
      if (tool) entry.tool = tool;
      log(JSON.stringify(entry));
    });
    next();
  };
}
