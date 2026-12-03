import { YUT_LAND_LEVEL, type TableCueCall } from '@/features/sound/tableSfx';
import { matchOutcomeCue } from '@/components/game/matchEnd';
import type { CardUsedPayload, PieceMovedPayload, ThrowsOfferedPayload, YutMatchResult, YutThrownPayload } from '@/types/yutmadang';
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

/** 잡는 소리·복 칸 소리가 말 놓는 "톡" 뒤에 오는 간격(초). */
export const AFTER_STEP_SEC = 0.16;

/**
 * 윷마당 공개 이벤트 → 효과음(순수 함수 — 이벤트와 적용 전후 상태, 듣는 사람 좌석만 본다). 내 차례 알림음은 게임판의 `playChime`,
 * 흔드는 동안의 `yut.shake` 는 게임판이 내 화면에서만 낸다(남의 흔들기는 소리 없음 — 얏추 D-268 과 같다).
 *
 * <pre>
 * YUT_THROWN      yut.land(level = 빽도 0·도 1·개 2·걸 3·윷 4·모 5 — 윷·모는 신나는 가락)
 * THROWS_OFFERED  yut.land(오곡밥의 두 번 던지기 — 둘 중 높은 결과의 가락)
 * PIECE_MOVED     났으면 piece.finish, 내 편 말 위에 섰으면 piece.stack, 아니면 piece.step
 *                 + 잡았으면 piece.capture(내 편이 잡았으면 주인공 소리) — 내 편 말이 잡혔으면 대신 piece.home(주인공 소리)
 *                 + 복 칸이면 bok.open
 * CARD_USED       card.use + 그 카드로 내 편 말이 대기로 갔으면 piece.home(주인공 소리), 다시 던졌으면(더위팔기) yut.land
 * CARD_GAINED     받았으면 card.draw(안 받기는 조용)
 * CARD_DISCARDED  card.skip
 * SEAT_OUT        seat.out
 * MATCH_ENDED     승패음(공용 표 D-336)
 * </pre>
 * 남의 동작은 {@link OTHERS_GAIN} 으로 작게. 한 이벤트에 주인공 소리(`priority`)는 하나만.
 */
export function yutMadangCues(
  envelope: { type: string; payload: unknown },
  before: YutMadangRoomState,
  after: YutMadangRoomState,
  mySeat: number,
): TableCueCall[] {
  const gainFor = (seat: number) => (seat === mySeat ? 1 : OTHERS_GAIN);
  const mySide = mySeat >= 0 ? sideOfSeat(after, mySeat) : -1;
  switch (envelope.type) {
    case 'YUT_THROWN': {
      const p = envelope.payload as YutThrownPayload;
      return [{ cue: 'yut.land', level: YUT_LAND_LEVEL[p.result], gain: gainFor(p.seat) }];
    }
    case 'THROWS_OFFERED': {
      const p = envelope.payload as ThrowsOfferedPayload;
      const level = Math.max(0, ...p.results.map((r) => YUT_LAND_LEVEL[r]));
      return [{ cue: 'yut.land', level, gain: gainFor(p.seat) }];
    }
    case 'PIECE_MOVED': {
      const p = envelope.payload as PieceMovedPayload;
      const g = gainFor(p.seat);
      const joined =
        p.to >= 0 &&
        (before.board.sides[p.side] ?? []).some((x) => x.where === 'BOARD' && x.node === p.to && !p.pieces.includes(x.piece));
      const cues: TableCueCall[] = [{ cue: p.to < 0 ? 'piece.finish' : joined ? 'piece.stack' : 'piece.step', gain: g }];
      if (p.captured.length > 0) {
        const lostMine = mySide >= 0 && p.captured.some(([side]) => side === mySide);
        cues.push(
          lostMine
            ? { cue: 'piece.home', delaySec: AFTER_STEP_SEC, priority: true }
            : { cue: 'piece.capture', gain: g, delaySec: AFTER_STEP_SEC, priority: mySide === p.side },
        );
      }
      if (p.bok) cues.push({ cue: 'bok.open', gain: g, delaySec: p.captured.length > 0 ? 0.5 : AFTER_STEP_SEC });
      return cues;
    }
    case 'CARD_USED': {
      const p = envelope.payload as CardUsedPayload;
      const g = gainFor(p.seat);
      const cues: TableCueCall[] = [{ cue: 'card.use', gain: g }];
      if (mySide >= 0 && p.sentHome.some(([side]) => side === mySide)) {
        cues.push({ cue: 'piece.home', delaySec: 0.2, priority: true });
      }
      if (p.rethrow) cues.push({ cue: 'yut.land', level: YUT_LAND_LEVEL[p.rethrow], gain: g, delaySec: 0.25 });
      return cues;
    }
    case 'CARD_GAINED': {
      const p = envelope.payload as { seat: number; took: boolean };
      return p.took ? [{ cue: 'card.draw', gain: gainFor(p.seat) }] : [];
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
