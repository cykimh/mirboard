import { describe, expect, it } from 'vitest';
import { cloudRouteSignatureMoments } from './cloudrouteSignature';

describe('구름항로 시그니처 사운드 순간 (D-388)', () => {
  it('남의 땅 인수는 산 사람', () => {
    expect(
      cloudRouteSignatureMoments({
        type: 'TAKEN_OVER',
        seq: 33,
        payload: { buyer: 2, seller: 0, tile: 7, price: 300, buyerCash: 100, sellerCash: 900 },
      }),
    ).toEqual([{ id: '33:takeover', seats: [2], delayMs: 500 }]);
  });

  it('판 끝 1위', () => {
    const moments = cloudRouteSignatureMoments({
      type: 'MATCH_ENDED',
      seq: 90,
      payload: {
        result: {
          reason: 'ROUND_LIMIT',
          rounds: 20,
          standings: [
            { seat: 0, rank: 2, totalAssets: 100, cash: 10, status: 'ALIVE' },
            { seat: 1, rank: 1, totalAssets: 900, cash: 90, status: 'ALIVE' },
          ],
        },
      },
    });
    expect(moments[0]).toMatchObject({ id: '90:end', seats: [1] });
  });

  it('통행료 등 다른 이벤트는 순간이 아니다', () => {
    expect(cloudRouteSignatureMoments({ type: 'TOLL_PAID', seq: 2, payload: {} })).toEqual([]);
  });
});
