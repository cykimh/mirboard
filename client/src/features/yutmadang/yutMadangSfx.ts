import type { TableCueCall } from '@/features/sound/tableSfx';
import { matchOutcomeCue } from '@/components/game/matchEnd';
import type { CardUsedPayload, PieceMovedPayload, YutMatchResult, YutThrownPayload } from '@/types/yutmadang';
import type { YutMadangRoomState } from './yutMadangStore';

/** 남의 동작은 조금 작게. */
export const OTHERS_GAIN = 0.6;

// 듣는 사람의 좌석 — 게임판이 방의 playerIds 로 정해 알려 준다(관전자 −1).
let listenerSeat = -1;
export function setYutMadangSfxSeat(seat: number) {
  listenerSeat = seat;
}
export function yutMadangSfxSeat(): number {
  return listenerSeat;
}

function sideOfSeat(state: YutMadangRoomState, seat: number): number {
  return state.seats.find((s) => s.seat === seat)?.side ?? seat;
}

/** 끝난 판의 내 결과 → 승패음(공용 표 D-336). */
export function outcomeCue(result: YutMatchResult, mySeat: number, mode: YutMadangRoomState['mode']): TableCueCall[] {
  const me = result.standings.find((s) => s.seat === mySeat);
  const ranked = mode === 'SOLO' && result.standings.length > 2;
  const cue = matchOutcomeCue({
    spectator: !me,
    draw: false,
    ranked,
    won: !!me && me.rank === 1 && !me.out,
    rank: me && !me.out ? me.rank : null,
  });
  return cue ? [{ cue, priority: true }] : [];
}

/**
 * 윷마당 공개 이벤트 → 효과음(순수 함수 — 이벤트와 적용 전후 상태, 듣는 사람 좌석만 본다). 내 차례 알림음은 게임판의 `playChime`.
 * 소리 이름은 공용 `tableSfx` 의 것 — 윷 전용 소리는 S3 테마 층이 더한다.
 */
export function yutMadangCues(
  envelope: { type: string; payload: unknown },
  before: YutMadangRoomState,
  after: YutMadangRoomState,
  mySeat: number,
): TableCueCall[] {
  const gainFor = (seat: number) => (seat === mySeat ? 1 : OTHERS_GAIN);
  switch (envelope.type) {
    case 'YUT_THROWN': {
      const p = envelope.payload as YutThrownPayload;
      const g = gainFor(p.seat);
      const cues: TableCueCall[] = [{ cue: 'die.release', gain: g }];
      if (p.result === 'YUT' || p.result === 'MO') cues.push({ cue: 'card.again', gain: g, delaySec: 0.25 });
      return cues;
    }
    case 'PIECE_MOVED': {
      const p = envelope.payload as PieceMovedPayload;
      const g = gainFor(p.seat);
      const cues: TableCueCall[] = [{ cue: 'stone.slide', gain: g }];
      const mine = mySeat >= 0 && sideOfSeat(after, mySeat) === p.side;
      if (p.captured.length > 0) cues.push({ cue: 'race.caught', gain: g, delaySec: 0.2, priority: mine });
      if (p.to < 0) cues.push({ cue: 'score.commit', gain: g, delaySec: 0.2 });
      if (p.bok) cues.push({ cue: 'race.open', gain: g, delaySec: 0.3 });
      return cues;
    }
    case 'CARD_USED': {
      const p = envelope.payload as CardUsedPayload;
      return [{ cue: 'card.play', gain: gainFor(p.seat) }];
    }
    case 'CARD_DISCARDED':
      return [{ cue: 'card.skip', gain: OTHERS_GAIN }];
    case 'SEAT_OUT':
      return [{ cue: 'seat.out' }];
    case 'MATCH_ENDED': {
      const r = after.result;
      return r && before.result === null ? outcomeCue(r, mySeat, after.mode) : [];
    }
    default:
      return [];
  }
}

/** 서버가 거절한 수 — 낮은 "툭"(락 경합 같은 인프라 거절은 조용하다). */
export function yutMadangErrorCues(code: string): TableCueCall[] {
  return code === 'BUSY' ? [] : [{ cue: 'move.rejected' }];
}
