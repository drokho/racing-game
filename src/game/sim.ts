// Deterministic, turn-based simulation for Echo Heist.
// The whole game state at any turn is a pure function of
// (level, recorded echo move lists, live move list). That is what lets
// echoes replay exactly, and makes undo trivial: re-simulate with one fewer move.

export type Dir = 'U' | 'D' | 'L' | 'R';
export type Move = Dir | 'W';

export const DV: Record<Dir, [number, number]> = {
  U: [0, -1],
  D: [0, 1],
  L: [-1, 0],
  R: [1, 0],
};

const CLOCKWISE: Dir[] = ['U', 'R', 'D', 'L'];

export interface NpcDef {
  /** Route characters: U/D/L/R move, W wait, u/d/l/r turn to face. Loops forever. */
  route: string;
  facing: Dir;
  /** Guards only: how many tiles they can see ahead (default 4). */
  range?: number;
}

export interface LevelDef {
  id: string;
  act: number;
  title: string;
  blurb: string;
  /**
   * Map legend:
   *  # wall   . floor   S start   E exit   $ loot
   *  a-d pressure plate   A-D door (opened while matching plate is held by you or an echo)
   *  G guard  M mark (carries a purse; lift it by bumping into them from the side or behind)
   */
  map: string[];
  guards?: NpcDef[];
  marks?: NpcDef[];
  maxEchoes: number;
  loopTurns: number;
  parEchoes: number;
  reward: number;
}

export interface Pos {
  x: number;
  y: number;
}

export interface SelfState extends Pos {
  facing: Dir;
  alive: boolean;
}

export type GuardMode = 'patrol' | 'chase' | 'search' | 'return';

export interface GuardState extends Pos {
  id: number;
  facing: Dir;
  routeIdx: number;
  mode: GuardMode;
  target: Pos | null;
  searchLeft: number;
  home: Pos;
  homeFacing: Dir;
  range: number;
}

export interface MarkState extends Pos {
  id: number;
  facing: Dir;
  routeIdx: number;
  hasPurse: boolean;
}

export interface Caught {
  x: number;
  y: number;
  reason: string;
}

export interface SimState {
  turn: number;
  live: SelfState;
  echoes: SelfState[];
  guards: GuardState[];
  marks: MarkState[];
  loot: string[]; // "x,y" keys of floor loot remaining
  carried: number;
  totalLoot: number;
  doorsOpen: Record<string, boolean>;
  caught: Caught | null;
  escaped: boolean;
  events: string[]; // events produced during the most recent turn
}

export interface ParsedLevel {
  def: LevelDef;
  w: number;
  h: number;
  tiles: string[][]; // static tiles: '#', '.', 'E', 'a'..'d', 'A'..'D' ($/S/G/M become '.')
  start: Pos;
  guardStarts: Pos[];
  markStarts: Pos[];
  lootStarts: Pos[];
}

const key = (x: number, y: number) => `${x},${y}`;

export function parseLevel(def: LevelDef): ParsedLevel {
  const h = def.map.length;
  const w = Math.max(...def.map.map((r) => r.length));
  const tiles: string[][] = [];
  let start: Pos = { x: 1, y: 1 };
  const guardStarts: Pos[] = [];
  const markStarts: Pos[] = [];
  const lootStarts: Pos[] = [];
  for (let y = 0; y < h; y++) {
    const row: string[] = [];
    for (let x = 0; x < w; x++) {
      const c = def.map[y][x] ?? '#';
      switch (c) {
        case 'S':
          start = { x, y };
          row.push('.');
          break;
        case 'G':
          guardStarts.push({ x, y });
          row.push('.');
          break;
        case 'M':
          markStarts.push({ x, y });
          row.push('.');
          break;
        case '$':
          lootStarts.push({ x, y });
          row.push('.');
          break;
        default:
          row.push(c);
      }
    }
    tiles.push(row);
  }
  if (guardStarts.length !== (def.guards?.length ?? 0)) {
    throw new Error(`Level ${def.id}: ${guardStarts.length} G tiles but ${def.guards?.length ?? 0} guard defs`);
  }
  if (markStarts.length !== (def.marks?.length ?? 0)) {
    throw new Error(`Level ${def.id}: ${markStarts.length} M tiles but ${def.marks?.length ?? 0} mark defs`);
  }
  return { def, w, h, tiles, start, guardStarts, markStarts, lootStarts };
}

export const isDoor = (c: string) => c >= 'A' && c <= 'D';
export const isPlate = (c: string) => c >= 'a' && c <= 'd';

