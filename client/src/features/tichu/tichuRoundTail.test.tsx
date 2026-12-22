import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card, Hand, PrivateHand, TableView } from '@/types/tichu';
import { useCardAnimStore } from '@/features/theme/cardAnimStore';
import { useEffectStore } from './effectStore';
import { useTichuStore } from './tichuStore';
import { TICHU_ROUND_HOLD_MS, TICHU_ROUND_SWEEP_MS } from './tichuRoundTail';

/**
 * D-394 — 티츄 라운드의 마지막 패. 서버는 마지막 카드 → 1~3등 → 트릭 → 라운드 끝 → 다음 라운드를 4ms 안에 보낸다. 스토어는 바로 다음
 * 라운드가 되고, 게임판만 마지막 패를 보인 뒤 쓸어 가고 다음 분배로 넘어간다.
 */
const played: string[] = [];
const { sendAction } = vi.hoisted(() => ({ sendAction: vi.fn() }));
vi.mock('@/features/sound/tableSfx', async (orig) => ({
  ...(await orig<typeof import('@/features/sound/tableSfx')>()),
  playTableSfx: (cue: string) => {
    played.push(cue);
    return true;
  },
}));
vi.mock('@/ws/useStompRoom', () => ({
  useStompRoom: () => ({
    connected: true,
    sendAction,
    sendChat: vi.fn(),
    sendReaction: vi.fn(),
    sendVoice: vi.fn(),
    subscribeVoice: () => () => {},
    chatPanelOpenRef: { current: false },
  }),
}));
import { GameTable } from './GameTable';

const card = (rank: number): Card => ({ suit: 'JADE', rank, special: null });
const single = (rank: number): Hand => ({ type: 'SINGLE', cards: [card(rank)], rank, length: 1 });
const table = (over: Partial<TableView> = {}): TableView => ({
  phase: 'PLAYING',
  dealingCardCount: 14,
  readySeats: [],
  passingSubmittedSeats: [],
  currentTurnSeat: 2,
  handCounts: { 0: 2, 1: 0, 2: 1, 3: 0 },
  currentTop: null,
  currentTopSeat: -1,
  declarations: { 0: 'NONE', 1: 'NONE', 2: 'NONE', 3: 'NONE' },
  roundScores: {},
  matchScores: { A: 0, B: 0 },
  roundNumber: 1,
  finishingOrder: [1, 3],
  activeWishRank: null,
  completedRounds: [],
  ...over,
});
const store = () => useTichuStore.getState();
const ROUND = { teamAScore: 30, teamBScore: 70, firstFinisherSeat: 1, doubleVictory: false };
const hand: PrivateHand = { seat: 0, cards: [card(3), card(4)] };
const send = (type: string, payload: unknown) => store().applyEvent({ type, seq: 1, payload });
const lastPlay = () => {
  send('PLAYED', { seat: 2, hand: single(12) });
  send('PLAYER_FINISHED', { seat: 2, order: 3 });
  send('TRICK_TAKEN', { takerSeat: 2, trickPoints: 15 });
  send('ROUND_ENDED', { score: ROUND });
};
const dealing = (over: Partial<TableView> = {}) =>
  store().applySnapshot({
    tableView: table({
      phase: 'DEALING',
      dealingCardCount: 8,
      roundNumber: 2,
      finishingOrder: [],
      handCounts: { 0: 8, 1: 8, 2: 8, 3: 8 },
      completedRounds: [ROUND],
      currentTurnSeat: -1,
      ...over,
    }),
    privateHand: { seat: 0, cards: [card(5), card(6), card(7)] },
  });
const matchEnd = (winningTeam: 'A' | 'B') =>
  send('MATCH_ENDED', { winningTeam, finalScores: { A: 1000, B: 200 }, roundsPlayed: 5 });

beforeEach(() => {
  vi.useFakeTimers();
  played.length = 0;
  sendAction.mockClear();
  useCardAnimStore.setState({ enabled: true, forced: true });
  useEffectStore.getState().clear();
  useEffectStore.getState().clearArenaFx();
  store().reset('r-1');
  store().applySnapshot({ tableView: table(), privateHand: hand });
});
afterEach(() => vi.useRealTimers());

