import type { Category, DiceRolledPayload, MatchEndedPayload } from '@/types/yacht';
import type { VoiceKey } from '@/features/sound/voiceClips';
import {
  firstPlaceSeats,
  matchWinnerMoment,
  momentId,
  type SignatureMoment,
  type MomentEnvelope,
} from '@/features/sound/signatureVoice';
import { madeHand } from './yachtLabels';
import { ROLL_ANIMATION_MS } from './DiceTray';

/** D-388 — 시그니처 사운드가 나오는 족보(굴린 사람이 주인공). 나머지 족보(스몰·풀하우스)는 내 굴림의 기본 음성만(D-265 그대로). */
const SIGNATURE_HANDS: ReadonlySet<Category> = new Set<Category>(['YACHT', 'FOUR_OF_A_KIND', 'LARGE_STRAIGHT']);

/** 게임판이 내 굴림의 족보 음성을 낼 때 이 족보는 건너뛴다(sink 가 시그니처 사운드 → 없으면 기본 음성으로 낸다). */
export function isSignatureHand(category: Category): boolean {
  return SIGNATURE_HANDS.has(category);
}

/** 족보 알림음(굴림이 멈춘 뒤) 다음 박자 — 게임판의 `playVoice(…, { delayMs: 300 })` 과 같다. */
const AFTER_LAND_MS = 300;

/**
 * D-388 — 얏추의 "잘 된 순간"(순간 → 주인공 좌석은 이 파일 한 곳). sink 가 공개 이벤트를 적용한 뒤 부른다(스냅샷은 지나지 않는다).
 * - 굴림에서 요트·포카드·라지 스트레이트(서버 후보 점수가 족보를 정한다) — 굴린 사람. 시그니처 사운드가 없으면 내 굴림만 기본 음성.
 * - 판 끝 1위(여럿 판만 — 혼자 판은 듣는 사람이 나뿐).
 */
export function yachtSignatureMoments(envelope: MomentEnvelope, motion: boolean): SignatureMoment[] {
  switch (envelope.type) {
    case 'DICE_ROLLED': {
      const p = envelope.payload as DiceRolledPayload;
      const hand = madeHand(p.dice, p.candidates ?? {});
      if (!hand || !SIGNATURE_HANDS.has(hand.category)) return [];
      return [
        {
          id: momentId(envelope, 'made'),
          seats: [p.seat],
          fallbackKey: `yacht.made.${hand.category}` as VoiceKey,
          fallbackOnlyMine: true,
          delayMs: (motion ? ROLL_ANIMATION_MS : 0) + AFTER_LAND_MS,
        },
      ];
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
