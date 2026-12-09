import type { MatchEndedPayload, TrickTakenPayload } from '@/types/skullking';
import { matchWinnerMoment, momentId, type SignatureMoment, type MomentEnvelope } from '@/features/sound/signatureVoice';
import type { SkullKingRoomState } from './skullkingStore';

/** 트릭을 거둬 가는 박자 뒤. */
const TRICK_DELAY_MS = 400;

/**
 * D-388 — 스컬킹의 "잘 된 순간"(순간 → 주인공 좌석은 이 파일 한 곳). sink 가 공개 이벤트를 적용한 뒤 부른다(스냅샷은 지나지 않는다).
 * 기본 음성 키가 없어 시그니처 사운드가 있을 때만 나오고 없으면 무음.
 * - 스컬킹으로 해적 잡기 — 이긴 카드가 스컬킹이고 그 트릭에 해적(또는 해적으로 낸 티그리스)이 있다. 트릭을 딴 사람.
 * - 판 끝 1위(공동 승리면 시그니처 사운드가 있는 첫 사람).
 *
 * `before` 는 이벤트를 적용하기 전 스토어 — `TRICK_TAKEN` 을 적용하면 트릭이 비워지므로 그 전에 낸 카드를 본다.
 */
export function skullKingSignatureMoments(
  envelope: MomentEnvelope,
  before: Pick<SkullKingRoomState, 'trick'>,
): SignatureMoment[] {
  switch (envelope.type) {
    case 'TRICK_TAKEN': {
      const p = envelope.payload as TrickTakenPayload;
      if (p.winningCard?.special !== 'SKULL_KING') return [];
      const caughtPirate = before.trick.some(
        (t) => t.card.special === 'PIRATE' || (t.card.special === 'TIGRESS' && t.declaredAs === 'PIRATE'),
      );
      if (!caughtPirate) return [];
      return [{ id: momentId(envelope, 'king'), seats: [p.winnerSeat], delayMs: TRICK_DELAY_MS }];
    }
    case 'MATCH_ENDED': {
      const p = envelope.payload as MatchEndedPayload;
      return matchWinnerMoment(envelope, p.winners ?? []);
    }
    default:
      return [];
  }
}