function initialState(lv: ParsedLevel, echoCount: number): SimState {
  const doors: Record<string, boolean> = {};
  for (const row of lv.tiles) for (const c of row) if (isDoor(c)) doors[c] = false;
  return {
    turn: 0,
    live: { ...lv.start, facing: 'D', alive: true },
    echoes: Array.from({ length: echoCount }, () => ({ ...lv.start, facing: 'D' as Dir, alive: true })),
    guards: lv.guardStarts.map((p, i) => {
      const d = lv.def.guards![i];
      return {
        id: i,
        x: p.x,
        y: p.y,
        facing: d.facing,
        routeIdx: 0,
        mode: 'patrol' as GuardMode,
        target: null,
        searchLeft: 0,
        home: { ...p },
        homeFacing: d.facing,
        range: d.range ?? 4,
      };
    }),
    marks: lv.markStarts.map((p, i) => ({
      id: i,
      x: p.x,
      y: p.y,
      facing: lv.def.marks![i].facing,
      routeIdx: 0,
      hasPurse: true,
    })),
    loot: lv.lootStarts.map((p) => key(p.x, p.y)),
    carried: 0,
    totalLoot: lv.lootStarts.length + lv.markStarts.length,
    doorsOpen: doors,
    caught: null,
    escaped: false,
    events: [],
  };
}

function tileAt(lv: ParsedLevel, x: number, y: number): string {
  if (x < 0 || y < 0 || x >= lv.w || y >= lv.h) return '#';
  return lv.tiles[y][x];
}

/** Static + door check (no actors). */
export function isOpenTile(lv: ParsedLevel, s: SimState, x: number, y: number): boolean {
  const t = tileAt(lv, x, y);
  if (t === '#') return false;
  if (isDoor(t)) return !!s.doorsOpen[t];
  return true;
}

function guardAt(s: SimState, x: number, y: number) {
  return s.guards.find((g) => g.x === x && g.y === y);
}
function markAt(s: SimState, x: number, y: number) {
  return s.marks.find((m) => m.x === x && m.y === y);
}

function updateDoors(lv: ParsedLevel, s: SimState) {
  const held = new Set<string>();
  const selves = [s.live, ...s.echoes].filter((e) => e.alive);
  for (const p of selves) {
    const t = tileAt(lv, p.x, p.y);
    if (isPlate(t)) held.add(t.toUpperCase());
  }
  for (const door of Object.keys(s.doorsOpen)) {
    if (held.has(door)) {
      if (!s.doorsOpen[door]) s.events.push(`door_open:${door}`);
      s.doorsOpen[door] = true;
    } else if (s.doorsOpen[door]) {
      // A door can't close on someone standing in it.
      let occupied = false;
      for (let y = 0; y < lv.h && !occupied; y++)
        for (let x = 0; x < lv.w && !occupied; x++)
          if (lv.tiles[y][x] === door) {
            occupied =
              selves.some((p) => p.x === x && p.y === y) || !!guardAt(s, x, y) || !!markAt(s, x, y);
          }
      if (!occupied) {
        s.doorsOpen[door] = false;
        s.events.push(`door_close:${door}`);
      }
    }
  }
}

/** Tiles a guard can currently see (straight line in facing direction). */
export function guardSight(lv: ParsedLevel, s: SimState, g: GuardState): Pos[] {
  const out: Pos[] = [];
  const [dx, dy] = DV[g.facing];
  let x = g.x;
  let y = g.y;
  for (let i = 0; i < g.range; i++) {
    x += dx;
    y += dy;
    if (!isOpenTile(lv, s, x, y)) break;
    out.push({ x, y });
  }
  return out;
}

function visionCheck(lv: ParsedLevel, s: SimState) {
  if (s.escaped) return;
  for (const g of s.guards) {
    const sight = guardSight(lv, s, g);
    if (!s.caught && s.live.alive && sight.some((p) => p.x === s.live.x && p.y === s.live.y)) {
      s.caught = { x: s.live.x, y: s.live.y, reason: 'Spotted!' };
      s.events.push(`caught:guard:${g.id}`);
    }
    // Guards chase the nearest visible echo — or your blown run, which is an echo-to-be.
    const lures = [...(s.caught ? [s.live] : []), ...s.echoes].filter((e) => e.alive);
    for (const p of sight) {
      const e = lures.find((e) => e.x === p.x && e.y === p.y);
      if (e) {
        if (g.mode === 'patrol') {
          g.home = { x: g.x, y: g.y };
          g.homeFacing = g.facing;
        }
        if (g.mode !== 'chase') s.events.push(`alert:${g.id}`);
        g.mode = 'chase';
        g.target = { x: e.x, y: e.y };
        break;
      }
    }
  }
}

