import type { TableCueCall } from '@/features/sound/tableSfx';
import type { Hand, TichuDeclaration } from '@/types/tichu';
import { TICHU_ROUND_HOLD_MS, TICHU_ROUND_SWEEP_MS, roundIsOver } from './tichuRoundTail';
import type { TichuRoomState } from './tichuStore';

/** 카드 내기·패스는 한 판에 백 번 넘게 난다 — 내 것도 작게, 남의 것은 그 절반쯤. */
const MY_CARD_GAIN = 0.65;
const OTHERS_CARD_GAIN = 0.35;

const declaredTichu = (d: TichuDeclaration | undefined) => d === 'TICHU' || d === 'GRAND_TICHU';

/**
 * D-394 — 티츄 공개 이벤트 → 효과음(원카드 `onecardSfx` 와 같은 꼴의 순수 함수). `before` 는 이벤트를 적용하기 전 스토어다.
 *
 * - 내 차례 알림(`playChime`)과 판 끝 승패음은 게임판이 맡는다 — 여기서 `TURN_CHANGED`·`MATCH_ENDED` 는 조용하다.
 * - 라운드 결과음은 `ROUND_ENDED` 가 아니라 `ROUND_STARTED` 에 낸다: 서버가 둘을 한꺼번에 보내므로 마지막 패를 보여 주는 시간만큼 늦추면
 *   되고, 판이 끝나는 라운드에는 이 이벤트가 없어 승패음과 겹치지 않는다.
 */
export function tichuCues(
  envelope: { type: string; seq?: number; payload: unknown },
  before: TichuRoomState,
): TableCueCall[] {
  const table = before.tableView;
  if (envelope.seq === undefined || !table) return [];
  const mySeat = before.privateHand?.seat ?? -1; // 관전자는 −1
  const mine = (seat: number) => mySeat >= 0 && seat === mySeat;
  const ours = (seat: number) => mySeat >= 0 && seat % 2 === mySeat % 2;

  switch (envelope.type) {
    case 'PLAYED': {
      const { seat, hand } = envelope.payload as { seat: number; hand: Hand };
      if (hand.type === 'BOMB') return [{ cue: 'bomb', priority: true }];
      if (hand.type === 'STRAIGHT_FLUSH_BOMB') return [{ cue: 'straight-flush', priority: true }];
      const gain = mine(seat) ? MY_CARD_GAIN : OTHERS_CARD_GAIN;
      const special = hand.cards.length === 1 ? hand.cards[0].special : null;
      if (special === 'DRAGON') return [{ cue: 'card.attack', level: 3, gain: gain + 0.15 }];
      if (special === 'PHOENIX') return [{ cue: 'card.suit', gain }];
      if (special === 'DOG') return [{ cue: 'card.skip', gain: gain + 0.1 }];
      return [{ cue: 'card.play', gain }];
    }
    case 'PASSED': {
      const { seat } = envelope.payload as { seat: number };
      return [{ cue: 'temp.flip', count: 1, gain: mine(seat) ? 1 : 0.7 }]; // 원래 아주 작은 "톡"
    }
    case 'TICHU_DECLARED': {
      const { kind } = envelope.payload as { kind: TichuDeclaration };
      return [{ cue: 'declare.stamp', level: kind === 'GRAND_TICHU' ? 2 : 1 }];
    }
    case 'WISH_MADE':
      return [{ cue: 'card.use', gain: 0.8, delaySec: 0.12 }];
    case 'DRAGON_GIVEN':
      return [{ cue: 'card.reverse', gain: 0.8 }];
    case 'TRICK_TAKEN': {
      const { takerSeat, trickPoints } = envelope.payload as { takerSeat: number; trickPoints: number };
      // 라운드의 마지막 트릭은 화면에서 조금 뒤에 쓸려 간다 — 소리도 그 박자에.
      const at = roundIsOver(table.finishingOrder) ? TICHU_ROUND_SWEEP_MS / 1000 : 0;
      const cues: TableCueCall[] = [{ cue: 'stone.slide', delaySec: at }];
      if (ours(takerSeat) && trickPoints > 0) cues.push({ cue: 'score.commit', gain: 0.55, delaySec: at + 0.12 });
      return cues;
    }
    case 'PLAYER_FINISHED': {
      const { seat } = envelope.payload as { seat: number };
      if (table.finishingOrder.length > 0) return mine(seat) ? [{ cue: 'race.called', gain: 0.6, delaySec: 0.15 }] : [];
      if (declaredTichu(table.declarations[seat])) {
        return [{ cue: 'score.bonus', gain: ours(seat) ? 1 : 0.6, delaySec: 0.15, priority: true }];
      }
      const cues: TableCueCall[] = [{ cue: 'race.called', gain: mine(seat) ? 0.8 : 0.45, delaySec: 0.15 }];
      // 다른 사람이 먼저 나가면 걸려 있던 선언은 모두 깨진다.
      const broken = Object.entries(table.declarations).some(([s, d]) => Number(s) !== seat && declaredTichu(d));
      if (broken) cues.push({ cue: 'race.caught', gain: 0.6, delaySec: 0.45 });
      return cues;
    }
    case 'ROUND_STARTED': {
      const score = before.roundEnded;
      if (table.phase !== 'ROUND_END' || !score) return [];
      const diff = (score.teamAScore - score.teamBScore) * (mySeat % 2 === 1 ? -1 : 1);
      const lost = mySeat >= 0 && diff < 0;
      // 비겼거나 관전 중이면 "새 라운드"를 작게만.
      const quiet = mySeat < 0 || diff === 0;
      return [
        { cue: lost ? 'temp.wrong' : 'temp.round', gain: quiet ? 0.5 : 0.9, delaySec: TICHU_ROUND_HOLD_MS / 1000, priority: true },
      ];
    }
    default:
      return [];
  }
}
