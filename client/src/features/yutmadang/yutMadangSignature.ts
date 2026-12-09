import type { YutMatchResult } from '@/types/yutmadang';
import type { VoiceKey } from '@/features/sound/voiceClips';
import {
  firstPlaceSeats,
  matchWinnerMoment,
  momentId,
  type SignatureMoment,
  type MomentEnvelope,
} from '@/features/sound/signatureVoice';
import { yutMadangVoice } from './yutMadangSfx';

/** D-388 — 던진 사람의 시그니처 사운드가 나오는 외침(윷·모). 빽도는 나쁜 결과라 기본 외침 그대로. */
const SIGNATURE_SHOUTS: ReadonlySet<VoiceKey> = new Set<VoiceKey>(['yutmadang.throw.YUT', 'yutmadang.throw.MO']);

/** sink 가 기본 외침을 낼 때 이 외침은 건너뛴다(시그니처 사운드 → 없으면 기본 외침으로 여기서 낸다). */
export function isSignatureShout(key: VoiceKey): boolean {
  return SIGNATURE_SHOUTS.has(key);
}

/**
 * D-388 — 윷마당의 "잘 된 순간"(순간 → 주인공 좌석은 이 파일 한 곳). sink 가 공개 이벤트를 적용한 뒤 부른다(스냅샷은 지나지 않는다).
 * - 윷·모(던지기·두 번 던지기·다시 던지기 카드) — 던진 사람. 시그니처 사운드가 없으면 기본 외침(모두가 듣는다, D-371 그대로), 박자도 외침과 같다.
 * - 판 끝 1위(이긴 편).
 */
export function yutMadangSignatureMoments(envelope: MomentEnvelope): SignatureMoment[] {
  if (envelope.type === 'MATCH_ENDED') {
    const { result } = envelope.payload as { result: YutMatchResult };
    return matchWinnerMoment(envelope, firstPlaceSeats(result?.standings, (r) => r.out));
  }
  const shout = yutMadangVoice(envelope);
  if (!shout || !SIGNATURE_SHOUTS.has(shout.key)) return [];
  const seat = (envelope.payload as { seat?: number }).seat;
  return [
    {
      id: momentId(envelope, 'shout'),
      seats: typeof seat === 'number' ? [seat] : [],
      fallbackKey: shout.key,
      delayMs: shout.delayMs,
    },
  ];
}
