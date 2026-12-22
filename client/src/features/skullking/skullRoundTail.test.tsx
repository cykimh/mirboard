import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TableCueCall } from '@/features/sound/tableSfx';
import type { SeatView, SkullCard, SkullKingTableView } from '@/types/skullking';
import { useAuthStore } from '@/features/auth/authStore';
import { SkullKingTable } from './SkullKingTable';
import { SKULL_ROUND_HOLD_MS } from './skullFx';
import { useSkullKingStore } from './skullkingStore';

/**
 * D-394 — 라운드의 마지막 트릭. 서버는 마지막 카드 → 트릭 승자 → 라운드 끝 → 다음 라운드 예측을 1~2ms 안에 보낸다. 스토어는 바로 다음
 * 라운드가 되고, 게임판만 잠깐 지난 트릭을 보여 준다.
 */
const played: (TableCueCall | string)[] = [];
vi.mock('@/features/sound/tableSfx', async (orig) => ({
  ...(await orig<typeof import('@/features/sound/tableSfx')>()),
  playTableSfx: (cue: string) => {
    played.push(cue);
    return true;
  },
}));
const playChime = vi.fn();
vi.mock('@/features/sound/useSfx', async (orig) => ({
  ...(await orig<typeof import('@/features/sound/useSfx')>()),
  useSfx: () => ({ playChime, muted: false, toggleMute: vi.fn() }),
}));
vi.mock('@/ws/useStompRoom', () => ({
  useStompRoom: () => ({
    connected: true,
    sendAction: vi.fn(),
    sendChat: vi.fn(),
    sendReaction: vi.fn(),
    sendVoice: vi.fn(),
    subscribeVoice: () => () => {},
    chatPanelOpenRef: { current: false },
  }),
}));

const suit = (rank: number): SkullCard => ({ suit: 'GREEN', rank, special: null });
const seat = (n: number, over: Partial<SeatView> = {}): SeatView => ({ seat: n, handCount: 1, hasBid: true, bid: 1, tricksWon: 0, ...over });
const table = (over: Partial<SkullKingTableView> = {}): SkullKingTableView => ({
  phase: 'PLAYING',
  roundNumber: 1,
  handSize: 1,
  startSeat: 0,
  currentTurnSeat: 0,
  seats: [seat(0), seat(1), seat(2)],
  trick: [],
  cumulativeScores: { 0: 0, 1: 0, 2: 0 },
  desertedSeats: [],
  roundScores: {},
  completedRounds: [],
  ...over,
});
const store = () => useSkullKingStore.getState();
const snap = (t: SkullKingTableView, hand: SkullCard[] = [suit(9)]) =>
  store().applySnapshot({
    roomId: 'r-1',
    phase: t.phase,
    eventSeq: 1,
    tableView: t,
    privateHand: { seat: 0, hand, myBid: null },
    disconnectedSeats: [],
  });
const SCORES = {
  0: { bid: 1, won: 1, base: 20, bonus: 0 },
  1: { bid: 1, won: 0, base: -10, bonus: 0 },
  2: { bid: 1, won: 0, base: -10, bonus: 0 },
};
/** 마지막 트릭부터 라운드 끝까지 한꺼번에. */
const lastTrick = () => {
  store().applyEvent({ type: 'CARD_PLAYED', payload: { seat: 1, card: suit(4), declaredAs: null } });
  store().applyEvent({ type: 'CARD_PLAYED', payload: { seat: 2, card: suit(5), declaredAs: null } });
  store().applyEvent({ type: 'CARD_PLAYED', payload: { seat: 0, card: suit(9), declaredAs: null } });
  store().applyEvent({ type: 'TRICK_TAKEN', payload: { winnerSeat: 0, winningCard: suit(9) } });
  store().applyEvent({ type: 'ROUND_ENDED', payload: { roundNumber: 1, scores: SCORES, cumulativeScores: { 0: 20, 1: -10, 2: -10 } } });
};
const nextRound = () => store().applyEvent({ type: 'BIDDING_STARTED', payload: { roundNumber: 2, handSize: 2 } });
const matchEnd = (winners: number[]) =>
  store().applyEvent({ type: 'MATCH_ENDED', payload: { winners, finalScores: { 0: 20, 1: 30, 2: -10 }, roundsPlayed: 10 } });

