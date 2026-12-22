import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { verifyMessage } from 'viem';
import { createApp, claimMessage } from '../server/app.js';
import { jsReferee } from '../server/referee.js';
import { createStore } from '../server/store.js';
import { newGame, step, head, MOVES, W, H, RUNNING } from '../engine/engine.mjs';

function playToDeath(seed) {
  const g = newGame(seed);
  let moves = '';
  while (g.status === RUNNING) {
    const at = head(g); const x = at % W; const y = (at - x) / W;
    const fx = g.food % W; const fy = (g.food - fx) / W;
    let move = 4;
    for (const d of [fy < y ? 0 : -1, fx > x ? 1 : -1, fy > y ? 2 : -1, fx < x ? 3 : -1].filter((d) => d >= 0)) {
      if ((d + 2) % 4 !== g.dir) { move = d; break; }
    }
    moves += move === 4 ? 'S' : MOVES[move];
    step(g, move);
  }
  return { moves, score: g.score, ticks: g.ticks };
}

async function setup(options = {}) {
  let clock = 1_000_000;
  const store = createStore(null);
  const app = createApp({ referee: await jsReferee(), store, verifySignature: (address, message, signature) => verifyMessage({ address, message, signature }), now: () => clock, ...options });
  const server = createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api/snake`;
  const call = async (path, body) => {
    const res = await fetch(base + path, body ? { method: 'POST', body: JSON.stringify(body) } : undefined);
    return { status: res.status, body: await res.json() };
  };
  return { call, store, advance: (ms) => { clock += ms; }, close: () => server.close() };
}

test('a played game is checked, claimed and ranked', async () => {
  const t = await setup();
  const start = await t.call('/start', {});
  assert.equal(start.status, 200);
  const game = playToDeath(start.body.seed);
  assert.ok(game.score > 0);
  t.advance(game.ticks * 100);
  const finish = await t.call('/finish', { id: start.body.id, moves: game.moves });
  assert.equal(finish.status, 200);
  assert.equal(finish.body.score, game.score);
  assert.equal(finish.body.verified, true);

  const account = privateKeyToAccount(generatePrivateKey());
  const signature = await account.signMessage({ message: claimMessage({ score: game.score, id: start.body.id, wallet: account.address }) });
  const claim = await t.call('/claim', { id: start.body.id, wallet: account.address, signature });
  assert.equal(claim.status, 200);
  assert.equal(claim.body.rank, 1);
  const board = await t.call('/leaderboard');
  assert.equal(board.body.rows[0].wallet, account.address.toLowerCase());
  assert.equal(board.body.rows[0].score, game.score);
  assert.equal((await t.call('/claim', { id: start.body.id, wallet: account.address, signature })).status, 409);
  t.close();
});

test('a made-up score cannot be claimed', async () => {
  const t = await setup();
  const start = await t.call('/start', {});
  const game = playToDeath(start.body.seed);
  t.advance(game.ticks * 100);
  await t.call('/finish', { id: start.body.id, moves: game.moves });
  const account = privateKeyToAccount(generatePrivateKey());
  const forged = await account.signMessage({ message: claimMessage({ score: game.score + 50, id: start.body.id, wallet: account.address }) });
  assert.equal((await t.call('/claim', { id: start.body.id, wallet: account.address, signature: forged })).status, 401);
  const other = privateKeyToAccount(generatePrivateKey());
  const signature = await other.signMessage({ message: claimMessage({ score: game.score, id: start.body.id, wallet: other.address }) });
  assert.equal((await t.call('/claim', { id: start.body.id, wallet: account.address, signature })).status, 401);
  t.close();
});

test('games that are too fast, unfinished, replayed or malformed are refused', async () => {
  const t = await setup();
  const a = await t.call('/start', {});
  const game = playToDeath(a.body.seed);
  assert.equal((await t.call('/finish', { id: a.body.id, moves: game.moves })).status, 400); // no time has passed
  assert.equal((await t.call('/finish', { id: a.body.id, moves: 'S' })).status, 400);        // still alive
  assert.equal((await t.call('/finish', { id: a.body.id, moves: 'XYZ' })).status, 400);
  assert.equal((await t.call('/finish', { id: 'nope', moves: 'S' })).status, 404);
  t.advance(game.ticks * 100);
  assert.equal((await t.call('/finish', { id: a.body.id, moves: game.moves })).status, 200);
  assert.equal((await t.call('/finish', { id: a.body.id, moves: game.moves })).status, 409);
  t.close();
});

test('starts are limited for each address', async () => {
  const t = await setup({ startsPerWindow: 3 });
  for (let i = 0; i < 3; i++) assert.equal((await t.call('/start', {})).status, 200);
  assert.equal((await t.call('/start', {})).status, 429);
  t.close();
});
