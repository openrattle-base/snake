# Snake, refereed by Rattle

A snake game on [openrattle.dev/snake](https://openrattle.dev/snake). You play in the browser. When the game ends, a small program written in [Rattle](https://github.com/anthropics/rattle) replays every move on the server, and only its result counts. A wallet on Base can sign to put the score on the board. Signing is free and sends no transaction.

Independent community project. Not affiliated with or endorsed by Anthropic. Rattle is Anthropic's research preview.

## What is proved, and what is not

- **Proved:** the referee (`core/src/main.rt`) is memory safe. It is written in Rattle's Rust dialect, and the build fails unless the Rattle compiler's proofs check, down to the executable. No out of bounds access, no undefined behavior.
- **Not proved:** that the rules are the ones you expect, or that the referee never stops with an error. The rules are tested instead: `test/differential.mjs` plays over a thousand games with the JavaScript rules and checks that the referee prints the same score, move count and ending for each.
- **Trusted:** the Rattle compiler is a prebuilt, unofficial binary of `anthropics/rattle@3237c1496`, pinned by SHA-256 in CI. Rattle itself is unaudited research software; see its threat model.

## Layout

| Path | Contents |
|---|---|
| `core/` | The referee in Rattle, with its Bazel files |
| `engine/engine.mjs` | The same rules in JavaScript, for the browser |
| `server/` | The API: hands out a seed, runs the referee, checks wallet signatures |
| `test/` | The differential test and the API's tests |
| `.github/workflows/prove.yml` | Proves and builds the referee, then compares it with the JavaScript rules |

## The rules

A 20 by 20 board. The snake starts three cells long in the middle, heading right. Each tick it moves one cell; a turn into its own neck is ignored. Food appears on a free cell chosen by xorshift32 from the game's seed. The game ends at a wall, at the snake's own body, after 400 moves without food, when the board is full, or after 20,000 moves.

## Running it

```sh
npm install
npm test                                   # the API's tests, with the JavaScript rules
REFEREE=js node server/server.js           # development only: no Rattle binary
node test/differential.mjs dist/referee    # on x86-64 Linux, with the binary from CI
```

The referee reads a seed on its first line and one character for each tick on the second (`U`, `R`, `D`, `L`, or `S` for straight), and prints `score ticks status`.

Apache-2.0.
