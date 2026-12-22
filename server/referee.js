// Runs the referee: the Rattle binary that replays a game and prints its result.
// The server never computes a score itself. REFEREE=js swaps in the JavaScript rules, for
// development on machines that can't run the binary; production must not set it.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function binaryReferee(path, { timeoutMs = 3000 } = {}) {
  if (!existsSync(path)) throw new Error(`referee binary not found at ${path}`);
  const bytes = readFileSync(path);
  const info = { kind: 'rattle', sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
  const notes = join(dirname(path), 'build.txt');
  if (existsSync(notes)) {
    for (const line of readFileSync(notes, 'utf8').split('\n')) {
      const [key, value] = line.split('=');
      if (key === 'rattle_commit' || key === 'source_commit') info[key] = (value || '').trim();
    }
  }
  function run(seed, moves) {
    return new Promise((resolve, reject) => {
      const child = spawn(path, [], { stdio: ['pipe', 'pipe', 'ignore'], env: {} });
      let out = '';
      const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
      child.stdout.on('data', (chunk) => { if (out.length < 200) out += chunk; });
      child.on('error', (error) => { clearTimeout(timer); reject(error); });
      child.on('close', (code) => {
        clearTimeout(timer);
        const match = /^(\d+) (\d+) (\d)\s*$/.exec(out);
        if (code !== 0 || !match) return reject(new Error(`referee failed (exit ${code})`));
        resolve({ score: Number(match[1]), ticks: Number(match[2]), status: Number(match[3]) });
      });
      child.stdin.on('error', () => {});
      child.stdin.end(`${seed}\n${moves}\n`);
    });
  }
  return { run, info };
}

export async function jsReferee() {
  const { replay } = await import('../engine/engine.mjs');
  return { run: async (seed, moves) => replay(seed, moves), info: { kind: 'js-dev' } };
}
