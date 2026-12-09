import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Card, Hand, TableView } from '@/types/tichu';
import { useTichuStore } from './tichuStore';
import {
  EMPTY_TRICK_LOG,
  reconcileTrickLog,
  seatTrickMarks,
  trickAfterPassed,
  trickAfterPlayed,
  trickAfterTaken,
  trickTrail,
} from './trickLog';
import { LastTrickNote, SeatTrickTag, TRAIL_SHOWN, TrickTrail } from './TrickHistory';
import { shortComboLabel } from './handType';
import { PASS_DIRECTIONS, passTargetSeat, viewPosOf } from './seatView';

/**
 * D-387 — 이번 트릭 이력. 서버 공개 뷰에는 맨 위 조합만 있어서, 이미 오는 공개 이벤트(PLAYED·PASSED·TRICK_TAKEN)를 순수 함수로
 * 모아 그린다. 순번 판정은 훅 몫(D-124)이라 여기서는 받은 순서를 그대로 믿는다.
 */
const n = (rank: number, suit: Card['suit'] = 'JADE'): Card => ({ suit, rank, special: null });
const single = (rank: number): Hand => ({ type: 'SINGLE', cards: [n(rank)], rank, length: 1 });
const pair = (rank: number): Hand => ({ type: 'PAIR', cards: [n(rank), n(rank, 'STAR')], rank, length: 2 });
const DOG: Hand = { type: 'SINGLE', cards: [{ suit: null, rank: 0, special: 'DOG' }], rank: 0, length: 1 };

function table(overrides: Partial<TableView> = {}): TableView {
  return {
    phase: 'PLAYING',
    dealingCardCount: 0,
    readySeats: [],
    passingSubmittedSeats: [],
    currentTurnSeat: 0,
    handCounts: { 0: 14, 1: 14, 2: 14, 3: 14 },
    currentTop: null,
    currentTopSeat: -1,
    declarations: { 0: 'NONE', 1: 'NONE', 2: 'NONE', 3: 'NONE' },
    roundScores: { A: 0, B: 0 },
    matchScores: { A: 0, B: 0 },
    roundNumber: 1,
    finishingOrder: [],
    activeWishRank: null,
    ...overrides,
  };
}

describe('trickLog — 순수 리듀서', () => {
  it('낸 조합·패스를 나온 순서대로 쌓고, 선(리드)이면 새로 시작한다', () => {
    let log = trickAfterPlayed(EMPTY_TRICK_LOG, 0, single(3), true);
    log = trickAfterPlayed(log, 1, single(7), false);
    log = trickAfterPassed(log, 2);
    expect(log.trickPlays.map((p) => [p.seat, p.hand?.rank ?? 'pass'])).toEqual([
      [0, 3],
      [1, 7],
      [2, 'pass'],
    ]);
    // TRICK_TAKEN 을 놓쳤어도 다음 선이 오면 지난 트릭 기록은 버린다.
    expect(trickAfterPlayed(log, 3, single(2), true).trickPlays).toHaveLength(1);
  });

  it('가져가면 이번 트릭을 비우고 직전 트릭 요약을 남긴다 — 조합 수는 패스를 빼고 센다', () => {
    let log = trickAfterPlayed(EMPTY_TRICK_LOG, 0, single(3), true);
    log = trickAfterPassed(log, 1);
    log = trickAfterPlayed(log, 2, single(9), false);
    const taken = trickAfterTaken(log, 2, 15);
    expect(taken.trickPlays).toEqual([]);
    expect(taken.lastTrick).toEqual({ takerSeat: 2, points: 15, plays: 2, dog: false });
  });

  it('개로 끝난 트릭은 따로 표시한다(점수 없이 선만 넘어간다)', () => {
    const log = trickAfterPlayed(EMPTY_TRICK_LOG, 0, DOG, true);
    expect(trickAfterTaken(log, 2, 0).lastTrick).toMatchObject({ takerSeat: 2, points: 0, dog: true });
  });

  it('앞서 나온 조합 줄은 맨 위 조합과 패스를 뺀다', () => {
    let log = trickAfterPlayed(EMPTY_TRICK_LOG, 0, single(3), true);
    log = trickAfterPassed(log, 1);
    log = trickAfterPlayed(log, 2, single(9), false);
    log = trickAfterPlayed(log, 3, single(12), false);
    log = trickAfterPassed(log, 0);
    expect(trickTrail(log.trickPlays).map((p) => [p.seat, p.hand.rank])).toEqual([
      [0, 3],
      [2, 9],
    ]);
  });

  it('좌석 표 — 맨 위는 top, 그 뒤 패스는 pass, 앞서 낸 조합은 beaten, 맨 위 전의 패스는 표시하지 않는다', () => {
    let log = trickAfterPlayed(EMPTY_TRICK_LOG, 0, single(3), true);
    log = trickAfterPassed(log, 1);
    log = trickAfterPlayed(log, 2, single(9), false);
    log = trickAfterPassed(log, 3);
    const marks = seatTrickMarks(log.trickPlays);
    expect(marks[0]).toMatchObject({ kind: 'beaten' });
    expect(marks[1]).toBeUndefined();
    expect(marks[2]).toMatchObject({ kind: 'top' });
    expect(marks[3]).toEqual({ kind: 'pass' });
    expect(seatTrickMarks([])).toEqual({});
  });

  it('스냅샷과 맞추기 — 맨 위가 같으면 이력을 지키고, 다르면 맨 위 하나로 다시 시작한다', () => {
    let log = trickAfterPlayed(EMPTY_TRICK_LOG, 0, single(3), true);
    log = trickAfterPlayed(log, 1, pair(7), false);
    log = { ...log, lastTrick: { takerSeat: 3, points: 10, plays: 1, dog: false } };

    const same = reconcileTrickLog(log, table({ currentTop: pair(7), currentTopSeat: 1 }));
    expect(same.trickPlays).toHaveLength(2);
    expect(same.lastTrick?.takerSeat).toBe(3);

    const moved = reconcileTrickLog(log, table({ currentTop: pair(9), currentTopSeat: 2 }));
    expect(moved.trickPlays).toEqual([{ seat: 2, hand: pair(9) }]);
    expect(moved.lastTrick).toBeNull();

    // 맨 위 조합이 없는데 기록이 남아 있으면 TRICK_TAKEN 을 놓친 것 — 전부 비운다.
    expect(reconcileTrickLog(log, table())).toEqual(EMPTY_TRICK_LOG);
    // 플레이 단계가 아니면(다음 라운드 딜) 이력이 없다.
    expect(reconcileTrickLog(log, table({ phase: 'DEALING' }))).toEqual(EMPTY_TRICK_LOG);
  });
});

