// Plays many games with the JavaScript rules and checks that the referee prints the same result.
// Usage: node test/differential.mjs PATH_TO_REFEREE [GAMES]
import { spawnSync } from 'node:child_process';
import { newGame, step, head, replay, MOVES, W, H, RUNNING } from '../engine/engine.mjs';

const referee = process.argv[2];
const games = Number(process.argv[3] || 300);
if (!referee) { console.error('usage: node test/differential.mjs PATH_TO_REFEREE [GAMES]'); process.exit(2); }

let state = 0x1234abcd;
function random() {
  state ^= state << 13; state >>>= 0;
  state ^= state >>> 17;
  state ^= state << 5; state >>>= 0;
  return state;
}

// A player that walks toward the food and avoids what it can see, with some random moves.
function play(seed, noise, limit) {
  const g = newGame(seed);
  let moves = '';
  while (g.status === RUNNING && moves.length < limit) {
    let move = 4;
    if (random() % 100 < noise) {
      move = random() % 5;
    } else {
      const at = head(g);
      const x = at % W, y = (at - x) / W;
      const fx = g.food % W, fy = (g.food - fx) / W;
      const wanted = [];
      if (fy < y) wanted.push(0);
      if (fx > x) wanted.push(1);
      if (fy > y) wanted.push(2);
      if (fx < x) wanted.push(3);
      for (const d of [...wanted, 0, 1, 2, 3]) {
        if ((d + 2) % 4 === g.dir) continue;
        const nx = x + (d === 1) - (d === 3), ny = y + (d === 2) - (d === 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (g.occupied[ny * W + nx] && ny * W + nx !== g.body[g.tail]) continue;
        move = d;
        break;
      }
    }
    moves += move === 4 ? 'S' : MOVES[move];
    step(g, move);
  }
  return moves;
}

const cases = [
  { seed: 1, moves: '' },
  { seed: 0, moves: 'S'.repeat(50) },
  { seed: 7, moves: 'L' },                      // a reversal is ignored
  { seed: 7, moves: 'UUUUUUUUUUUUUUUUUUUUUUUU' }, // into the top wall
  { seed: 4294967295, moves: 'S'.repeat(500) },
  { seed: 99, moves: 'URDL'.repeat(200) },       // spins in place until it starves
  { seed: 5, moves: 'DLU' },                     // turns into its own body
];
for (let i = 0; i < games; i++) {
  const seed = random();
  const noise = [0, 2, 10, 40][i % 4];
  const limit = i % 7 === 0 ? 25000 : 6000;
  cases.push({ seed, moves: play(seed, noise, limit) });
}

let failed = 0;
let best = 0;
const seen = new Set();
for (const { seed, moves } of cases) {
  const want = replay(seed, moves);
  const run = spawnSync(referee, [], { input: `${seed}\n${moves}\n`, encoding: 'utf8' });
  const got = (run.stdout || '').trim();
  const expected = `${want.score} ${want.ticks} ${want.status}`;
  seen.add(want.status);
  best = Math.max(best, want.score);
  if (run.status !== 0 || got !== expected) {
    failed++;
    if (failed <= 5) console.error(`MISMATCH seed=${seed} moves=${moves.length} want="${expected}" got="${got}" exit=${run.status} signal=${run.signal} ${run.stderr || ''}`);
  }
}
console.log(`${cases.length} games, ${failed} mismatches, best score ${best}, endings seen: ${[...seen].sort().join(',')}`);
process.exit(failed ? 1 : 0);
