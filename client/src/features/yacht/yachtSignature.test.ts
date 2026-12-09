import { describe, expect, it } from 'vitest';
import { END_SIGNATURE_DELAY_MS } from '@/features/sound/signatureVoice';
import { isSignatureHand, yachtSignatureMoments } from './yachtSignature';
import { ROLL_ANIMATION_MS } from './DiceTray';

const rolled = (dice: number[], candidates: Record<string, number>, seat = 1) => ({
  type: 'DICE_ROLLED',
  seq: 10,
  payload: { seat, dice, held: [false, false, false, false, false], rolls: 1, candidates },
});

describe('얏추 시그니처 사운드 순간 (D-388)', () => {
  it('요트·포카드·라지 스트레이트는 굴린 사람 — 기본 음성은 내 굴림만, 굴림이 멈춘 뒤', () => {
    expect(yachtSignatureMoments(rolled([6, 6, 6, 6, 6], { YACHT: 50 }), true)).toEqual([
      { id: '10:made', seats: [1], fallbackKey: 'yacht.made.YACHT', fallbackOnlyMine: true, delayMs: ROLL_ANIMATION_MS + 300 },
    ]);
    expect(yachtSignatureMoments(rolled([2, 2, 2, 2, 5], { FOUR_OF_A_KIND: 13 }), false)[0]).toMatchObject({
      fallbackKey: 'yacht.made.FOUR_OF_A_KIND',
      delayMs: 300,
    });
    expect(isSignatureHand('LARGE_STRAIGHT')).toBe(true);
  });

  it('풀하우스·스몰 스트레이트·족보 없음은 시그니처 사운드 순간이 아니다(게임판의 기본 음성 그대로)', () => {
    expect(yachtSignatureMoments(rolled([2, 2, 3, 3, 3], { FULL_HOUSE: 13 }), true)).toEqual([]);
    expect(yachtSignatureMoments(rolled([1, 3, 4, 2, 6], { SMALL_STRAIGHT: 15 }), true)).toEqual([]);
    expect(isSignatureHand('FULL_HOUSE')).toBe(false);
  });

  it('판 끝 1위 — 여럿 판만, 탈주 제외', () => {
    const ended = (placements: unknown[]) => ({ type: 'MATCH_ENDED', seq: 30, payload: { reason: 'COMPLETED', placements } });
    expect(
      yachtSignatureMoments(
        ended([
          { seat: 0, rank: 1, total: 200, deserted: true },
          { seat: 1, rank: 1, total: 200, deserted: false },
          { seat: 2, rank: 3, total: 100, deserted: false },
        ]),
        true,
      ),
    ).toEqual([{ id: '30:end', seats: [1], userIds: undefined, delayMs: END_SIGNATURE_DELAY_MS }]);
    expect(yachtSignatureMoments(ended([{ seat: 0, rank: 1, total: 250, deserted: false }]), true)).toEqual([]);
  });
});
