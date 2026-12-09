import { describe, expect, it } from 'vitest';
import { dambadukSignatureMoments } from './dambadukSignature';

describe('담바둑 시그니처 사운드 순간 (D-388)', () => {
  it('판 끝 1위(서버가 정한 winners), 비기면 없다', () => {
    const ended = (p: Record<string, unknown>) => ({
      type: 'MATCH_ENDED',
      seq: 44,
      payload: { reason: 'NO_MOVES', standings: [], winners: [1], draw: false, causeSeat: -1, ...p },
    });
    expect(dambadukSignatureMoments(ended({}))[0]).toMatchObject({ id: '44:end', seats: [1] });
    expect(dambadukSignatureMoments(ended({ draw: true, winners: [0, 1] }))).toEqual([]);
  });

  it('한 수는 순간이 아니다', () => {
    expect(dambadukSignatureMoments({ type: 'STONE_MOVED', seq: 5, payload: {} })).toEqual([]);
  });
});
