import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchResult, Placement } from '@/types/starsquare';
import {
  SOLO_BEST_KEY_PREFIX,
  STAGE_HOLD_MS,
  compareSoloBest,
  resetSoloBestMemo,
  soloTotal,
  starSquareEndCue,
  starSquareEndTitle,
} from './starSquareEnd';
import { END_HOLD_MAX_MS } from '@/components/game/useEndHold';

const pl = (seat: number, rank: number, over: Partial<Placement> = {}): Placement => ({
  seat,
  rank,
  points: 0,
  firsts: 0,
  deserted: false,
  ...over,
});
const res = (...placements: Placement[]): MatchResult => ({ reason: 'FINISHED', placements });

/** D-339 — 별자리 판 끝 제목·승패음(공용 표 D-336)과 혼자 판 기록. */
describe('starSquareEnd', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetSoloBestMemo();
  });
  afterEach(() => vi.restoreAllMocks());

  it('완성 무대는 공용 상한(2초) 안', () => {
    expect(STAGE_HOLD_MS).toBeGreaterThan(0);
    expect(STAGE_HOLD_MS).toBeLessThanOrEqual(END_HOLD_MAX_MS);
  });

  it('1:1 은 이겼어요/졌어요/비겼어요, 3인 이상은 1위!/N위 — 2위 이하는 패배음 대신 마침음', () => {
    const duel = res(pl(0, 1), pl(1, 2));
    expect(starSquareEndTitle(duel, 0, false, null)).toBe('이겼어요!');
    expect(starSquareEndCue(duel, 0, false, null)).toBe('match.win');
    expect(starSquareEndTitle(duel, 1, false, null)).toBe('졌어요');
    expect(starSquareEndCue(duel, 1, false, null)).toBe('match.lose');
    const tie = res(pl(0, 1), pl(1, 1));
    expect(starSquareEndTitle(tie, 0, false, null)).toBe('비겼어요');
    expect(starSquareEndCue(tie, 0, false, null)).toBe('match.draw');
    const three = res(pl(0, 1), pl(1, 2), pl(2, 3));
    expect(starSquareEndTitle(three, 0, false, null)).toBe('1위!');
    expect(starSquareEndTitle(three, 2, false, null)).toBe('3위');
    expect(starSquareEndCue(three, 2, false, null)).toBe('match.draw');
    // 관전자·나간 사람
    expect(starSquareEndTitle(three, -1, false, null)).toBe('판이 끝났어요');
    expect(starSquareEndCue(three, -1, false, null)).toBeNull();
    const out = res(pl(0, 1), pl(1, 2), pl(2, 3, { deserted: true }));
    expect(starSquareEndTitle(out, 2, false, null)).toBe('판이 끝났어요');
  });

  it('혼자 판 — 다 풀었으면 "M:SS 만에 완성" + 이김 소리, 시간을 모르면 끝난 판 + 마침음', () => {
    const solo = res(pl(0, 1));
    expect(starSquareEndTitle(solo, 0, true, 83_000)).toBe('1:23 만에 완성');
    expect(starSquareEndCue(solo, 0, true, 83_000)).toBe('match.win');
    expect(starSquareEndTitle(solo, 0, true, null)).toBe('판이 끝났어요');
    expect(starSquareEndCue(solo, 0, true, null)).toBe('match.draw');
  });

  it('혼자 판 시간 — 모든 퍼즐을 이 세션이 알 때만 합(크기 묶음과 함께)', () => {
    expect(soloTotal({ 0: { size: 3, elapsedMs: 10_000 }, 1: { size: 4, elapsedMs: 20_000 } }, 2)).toEqual({ ms: 30_000, sizes: '3-4' });
    expect(soloTotal({ 1: { size: 4, elapsedMs: 20_000 } }, 2)).toBeNull();
    expect(soloTotal({}, 0)).toBeNull();
  });

  it('이 기기 최고 기록 — 처음·더 빠르면 새 기록(적는다), 느리면 지난 기록. 같은 판을 다시 그려도 결과가 그대로', () => {
    expect(compareSoloBest('3', 40_000)).toEqual({ ms: 40_000, best: 40_000, isNew: true });
    expect(window.localStorage.getItem(`${SOLO_BEST_KEY_PREFIX}3`)).toBe('40000');
    expect(compareSoloBest('3', 40_000)).toEqual({ ms: 40_000, best: 40_000, isNew: true });
    expect(compareSoloBest('3', 50_000)).toEqual({ ms: 50_000, best: 40_000, isNew: false });
    expect(compareSoloBest('3', 30_000)).toEqual({ ms: 30_000, best: 30_000, isNew: true });
    // 크기 묶음이 다르면 따로
    expect(compareSoloBest('3-4', 60_000).isNew).toBe(true);
  });

  it('저장소를 쓸 수 없어도(사생활 보호 창) 화면은 선다', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(compareSoloBest('5', 99_000)).toEqual({ ms: 99_000, best: 99_000, isNew: true });
  });
});