describe('tichuStore — 공개 이벤트로 트릭 이력을 모은다', () => {
  const apply = (type: string, payload: unknown) => useTichuStore.getState().applyEvent({ type, payload });

  beforeEach(() => {
    useTichuStore.getState().reset('room-trick');
    useTichuStore.setState({ tableView: table() });
  });

  it('PLAYED·PASSED 가 쌓이고 TRICK_TAKEN 이 직전 트릭으로 넘긴다', () => {
    apply('PLAYED', { seat: 0, hand: single(3) });
    apply('PASSED', { seat: 1 });
    apply('PLAYED', { seat: 2, hand: single(9) });
    expect(useTichuStore.getState().trickPlays).toHaveLength(3);
    expect(useTichuStore.getState().tableView?.currentTopSeat).toBe(2);

    apply('TRICK_TAKEN', { takerSeat: 2, trickPoints: 10 });
    const s = useTichuStore.getState();
    expect(s.trickPlays).toEqual([]);
    expect(s.lastTrick).toMatchObject({ takerSeat: 2, points: 10, plays: 2 });
    expect(s.tableView?.currentTop).toBeNull();
    expect(s.tableView?.roundScores.A).toBe(10);
  });

  it('라운드가 끝나거나 방을 다시 열면 비운다', () => {
    apply('PLAYED', { seat: 0, hand: single(3) });
    apply('TRICK_TAKEN', { takerSeat: 0, trickPoints: 0 });
    apply('PLAYED', { seat: 0, hand: single(5) });
    apply('ROUND_ENDED', { score: { teamAScore: 100, teamBScore: 0, firstFinisherSeat: 0 } });
    expect(useTichuStore.getState().trickPlays).toEqual([]);
    expect(useTichuStore.getState().lastTrick).toBeNull();

    apply('PLAYED', { seat: 0, hand: single(5) });
    useTichuStore.getState().reset('room-next');
    expect(useTichuStore.getState().trickPlays).toEqual([]);
  });

  it('resync 스냅샷 — 맨 위가 기록과 같으면 이력이 남는다(화면 복귀·재연결)', () => {
    apply('PLAYED', { seat: 0, hand: single(3) });
    apply('PLAYED', { seat: 1, hand: single(8) });
    const snap = (view: TableView) =>
      useTichuStore.getState().applySnapshot({ tableView: view, privateHand: { seat: 0, cards: [] } });

    snap(table({ currentTop: single(8), currentTopSeat: 1 }));
    expect(useTichuStore.getState().trickPlays).toHaveLength(2);

    snap(table({ currentTop: single(11), currentTopSeat: 3 }));
    expect(useTichuStore.getState().trickPlays).toEqual([{ seat: 3, hand: single(11) }]);
  });
});

