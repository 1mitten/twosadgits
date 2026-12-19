/**
 * The game on the internet: one Cloudflare Worker that serves the built site and relays
 * messages between two players. `npm run deploy` puts it up.
 *
 * Each room is a Durable Object holding the two players' WebSockets. It speaks the same few
 * words as the development relay (server/devRelay.ts); both take them from
 * src/net/protocol.ts. Sockets are handed to the runtime to hold, so a room costs nothing
 * while nobody is saying anything.
 */
import { DurableObject } from 'cloudflare:workers';
import { RELAY, ROOM_RE, admit, forwardable, type Role } from '../src/net/protocol.ts';

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  ASSETS: Fetcher;
}

const PATH = /\/relay\/([^/?#]+)$/;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = PATH.exec(url.pathname);
    if (!match) return env.ASSETS.fetch(request);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('This address is for the game to talk to.', { status: 426 });
    const origin = request.headers.get('Origin');
    // A page on some other site must not be able to use this relay through a visitor's browser.
    if (!ROOM_RE.test(match[1]) || (origin !== null && hostOf(origin) !== url.host)) return new Response('Not allowed.', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(match[1])).fetch(request);
  },
} satisfies ExportedHandler<Env>;

function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

export class Room extends DurableObject<Env> {
  /** The socket in a seat, if it is still open. */
  private seated(role: Role): WebSocket | null {
    for (const ws of this.ctx.getWebSockets(role)) if (ws.readyState === WebSocket.READY_STATE_OPEN) return ws;
    return null;
  }

  private other(ws: WebSocket): WebSocket | null {
    return this.seated(this.ctx.getTags(ws).includes('host') ? 'guest' : 'host');
  }

  async fetch(request: Request): Promise<Response> {
    const role: Role = new URL(request.url).searchParams.get('role') === 'host' ? 'host' : 'guest';
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const verdict = admit(role, { host: this.seated('host') !== null, guest: this.seated('guest') !== null });
    if (verdict !== 'ok') {
      server.accept();
      server.send(RELAY[verdict]);
      server.close(4000, verdict);
      return new Response(null, { status: 101, webSocket: client });
    }
    this.ctx.acceptWebSocket(server, [role]);
    server.send(RELAY.hi);
    this.other(server)?.send(RELAY.join);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (forwardable(message)) this.other(ws)?.send(message);
  }

  webSocketClose(ws: WebSocket, code: number) {
    this.other(ws)?.send(RELAY.left);
    try {
      // 1005 and 1006 mean "no code was given"; they cannot be sent back.
      ws.close(code === 1005 || code === 1006 ? 1000 : code);
    } catch {
      // Already closed.
    }
  }

  webSocketError(ws: WebSocket) {
    this.other(ws)?.send(RELAY.left);
  }
}
