import type { Hand, PrivateHand, TableView } from '@/types/tichu';
import { cardKey } from '@/types/tichu';
import type { TrickPlay } from './trickLog';

/**
 * D-394 — 라운드의 마지막 패를 보여 주는 박자(ms, 라운드가 끝난 때부터). 서버는 마지막 카드부터 다음 라운드 시작까지 4ms 안에 보내므로
 * 화면만 늦춘다: 마지막 패를 보이다가({@link TICHU_ROUND_SWEEP_MS}) 가져간 좌석으로 쓸어 가고({@link TICHU_ROUND_HOLD_MS} 까지) 다음 분배·
 * 결과 카드로 넘어간다. 공용 상한(`END_HOLD_MAX_MS` 2초) 안이다.
 */
export const TICHU_ROUND_SWEEP_MS = 850;
export const TICHU_ROUND_HOLD_MS = 1500;

/** 방금 걷힌 트릭 — `TRICK_TAKEN` 이 맨 위 조합을 비우기 직전의 값. */
export interface ClosedTrick {
  top: Hand;
  topSeat: number;
  plays: TrickPlay[];
  takerSeat: number;
  points: number;
}

/** 방금 끝난 라운드의 마지막 모습. 이벤트로만 생긴다 — 재접속한 화면에는 없다. */
export interface RoundTail {
  /** 마지막 패가 가운데 놓인 플레이 중의 판(차례 없음, 라운드 점수가 더해지기 전). */
  table: TableView;
  privateHand: PrivateHand | null;
  trickPlays: TrickPlay[];
  /** 마지막 트릭을 가져간 좌석(모르면 −1)과 점수. */
  takerSeat: number;
  points: number;
}

/** 라운드가 끝나는 때 — 세 사람이 나갔거나 같은 팀 두 사람이 먼저 나갔다(더블 승리). 연출·소리 박자용이고 판정은 서버가 한다. */
export function roundIsOver(finishingOrder: readonly number[]): boolean {
  if (finishingOrder.length >= 3) return true;
  return finishingOrder.length === 2 && finishingOrder[0] % 2 === finishingOrder[1] % 2;
}

/** `ROUND_ENDED` 직전 상태에서 마지막 모습을 만든다. 보여 줄 패가 없으면(탈주 등) null. */
export function roundTailOf(
  table: TableView | null,
  closed: ClosedTrick | null,
  privateHand: PrivateHand | null,
  openPlays: TrickPlay[],
): RoundTail | null {
  if (!table) return null;
  const trick: ClosedTrick | null = table.currentTop
    ? { top: table.currentTop, topSeat: table.currentTopSeat, plays: openPlays, takerSeat: -1, points: 0 }
    : closed;
  if (!trick) return null;
  // 내가 낸 카드가 손패에서 빠지는 것은 비공개 손패 이벤트가 와야 한다 — 마지막 패가 손과 판에 같이 보이지 않게 여기서 뺀다.
  const out = new Set(trick.plays.flatMap((p) => p.hand?.cards.map(cardKey) ?? []));
  return {
    table: { ...table, phase: 'PLAYING', currentTop: trick.top, currentTopSeat: trick.topSeat, currentTurnSeat: -1 },
    privateHand: privateHand && { ...privateHand, cards: privateHand.cards.filter((c) => !out.has(cardKey(c))) },
    trickPlays: trick.plays,
    takerSeat: trick.takerSeat,
    points: trick.points,
  };
}
