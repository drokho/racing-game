// Proves every level is beatable, and reports the fewest echoes needed.
// Run: node scripts/verify-levels.ts
import { LEVELS } from '../src/game/levels.ts';
import { parseLevel, simulate, stateHash, DV, isDoor, isPlate } from '../src/game/sim.ts';
import type { Move, Dir, ParsedLevel } from '../src/game/sim.ts';

const MOVES: Move[] = ['U', 'D', 'L', 'R', 'W'];

function solveLive(lv: ParsedLevel, echoes: Move[][]): Move[] | null {
  let frontier: Move[][] = [[]];
  for (let t = 0; t < lv.def.loopTurns; t++) {
    const next: Move[][] = [];
    const seen = new Set<string>();
    for (const path of frontier) {
      const cur = path.length ? simulate(lv, echoes, path).live : lv.start;
      for (const mv of MOVES) {
        // Same rule as the game UI: walking into a wall isn't a move (no turn passes).
        if (mv !== 'W' && lv.tiles[cur.y + DV[mv][1]]?.[cur.x + DV[mv][0]] === '#') continue;
        const p = [...path, mv];
        const s = simulate(lv, echoes, p);
        if (s.caught) continue;
        if (s.escaped) return p;
        const h = stateHash(s);
        if (seen.has(h)) continue;
        seen.add(h);
        next.push(p);
      }
    }
    frontier = next;
    if (!frontier.length) return null;
  }
  return null;
}

/** Shortest static path (doors treated as walkable) from start, then wait `delay` first. */
function pathTo(lv: ParsedLevel, tx: number, ty: number, delay: number): Move[] | null {
  const k = (x: number, y: number) => `${x},${y}`;
  const prev = new Map<string, [string, Dir]>();
  const q = [lv.start];
  const seen = new Set([k(lv.start.x, lv.start.y)]);
  while (q.length) {
    const c = q.shift()!;
    if (c.x === tx && c.y === ty) {
      const out: Move[] = [];
      let cur = k(tx, ty);
      while (cur !== k(lv.start.x, lv.start.y)) {
        const [from, d] = prev.get(cur)!;
        out.unshift(d);
        cur = from;
      }
      return [...Array(delay).fill('W'), ...out];
    }
    for (const d of ['U', 'D', 'L', 'R'] as Dir[]) {
      const nx = c.x + DV[d][0];
      const ny = c.y + DV[d][1];
      if (lv.tiles[ny]?.[nx] === undefined || lv.tiles[ny][nx] === '#' || seen.has(k(nx, ny))) continue;
      seen.add(k(nx, ny));
      prev.set(k(nx, ny), [k(c.x, c.y), d]);
      q.push({ x: nx, y: ny });
    }
  }
  return null;
}

function candidates(lv: ParsedLevel, wide: boolean): Move[][] {
  const out: Move[][] = [];
  for (let y = 0; y < lv.h; y++)
    for (let x = 0; x < lv.w; x++) {
      const c = lv.tiles[y][x];
      if (c === '#' || isDoor(c)) continue;
      if (!wide && !isPlate(c)) continue;
      for (const delay of wide ? [0, 3, 6] : [0, 2, 4, 6]) {
        const p = pathTo(lv, x, y, delay);
        if (p && p.length) out.push(p);
      }
    }
  return out;
}

function trySolve(lv: ParsedLevel, n: number): { echoes: Move[][]; live: Move[] } | null {
  if (n === 0) {
    const live = solveLive(lv, []);
    return live ? { echoes: [], live } : null;
  }
  // Recorded echoes are themselves just replays; any order works for the solver.
  const cands = candidates(lv, n === 1);
  const plates = candidates(lv, false);
  const pools: Move[][][] = n === 1 ? [cands] : n === 2 ? [plates.length ? [...plates, ...cands] : cands, cands] : [plates, plates, cands];
  const pick = (i: number, acc: Move[][]): { echoes: Move[][]; live: Move[] } | null => {
    if (i === n) {
      const live = solveLive(lv, acc);
      return live ? { echoes: acc, live } : null;
    }
    for (const c of pools[i]) {
      const r = pick(i + 1, [...acc, c]);
      if (r) return r;
    }
    return null;
  };
  return pick(0, []);
}

let failed = false;
const only = process.argv[2];
for (const def of LEVELS.filter((l) => !only || only.split(",").includes(l.id))) {
  const lv = parseLevel(def);
  const t0 = Date.now();
  let result: { echoes: Move[][]; live: Move[] } | null = null;
  let used = -1;
  for (let n = 0; n <= def.maxEchoes; n++) {
    result = trySolve(lv, n);
    if (result) {
      used = n;
      break;
    }
  }
  const ms = Date.now() - t0;
  if (!result) {
    failed = true;
    console.log(`✗ ${def.id}: NO SOLUTION found (max ${def.maxEchoes} echoes) [${ms}ms]`);
  } else {
    const tag = used === def.parEchoes ? '' : `  (par says ${def.parEchoes})`;
    console.log(`✓ ${def.id}: ${used} echo(es), live ${result.live.length} turns [${ms}ms]${tag}`);
    result.echoes.forEach((e, i) => console.log(`    echo ${i + 1}: ${e.join('')}`));
    console.log(`    live:   ${result.live.join('')}`);
  }
}
process.exit(failed ? 1 : 0);
