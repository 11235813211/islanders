import { writeFileSync } from 'node:fs';
import { recordPositions } from './record-positions';
import { loadRecords } from './replays';

/**
 * records-positions for games on an older engine (the CLI doesn't build against old `shared/`
 * code). In a worktree at the game's commit (training/README.md, saved games):
 *   cp training/{replays,record-positions,positions-at}.ts <worktree>/training/
 *   npx esbuild <worktree>/training/positions-at.ts --bundle --platform=node --format=esm --outfile=<dir>/pos.mjs
 *   node <dir>/pos.mjs <records.json> <out.json> 45,46
 * Then `person-rank --positions out.json` or `records-disagree --positions out.json` on current code.
 */
const [file, out, only] = process.argv.slice(2);
const wanted = only?.split(',').map(Number);
const positions = loadRecords(file!).flatMap((record, i) => {
  if (wanted && !wanted.includes(i)) return [];
  try {
    const found = recordPositions(record, i);
    console.log(`${i} ok (${found.length} moves)`);
    return found;
  } catch (error) {
    console.log(`${i} FAILS ${(error as Error).message}`);
    return [];
  }
});
writeFileSync(out!, JSON.stringify(positions));
