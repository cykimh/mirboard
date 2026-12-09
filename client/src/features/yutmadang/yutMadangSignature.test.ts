import { describe, expect, it } from 'vitest';
import { isSignatureShout, yutMadangSignatureMoments } from './yutMadangSignature';
import { yutMadangVoice } from './yutMadangSfx';

const thrown = (result: string, seat = 1) => ({
  type: 'YUT_THROWN',
  seq: 12,
  payload: { seat, sticks: 4, result, forced: false, throwsLeft: 1, results: [result] },
});

describe('윷마당 시그니처 사운드 순간 (D-388)', () => {
  it('윷·모는 던진 사람 — 없으면 같은 외침, 박자도 외침과 같다', () => {
    const shout = yutMadangVoice(thrown('MO'))!;
    expect(yutMadangSignatureMoments(thrown('MO'))).toEqual([
      { id: '12:shout', seats: [1], fallbackKey: 'yutmadang.throw.MO', delayMs: shout.delayMs },
    ]);
    expect(yutMadangSignatureMoments(thrown('YUT', 3))[0]).toMatchObject({ seats: [3], fallbackKey: 'yutmadang.throw.YUT' });
  });

  it('빽도·도·개·걸은 시그니처 사운드 순간이 아니다(빽도는 sink 의 기본 외침 그대로)', () => {
    expect(yutMadangSignatureMoments(thrown('BACK_DO'))).toEqual([]);
    expect(yutMadangSignatureMoments(thrown('GAE'))).toEqual([]);
    expect(isSignatureShout('yutmadang.throw.BACK_DO')).toBe(false);
    expect(isSignatureShout('yutmadang.throw.MO')).toBe(true);
  });

  it('판 끝 1위 — 이긴 편, 빠진 좌석 제외', () => {
    const moments = yutMadangSignatureMoments({
      type: 'MATCH_ENDED',
      seq: 40,
      payload: {
        result: {
          reason: 'ALL_HOME',
          winnerSide: 0,
          standings: [
            { seat: 0, side: 0, rank: 1, finished: 4, remaining: 0, out: false },
            { seat: 2, side: 0, rank: 1, finished: 4, remaining: 0, out: true },
            { seat: 1, side: 1, rank: 2, finished: 1, remaining: 3, out: false },
          ],
        },
      },
    });
    expect(moments[0]).toMatchObject({ id: '40:end', seats: [0] });
  });
});
