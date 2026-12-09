import type { MatchEndedPayload, RaceResolvedPayload } from '@/types/onecard';
import {
  firstPlaceSeats,
  matchWinnerMoment,
  momentId,
  type SignatureMoment,
  type MomentEnvelope,
} from '@/features/sound/signatureVoice';

/**
 * D-388 — 원카드의 "잘 된 순간"(순간 → 주인공 좌석은 이 파일 한 곳). sink 가 공개 이벤트를 적용한 뒤 부른다(스냅샷은 지나지 않는다).
 * - 경쟁 창이 "원카드!"로 닫힘(`RACE_RESOLVED` CALLED) — 누른 사람. 시그니처 사운드가 없으면 기본 외침 `onecard.call`(모두가 듣는다, D-265 그대로).
 *   "잡기!"(CAUGHT)는 남이 잘 된 순간이 아니라 기본 음성 그대로(게임판).
 * - 판 끝 1위.
 */
export function oneCardSignatureMoments(envelope: MomentEnvelope): SignatureMoment[] {
  switch (envelope.type) {
    case 'RACE_RESOLVED': {
      const p = envelope.payload as RaceResolvedPayload;
      if (p.outcome !== 'CALLED') return [];
      return [{ id: momentId(envelope, 'called'), seats: p.bySeat >= 0 ? [p.bySeat] : [], fallbackKey: 'onecard.call' }];
    }
    case 'MATCH_ENDED': {
      const p = envelope.payload as MatchEndedPayload;
      return matchWinnerMoment(envelope, firstPlaceSeats(p.standings));
    }
    default:
      return [];
  }
}
