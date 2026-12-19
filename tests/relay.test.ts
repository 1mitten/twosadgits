import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { attachRelay } from '../server/devRelay';
import { RELAY } from '../src/net/protocol';

let http: Server;
let relay: ReturnType<typeof attachRelay>;
let base = '';

beforeAll(async () => {
  http = createServer((_req, res) => res.end('ok'));
  relay = attachRelay(http);
  await new Promise<void>((done) => http.listen(0, '127.0.0.1', done));
  base = `ws://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

afterAll(async () => {
  relay.close();
  await new Promise<void>((done) => http.close(() => done()));
});

/** A connection that remembers everything said to it, so a test can wait for the next thing. */
class Client {
  readonly ws: WebSocket;
  private got: string[] = [];
  private waiting: ((s: string) => void)[] = [];
  closed: Promise<number>;

  constructor(path: string, headers: Record<string, string> = {}) {
    this.ws = new WebSocket(base + path, { headers });
    this.ws.on('message', (d) => {
      const text = d.toString();
      const w = this.waiting.shift();
      if (w) w(text);
      else this.got.push(text);
    });
    this.closed = new Promise((done) => {
      this.ws.on('close', (code) => done(code));
      this.ws.on('error', () => done(-1));
    });
  }

  next(): Promise<string> {
    const have = this.got.shift();
    if (have !== undefined) return Promise.resolve(have);
    return new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error('nothing arrived')), 2000);
      this.waiting.push((s) => {
        clearTimeout(timer);
        done(s);
      });
    });
  }

  send(text: string) {
    this.ws.send(text);
  }
}

test('a host and a guest are seated and can talk', async () => {
  const host = new Client('/relay/ABCDEF23?role=host');
  expect(await host.next()).toBe(RELAY.hi);
  expect(relay.rooms.has('ABCDEF23')).toBe(true);
  const guest = new Client('/relay/ABCDEF23?role=guest');
  expect(await guest.next()).toBe(RELAY.hi);
  expect(await host.next()).toBe(RELAY.join);

  host.send('{"t":"again"}');
  expect(await guest.next()).toBe('{"t":"again"}');
  guest.send('{"t":"bye"}');
  expect(await host.next()).toBe('{"t":"bye"}');

  // Nobody can put the relay's words in its mouth.
  guest.send(RELAY.left);
  guest.send('after');
  expect(await host.next()).toBe('after');

  guest.ws.close();
  expect(await host.next()).toBe(RELAY.left);
  host.ws.close();
  await host.closed;
  await new Promise((r) => setTimeout(r, 30));
  expect(relay.rooms.has('ABCDEF23')).toBe(false);
});

test('a guest with nobody in is told so', async () => {
  const guest = new Client('/relay/NNNNNN22?role=guest');
  expect(await guest.next()).toBe(RELAY.nobody);
  expect(await guest.closed).toBe(4000);
  expect(relay.rooms.has('NNNNNN22')).toBe(false);
});

test('a room holds two, and one host', async () => {
  const host = new Client('/relay/FFFFFF33?role=host');
  expect(await host.next()).toBe(RELAY.hi);
  const guest = new Client('/relay/FFFFFF33?role=guest');
  expect(await guest.next()).toBe(RELAY.hi);
  const third = new Client('/relay/FFFFFF33?role=guest');
  expect(await third.next()).toBe(RELAY.full);
  const usurper = new Client('/relay/FFFFFF33?role=host');
  expect(await usurper.next()).toBe(RELAY.taken);
  // The pair already in the room are not disturbed by either.
  expect(await host.next()).toBe(RELAY.join);
  host.send('still here');
  expect(await guest.next()).toBe('still here');
  host.ws.close();
  expect(await guest.next()).toBe(RELAY.left);
  guest.ws.close();
});

test('odd room names and other sites are refused', async () => {
  expect(await new Client('/relay/lowercase?role=host').closed).toBe(-1);
  expect(await new Client('/relay/AB?role=host').closed).toBe(-1);
  expect(await new Client('/relay/GGGGGG44?role=host', { origin: 'https://elsewhere.example' }).closed).toBe(-1);
  const same = new Client('/relay/GGGGGG44?role=host', { origin: base.replace('ws:', 'http:') });
  expect(await same.next()).toBe(RELAY.hi);
  same.ws.close();
});
