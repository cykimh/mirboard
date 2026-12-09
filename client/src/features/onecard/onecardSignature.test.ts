import { describe, expect, it } from 'vitest';
import { oneCardSignatureMoments } from './onecardSignature';

describe('원카드 시그니처 사운드 순간 (D-388)', () => {
  it('"원카드!"로 닫힌 경쟁은 누른 사람 — 없으면 기본 외침(모두)', () => {
    expect(
      oneCardSignatureMoments({ type: 'RACE_RESOLVED', seq: 4, payload: { raceId: 2, outcome: 'CALLED', bySeat: 2 } }),
    ).toEqual([{ id: '4:called', seats: [2], fallbackKey: 'onecard.call' }]);
  });

  it('"잡기!"·아무도 못 누름은 시그니처 사운드 순간이 아니다', () => {
    expect(oneCardSignatureMoments({ type: 'RACE_RESOLVED', seq: 5, payload: { raceId: 3, outcome: 'CAUGHT', bySeat: 1 } })).toEqual([]);
    expect(oneCardSignatureMoments({ type: 'RACE_RESOLVED', seq: 6, payload: { raceId: 4, outcome: 'EXPIRED', bySeat: -1 } })).toEqual([]);
  });

  it('판 끝 1위', () => {
    const moments = oneCardSignatureMoments({
      type: 'MATCH_ENDED',
      seq: 9,
      payload: { reason: 'LAST_CARD', standings: [{ seat: 0, rank: 2 }, { seat: 1, rank: 1 }] },
    });
    expect(moments).toHaveLength(1);
    expect(moments[0]).toMatchObject({ id: '9:end', seats: [1] });
  });
});
