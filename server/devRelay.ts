/**
 * The relay for online play, for this machine: `npm run dev` and `npm run preview` both carry
 * it, so two browser windows (or two machines on the same network) can play each other with
 * nothing else running. The one that goes on the internet is worker.ts; they speak the same
 * few words, which live in src/net/protocol.ts.
 *
 * A room is a host and at most one guest. Whatever one sends is passed to the other. That is
 * all it does: it never looks inside a message.
 */
import type { IncomingMessage, Server as HttpServer } from 'node:http';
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
    if (!ROOM_RE.test(code) || (origin !== undefined && hostOf(origin) !== req.headers.host)) {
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

/** Vite plugin: the relay rides along with the dev server and the preview server. */
export function relayPlugin(): Plugin {
  return {
    name: 'two-sad-gits-relay',
    configureServer(server) {
      if (server.httpServer) attachRelay(server.httpServer as HttpServer);
    },
    configurePreviewServer(server) {
      attachRelay(server.httpServer as HttpServer);
    },
  };
}
