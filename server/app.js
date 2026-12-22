// The snake game's API: hand out a seed, check a finished game with the referee, and let a wallet
// claim the score with a signature. Nothing here spends money or sends a transaction.
import { randomBytes } from 'node:crypto';

export const TICK_MS = 100;
export const CHAIN_ID = 8453;
const MOVES = /^[URDLS]{1,20000}$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const GAME_TTL_MS = 2 * 60 * 60 * 1000;

export function claimMessage({ score, id, wallet }) {
  return [
    'OpenRattle Snake',
    'I claim this score for my wallet. Signing is free and sends no transaction.',
    '',
    `Score: ${score}`,
    `Game: ${id}`,
    `Wallet: ${wallet.toLowerCase()}`,
    `Chain ID: ${CHAIN_ID}`,
  ].join('\n');
}

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

function readBody(req, limit = 40000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('bad json'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

export function createApp({ referee, store, verifySignature, now = () => Date.now(), startsPerWindow = 40, windowMs = 10 * 60 * 1000, minTickFraction = 0.7 }) {
  const starts = new Map();
  let busy = 0;

  function allowed(ip, at) {
    const list = (starts.get(ip) || []).filter((t) => at - t < windowMs);
    if (list.length >= startsPerWindow) { starts.set(ip, list); return false; }
    list.push(at);
    starts.set(ip, list);
    if (starts.size > 20000) starts.clear();
    return true;
  }

  function board() {
    const rows = Object.values(store.data.scores).sort((a, b) => b.score - a.score || a.ticks - b.ticks || a.at - b.at).slice(0, 50);
    return { rows, players: Object.keys(store.data.scores).length, games: store.data.finished };
  }

  return async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const path = url.pathname.replace(/^\/api\/snake/, '') || '/';
    const at = now();
    try {
      if (req.method === 'GET' && path === '/info') {
        return json(res, 200, { referee: referee.info, tickMs: TICK_MS, chainId: CHAIN_ID, source: 'https://github.com/openrattle-base/snake', note: 'Independent community project. Not affiliated with or endorsed by Anthropic.' });
      }
      if (req.method === 'GET' && path === '/leaderboard') return json(res, 200, board());

      if (req.method === 'POST' && path === '/start') {
        const ip = req.headers['x-real-ip'] ?? req.socket.remoteAddress ?? '';
        if (!allowed(ip, at)) return json(res, 429, { error: 'Too many games from this address. Try again in a few minutes.' });
        store.prune(at, GAME_TTL_MS);
        if (Object.keys(store.data.games).length > 20000) return json(res, 503, { error: 'Busy. Try again shortly.' });
        const id = randomBytes(12).toString('hex');
        const seed = (randomBytes(4).readUInt32BE(0) || 1) >>> 0;
        store.data.games[id] = { seed, startedAt: at };
        store.save();
        return json(res, 200, { id, seed, tickMs: TICK_MS });
      }

      if (req.method === 'POST' && path === '/finish') {
        const body = await readBody(req);
        const game = store.data.games[String(body.id || '')];
        if (!game) return json(res, 404, { error: 'Unknown or expired game.' });
        if (game.result) return json(res, 409, { error: 'This game was already checked.', result: game.result });
        if (typeof body.moves !== 'string' || !MOVES.test(body.moves)) return json(res, 400, { error: 'Moves must be 1 to 20000 characters of U, R, D, L or S.' });
        if (busy >= 8) return json(res, 503, { error: 'The referee is busy. Try again in a moment.' });
        busy++;
        let result;
        try { result = await referee.run(game.seed, body.moves); } finally { busy--; }
        if (result.status === 0) return json(res, 400, { error: 'The game is not over: the snake is still alive after these moves.' });
        if (at - game.startedAt < result.ticks * TICK_MS * minTickFraction) return json(res, 400, { error: 'This game finished faster than it can be played.' });
        game.result = { score: result.score, ticks: result.ticks, status: result.status, at };
        store.data.finished++;
        store.save();
        return json(res, 200, { verified: true, referee: referee.info.kind, ...game.result });
      }

      if (req.method === 'POST' && path === '/claim') {
        const body = await readBody(req);
        const id = String(body.id || '');
        const game = store.data.games[id];
        if (!game || !game.result) return json(res, 404, { error: 'Unknown game, or it has not been checked yet.' });
        if (game.claimedBy) return json(res, 409, { error: 'This game was already claimed.' });
        const wallet = String(body.wallet || '');
        if (!ADDRESS.test(wallet) || typeof body.signature !== 'string' || !/^0x[0-9a-fA-F]{2,4000}$/.test(body.signature)) return json(res, 400, { error: 'A wallet address and its signature are required.' });
        const message = claimMessage({ score: game.result.score, id, wallet });
        let ok = false;
        try { ok = await verifySignature(wallet, message, body.signature); } catch { ok = false; }
        if (!ok) return json(res, 401, { error: 'The signature does not match this wallet and score.' });
        const key = wallet.toLowerCase();
        game.claimedBy = key;
        const best = store.data.scores[key];
        const better = !best || game.result.score > best.score || (game.result.score === best.score && game.result.ticks < best.ticks);
        if (better) store.data.scores[key] = { wallet: key, score: game.result.score, ticks: game.result.ticks, game: id, at };
        store.save();
        const rows = board().rows;
        return json(res, 200, { claimed: true, best: store.data.scores[key], rank: rows.findIndex((r) => r.wallet === key) + 1 });
      }

      if (req.method === 'POST' && path === '/message') {
        const body = await readBody(req);
        const game = store.data.games[String(body.id || '')];
        if (!game || !game.result || !ADDRESS.test(String(body.wallet || ''))) return json(res, 404, { error: 'Unknown game or wallet.' });
        return json(res, 200, { message: claimMessage({ score: game.result.score, id: String(body.id), wallet: body.wallet }) });
      }

      return json(res, 404, { error: 'Not found.' });
    } catch (error) {
      return json(res, error.status || 500, { error: error.status ? error.message : 'Something went wrong.' });
    }
  };
}
