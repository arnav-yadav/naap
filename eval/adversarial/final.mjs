import { clear2 } from './clear2.mjs';
import * as M from './cases.mjs';
const c = M.clear.slice(0, 50), t = M.tricky.slice(0, 100), extra = M.tricky.slice(100);
const which = process.argv[2];
M.clear.length = 0; M.tricky.length = 0;
if (which === 'main') { M.clear.push(...clear2, ...c); M.tricky.push(...t); } else { M.tricky.push(...extra); }
await import('./run.mjs');
