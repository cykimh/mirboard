import { describe, expect, it } from 'vitest';
import type { SkullCard } from '@/types/skullking';
import { skullKingSignatureMoments } from './skullkingSignature';

const special = (s: SkullCard['special']): SkullCard => ({ suit: null, rank: 0, special: s }) as unknown as SkullCard;
const taken = (winningCard: SkullCard, winnerSeat = 2) => ({
  type: 'TRICK_TAKEN',
  seq: 14,
  payload: { winnerSeat, winningCard, trickNumber: 3 },
});

describe('스컬킹 시그니처 사운드 순간 (D-388)', () => {
  it('스컬킹으로 해적(해적으로 낸 티그리스 포함)을 잡으면 트릭을 딴 사람', () => {
    const trick = [
      { seat: 0, card: special('PIRATE'), declaredAs: null },
      { seat: 2, card: special('SKULL_KING'), declaredAs: null },
    ];
    expect(skullKingSignatureMoments(taken(special('SKULL_KING')), { trick })).toEqual([
      { id: '14:king', seats: [2], delayMs: 400 },
    ]);
    const tigress = [
      { seat: 1, card: special('TIGRESS'), declaredAs: 'PIRATE' as const },
      { seat: 2, card: special('SKULL_KING'), declaredAs: null },
    ];
    expect(skullKingSignatureMoments(taken(special('SKULL_KING')), { trick: tigress })).toHaveLength(1);
  });

  it('해적이 없는 스컬킹 승리·도망으로 낸 티그리스·다른 카드 승리는 아니다', () => {
    const noPirate = [
      { seat: 1, card: special('TIGRESS'), declaredAs: 'ESCAPE' as const },
      { seat: 2, card: special('SKULL_KING'), declaredAs: null },
    ];
    expect(skullKingSignatureMoments(taken(special('SKULL_KING')), { trick: noPirate })).toEqual([]);
    expect(
      skullKingSignatureMoments(taken(special('PIRATE')), { trick: [{ seat: 2, card: special('PIRATE'), declaredAs: null }] }),
    ).toEqual([]);
  });

  it('판 끝 1위(공동 승리는 시그니처 사운드가 있는 첫 사람)', () => {
    const moments = skullKingSignatureMoments(
      { type: 'MATCH_ENDED', seq: 60, payload: { winners: [1, 3], finalScores: {}, roundsPlayed: 10 } },
      { trick: [] },
    );
    expect(moments[0]).toMatchObject({ id: '60:end', seats: [1, 3] });
  });
});
