import type { OmokMatchEndedPayload } from '@/types/omok';
import { matchWinnerMoment, type SignatureMoment, type MomentEnvelope } from '@/features/sound/signatureVoice';

/**
 * D-388 — 오목의 "잘 된 순간"(순간 → 주인공 좌석은 이 파일 한 곳). 5목 완성이 곧 판 끝이라 순간은 판 끝 1위 하나다 — 5목을 만든 사람
 * (`causeSeat`)이 이긴 편이면 먼저, 그다음 같은 편(2:2). 비김은 없다. 기본 음성 키가 없어 시그니처 사운드가 없으면 무음(승패음은 그대로).
 */
export function omokSignatureMoments(envelope: MomentEnvelope): SignatureMoment[] {
  if (envelope.type !== 'MATCH_ENDED') return [];
  const p = envelope.payload as OmokMatchEndedPayload;
  const winners = p.winnerSeats ?? [];
  if (p.winnerColor == null || winners.length === 0) return [];
  const seats = winners.includes(p.causeSeat) ? [p.causeSeat, ...winners.filter((s) => s !== p.causeSeat)] : winners;
  return matchWinnerMoment(envelope, seats);
}
