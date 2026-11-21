/// <reference types="node" />
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SAFE, VULNERABLE, type Route } from './routes';

export type Variant = 'vulnerable' | 'safe' | 'catchall' | 'catchall-nonce' | 'catchall-cors' | 'blocked';

const NOT_FOUND: Route = { status: 404, headers: { 'content-type': 'text/plain' }, body: 'Not found' };
const CATCHALL: Route = { headers: { 'content-type': 'text/html; charset=utf-8' }, body: '<!doctype html><html><body><div id="app"></div></body></html>' };
const BLOCKED: Route = { status: 403, headers: { 'content-type': 'text/html; charset=utf-8' }, body: '<!doctype html><html><body>Access denied</body></html>' };

function resolve(variant: Variant, path: string): Route {
  switch (variant) {
    case 'vulnerable': return VULNERABLE[path] ?? NOT_FOUND;
    case 'safe': return SAFE[path] ?? NOT_FOUND;
    case 'catchall': return CATCHALL;
    // Real catch-all pages embed per-request tokens, so no two answers hash alike and the baseline cannot hide a matcher.
    case 'catchall-nonce': return { ...CATCHALL, body: CATCHALL.body.replace('<div id="app">', `<div id="app" data-nonce="${crypto.randomUUID()}">`) };
    case 'catchall-cors': return CATCHALL;
    case 'blocked': return BLOCKED;
  }
}

export function startFixture(variant: Variant): Promise<{ origin: string; close(): Promise<void> }> {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://fixture').pathname;
    const route = resolve(variant, path);
    const origin = req.headers.origin;
    const cors = variant === 'catchall-cors' && origin
      ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' }
      : {};
    res.writeHead(route.status ?? 200, { ...route.headers, ...cors });
    res.end(req.method === 'HEAD' ? undefined : route.body);
  });
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      done({
        origin: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((closed, failClose) => {
          server.closeAllConnections();
          server.close(err => (err ? failClose(err) : closed()));
        }),
      });
    });
  });
}
