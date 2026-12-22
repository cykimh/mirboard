import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAPTURE_SHOW_MS, END_HOLD_MS, THROW_LINGER_MS, YutMadangTable } from './YutMadangTable';
import { yutMadangRoomSink } from './yutMadangRoomSink';
import { useYutMadangStore } from './yutMadangStore';
import { HOP_STEP_MS } from './yutMadangMotion';
import { useAuthStore } from '@/features/auth/authStore';
import { useCardAnimStore } from '@/features/theme/cardAnimStore';
import type { YutBoardView, YutMadangTableView, YutTurnView } from '@/types/yutmadang';

/** D-397 — 윷마당: 결과는 가락이 떨어진 뒤에, 승패음은 결과 카드와 함께, 잡기는 잡은 자리와 두 좌석에. */
const playTableSfx = vi.hoisted(() => vi.fn((..._a: unknown[]) => true));
vi.mock('@/features/sound/tableSfx', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/sound/tableSfx')>()),
  playTableSfx: (...a: unknown[]) => playTableSfx(...a),
  playCues: (cues: { cue: string }[]) => cues.forEach((c) => playTableSfx(c.cue)),
}));
const sendAction = vi.fn((_a: Record<string, unknown>) => true);
vi.mock('@/ws/useStompRoom', () => ({
  useStompRoom: () => ({
    connected: true,
    sendAction: (a: Record<string, unknown>) => sendAction(a),
    sendPreview: vi.fn(),
    sendChat: vi.fn(),
    sendReaction: vi.fn(),
    sendVoice: vi.fn(),
    subscribeVoice: () => () => {},
    chatPanelOpenRef: { current: false },
    requestResync: vi.fn(),
  }),
}));

const home = (n: number) =>
  Array.from({ length: n }, (_, piece) => ({ piece, where: 'HOME' as const, node: -1, route: null, index: 0, charmed: false, hidden: false }));
const at = (piece: number, node: number) => ({ piece, where: 'BOARD' as const, node, route: 'OUTER' as const, index: node, charmed: false, hidden: false });
const turn = (over: Partial<YutTurnView> = {}): YutTurnView => ({
  seat: 0, no: 3, throwsLeft: 1, results: [], thrown: 0, cardUsed: false, bokTaken: false, jwibul: false, ogokbap: false,
  throwChoice: [], choiceSticks: [], bokPending: false, afterThrowWindow: false, ...over,
});
const before: YutBoardView = { sides: [[at(0, 3), ...home(4).slice(1)], [at(0, 5), at(1, 5), ...home(4).slice(2)]], totems: [] };
const view = (over: Partial<YutMadangTableView> = {}): YutMadangTableView => ({
  phase: 'PLAYING', mode: 'SOLO', piecesPerSide: 4, firstSeat: 0,
  seats: [
    { seat: 0, side: 0, bot: false, out: false, handCount: 1, choosing: false },
    { seat: 1, side: 1, bot: true, out: false, handCount: 2, choosing: false },
  ],
  board: before, turn: turn(), handover: null, turnSeconds: 45, turnRemainingMs: 30000, draftRemainingMs: null, moves: [], result: null,
  ...over,
});
const snapshot = (over: Partial<YutMadangTableView> = {}) =>
  act(() =>
    yutMadangRoomSink.applySnapshot({
      roomId: 'r1', phase: 'PLAYING', eventSeq: 5, tableView: view(over),
      privateHand: { seat: 0, hand: [], offer: [], cardMoves: [], cardUses: [] }, disconnectedSeats: [], turnRemainingMs: null,
    } as never),
  );
let seq = 10;
const apply = (type: string, payload: unknown) => act(() => void yutMadangRoomSink.applyEvent({ type, seq: ++seq, payload }));
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const chips = () => within(screen.getByRole('group', { name: '남은 결과' }));
const status = () => document.querySelector('.ym-status')!;
const renderTable = (myUserId = 10) =>
  render(<YutMadangTable roomId="r1" playerIds={[10, 20]} myUserId={myUserId} usernames={{ 10: '가람', 20: '나래' }} turnSeconds={45} />);