describe('스토어 — 지난 라운드 끝 모습(roundTail)', () => {
  it('마지막 패·가져간 좌석·점수가 더해지기 전 판을 남기고, 서버 상태는 바로 라운드 끝이다', () => {
    lastPlay();
    expect(store().tableView?.phase).toBe('ROUND_END');
    expect(store().tableView?.currentTop).toBeNull();
    const tail = store().roundTail!;
    expect(tail.table).toMatchObject({ phase: 'PLAYING', roundNumber: 1, currentTopSeat: 2, currentTurnSeat: -1 });
    expect(tail.table.currentTop?.cards).toEqual([card(12)]);
    expect(tail).toMatchObject({ takerSeat: 2, points: 15 });
    expect(tail.privateHand?.cards).toHaveLength(2);
    expect(tail.trickPlays).toHaveLength(1);
  });

  it('쓸어 가기 연출은 게임판이 마지막 패를 보인 뒤 낸다 — 라운드가 끝나는 트릭에서는 바로 내지 않는다', () => {
    lastPlay();
    expect(useEffectStore.getState().arenaFx).toEqual([]);
    // 두 사람이 같은 팀으로 먼저 나가도(더블 승리) 라운드가 끝난다
    store().applySnapshot({ tableView: table({ finishingOrder: [2], handCounts: { 0: 1, 1: 5, 2: 0, 3: 5 } }), privateHand: hand });
    send('PLAYED', { seat: 0, hand: single(3) });
    send('PLAYER_FINISHED', { seat: 0, order: 2 });
    send('TRICK_TAKEN', { takerSeat: 0, trickPoints: 0 });
    expect(useEffectStore.getState().arenaFx).toEqual([]);
  });

  it('내가 마지막에 낸 카드는 남긴 손패에 없다', () => {
    store().applySnapshot({ tableView: table({ currentTurnSeat: 0, finishingOrder: [1, 3], handCounts: { 0: 1, 1: 0, 2: 3, 3: 0 } }), privateHand: { seat: 0, cards: [card(4)] } });
    send('PLAYED', { seat: 0, hand: single(4) });
    send('PLAYER_FINISHED', { seat: 0, order: 3 });
    send('TRICK_TAKEN', { takerSeat: 0, trickPoints: 0 });
    send('ROUND_ENDED', { score: ROUND });
    expect(store().roundTail?.privateHand?.cards).toEqual([]);
  });

  it('다음 라운드 분배 스냅샷은 같은 값을 지키고, 그 뒤 단계·방 바뀜은 비운다', () => {
    lastPlay();
    const tail = store().roundTail;
    dealing();
    expect(store().roundTail).toBe(tail);
    dealing({ phase: 'PASSING' });
    expect(store().roundTail).toBeNull();
    lastPlay();
    store().reset('r-2');
    expect(store().roundTail).toBeNull();
  });
});

