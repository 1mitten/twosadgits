/**
 * The relay for online play, for this machine: `npm run dev` and `npm run preview` both carry
 * it, so two browser windows (or two machines on the same network) can play each other with
 * nothing else running. The one that goes on the internet is worker.ts; they speak the same
 * few words, which live in src/net/protocol.ts.
 *
 * A room is a host and at most one guest. Whatever one sends is passed to the other. That is
 * all it does: it never looks inside a message.
 */
import type { IncomingMessage, Server as HttpServer, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Plugin } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';
import { MAX_MESSAGE, RELAY, ROOM_RE, admit, forwardable, type Role } from '../src/net/protocol.ts';

interface Room {
  host: WebSocket | null;
  guest: WebSocket | null;
}

const PATH = /\/relay\/([^/?#]+)$/;

/** Answer WebSocket connections to `…/relay/<room>?role=host|guest` on an existing HTTP server. */
export function attachRelay(http: HttpServer): { rooms: Map<string, Room>; close(): void } {
  const rooms = new Map<string, Room>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE * 4 });

  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? '/', 'http://relay.invalid');
    const match = PATH.exec(url.pathname);
    // Not ours: the dev server's own live-reload socket shares this port.
    if (!match) return;
    const code = match[1];
    const origin = req.headers.origin;
    // A page on some other site must not be able to use this relay through a visitor's browser.
    // The share tunnel's address counts as ours too, whatever Host header the tunnel passes on.
    const tunnel = process.env.TSG_PUBLIC_URL ? hostOf(process.env.TSG_PUBLIC_URL) : null;
    const from = origin === undefined ? undefined : hostOf(origin);
    if (!ROOM_RE.test(code) || (from !== undefined && from !== req.headers.host && (tunnel === null || from !== tunnel))) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const role: Role = url.searchParams.get('role') === 'host' ? 'host' : 'guest';
    wss.handleUpgrade(req, socket, head, (ws) => seat(code, role, ws));
  };

  const seat = (code: string, role: Role, ws: WebSocket) => {
    const room = rooms.get(code) ?? { host: null, guest: null };
    const verdict = admit(role, { host: room.host !== null, guest: room.guest !== null });
    if (verdict !== 'ok') {
      ws.send(RELAY[verdict]);
      ws.close(4000, verdict);
      return;
    }
    rooms.set(code, room);
    room[role] = ws;
    const other = (): WebSocket | null => (role === 'host' ? room.guest : room.host);
    ws.send(RELAY.hi);
    other()?.send(RELAY.join);
    ws.on('message', (data, binary) => {
      if (binary) return;
      const text = data.toString();
      if (forwardable(text)) other()?.send(text);
    });
    ws.on('close', () => {
      if (room[role] === ws) room[role] = null;
      other()?.send(RELAY.left);
      if (!room.host && !room.guest) rooms.delete(code);
    });
    ws.on('error', () => ws.terminate());
  };

  http.on('upgrade', onUpgrade);
  return {
    rooms,
    close() {
      http.off('upgrade', onUpgrade);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}

function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

/**
 * Where another machine could open this game. A page at `localhost` asks for this so that its
 * invite link leads here instead of back to the friend's own computer.
 */
export interface Where {
  /** A public https address for this server (`npm run share` sets one), if there is one. */
  public: string | null;
  /** Addresses on this machine's own networks, the likeliest first. */
  network: string[];
}

/** Home and office networks first; whatever else a machine has (Docker, VPNs) after them. */
const LIKELY = [/^192\.168\./, /^10\./, /^172\.(1[6-9]|2\d|3[01])\./];

function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
}

export function whereAnswer(network: readonly string[], publicUrl: string | undefined): Where {
  const rank = (origin: string) => {
    const host = new URL(origin).hostname;
    const i = LIKELY.findIndex((re) => re.test(host));
    return i < 0 ? LIKELY.length : i;
  };
  const origins = [...new Set(network.map(originOf).filter((o): o is string => o !== null))];
  return {
    public: publicUrl ? originOf(publicUrl) : null,
    network: origins.sort((a, b) => rank(a) - rank(b)),
  };
}

/**
 * Answers `GET …/relay/where`. No CORS header, so only this game's own pages can read it: other
 * sites a visitor has open cannot learn the addresses of their network.
 */
export function whereMiddleware(where: () => Where) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = new URL(req.url ?? '/', 'http://relay.invalid').pathname;
    if (req.method !== 'GET' || !path.endsWith('/relay/where')) {
      next();
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(where()));
  };
}

/** Vite plugin: the relay rides along with the dev server and the preview server. */
export function relayPlugin(): Plugin {
  return {
    name: 'two-sad-gits-relay',
    configureServer(server) {
      server.middlewares.use(whereMiddleware(() => whereAnswer(server.resolvedUrls?.network ?? [], process.env.TSG_PUBLIC_URL)));
      if (server.httpServer) attachRelay(server.httpServer as HttpServer);
    },
    configurePreviewServer(server) {
      server.middlewares.use(whereMiddleware(() => whereAnswer(server.resolvedUrls?.network ?? [], process.env.TSG_PUBLIC_URL)));
      attachRelay(server.httpServer as HttpServer);
    },
  };
}
