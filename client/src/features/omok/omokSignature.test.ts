import { describe, expect, it } from 'vitest';
import { omokSignatureMoments } from './omokSignature';

const ended = (p: Record<string, unknown>) => ({
  type: 'MATCH_ENDED',
  seq: 21,
  payload: { winnerColor: 'BLACK', winnerSeats: [0, 2], reason: 'FIVE', causeSeat: 2, winLine: [], ...p },
});

describe('오목 시그니처 사운드 순간 (D-388)', () => {
  it('5목을 만든 사람이 먼저, 그다음 같은 편', () => {
    expect(omokSignatureMoments(ended({}))[0]).toMatchObject({ id: '21:end', seats: [2, 0] });
  });

  it('기권으로 끝나면 이긴 편(기권한 사람은 주인공이 아니다), 비기면 없다', () => {
    expect(omokSignatureMoments(ended({ reason: 'RESIGN', causeSeat: 1 }))[0]).toMatchObject({ seats: [0, 2] });
    expect(omokSignatureMoments(ended({ winnerColor: null, winnerSeats: [], reason: 'BOARD_FULL' }))).toEqual([]);
  });

  it('돌 두기는 순간이 아니다', () => {
    expect(omokSignatureMoments({ type: 'STONE_PLACED', seq: 3, payload: {} })).toEqual([]);
  });
});
