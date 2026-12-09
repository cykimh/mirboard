import type { MatchEndedPayload, SolvedPayload } from '@/types/starsquare';
import {
  firstPlaceSeats,
  matchWinnerMoment,
  momentId,
  type SignatureMoment,
  type MomentEnvelope,
} from '@/features/sound/signatureVoice';

/** 완성 효과음(별 줄) 다음 박자. */
const SOLVED_DELAY_MS = 400;

/**
 * D-388 — 별자리 수판의 "잘 된 순간"(순간 → 주인공 좌석은 이 파일 한 곳). sink 가 공개 이벤트를 적용한 뒤 부른다(스냅샷은 지나지 않는다).
 * 기본 음성 키가 없어 시그니처 사운드가 있을 때만 나오고 없으면 무음.
 * - 퍼즐 1등 완성(`SOLVED` place 1) — 푼 사람.
 * - 판 끝 1위(여럿 판만 — 혼자 판은 듣는 사람이 나뿐). 같은 사람이 방금 1등 완성으로 외쳤으면 공용 모듈이 4초 안에는 다시 내지 않는다.
 */
export function starSquareSignatureMoments(envelope: MomentEnvelope): SignatureMoment[] {
  switch (envelope.type) {
    case 'SOLVED': {
      const p = envelope.payload as SolvedPayload;
      if (p.place !== 1) return [];
      return [{ id: momentId(envelope, 'first'), seats: [p.seat], delayMs: SOLVED_DELAY_MS }];
    }
    case 'MATCH_ENDED': {
      const p = envelope.payload as MatchEndedPayload;
      if ((p.placements ?? []).length < 2) return [];
      return matchWinnerMoment(envelope, firstPlaceSeats(p.placements, (r) => r.deserted));
    }
    default:
      return [];
  }
}
