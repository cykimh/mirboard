import type { GuessesRevealedPayload, MatchEndedPayload } from '@/types/wordtemp';
import {
  firstPlaceSeats,
  matchWinnerMoment,
  momentId,
  type SignatureMoment,
  type MomentEnvelope,
} from '@/features/sound/signatureVoice';

/** 답이 뒤집히는 소리(`temp.flip`) 다음 박자. */
const REVEAL_DELAY_MS = 700;

/**
 * D-388 — 낱말 온도의 "잘 된 순간"(순간 → 주인공 좌석은 이 파일 한 곳). sink 가 공개 이벤트를 적용한 뒤 부른다(스냅샷은 지나지 않는다).
 * 기본 음성 키가 없어 시그니처 사운드가 있을 때만 나오고 없으면 무음.
 * - 정답 맞힘(`GUESSES_REVEALED` 의 correct) — 맞힌 사람. 여럿이면 시그니처 사운드가 있는 첫 사람(좌석 순) 하나만.
 * - 판 끝 1위(비김은 없다).
 */
export function wordTempSignatureMoments(envelope: MomentEnvelope): SignatureMoment[] {
  switch (envelope.type) {
    case 'GUESSES_REVEALED': {
      const p = envelope.payload as GuessesRevealedPayload;
      const seats = (p.guesses ?? []).filter((g) => g.correct && !g.pass).map((g) => g.seat);
      if (seats.length === 0) return [];
      return [{ id: momentId(envelope, 'correct'), seats, delayMs: REVEAL_DELAY_MS }];
    }
    case 'MATCH_ENDED': {
      const p = envelope.payload as MatchEndedPayload;
      if (!p.result || p.result.draw) return [];
      return matchWinnerMoment(envelope, firstPlaceSeats(p.result.standings, (r) => r.out));
    }
    default:
      return [];
  }
}
