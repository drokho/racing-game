import RundotGameAPI from '@series-inc/rundot-game-sdk/api';
import { LEVELS, RANKS } from './levels';

export interface Progress {
  cash: number;
  stars: Record<string, number>;
}

const KEY = 'echo-heist-progress-v1';
let cache: Progress = { cash: 0, stars: {} };

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

export async function loadProgress(): Promise<Progress> {
  try {
    const raw = await withTimeout(RundotGameAPI.appStorage.getItem(KEY), 3000);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Progress>;
      cache = { cash: parsed.cash ?? 0, stars: parsed.stars ?? {} };
    }
  } catch (e) {
    console.warn('[save] load failed, starting fresh', e);
  }
  return cache;
}

export function getProgress(): Progress {
  return cache;
}

function persist() {
  RundotGameAPI.appStorage.setItem(KEY, JSON.stringify(cache)).catch((e) => console.warn('[save] write failed', e));
}

/** Records a clear. Returns cash earned this time (only for newly earned stars). */
export function recordClear(levelId: string, stars: number): number {
  const def = LEVELS.find((l) => l.id === levelId)!;
  const prev = cache.stars[levelId] ?? 0;
  if (stars <= prev) return 0;
  const earned = Math.round((def.reward * (stars - prev)) / 3);
  cache.stars[levelId] = stars;
  cache.cash += earned;
  persist();
  return earned;
}

export function resetProgress() {
  cache = { cash: 0, stars: {} };
  persist();
}

export function isUnlocked(index: number): boolean {
  if (index === 0) return true;
  return (cache.stars[LEVELS[index - 1].id] ?? 0) > 0;
}

export function currentRank() {
  let idx = 0;
  RANKS.forEach((r, i) => {
    if (cache.cash >= r.minCash) idx = i;
  });
  return { idx, rank: RANKS[idx], next: RANKS[idx + 1] ?? null };
}
