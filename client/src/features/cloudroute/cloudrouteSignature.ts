import type { CloudRouteMatchResult, TakenOver } from '@/types/cloudroute';
import {
  firstPlaceSeats,
  matchWinnerMoment,
  momentId,
  type SignatureMoment,
  type MomentEnvelope,
} from '@/features/sound/signatureVoice';

/** 인수 연출(땅 색이 바뀌는 박자) 뒤. */
const TAKEOVER_DELAY_MS = 500;

/**
 * D-388 — 구름항로의 "잘 된 순간"(순간 → 주인공 좌석은 이 파일 한 곳). sink 가 공개 이벤트를 적용한 뒤 부른다(스냅샷은 지나지 않는다).
 * 기본 음성 키가 없어 시그니처 사운드가 있을 때만 나오고 없으면 무음.
 * - 남의 땅 인수(`TAKEN_OVER`) — 산 사람(큰 한 수).
 * - 판 끝 1위.
 */
export function cloudRouteSignatureMoments(envelope: MomentEnvelope): SignatureMoment[] {
  switch (envelope.type) {
    case 'TAKEN_OVER': {
      const p = envelope.payload as TakenOver;
      return [{ id: momentId(envelope, 'takeover'), seats: [p.buyer], delayMs: TAKEOVER_DELAY_MS }];
    }
    case 'MATCH_ENDED': {
      const p = envelope.payload as { result?: CloudRouteMatchResult };
      return matchWinnerMoment(envelope, firstPlaceSeats(p.result?.standings));
    }
    default:
      return [];
  }
}
