import type { DambadukMatchEndedPayload } from '@/types/dambaduk';
import { matchWinnerMoment, type SignatureMoment, type MomentEnvelope } from '@/features/sound/signatureVoice';

/**
 * D-388 — 담바둑의 "잘 된 순간"(순간 → 주인공 좌석은 이 파일 한 곳). 한 수 한 수는 집 계산이 이어져 "큰 한 수"를 화면이 가르기 어렵다 —
 * 판 끝 1위(서버가 정한 `winners`, 비김은 없다) 하나로 둔다. 기본 음성 키가 없어 시그니처 사운드가 없으면 무음(승패음은 그대로).
 */
export function dambadukSignatureMoments(envelope: MomentEnvelope): SignatureMoment[] {
  if (envelope.type !== 'MATCH_ENDED') return [];
  const p = envelope.payload as DambadukMatchEndedPayload;
  if (p.draw) return [];
  return matchWinnerMoment(envelope, p.winners ?? []);
}
