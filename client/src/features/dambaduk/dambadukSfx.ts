import type { TableCueCall } from '@/features/sound/tableSfx';
import type { SeatOutPayload, StoneMovedPayload, StonePlacedPayload } from '@/types/dambaduk';
import type { DambadukRoomState } from './dambadukStore';

/** 남의 수는 조금 작게. */
export const OTHERS_GAIN = 0.6;
/** 담은 돌이 닿은 뒤에 떨어지기 시작한다(CSS 돌 미끄러짐 `--db-slide` 와 같은 값, 초). */
export const WALL_AFTER_SLIDE_SEC = 0.22;
/** D-307 — 담이 떨어져 판에 닿기까지(CSS `--db-drop` 과 같은 값, 초). "쿵" 소리·빛·돌가루·판 흔들림이 이때다. */
export const WALL_DROP_SEC = 0.13;
/** 담 소리가 울리는 때 — 돌이 닿고, 담이 떨어져 닿는 순간. */
export const WALL_THUD_SEC = WALL_AFTER_SLIDE_SEC + WALL_DROP_SEC;

/** D-338 — 집 번짐은 담이 닿은 바로 뒤(이만큼, 초). 예전(D-307)에는 담이 다 튀고 난 뒤(미끄러짐 + 0.5초)라 담과 집이 따로 놀았다. */
export const HOME_AFTER_LAND_SEC = 0.06;
/** 새 집 소리·번짐이 시작하는 때(CSS `--db-home-at` = `--db-slide + --db-drop + 0.06s` 와 같은 값, 초). */
export const HOME_BLOOM_SEC = WALL_THUD_SEC + HOME_AFTER_LAND_SEC;

/** 좌석별 집 칸 수가 늘었는지 — 서버가 계산한 `territory.scores` 만 견준다(판정하지 않는다). */
function homeGrowth(before: DambadukRoomState, after: DambadukRoomState) {
  const was = before.territory?.scores ?? [];
  const now = after.territory?.scores ?? [];
  const grown = now.map((n, seat) => n > (was[seat] ?? 0));
  return { any: grown.some(Boolean), mine: (seat: number) => seat >= 0 && grown[seat] === true };
}

/** 집이 새로 생겼으면(넓어졌으면) "퐁" 하나 — 그 순간 결과의 주인공 소리라 우선권(D-336, 동시 재생 상한에 걸려도 울린다). */
function homeCue(before: DambadukRoomState, after: DambadukRoomState, mySeat: number): TableCueCall[] {
  const grew = homeGrowth(before, after);
  return grew.any
    ? [{ cue: 'home.made', gain: grew.mine(mySeat) ? 1 : OTHERS_GAIN, delaySec: HOME_BLOOM_SEC, priority: true }]
    : [];
}

/** 서버가 수를 거절한 사유 — 낮은 "툭". 락 경합 같은 인프라 거절은 조용하다. */
const REJECTED_MOVE = new Set([
  'NOT_YOUR_TURN',
  'WRONG_PHASE',
  'OUT_OF_BOARD',
  'NO_STONE_LEFT',
  'OCCUPIED',
  'NOT_YOUR_STONE',
  'BAD_PATH',
  'JUMP_UNAVAILABLE',
  'PATH_BLOCKED',
  'WALL_IN_PATH',
  'JUMP_WITHOUT_WALL',
  'WALL_SIDE_TAKEN',
]);

// 듣는 사람의 좌석. 담바둑은 비공개 상태가 없어 스토어가 내 좌석을 모른다 — 게임판이 방의 playerIds 로 정해 알려 준다(관전자 −1).
let listenerSeat = -1;
export function setDambadukSfxSeat(seat: number) {
  listenerSeat = seat;
}
export function dambadukSfxSeat(): number {
  return listenerSeat;
}

/**
 * D-267 — 담바둑 공개 이벤트 → 효과음. 순수 함수다: 이벤트와 **적용 전후** 스토어 상태, 듣는 사람 좌석만 본다. 내 차례 알림음은
 * 게임판의 `playChime`.
 */
export function dambadukCues(
  envelope: { type: string; seq?: number; payload: unknown },
  before: DambadukRoomState,
  after: DambadukRoomState,
  mySeat: number,
): TableCueCall[] {
  switch (envelope.type) {
    case 'STONE_PLACED': {
      if (after.fxSeq === before.fxSeq) return [];
      const p = envelope.payload as StonePlacedPayload;
      return [{ cue: 'stone.place', gain: p.seat === mySeat ? 1 : OTHERS_GAIN }];
    }
    case 'STONE_MOVED': {
      if (after.fxSeq === before.fxSeq) return [];
      const p = envelope.payload as StoneMovedPayload;
      const gain = p.seat === mySeat ? 1 : OTHERS_GAIN;
      return [
        { cue: 'stone.slide', gain },
        { cue: 'wall.build', gain, delaySec: WALL_THUD_SEC },
      ];
    }
    case 'TURN_CHANGED': {
      // 터·점수는 옮김(STONE_MOVED) 뒤에 따라오는 TURN_CHANGED 가 싣는다 — 그 수로 집이 새로 생기거나 넓어졌으면(누구의 집이든)
      // 담이 다 쌓인 뒤 "퐁~"(CSS 집 번짐과 같은 박자). 배치 단계는 담이 없어 판 전체가 한 사람 집으로 잡히므로 듣지 않는다.
      if (before.phase !== 'PLAYING' || after.phase !== 'PLAYING') return [];
      return homeCue(before, after, mySeat);
    }
    case 'SEAT_OUT': {
      if (after.exits.length === before.exits.length) return [];
      const p = envelope.payload as SeatOutPayload;
      return [{ cue: 'seat.out', gain: p.seat === mySeat ? 1 : 0.8 }];
    }
    case 'MATCH_ENDED': {
      // D-338 — 마지막 수가 만든 집도 "퐁"(끝나는 수에는 TURN_CHANGED 가 오지 않고 MATCH_ENDED 가 터를 싣는다). 승패음은 여기서 내지 않는다
      // — 게임판이 판 끝 붙잡기(useEndHold)가 끝나는 박자에 `matchOutcomeCue` 로 낸다.
      if (before.result !== null || after.result === null || before.phase !== 'PLAYING') return [];
      return homeCue(before, after, mySeat);
    }
    default:
      return [];
  }
}

/** 비공개 큐의 `ERROR` 코드 → 효과음. */
export function dambadukErrorCues(code: string): TableCueCall[] {
  return REJECTED_MOVE.has(code) ? [{ cue: 'move.rejected' }] : [];
}
