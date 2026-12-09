import type { Card, Hand, TableView } from '@/types/tichu';
import { cardKey } from '@/types/tichu';

/**
 * 이번 트릭 이력 (D-387) — 순수 함수만. 서버는 공개 뷰에 "맨 위 조합"만 싣기 때문에, 이미 오는 공개 이벤트
 * (`PLAYED`·`PASSED`·`TRICK_TAKEN`)를 차례대로 모아 "누가 무엇을 냈고 누가 패스했는지"를 만든다.
 * 순번 판정(중복·구멍)은 훅이 끝낸 뒤라(D-124) 여기서는 받은 순서를 그대로 믿는다.
 */
export interface TrickPlay {
  seat: number;
  /** 낸 조합. `null` 이면 패스. */
  hand: Hand | null;
}

/** 직전 트릭 한 줄 요약. */
export interface LastTrick {
  takerSeat: number;
  points: number;
  /** 그 트릭에서 나온 조합 수(패스 제외). */
  plays: number;
  /** 개로 끝난 트릭(점수 없이 선만 넘어감). */
  dog: boolean;
}

export interface TrickLogState {
  trickPlays: TrickPlay[];
  lastTrick: LastTrick | null;
}

export const EMPTY_TRICK_LOG: TrickLogState = { trickPlays: [], lastTrick: null };

function sameCards(a: Card[], b: Card[]): boolean {
  if (a.length !== b.length) return false;
  const keys = new Set(a.map(cardKey));
  return b.every((c) => keys.has(cardKey(c)));
}

/** 맨 위 조합(마지막으로 나온 패스 아닌 기록)의 자리. 없으면 −1. */
export function topIndexOf(plays: readonly TrickPlay[]): number {
  for (let i = plays.length - 1; i >= 0; i--) if (plays[i].hand) return i;
  return -1;
}

/** `PLAYED` — `leading` 이면(판에 맨 위 조합이 없었다) 새 트릭이라 기록을 새로 시작한다. */
export function trickAfterPlayed(log: TrickLogState, seat: number, hand: Hand, leading: boolean): TrickLogState {
  return { lastTrick: log.lastTrick, trickPlays: [...(leading ? [] : log.trickPlays), { seat, hand }] };
}

/** `PASSED`. */
export function trickAfterPassed(log: TrickLogState, seat: number): TrickLogState {
  return { lastTrick: log.lastTrick, trickPlays: [...log.trickPlays, { seat, hand: null }] };
}

/** `TRICK_TAKEN` — 이번 트릭 기록을 비우고 직전 트릭 요약으로 남긴다. */
export function trickAfterTaken(log: TrickLogState, takerSeat: number, points: number): TrickLogState {
  const top = log.trickPlays[topIndexOf(log.trickPlays)]?.hand ?? null;
  return {
    trickPlays: [],
    lastTrick: {
      takerSeat,
      points,
      plays: log.trickPlays.filter((p) => p.hand).length,
      dog: top !== null && top.cards.length === 1 && top.cards[0].special === 'DOG',
    },
  };
}

/**
 * 스냅샷(resync)과 맞춘다. 스냅샷에는 이력이 없고 맨 위 조합만 있다 — 기록의 맨 위가 그것과 같으면 그대로 두고(화면 복귀·
 * 재연결에도 이력이 남는다), 다르면 놓친 이벤트가 있다는 뜻이라 맨 위 조합 하나로 다시 시작하고 직전 트릭 요약도 버린다.
 */
export function reconcileTrickLog(log: TrickLogState, view: TableView): TrickLogState {
  if (view.phase !== 'PLAYING') return EMPTY_TRICK_LOG;
  if (!view.currentTop) {
    // 맨 위 조합이 없는데 기록이 남아 있으면 TRICK_TAKEN 을 놓친 것이다.
    return log.trickPlays.length === 0 ? { trickPlays: log.trickPlays, lastTrick: log.lastTrick } : EMPTY_TRICK_LOG;
  }
  const top = log.trickPlays[topIndexOf(log.trickPlays)];
  if (top?.hand && top.seat === view.currentTopSeat && sameCards(top.hand.cards, view.currentTop.cards)) {
    return { trickPlays: log.trickPlays, lastTrick: log.lastTrick };
  }
  return { trickPlays: [{ seat: view.currentTopSeat, hand: view.currentTop }], lastTrick: null };
}

/** 맨 위 조합보다 먼저 나온 조합들(패스 제외, 나온 순서). 가운데 쟁반의 "앞서 나온 조합" 줄. */
export function trickTrail(plays: readonly TrickPlay[]): { seat: number; hand: Hand }[] {
  const top = topIndexOf(plays);
  const trail: { seat: number; hand: Hand }[] = [];
  for (let i = 0; i < top; i++) {
    const p = plays[i];
    if (p.hand) trail.push({ seat: p.seat, hand: p.hand });
  }
  return trail;
}

/** 좌석 앞 표 — 이번 트릭에서 그 좌석이 한 일. */
export type SeatTrickMark =
  | { kind: 'top'; hand: Hand }
  /** 맨 위 조합에 대고 패스했다. */
  | { kind: 'pass' }
  /** 앞서 냈지만 지금은 눌린 조합. */
  | { kind: 'beaten'; hand: Hand };

/**
 * 좌석마다 표 하나. 맨 위 조합을 낸 좌석은 `top`, 그 뒤에 패스한 좌석은 `pass`, 그 밖에 이번 트릭에서 낸 적이 있으면
 * 마지막으로 낸 조합(`beaten`). 맨 위 조합이 나오기 전의 패스는 지난 일이라 표시하지 않는다(다시 낼 수 있다).
 */
export function seatTrickMarks(plays: readonly TrickPlay[]): Record<number, SeatTrickMark> {
  const marks: Record<number, SeatTrickMark> = {};
  const top = topIndexOf(plays);
  if (top < 0) return marks;
  for (let i = 0; i < top; i++) {
    const p = plays[i];
    if (p.hand) marks[p.seat] = { kind: 'beaten', hand: p.hand };
  }
  marks[plays[top].seat] = { kind: 'top', hand: plays[top].hand as Hand };
  for (let i = top + 1; i < plays.length; i++) marks[plays[i].seat] = { kind: 'pass' };
  return marks;
}
