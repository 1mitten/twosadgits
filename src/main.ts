import { Game } from './core/Game';
import { parseRoomCode } from './net/protocol';

const params = new URLSearchParams(location.search);
const num = (key: string): number | null => {
  const v = params.get(key);
  if (v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const canvas = document.getElementById('game') as HTMLCanvasElement;
const game = new Game(canvas, {
  seed: num('seed'),
  auto: params.has('auto'),
  bot: params.has('bot'),
  speed: Math.max(0.1, Math.min(16, num('speed') ?? 1)),
  noAdapt: params.has('noadapt'),
  quality: params.get('quality'),
  // An invite link: ?join=ROOMCODE
  join: parseRoomCode(params.get('join') ?? ''),
  delay: num('delay'),
});

// For poking at a running game from the console and from scripted play-throughs.
if (params.has('debug')) (window as unknown as { tsg: Game }).tsg = game;
