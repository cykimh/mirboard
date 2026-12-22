import type { TableCueCall } from '@/features/sound/tableSfx';
import type {
  BidsRevealedPayload,
  BidSubmittedPayload,
  CardPlayedPayload,
  TrickTakenPayload,
} from '@/types/skullking';
import { SKULL_ROUND_HOLD_MS, captureBonus } from './skullFx';
import type { SkullKingRoomState } from './skullkingStore';

/** 카드 내기는 한 판에 백 번 넘게 난다 — 내 것도 작게, 남의 것은 그 절반쯤. */
const MY_CARD_GAIN = 0.65;
const OTHERS_CARD_GAIN = 0.35;
/** 트릭 결과는 마지막 카드 소리와 겹치지 않게 조금 뒤에. */
const TRICK_DELAY_SEC = 0.28;

/**
 * D-394 — 스컬킹 공개 이벤트 → 효과음(원카드 `onecardSfx` 와 같은 꼴의 순수 함수). `before` 는 이벤트를 적용하기 전 스토어다.
 *
 * - 내 차례 알림(`playChime`)과 판 끝 승패음은 게임판이 맡는다 — 여기서 `TURN_CHANGED`·`MATCH_ENDED` 는 조용하다.
 * - 예측 성공·실패는 `ROUND_ENDED` 가 아니라 다음 라운드가 열릴 때(`BIDDING_STARTED`) 낸다: 서버가 둘을 한꺼번에 보내므로 마지막 트릭을
 *   보여 주는 시간만큼 늦추면 되고, 마지막 라운드에는 이 이벤트가 없어 판 끝 승패음과 겹치지 않는다.
 */
export function skullKingCues(
  envelope: { type: string; seq?: number; payload: unknown },
  before: SkullKingRoomState,
): TableCueCall[] {
  if (envelope.seq === undefined) return [];
  const mine = (seat: number) => before.mySeat >= 0 && seat === before.mySeat;

  switch (envelope.type) {
    case 'BID_SUBMITTED':
      return mine((envelope.payload as BidSubmittedPayload).seat) ? [{ cue: 'temp.send' }] : [];
    case 'BIDS_REVEALED': {
      const { bids } = envelope.payload as BidsRevealedPayload;
      return [
        { cue: 'temp.flip', count: Object.keys(bids).length },
        { cue: 'star.line', delaySec: 0.35, gain: 0.8, priority: true }, // 내 예측·지난 결과음이 남아 있어도 공개는 울린다
      ];
    }
    case 'CARD_PLAYED': {
      const p = envelope.payload as CardPlayedPayload;
      const gain = mine(p.seat) ? MY_CARD_GAIN : OTHERS_CARD_GAIN;
      // 티그리스는 선언한 정체로 — 강약도 그 정체를 따른다.
      const kind = p.card.special === 'TIGRESS' ? p.declaredAs : p.card.special;
      if (kind === 'SKULL_KING') return [{ cue: 'card.attack', level: 3, gain: gain + 0.15 }];
      if (kind === 'PIRATE') return [{ cue: 'card.attack', level: 1, gain }];
      if (kind === 'MERMAID') return [{ cue: 'card.suit', gain }];
      if (kind === 'ESCAPE') return [{ cue: 'card.skip', gain }];
      return [{ cue: 'card.play', gain }];
    }
    case 'TRICK_TAKEN': {
      const { winnerSeat } = envelope.payload as TrickTakenPayload;
      const me = mine(winnerSeat);
      if (captureBonus(before.trick, winnerSeat) > 0) {
        return [{ cue: 'score.bonus', gain: me ? 0.85 : 0.45, delaySec: TRICK_DELAY_SEC }];
      }
      return [
        me
          ? { cue: 'score.commit', gain: 0.8, delaySec: TRICK_DELAY_SEC }
          : { cue: 'stone.slide', gain: 0.8, delaySec: TRICK_DELAY_SEC },
      ];
    }
    case 'BIDDING_STARTED': {
      if (before.phase !== 'ROUND_END' || before.mySeat < 0) return [];
      const score = before.roundScores[before.mySeat];
      if (!score) return [];
      return [
        {
          cue: score.bid === score.won ? 'temp.correct' : 'temp.wrong',
          delaySec: SKULL_ROUND_HOLD_MS / 1000,
          priority: true,
        },
      ];
    }
    case 'SEAT_DESERTED':
      return [{ cue: 'seat.out' }];
    default:
      return [];
  }
}
