import { afterEach, describe, expect, test, vi } from 'vitest';
import { findLinkPlace, inviteLink, isLocalName, pickLinkPlace } from '../src/net/Online';

afterEach(() => {
  vi.unstubAllGlobals();
});

const at = (href: string) => vi.stubGlobal('location', new URL(href));

describe('the invite link', () => {
  test('is this page with the room on the end', () => {
    at('https://gits.example/play/index.html?debug#x');
    expect(inviteLink('ABCDEFGH')).toBe('https://gits.example/play/index.html?join=ABCDEFGH');
  });

  test('can point at another address for the same game, keeping the path', () => {
    at('http://localhost:4173/play/?seed=3');
    expect(inviteLink('ABCDEFGH', 'http://192.168.1.20:4173')).toBe('http://192.168.1.20:4173/play/?join=ABCDEFGH');
    expect(inviteLink('ABCDEFGH', 'https://tea-and-biscuits.trycloudflare.com')).toBe('https://tea-and-biscuits.trycloudflare.com/play/?join=ABCDEFGH');
    expect(inviteLink('ABCDEFGH', null)).toBe('http://localhost:4173/play/?join=ABCDEFGH');
  });

  test('knows which names only mean this computer', () => {
    for (const h of ['localhost', 'LOCALHOST', '127.0.0.1', '127.1.2.3', '[::1]']) expect(isLocalName(h)).toBe(true);
    for (const h of ['192.168.1.20', 'gits.example', 'localhost.example', '10.0.0.1']) expect(isLocalName(h)).toBe(false);
  });
});

describe('where the link should point', () => {
  test('a tunnel beats the home network, which beats nothing', () => {
    expect(pickLinkPlace({ public: 'https://t.trycloudflare.com', network: ['http://192.168.1.20:4173'] })).toEqual({ kind: 'public', origin: 'https://t.trycloudflare.com', others: [] });
    expect(pickLinkPlace({ public: null, network: ['http://192.168.1.20:4173', 'http://10.0.0.7:4173', 'http://172.17.0.1:4173', 'http://100.64.0.1:4173'] })).toEqual({
      kind: 'network',
      origin: 'http://192.168.1.20:4173',
      others: ['http://10.0.0.7:4173', 'http://172.17.0.1:4173'],
    });
    expect(pickLinkPlace({ public: null, network: [] })).toEqual({ kind: 'local', origin: null, others: [] });
  });

  test('anything odd in the answer is ignored', () => {
    expect(pickLinkPlace(null).kind).toBe('local');
    expect(pickLinkPlace('nope').kind).toBe('local');
    expect(pickLinkPlace({ public: 'javascript:alert(1)', network: [7, 'ftp://x', 'http://192.168.1.2:4173/x'] })).toEqual({ kind: 'network', origin: 'http://192.168.1.2:4173', others: [] });
  });

  test('a deployed copy does not ask', async () => {
    at('https://two-sad-gits.example.workers.dev/');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await findLinkPlace()).toEqual({ kind: 'here', origin: null, others: [] });
    expect(fetch).not.toHaveBeenCalled();
  });

  test('a page at localhost asks its own server', async () => {
    at('http://localhost:4173/');
    const fetch = vi.fn(async () => new Response(JSON.stringify({ public: null, network: ['http://192.168.1.20:4173/'] })));
    vi.stubGlobal('fetch', fetch);
    expect(await findLinkPlace()).toMatchObject({ kind: 'network', origin: 'http://192.168.1.20:4173' });
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe('http://localhost:4173/relay/where');
  });

  test('a server with nothing to say leaves the link at localhost', async () => {
    at('http://127.0.0.1:5173/');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', { status: 200 })));
    expect((await findLinkPlace()).kind).toBe('local');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    expect((await findLinkPlace()).kind).toBe('local');
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    expect((await findLinkPlace()).kind).toBe('local');
  });
});