/** BFS first step from (sx,sy) toward target over guard-walkable tiles. */
function stepToward(lv: ParsedLevel, s: SimState, sx: number, sy: number, tx: number, ty: number): Dir | null {
  if (sx === tx && sy === ty) return null;
  const prev = new Map<string, { from: string; dir: Dir }>();
  const q: Pos[] = [{ x: sx, y: sy }];
  const seen = new Set([key(sx, sy)]);
  while (q.length) {
    const c = q.shift()!;
    for (const d of CLOCKWISE) {
      const nx = c.x + DV[d][0];
      const ny = c.y + DV[d][1];
      const k = key(nx, ny);
      if (seen.has(k) || !isOpenTile(lv, s, nx, ny)) continue;
      seen.add(k);
      prev.set(k, { from: key(c.x, c.y), dir: d });
      if (nx === tx && ny === ty) {
        // Walk back to find the first step.
        let cur = k;
        let first: Dir = d;
        while (cur !== key(sx, sy)) {
          const p = prev.get(cur)!;
          first = p.dir;
          cur = p.from;
        }
        return first;
      }
      q.push({ x: nx, y: ny });
    }
  }
  return null;
}

function npcBlocked(s: SimState, self: { x: number; y: number }, x: number, y: number) {
  return s.guards.some((g) => g !== self && g.x === x && g.y === y) || s.marks.some((m) => m !== self && m.x === x && m.y === y);
}

function guardEnter(s: SimState, g: GuardState, x: number, y: number) {
  g.x = x;
  g.y = y;
  if (s.live.alive && s.live.x === x && s.live.y === y) {
    if (!s.caught) s.caught = { x, y, reason: 'Grabbed by a guard!' };
    s.live.alive = false;
    s.events.push(`captured:${g.id}`);
  }
  for (const e of s.echoes) {
    if (e.alive && e.x === x && e.y === y) {
      e.alive = false;
      s.events.push(`echo_dissolved`);
    }
  }
}

function moveGuard(lv: ParsedLevel, s: SimState, g: GuardState) {
  const tryStep = (d: Dir): boolean => {
    const nx = g.x + DV[d][0];
    const ny = g.y + DV[d][1];
    g.facing = d;
    if (!isOpenTile(lv, s, nx, ny) || npcBlocked(s, g, nx, ny)) return false;
    guardEnter(s, g, nx, ny);
    return true;
  };

  if (g.mode === 'patrol') {
    const route = lv.def.guards![g.id].route;
    const c = route[g.routeIdx % route.length];
    if (c === 'W') g.routeIdx++;
    else if ('udlr'.includes(c)) {
      g.facing = c.toUpperCase() as Dir;
      g.routeIdx++;
    } else if (tryStep(c as Dir)) g.routeIdx++;
    return;
  }
  if (g.mode === 'chase') {
    const t = g.target!;
    const d = stepToward(lv, s, g.x, g.y, t.x, t.y);
    if (d) tryStep(d);
    if (!d || (g.x === t.x && g.y === t.y)) {
      g.mode = 'search';
      g.searchLeft = 3;
    }
    return;
  }
  if (g.mode === 'search') {
    g.facing = CLOCKWISE[(CLOCKWISE.indexOf(g.facing) + 1) % 4];
    g.searchLeft--;
    if (g.searchLeft <= 0) g.mode = 'return';
    return;
  }
  // return
  const d = stepToward(lv, s, g.x, g.y, g.home.x, g.home.y);
  if (d) tryStep(d);
  if (g.x === g.home.x && g.y === g.home.y) {
    g.mode = 'patrol';
    g.facing = g.homeFacing;
    g.target = null;
  }
}

function moveMark(lv: ParsedLevel, s: SimState, m: MarkState) {
  const route = lv.def.marks![m.id].route;
  const c = route[m.routeIdx % route.length];
  if (c === 'W') {
    m.routeIdx++;
    return;
  }
  if ('udlr'.includes(c)) {
    m.facing = c.toUpperCase() as Dir;
    m.routeIdx++;
    return;
  }
  const d = c as Dir;
  m.facing = d;
  const nx = m.x + DV[d][0];
  const ny = m.y + DV[d][1];
  const selfThere = (s.live.x === nx && s.live.y === ny) || s.echoes.some((e) => e.alive && e.x === nx && e.y === ny);
  if (!isOpenTile(lv, s, nx, ny) || npcBlocked(s, m, nx, ny) || selfThere) return; // politely waits
  m.x = nx;
  m.y = ny;
  m.routeIdx++;
}

