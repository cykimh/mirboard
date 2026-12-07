import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PieceMovedPayload, YutBoardView, YutPieceView } from '@/types/yutmadang';
import { cardSlides, FINISH_XY, HOP_STEP_MS, HOP_TOTAL_MAX_MS, moveFromOf, movePlan, SLIDE_MS } from './yutMadangMotion';
import { NODE_XY } from './yutMadangData';
import { YutBoard } from './YutBoard';
import { END_HOLD_MS } from './YutMadangTable';

const home = (piece: number): YutPieceView => ({ piece, where: 'HOME', node: -1, route: null, index: 0, charmed: false, hidden: false });
const at = (piece: number, node: number): YutPieceView => ({ piece, where: 'BOARD', node, route: 'OUTER', index: node, charmed: false, hidden: false });

function moved(over: Partial<PieceMovedPayload>): PieceMovedPayload {
  return {
    seat: 0, side: 0, pieces: [0], result: 'GAE', card: null, path: [4, 5], to: 5, captured: [], warded: [], bok: false,
    throwsLeft: 0, results: [], board: { sides: [[], []], totems: [] }, ...over,
  };
}

describe('yutMadangMotion.movePlan (D-378)', () => {
  it('앞 걸음은 출발 칸부터 path 순서대로 한 칸씩 뛴다', () => {
    const plan = movePlan(moved({ path: [4, 5], to: 5 }), 3)!;
    expect(plan.kind).toBe('hop');
    expect(plan.nodes).toEqual([3, 4, 5]);
    expect(plan.points).toEqual([NODE_XY[3], NODE_XY[4], NODE_XY[5]]);
    expect(plan.stepMs).toBe(HOP_STEP_MS);
    expect(plan.totalMs).toBe(HOP_STEP_MS * 2);
    expect(plan.appear).toBe(false);
  });

  it('긴 길은 칸당 시간을 줄여 전체가 상한을 넘지 않는다', () => {
    const path = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const plan = movePlan(moved({ path, to: 10 }), 0)!;
    expect(plan.nodes).toEqual([0, ...path]);
    expect(plan.stepMs).toBeLessThan(HOP_STEP_MS);
    expect(plan.totalMs).toBeLessThanOrEqual(HOP_TOTAL_MAX_MS);
  });

  it('새 말은 참먹이에서 나타나 뛰어간다', () => {
    const plan = movePlan(moved({ path: [1, 2], to: 2 }), 'HOME')!;
    expect(plan.nodes).toEqual([0, 1, 2]);
    expect(plan.appear).toBe(true);
  });

  it('나면 마지막 칸 뒤 나기 자리로 빠진다', () => {
    const plan = movePlan(moved({ path: [19, 0], to: -1, result: 'GAE' }), 18)!;
    expect(plan.nodes).toEqual([18, 19, 0, -1]);
    expect(plan.points.at(-1)).toEqual(FINISH_XY);
    expect(plan.finish).toBe(true);
  });

  it('빽도·연날리기는 짧게 미끄러진다', () => {
    const back = movePlan(moved({ result: 'BACK_DO', path: [2], to: 2 }), 3)!;
    expect(back.kind).toBe('slide');
    expect(back.nodes).toEqual([3, 2]);
    expect(back.totalMs).toBe(SLIDE_MS);
    const kite = movePlan(moved({ card: 'YEONNALLIGI', path: [5], to: 5 }), 2)!;
    expect(kite.kind).toBe('slide');
    expect(kite.nodes).toEqual([2, 5]);
  });

  it('출발을 모르거나 이미 도착해 있으면(다시 그리기) 연출이 없다', () => {
    expect(movePlan(moved({}), null)).toBeNull();
    expect(movePlan(moved({ to: 5 }), 5)).toBeNull();
  });

  it('판 끝 붙잡기는 가장 긴 이동 연출보다 길다', () => {
    expect(END_HOLD_MS).toBeGreaterThan(HOP_TOTAL_MAX_MS);
  });

  it('moveFromOf — 이동 전 판에서 말의 자리', () => {
    const board: YutBoardView = { sides: [[at(0, 3), home(1)], []], totems: [] };
    expect(moveFromOf(board, 0, [0])).toBe(3);
    expect(moveFromOf(board, 0, [1])).toBe('HOME');
    expect(moveFromOf(board, 1, [0])).toBeNull();
  });

  it('cardSlides — 카드로 자리가 바뀐 판 위 말만', () => {
    const prev: YutBoardView = { sides: [[at(0, 3), home(1), at(2, 7)], [at(0, 12)]], totems: [] };
    const next: YutBoardView = { sides: [[at(0, 12), at(1, 5), at(2, 7)], [at(0, 3)]], totems: [] };
    const slides = cardSlides(prev, next);
    expect(slides.get('0/0')).toEqual({ from: 3, to: 12 });
    expect(slides.get('0/1')).toEqual({ from: 'HOME', to: 5 });
    expect(slides.has('0/2')).toBe(false);
    expect(slides.get('1/0')).toEqual({ from: 12, to: 3 });
  });
});

