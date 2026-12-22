import { createServer } from 'node:http';
import { createPublicClient, http } from 'viem';
import { base } from 'viem/chains';
import { createApp } from './app.js';
import { binaryReferee, jsReferee } from './referee.js';
import { createStore } from './store.js';

const port = Number(process.env.PORT || 3197);
const production = process.env.NODE_ENV === 'production';
if (production && process.env.REFEREE === 'js') throw new Error('REFEREE=js is for development only');
const referee = process.env.REFEREE === 'js' ? await jsReferee() : binaryReferee(process.env.REFEREE_PATH || new URL('../dist/referee', import.meta.url).pathname);
const store = createStore(process.env.DATA_FILE || new URL('../data/snake.json', import.meta.url).pathname);
// Reads the chain only to check signatures of smart wallets (ERC-1271, ERC-6492). It holds no key.
const pub = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || 'https://mainnet.base.org') });
const app = createApp({ referee, store, verifySignature: (address, message, signature) => pub.verifyMessage({ address, message, signature }) });

createServer(app).listen(port, '127.0.0.1', () => console.log(`snake api on 127.0.0.1:${port}, referee ${referee.info.kind} ${referee.info.sha256 || ''}`));