beforeEach(() => {
  vi.useFakeTimers();
  playTableSfx.mockClear();
  sendAction.mockClear();
  useCardAnimStore.setState({ enabled: true, forced: false });
  useAuthStore.setState({ token: 't' } as never);
  useYutMadangStore.getState().reset('r1');
});
afterEach(() => {
  vi.useRealTimers();
  useCardAnimStore.setState({ enabled: true, forced: false });
});

describe('던진 결과는 가락이 떨어진 뒤에', () => {
  const mo = (results = ['MO']) => ({ seat: 0, sticks: 0, result: 'MO', forced: false, throwsLeft: 1, results });

  it('공중에 있는 동안은 앞 결과만 보이고 안내도 결과를 말하지 않는다 — 버튼은 바로 눌린다', async () => {
    snapshot({ turn: turn({ results: ['YUT'], thrown: 1 }) });
    renderTable();
    apply('YUT_THROWN', mo(['YUT', 'MO']));
    expect(chips().getByText('윷')).toBeInTheDocument();
    expect(chips().queryByText('모')).toBeNull();
    expect(status()).toHaveTextContent('윷이 떨어지는 중…');
    // 할 수 있는 일은 서버 상태를 따른다.
    fireEvent.click(screen.getByRole('button', { name: /^던지기/ }));
    expect(sendAction).toHaveBeenCalledWith({ '@action': 'THROW' });
    act(() => useYutMadangStore.getState().clearPending());
    await advance(700);
    expect(chips().queryByText('모')).toBeNull();
    await advance(300);
    expect(chips().getByText('모')).toBeInTheDocument();
    expect(status()).toHaveTextContent('한 번 더! 다시 던지세요');
  });

  it('낙도 떨어진 뒤에 말한다', async () => {
    snapshot();
    renderTable();
    apply('YUT_NAK', { seat: 0, throwsLeft: 1, results: [], power: 0.9 });
    expect(status()).not.toHaveTextContent('낙!');
    await advance(1000);
    expect(status()).toHaveTextContent('낙!');
  });

  it('곧바로 다음 일이 일어나거나, 연출을 껐거나, 스냅샷이면 붙잡지 않는다', () => {
    snapshot();
    const { unmount } = renderTable();
    apply('YUT_THROWN', { seat: 0, sticks: 3, result: 'GAE', forced: false, throwsLeft: 0, results: ['GAE'] });
    expect(chips().queryByText('개')).toBeNull();
    snapshot({ turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1 }) });
    expect(chips().getByText('개')).toBeInTheDocument();
    unmount();
    useCardAnimStore.setState({ enabled: false, forced: false });
    snapshot();
    renderTable();
    apply('YUT_THROWN', mo());
    expect(chips().getByText('모')).toBeInTheDocument();
  });
});

describe('봇처럼 떨어지기 전에 말을 옮겨도', () => {
  it('가락과 결과 도장은 조금 더 남고, 내가 던지면 바로 물러난다', async () => {
    const mat = () => document.querySelector('.ym-mat > .ym-sticks')!.getAttribute('aria-label');
    const gae = { seat: 1, sticks: 3, result: 'GAE', forced: false, throwsLeft: 0, results: ['GAE'] };
    const quick = async () => {
      snapshot({ turn: turn({ seat: 1 }) });
      apply('YUT_THROWN', gae);
      await advance(700);
      apply('TURN_STARTED', { seat: 0, turnNo: 4, board: before, handover: null, turnSeconds: 45 });
      expect(useYutMadangStore.getState().turn?.seat).toBe(0);
    };
    snapshot({ turn: turn({ seat: 1 }) });
    renderTable();
    await quick();
    expect(mat()).toBe('윷 결과 개');
    await advance(THROW_LINGER_MS - 700 - 50);
    expect(mat()).toBe('윷 결과 개');
    await advance(100);
    expect(mat()).not.toBe('윷 결과 개');
    await quick();
    fireEvent.click(screen.getByRole('button', { name: /^던지기/ }));
    expect(mat()).not.toBe('윷 결과 개');
  });
});