function moveSelf(lv: ParsedLevel, s: SimState, p: SelfState, mv: Move, isLive: boolean) {
  if (!p.alive || mv === 'W') return;
  p.facing = mv;
  const nx = p.x + DV[mv][0];
  const ny = p.y + DV[mv][1];
  if (!isOpenTile(lv, s, nx, ny)) {
    if (isLive) s.events.push('bump');
    return;
  }
  const g = guardAt(s, nx, ny);
  if (g) {
    if (p === s.live) {
      p.x = nx;
      p.y = ny;
      if (!s.caught) s.caught = { x: nx, y: ny, reason: 'You walked right into a guard!' };
      p.alive = false;
      s.events.push(`captured:${g.id}`);
    } else {
      p.alive = false;
      s.events.push('echo_dissolved');
    }
    return;
  }
  const m = markAt(s, nx, ny);
  if (m) {
    if (!isLive) return; // echoes can't touch anything solid
    if (!m.hasPurse) {
      s.events.push('bump');
      return;
    }
    const fx = m.x + DV[m.facing][0];
    const fy = m.y + DV[m.facing][1];
    if (fx === p.x && fy === p.y) {
      s.caught = { x: p.x, y: p.y, reason: '"Hey! Thief!" — they saw you coming.' };
      s.events.push(`caught:mark:${m.id}`);
    } else {
      m.hasPurse = false;
      s.carried++;
      s.events.push(`pickpocket:${m.id}`);
    }
    return;
  }
  p.x = nx;
  p.y = ny;
  if (isLive) {
    const k = key(nx, ny);
    const i = s.loot.indexOf(k);
    if (i >= 0) {
      s.loot.splice(i, 1);
      s.carried++;
      s.events.push(`loot:${k}`);
    }
  }
}

function step(lv: ParsedLevel, s: SimState, echoMoves: Move[][], liveMove: Move) {
  s.events = [];
  const t = s.turn;
  // 1. Echoes replay (oldest first).
  echoMoves.forEach((moves, i) => {
    const mv = t < moves.length ? moves[t] : 'W';
    moveSelf(lv, s, s.echoes[i], mv, false);
  });
  updateDoors(lv, s);
  // 2. You.
  // Once spotted, your run is "blown": it keeps going, but plays by echo rules
  // (no loot, no lifting purses) — exactly how it will behave when replayed as an echo.
  moveSelf(lv, s, s.live, liveMove, !s.caught);
  if (!s.caught && tileAt(lv, s.live.x, s.live.y) === 'E' && s.carried >= s.totalLoot) {
    s.escaped = true;
    s.events.push('escaped');
  } else if (!s.caught && tileAt(lv, s.live.x, s.live.y) === 'E' && liveMove !== 'W') {
    s.events.push('need_loot');
  }
  updateDoors(lv, s);
  visionCheck(lv, s);
  // 3. The world moves.
  if (!s.escaped) {
    for (const g of s.guards) moveGuard(lv, s, g);
    for (const m of s.marks) moveMark(lv, s, m);
    updateDoors(lv, s);
    visionCheck(lv, s);
  }
  s.turn++;
}

export function simulate(lv: ParsedLevel, echoMoves: Move[][], liveMoves: Move[]): SimState {
  const s = initialState(lv, echoMoves.length);
  for (const mv of liveMoves) {
    if (s.escaped || !s.live.alive) break;
    step(lv, s, echoMoves, mv);
  }
  return s;
}

/** Compact hash of everything that matters, used by the level-verification solver. */
export function stateHash(s: SimState): string {
  const g = s.guards.map((g) => `${g.x},${g.y},${g.facing},${g.routeIdx},${g.mode},${g.target?.x},${g.target?.y},${g.searchLeft}`).join('|');
  const m = s.marks.map((m) => `${m.x},${m.y},${m.facing},${m.routeIdx},${m.hasPurse ? 1 : 0}`).join('|');
  const e = s.echoes.map((e) => `${e.x},${e.y},${e.alive ? 1 : 0}`).join('|');
  return `${s.live.x},${s.live.y},${s.caught ? 1 : 0},${s.live.alive ? 1 : 0};${s.carried};${s.loot.join(' ')};${g};${m};${e};${s.turn}`;
}
