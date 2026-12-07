import type { PieceMovedPayload, YutBoardView } from '@/types/yutmadang';
import { NODE_XY } from './yutMadangData';

/**
 * D-378 — 말 이동 연출의 계획(순수 함수 — 화면 전용, 서버 상태는 이미 도착해 있다). 판(`YutBoard`)은 이 계획을 CSS transform 사슬로
 * 그리고, 소리 표(`yutMadangSfx`)는 같은 계획의 {@link MovePlan.totalMs} 로 도착 소리를 미룬다 — 둘이 같은 박자를 쓰게 한 곳에 둔다.
 */

/** 한 칸 뛰는 시간(ms). 긴 길은 줄여서 전체가 {@link HOP_TOTAL_MAX_MS} 를 넘지 않게. */
export const HOP_STEP_MS = 150;
/** 한 번 이동 연출의 상한(ms) — 판 끝 붙잡기(`END_HOLD_MS`)가 이것보다 길어야 마지막 이동이 다 보인다. */
export const HOP_TOTAL_MAX_MS = 1200;
/** 뒤로 가기(빽도)·연날리기·카드로 옮겨진 말의 미끄러지기(ms). */
export const SLIDE_MS = 260;
/** 새 말이 나타나는 칸(참먹이 — 대기 말은 바깥길 index 0 에서 출발한다, 룰 §5). */
export const START_NODE = 0;
/** 난 말이 빠져나가는 자리 — 판 아래 나기 띠(참먹이 바로 아래). */
export const FINISH_XY: readonly [number, number] = [92, 103];

/** 이동 전 자리 — 판 위 칸 번호, 대기('HOME'), 모름(null — 연출 없음). */
export type MoveFrom = number | 'HOME' | null;

export interface MovePlan {
  /** 'hop' = 칸마다 콩콩, 'slide' = 한 번에 미끄러지기. */
  kind: 'hop' | 'slide';
  /** 지나는 칸(출발 포함, 나면 마지막이 −1 = 나기 자리). */
  nodes: number[];
  /** {@link nodes} 의 그림 좌표(0~100 판 좌표). */
  points: Array<readonly [number, number]>;
  /** 한 구간 시간(ms). */
  stepMs: number;
  /** 도착까지(ms) — 도착·잡기 연출과 도착 소리는 이 뒤에. */
  totalMs: number;
  /** 대기 말이 새로 나온다(출발점에서 나타난다). */
  appear: boolean;
  /** 났다(나기 자리로 빠지며 사라진다). */
  finish: boolean;
}

/** 이동 전 판에서 움직인 말의 자리. */
export function moveFromOf(prev: YutBoardView | null | undefined, side: number, pieces: readonly number[]): MoveFrom {
  const p = prev?.sides[side]?.find((x) => pieces.includes(x.piece));
  if (!p) return null;
  if (p.where === 'HOME') return 'HOME';
  if (p.where === 'BOARD') return p.node;
  return null;
}

/** 칸 번호(−1 = 나기 자리) → 그림 좌표. */
export function pointOf(node: number): readonly [number, number] {
  return node < 0 ? FINISH_XY : NODE_XY[node];
}

/**
 * `PIECE_MOVED` 의 연출 계획. 앞 걸음은 `path`(출발 제외·도착 포함 — 서버 `Board.Walk`)를 따라 한 칸씩 뛰고, 빽도·연날리기·길이 없는 이동은
 * 미끄러진다. 출발을 모르거나 이미 도착해 있으면(다시 그리기·늦게 붙음) null — 바로 그린다.
 */
export function movePlan(move: PieceMovedPayload, from: MoveFrom): MovePlan | null {
  if (from === null || from === move.to) return null;
  const start = from === 'HOME' ? START_NODE : from;
  const finish = move.to < 0;
  const slide = move.result === 'BACK_DO' || move.card === 'YEONNALLIGI' || move.path.length === 0;
  const raw = slide ? [start, finish ? -1 : move.to] : [start, ...move.path, ...(finish ? [-1] : [])];
  const nodes = raw.filter((n, i) => i === 0 || n !== raw[i - 1]);
  if (nodes.length < 2) return null;
  const segments = nodes.length - 1;
  const stepMs = slide ? SLIDE_MS : Math.min(HOP_STEP_MS, Math.floor(HOP_TOTAL_MAX_MS / segments));
  return {
    kind: slide ? 'slide' : 'hop',
    nodes,
    points: nodes.map(pointOf),
    stepMs,
    totalMs: stepMs * segments,
    appear: from === 'HOME',
    finish,
  };
}

/** 카드로 옮겨진 말 — `${side}/${piece}` → 이전 자리·지금 칸. */
export interface CardSlide {
  from: number | 'HOME';
  to: number;
}

/**
 * `CARD_USED` 전후 판을 견줘 자리가 바뀐 판 위 말(널뛰기·줄다리기·강강술래·복주머니 등)을 찾는다 — 미끄러지기만 한다(길이 없다).
 * 대기로 돌아간 말(고싸움 등)은 없다(사라짐은 소리가 말한다).
 */
export function cardSlides(prev: YutBoardView | null | undefined, next: YutBoardView): Map<string, CardSlide> {
  const out = new Map<string, CardSlide>();
  if (!prev) return out;
  next.sides.forEach((pieces, side) => {
    for (const p of pieces) {
      if (p.where !== 'BOARD') continue;
      const before = prev.sides[side]?.find((x) => x.piece === p.piece);
      if (!before) continue;
      if (before.where === 'HOME') out.set(`${side}/${p.piece}`, { from: 'HOME', to: p.node });
      else if (before.where === 'BOARD' && before.node !== p.node) out.set(`${side}/${p.piece}`, { from: before.node, to: p.node });
    }
  });
  return out;
}