describe('잡기', () => {
  const captured = () => ({
    seat: 0, side: 0, pieces: [0], result: 'GAE', card: null, path: [4, 5], to: 5, captured: [[1, 0], [1, 1]], bok: false,
    throwsLeft: 1, results: [], board: { sides: [[at(0, 5), ...home(4).slice(1)], home(4)], totems: [] },
  });

  it('잡은 자리에 "잡았다!", 두 좌석에 표식 — 말이 닿을 때부터, 다음 일이 일어나도 잠시 남는다', async () => {
    snapshot({ turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1 }) });
    const { container } = renderTable();
    apply('PIECE_MOVED', captured());
    const note = container.querySelector<HTMLElement>('.ym-capture')!;
    expect(note).toHaveTextContent('잡았다!');
    expect(note).toHaveTextContent('나래 말 2개');
    expect(note.style.getPropertyValue('--ym-arrive')).toBe(`${HOP_STEP_MS * 2}ms`);
    const seats = container.querySelectorAll('.ym-seat');
    expect(seats[0].querySelector('.ym-seat-capture')).toHaveTextContent('잡음');
    expect(seats[1].querySelector('.ym-seat-capture')).toHaveTextContent('잡힘');
    apply('YUT_THROWN', { seat: 0, sticks: 3, result: 'GAE', forced: false, throwsLeft: 0, results: ['GAE'] });
    expect(container.querySelector('.ym-capture')).not.toBeNull();
    await advance(HOP_STEP_MS * 2 + CAPTURE_SHOW_MS + 20);
    expect(container.querySelector('.ym-capture')).toBeNull();
    expect(container.querySelector('.ym-seat-capture')).toBeNull();
  });

  it('내 말이 잡히면 "잡혔다!", 스냅샷이 오면 걷는다', () => {
    snapshot({ turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1 }) });
    const { container } = renderTable(20);
    apply('PIECE_MOVED', captured());
    const note = container.querySelector('.ym-capture')!;
    expect(note).toHaveTextContent('잡혔다!');
    expect(note).toHaveTextContent('가람');
    expect(note).toHaveClass('ym-capture-lost');
    snapshot();
    expect(container.querySelector('.ym-capture')).toBeNull();
  });

  it('잡지 않은 이동에는 없다', () => {
    snapshot({ turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1 }) });
    const { container } = renderTable();
    apply('PIECE_MOVED', { ...captured(), captured: [] });
    expect(container.querySelector('.ym-capture')).toBeNull();
  });
});

describe('판 끝 소리', () => {
  const result = {
    reason: 'FINISHED',
    winnerSide: 1,
    standings: [
      { seat: 0, side: 0, rank: 2, finished: 1, out: false },
      { seat: 1, side: 1, rank: 1, finished: 4, out: false },
    ],
  };
  const cues = () => playTableSfx.mock.calls.map((c) => c[0]).filter((c) => String(c).startsWith('match.'));

  it('진 소리는 결과 카드가 뜰 때 한 번 — 스냅샷이면 조용', async () => {
    snapshot();
    const { unmount } = renderTable();
    apply('MATCH_ENDED', { result });
    await advance(END_HOLD_MS - 100);
    expect(cues()).toEqual([]);
    await advance(200);
    expect(cues()).toEqual(['match.lose']);
    unmount();
    playTableSfx.mockClear();
    snapshot({ phase: 'ENDED', turn: null, result: result as never });
    renderTable();
    await advance(3000);
    expect(cues()).toEqual([]);
  });
});