describe('게임판 — 마지막 패를 잠깐 더 보인다', () => {
  const mount = (over: Partial<Parameters<typeof GameTable>[0]> = {}) =>
    render(<GameTable roomId="r-1" playerIds={[10, 20, 30, 40]} myUserId={10} {...over} />);

  it('마지막 패 → 쓸어 감 → 다음 분배. 붙잡는 동안 다음 라운드 버튼은 없다', () => {
    const { container } = mount();
    act(() => {
      lastPlay();
      dealing();
    });
    expect(container.querySelector('.table-center-trick .tc-card, .table-center-trick .card-chip, .table-center-trick .hand-cards')).not.toBeNull();
    expect(container.querySelector('.scoreboard-round')?.textContent).toBe('R1');
    expect(container.querySelector('.round-ended')).toBeNull();
    expect(screen.queryByRole('button', { name: '선언 안 함 — 다음으로' })).toBeNull();
    act(() => vi.advanceTimersByTime(TICHU_ROUND_SWEEP_MS));
    expect(container.querySelector('.table-center-trick')).toBeNull();
    expect(useEffectStore.getState().arenaFx).toMatchObject([{ kind: 'TRICK_SWEEP', seat: 2, points: 15 }]);
    act(() => vi.advanceTimersByTime(TICHU_ROUND_HOLD_MS - TICHU_ROUND_SWEEP_MS));
    expect(container.querySelector('.scoreboard-round')?.textContent).toBe('R2');
    expect(screen.getByRole('button', { name: '선언 안 함 — 다음으로' })).toBeInTheDocument();
    expect(container.querySelector('.round-ended')).not.toBeNull();
  });

  it('연출을 끄면 쓸어 가지 않고 마지막 패만 두었다가 넘어간다(막히지 않는다)', () => {
    useCardAnimStore.setState({ enabled: false, forced: false });
    const { container } = mount();
    act(() => {
      lastPlay();
      dealing();
    });
    act(() => vi.advanceTimersByTime(TICHU_ROUND_HOLD_MS - 1));
    expect(container.querySelector('.table-center-trick')).not.toBeNull();
    expect(useEffectStore.getState().arenaFx).toEqual([]);
    act(() => vi.advanceTimersByTime(1));
    expect(container.querySelector('.scoreboard-round')?.textContent).toBe('R2');
  });

  it('판 끝 — 방이 먼저 끝난 것으로 와도 마지막 패를 보인 뒤 결과 카드와 승패음 하나', () => {
    const { container } = mount({ roomFinished: true });
    act(() => {
      lastPlay();
      matchEnd('B');
    });
    expect(container.querySelector('.match-ended')).toBeNull();
    expect(container.querySelector('.table-center-trick .hand-cards')).not.toBeNull();
    expect(played).toEqual([]);
    act(() => vi.advanceTimersByTime(TICHU_ROUND_HOLD_MS));
    expect(container.querySelector('.match-ended')).toHaveTextContent('졌어요');
    expect(container.querySelector('.match-ended')).toHaveTextContent('상대 팀 승리');
    expect(played).toEqual(['match.lose']);
    // 진 쪽에는 결과 카드를 덮는 연출이 없다
    expect(useEffectStore.getState().active?.kind).not.toBe('MATCH_VICTORY');
    expect(container.textContent).not.toContain('아쉽게 패배');
  });

  it('이기면 결과 카드와 함께 축하 — 제목을 덮는 글은 없다', () => {
    const { container } = mount();
    act(() => {
      lastPlay();
      matchEnd('A');
    });
    expect(container.querySelector('.tc-fx-victory')).toBeNull();
    act(() => vi.advanceTimersByTime(TICHU_ROUND_HOLD_MS));
    expect(played).toEqual(['match.win']);
    expect(container.querySelector('.match-ended')).toHaveTextContent('우리 팀 승리');
    expect(container.querySelectorAll('.tc-fx-lantern').length).toBeGreaterThan(1);
    expect(container.querySelector('.tc-fx-victory')?.textContent).toBe('');
  });

  it('탈주로 끝나면 붙잡을 패가 없어 바로', () => {
    const { container } = mount();
    act(() => void matchEnd('A'));
    expect(container.querySelector('.match-ended')).not.toBeNull();
    expect(played).toEqual(['match.win']);
  });

  it('결과 카드의 점수·표는 내 팀 기준 한국어, 관전자는 1팀·2팀(이름)', () => {
    store().applySnapshot({ tableView: table({ completedRounds: [ROUND] }), privateHand: { seat: 1, cards: [] } });
    const { container, unmount } = mount({ myUserId: 20 });
    act(() => void matchEnd('A'));
    let text = container.querySelector('.match-ended')!.textContent!;
    expect(text).toContain('상대 팀 승리');
    expect(text).toContain('우리 200 : 1000 상대');
    expect([...container.querySelectorAll('.score-history th')].map((x) => x.textContent)).toEqual(['R', '우리', '상대', '']);
    expect([...container.querySelectorAll('.score-history tbody tr:first-child td')].slice(1, 3).map((x) => x.textContent)).toEqual(['70', '30']);
    expect(text).not.toMatch(/Team/);
    unmount();
    store().reset('r-1');
    store().applySnapshot({ tableView: table({ completedRounds: [ROUND] }), privateHand: { seat: -1, cards: [] } });
    const spec = mount({ myUserId: 99, spectator: true, usernames: { 10: '가', 20: '나나', 30: '다', 40: '라' } });
    act(() => void matchEnd('B'));
    text = spec.container.querySelector('.match-ended')!.textContent!;
    expect(text).toContain('2팀(나나·라) 승리');
    expect(text).toContain('1팀 1000 : 200 2팀');
  });
});