describe('스토어 — 지난 라운드 끝 모습(roundTail)', () => {
  beforeEach(() => {
    store().reset('r-1');
    snap(table());
  });

  it('ROUND_ENDED 가 마지막 트릭·좌석·점수를 남기고, 서버 상태는 바로 다음 라운드다', () => {
    lastTrick();
    nextRound();
    expect(store().phase).toBe('BIDDING');
    expect(store().settledTrick).toBeNull();
    const tail = store().roundTail!;
    expect(tail.roundNumber).toBe(1);
    expect(tail.handSize).toBe(1);
    expect(tail.settled.cards.map((c) => c.seat)).toEqual([1, 2, 0]);
    expect(tail.settled.winnerSeat).toBe(0);
    expect(tail.seats.find((s) => s.seat === 0)).toMatchObject({ bid: 1, tricksWon: 1 });
    expect(tail.cumulativeScores[0]).toBe(0); // 점수가 더해지기 전
  });

  it('다음 라운드 예측 중의 resync 는 같은 값을 지키고(붙잡기가 늘거나 끊기지 않게), 그 밖의 스냅샷은 버린다', () => {
    lastTrick();
    nextRound();
    const tail = store().roundTail;
    snap(table({ phase: 'BIDDING', roundNumber: 2, handSize: 2 }));
    expect(store().roundTail).toBe(tail);
    snap(table({ phase: 'PLAYING', roundNumber: 2, handSize: 2 }));
    expect(store().roundTail).toBeNull();
  });

  it('플레이가 시작되거나 방이 바뀌면 비운다. 스냅샷만 받은 화면에는 없다', () => {
    expect(store().roundTail).toBeNull();
    snap(table({ phase: 'ROUND_END' }));
    expect(store().roundTail).toBeNull();
    snap(table());
    lastTrick();
    nextRound();
    store().applyEvent({ type: 'PLAYING_STARTED', payload: { leadSeat: 1 } });
    expect(store().roundTail).toBeNull();
    lastTrick();
    store().reset('r-2');
    expect(store().roundTail).toBeNull();
  });

  it('판 결과가 이벤트로 왔는지 안다 — 스냅샷으로 받은 결과는 아니다', () => {
    lastTrick();
    matchEnd([1]);
    expect(store().matchEndedFresh).toBe(true);
    const result = store().matchEnded;
    snap(table({ phase: 'ROUND_END', matchResult: result }));
    expect(store().matchEndedFresh).toBe(true); // 이미 이벤트로 받은 결과를 다시 확인했을 뿐
    store().reset('r-1');
    snap(table({ phase: 'ROUND_END', matchResult: result }));
    expect(store().matchEndedFresh).toBe(false);
  });
});

describe('게임판 — 마지막 트릭을 잠깐 더 보인다', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    played.length = 0;
    playChime.mockClear();
    useAuthStore.setState({ token: 'tok' } as never);
    store().reset('r-1');
    snap(table());
  });
  afterEach(() => vi.useRealTimers());
  const mount = (over: Partial<Parameters<typeof SkullKingTable>[0]> = {}) =>
    render(<SkullKingTable roomId="r-1" playerIds={[100, 101, 102]} myUserId={100} {...over} />);

  it(`라운드가 끝나도 ${SKULL_ROUND_HOLD_MS}ms 동안 마지막 트릭과 승자가 보이고, 그 뒤 예측 화면`, () => {
    const { container } = mount();
    act(() => {
      lastTrick();
      nextRound();
    });
    expect(container.querySelectorAll('.sk-trick-slot')).toHaveLength(3);
    expect(container.querySelector('.sk-trick-slot.won')).not.toBeNull();
    expect(screen.getByText(/라운드 1 \/ 10/)).toBeInTheDocument();
    expect(container.querySelector('.sk-bid')).toBeNull();
    expect(container.querySelector('.sk-round-result')).toBeNull();
    // 붙잡는 도중 다음 라운드 손패와 resync 가 와도 그대로
    act(() => snap(table({ phase: 'BIDDING', roundNumber: 2, handSize: 2, seats: [seat(0, { hasBid: false, bid: null })] }), [suit(1), suit(2)]));
    act(() => vi.advanceTimersByTime(SKULL_ROUND_HOLD_MS - 1));
    expect(container.querySelector('.sk-trick-slot.won')).not.toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(container.querySelector('.sk-trick-slot')).toBeNull();
    expect(container.querySelector('.sk-bid')).not.toBeNull();
    expect(screen.getByText(/라운드 2 \/ 10/)).toBeInTheDocument();
  });

  it('재접속으로 예측 중에 들어오면 붙잡지 않는다', () => {
    store().reset('r-1');
    const { container } = mount();
    act(() => snap(table({ phase: 'BIDDING', roundNumber: 2, handSize: 2 })));
    expect(container.querySelector('.sk-bid')).not.toBeNull();
  });

  it('판 끝 — 마지막 트릭을 보인 뒤 결과 카드와 승패음 하나. 카드 뒤에도 그 트릭이 남는다', () => {
    const { container } = mount({ roomFinished: true });
    act(() => {
      lastTrick();
      matchEnd([1]);
    });
    expect(container.querySelector('.sk-match-end')).toBeNull();
    expect(container.querySelector('.sk-trick-slot.won')).not.toBeNull();
    expect(played).toEqual([]);
    act(() => vi.advanceTimersByTime(SKULL_ROUND_HOLD_MS));
    expect(container.querySelector('.sk-match-end')).not.toBeNull();
    expect(container.querySelector('.sk-trick-slot.won')).not.toBeNull();
    expect(played).toEqual(['match.draw']); // 3인 이상 2위 이하는 조용한 마침음
    act(() => vi.advanceTimersByTime(3000));
    expect(played).toHaveLength(1);
  });

  it('탈주로 판이 끝나면 붙잡을 트릭이 없어 바로', () => {
    const { container } = mount();
    act(() => matchEnd([0]));
    expect(container.querySelector('.sk-match-end')).not.toBeNull();
    expect(played).toEqual(['match.win']);
  });

  it('금화 비·보물 상자는 1위에게만', () => {
    const { container } = mount();
    act(() => matchEnd([1]));
    expect(container.querySelector('.sk-fx-treasure')).toBeNull();
    act(() => {
      store().reset('r-1');
      snap(table());
    });
    act(() => matchEnd([0]));
    expect(container.querySelector('.sk-fx-treasure')).not.toBeNull();
  });

  it('내 차례가 되면 알림음 한 번, 메뉴에 효과음 끄기가 있다', () => {
    act(() => snap(table({ currentTurnSeat: 1 })));
    mount();
    expect(playChime).not.toHaveBeenCalled();
    act(() => void store().applyEvent({ type: 'TURN_CHANGED', payload: { currentTurnSeat: 0 } }));
    expect(playChime).toHaveBeenCalledTimes(1);
  });
});
