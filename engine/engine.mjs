// The game's rules, in JavaScript. The browser plays with this file.
// core/src/main.rt holds the same rules in Rattle: that binary is the referee, and
// test/differential.mjs checks that the two agree move for move.

export const W = 20;
export const H = 20;
export const CELLS = W * H;
export const MAX_TICKS = 20000;
export const STARVE = 400;

export const RUNNING = 0;
export const HIT_WALL = 1;
export const HIT_SELF = 2;
export const STARVED = 3;
export const BOARD_FULL = 4;
export const OUT_OF_TIME = 5;

export const STATUS_NAMES = ['running', 'wall', 'self', 'starved', 'full', 'time'];

// Directions: 0 up, 1 right, 2 down, 3 left. A move is one character for each tick.
export const MOVES = 'URDL';
export const STRAIGHT = 'S';

function xorshift(state) {
  let x = state >>> 0;
  x ^= x << 13; x >>>= 0;
  x ^= x >>> 17;
  x ^= x << 5; x >>>= 0;
  return x;
}

export function newGame(seed) {
  const g = {
    body: new Uint16Array(CELLS), // a ring of cell numbers, tail first
    tail: 0,
    len: 3,
    occupied: new Uint8Array(CELLS),
    dir: 1,
    food: 0,
    rng: (seed >>> 0) === 0 ? 0x9e3779b9 : seed >>> 0,
    score: 0,
    ticks: 0,
    hungry: 0,
    status: RUNNING,
  };
  const row = H / 2;
  for (let i = 0; i < 3; i++) {
    const cell = row * W + (W / 2 - 2 + i);
    g.body[i] = cell;
    g.occupied[cell] = 1;
  }
  placeFood(g);
  return g;
}

function placeFood(g) {
  const free = CELLS - g.len;
  if (free === 0) { g.status = BOARD_FULL; return; }
  g.rng = xorshift(g.rng);
  let skip = g.rng % free;
  for (let cell = 0; cell < CELLS; cell++) {
    if (g.occupied[cell] === 0) {
      if (skip === 0) { g.food = cell; return; }
      skip--;
    }
  }
}

export function head(g) {
  return g.body[(g.tail + g.len - 1) % CELLS];
}

// One tick. `move` is a direction 0..3, or 4 to keep going straight.
export function step(g, move) {
  if (g.status !== RUNNING) return;
  if (move < 4 && (move + 2) % 4 !== g.dir) g.dir = move;

  const at = head(g);
  const x = at % W;
  const y = (at - x) / W;
  let nx = x, ny = y;
  if (g.dir === 0) { if (y === 0) { g.status = HIT_WALL; return; } ny = y - 1; }
  else if (g.dir === 1) { if (x === W - 1) { g.status = HIT_WALL; return; } nx = x + 1; }
  else if (g.dir === 2) { if (y === H - 1) { g.status = HIT_WALL; return; } ny = y + 1; }
  else { if (x === 0) { g.status = HIT_WALL; return; } nx = x - 1; }
  const next = ny * W + nx;

  g.ticks++;
  if (next === g.food) {
    g.body[(g.tail + g.len) % CELLS] = next;
    g.len++;
    g.occupied[next] = 1;
    g.score++;
    g.hungry = 0;
    placeFood(g);
  } else {
    g.occupied[g.body[g.tail]] = 0;
    g.tail = (g.tail + 1) % CELLS;
    g.len--;
    if (g.occupied[next] === 1) { g.status = HIT_SELF; return; }
    g.body[(g.tail + g.len) % CELLS] = next;
    g.len++;
    g.occupied[next] = 1;
    g.hungry++;
    if (g.hungry >= STARVE) { g.status = STARVED; return; }
  }
  if (g.status === RUNNING && g.ticks >= MAX_TICKS) g.status = OUT_OF_TIME;
}

export function moveOf(ch) {
  const i = MOVES.indexOf(ch);
  return i === -1 ? 4 : i;
}

// Replays a whole game. Returns what the referee prints: score, ticks and status.
export function replay(seed, moves) {
  const g = newGame(seed);
  for (let i = 0; i < moves.length && g.status === RUNNING; i++) step(g, moveOf(moves[i]));
  return { score: g.score, ticks: g.ticks, status: g.status };
}

export function cells(g) {
  const out = [];
  for (let i = 0; i < g.len; i++) out.push(g.body[(g.tail + i) % CELLS]);
  return out;
}
