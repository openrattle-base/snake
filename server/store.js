// Games and scores, kept in memory and saved to one JSON file.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function createStore(file) {
  let data = { games: {}, scores: {}, finished: 0 };
  if (file && existsSync(file)) data = { ...data, ...JSON.parse(readFileSync(file, 'utf8')) };
  let timer = null;
  function save() {
    if (!file || timer) return;
    timer = setTimeout(() => {
      timer = null;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify(data));
      renameSync(`${file}.tmp`, file);
    }, 200);
    timer.unref?.();
  }
  return {
    data,
    save,
    /** Forgets games that were started long ago and never claimed. */
    prune(now, maxAgeMs) {
      for (const [id, game] of Object.entries(data.games)) {
        if (now - game.startedAt > maxAgeMs) delete data.games[id];
      }
    },
  };
}