describe('YutBoard — 말 이동 연출 (D-378)', () => {
  const before: YutBoardView = { sides: [[at(0, 3), home(1)], [at(0, 5)]], totems: [] };
  const after: YutBoardView = { sides: [[at(0, 5), home(1)], [home(0)]], totems: [] };
  const base = { mySide: 0, pickable: [], selected: null, marks: [], trail: [], onStack: () => {} };

  it('뛰어가는 말은 path 순서대로 구간 겹을 쌓고(구간마다 늦게 시작), 도착 말뭉치는 그때까지 가려진다', () => {
    const move = moved({ path: [4, 5], to: 5, captured: [[1, 0]], board: after });
    const r = render(<YutBoard {...base} board={before} fxSeq={1} lastMove={null} />);
    r.rerender(<YutBoard {...base} board={after} fxSeq={2} lastMove={move} />);
    const traveler = r.container.querySelector('.ym-traveler')!;
    expect(traveler).not.toBeNull();
    expect(traveler.getAttribute('data-path')).toBe('3,4,5');
    const segs = [...traveler.querySelectorAll<SVGGElement>('.ym-hop-seg')];
    expect(segs.map((g) => g.getAttribute('data-node'))).toEqual(['4', '5']);
    expect(segs.map((g) => g.style.getPropertyValue('--ym-seg-delay'))).toEqual(['0ms', `${HOP_STEP_MS}ms`]);
    // 첫 구간은 출발(3번 칸)에서 다음 칸(4번)까지의 거리만큼 비켜 시작한다
    expect(segs[0].style.getPropertyValue('--ym-dy')).toBe(`${(NODE_XY[3][1] - NODE_XY[4][1]).toFixed(2)}px`);
    expect(traveler.querySelector('.ym-hop-arc')).not.toBeNull();
    // 도착 말뭉치는 가림 층 안(누를 수 있는 자리는 그대로), 잡힌 말은 도착 시각 뒤에 튕긴다
    expect(r.container.querySelector('.ym-stack .ym-arrive-gate')).not.toBeNull();
    expect((r.container.querySelector('.ym-ghost') as SVGGElement).style.getPropertyValue('--ym-total')).toBe(`${HOP_STEP_MS * 2}ms`);
  });

  it('다음 연출 이벤트가 오면 남은 연출 없이 제자리', () => {
    const move = moved({ path: [4, 5], to: 5, board: after });
    const r = render(<YutBoard {...base} board={before} fxSeq={1} lastMove={null} />);
    r.rerender(<YutBoard {...base} board={after} fxSeq={2} lastMove={move} />);
    r.rerender(<YutBoard {...base} board={after} fxSeq={3} lastMove={move} />);
    expect(r.container.querySelector('.ym-traveler')).toBeNull();
    expect(r.container.querySelector('.ym-arrive-gate')).toBeNull();
  });

  it('처음부터 도착해 있는 판(늦게 붙음·연출 끔)은 뛰지 않는다', () => {
    const move = moved({ path: [4, 5], to: 5, board: after });
    const r = render(<YutBoard {...base} board={after} fxSeq={2} lastMove={move} />);
    expect(r.container.querySelector('.ym-traveler')).toBeNull();
    r.rerender(<YutBoard {...base} board={after} fxSeq={2} lastMove={null} />);
    expect(r.container.querySelector('.ym-traveler')).toBeNull();
  });

  it('카드로 자리가 바뀐 말뭉치는 이전 자리에서 미끄러져 온다', () => {
    const next: YutBoardView = { sides: [[at(0, 12), home(1)], [at(0, 3)]], totems: [] };
    const r = render(<YutBoard {...base} board={before} fxSeq={1} />);
    const card = {
      seat: 0, card: 'NEOLTTWIGI' as const, targetSeat: null, node: null, handover: null, rethrow: null, rethrowSticks: null,
      sentHome: [], warded: [], throwsLeft: 1, results: [], board: next, handCounts: [0, 0],
    };
    r.rerender(<YutBoard {...base} board={next} fxSeq={2} lastCard={card} />);
    expect(r.container.querySelectorAll('.ym-stack .ym-slide-seg')).toHaveLength(2);
  });
});