describe('이력 표시', () => {
  const nameOf = (seat: number) => ['나', '민수', '영희', '철수'][seat];

  it('짧은 조합 이름 — 싱글은 숫자만, 긴 조합은 장수', () => {
    expect(shortComboLabel('SINGLE', single(13).cards)).toBe('K');
    expect(shortComboLabel('SINGLE', DOG.cards)).toBe('개');
    expect(shortComboLabel('PAIR', pair(7).cards)).toBe('페어 7');
    expect(shortComboLabel('STRAIGHT', [3, 4, 5, 6, 7].map((r) => n(r)))).toBe('스트 5장');
  });

  it('앞서 나온 조합 줄 — 나온 순서대로, 우리/상대 색 표식, 넘치면 앞쪽을 +N 으로 접는다', () => {
    let log = EMPTY_TRICK_LOG;
    [3, 5, 7, 9, 11].forEach((rank, i) => {
      log = trickAfterPlayed(log, i % 4, single(rank), i === 0);
    });
    const { container } = render(<TrickTrail plays={log.trickPlays} mySeat={0} nameOf={nameOf} />);
    // 다섯 조합 중 맨 위(11)를 빼면 넷 — 셋만 보이고 하나는 접힌다.
    expect(container.querySelector('.tc-trail-more')?.textContent).toBe('+1');
    const items = [...container.querySelectorAll('.tc-trail-item')];
    expect(items).toHaveLength(TRAIL_SHOWN);
    expect(items.map((li) => li.textContent)).toEqual(['민수5', '영희7', '철수9']);
    expect(items[0].className).toContain('tc-them');
    expect(items[1].className).toContain('tc-us');
  });

  it('맨 위 조합뿐이면 줄을 그리지 않는다', () => {
    const log = trickAfterPlayed(EMPTY_TRICK_LOG, 1, single(3), true);
    const { container } = render(<TrickTrail plays={log.trickPlays} mySeat={0} nameOf={nameOf} />);
    expect(container.firstChild).toBeNull();
  });

  it('좌석 표 — 패스·맨 위·눌린 조합', () => {
    const { container, rerender } = render(<SeatTrickTag mark={{ kind: 'pass' }} />);
    expect(container.querySelector('.tc-seat-play-pass')?.textContent).toBe('패스');
    rerender(<SeatTrickTag mark={{ kind: 'top', hand: pair(7) }} />);
    expect(container.querySelector('.tc-seat-play-top')?.textContent).toBe('페어 7');
    rerender(<SeatTrickTag mark={{ kind: 'beaten', hand: single(4) }} />);
    expect(container.querySelector('.tc-seat-play-beaten')?.textContent).toBe('4');
    rerender(<SeatTrickTag mark={undefined} />);
    expect(container.firstChild).toBeNull();
  });

  it('직전 트릭 한 줄 — 가져간 사람과 점수, 개는 선만', () => {
    const { container, rerender } = render(
      <LastTrickNote last={{ takerSeat: 2, points: 25, plays: 3, dog: false }} mySeat={0} nameOf={nameOf} />,
    );
    const note = container.querySelector('.tc-last-trick');
    expect(note?.getAttribute('aria-label')).toBe('직전 트릭: 영희 +25점');
    expect(note?.querySelector('b')?.className).toBe('tc-us');
    rerender(<LastTrickNote last={{ takerSeat: 1, points: 0, plays: 1, dog: true }} mySeat={0} nameOf={nameOf} top />);
    expect(container.querySelector('.tc-last-trick-top')?.textContent).toContain('개 → 선');
    rerender(<LastTrickNote last={null} mySeat={0} nameOf={nameOf} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('패 넘기기 방향 (D-387)', () => {
  it('왼쪽 = +1 = 화면 왼쪽(e), 파트너 = +2 = 위(n), 오른쪽 = +3 = 화면 오른쪽(w)', () => {
    expect(PASS_DIRECTIONS).toEqual(['left', 'partner', 'right']);
    for (const mySeat of [0, 1, 2, 3]) {
      expect(viewPosOf(passTargetSeat('left', mySeat), mySeat)).toBe('e');
      expect(viewPosOf(passTargetSeat('partner', mySeat), mySeat)).toBe('n');
      expect(viewPosOf(passTargetSeat('right', mySeat), mySeat)).toBe('w');
    }
    expect(passTargetSeat('left', 3)).toBe(0);
    expect(passTargetSeat('right', 0)).toBe(3);
  });
});
