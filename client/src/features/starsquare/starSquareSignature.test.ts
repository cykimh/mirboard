import { describe, expect, it } from 'vitest';
import { starSquareSignatureMoments } from './starSquareSignature';

describe('별자리 수판 시그니처 사운드 순간 (D-388)', () => {
  it('퍼즐 1등 완성은 푼 사람, 2등부터는 아니다', () => {
    expect(starSquareSignatureMoments({ type: 'SOLVED', seq: 6, payload: { seat: 2, place: 1, elapsedMs: 30_000 } })).toEqual([
      { id: '6:first', seats: [2], delayMs: 400 },
    ]);
    expect(starSquareSignatureMoments({ type: 'SOLVED', seq: 7, payload: { seat: 1, place: 2, elapsedMs: 40_000 } })).toEqual([]);
  });

  it('판 끝 1위 — 여럿 판만, 탈주 제외', () => {
    const ended = (placements: unknown[]) => ({ type: 'MATCH_ENDED', seq: 80, payload: { reason: 'ALL_PUZZLES', placements } });
    expect(
      starSquareSignatureMoments(
        ended([
          { seat: 0, rank: 1, points: 9, firsts: 2, deserted: false },
          { seat: 1, rank: 2, points: 4, firsts: 0, deserted: false },
        ]),
      )[0],
    ).toMatchObject({ id: '80:end', seats: [0] });
    expect(starSquareSignatureMoments(ended([{ seat: 0, rank: 1, points: 9, firsts: 1, deserted: false }]))).toEqual([]);
  });
});
