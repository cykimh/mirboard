import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { YutMadangTable } from './YutMadangTable';
import { useYutMadangStore } from './yutMadangStore';
import { CARD_TIER } from './yutMadangData';
import { useAuthStore } from '@/features/auth/authStore';
import type { ResyncEnvelope } from '@/types/stomp';
import type { YutBoardView, YutMadangPrivateView, YutMadangTableView, YutTurnView } from '@/types/yutmadang';

const sendAction = vi.fn((_a: Record<string, unknown>) => true);
const sendPreview = vi.fn((_a: Record<string, unknown>) => undefined);
const requestResync = vi.fn();
vi.mock('@/ws/useStompRoom', () => ({
  useStompRoom: () => ({
    connected: true,
    sendAction: (a: Record<string, unknown>) => sendAction(a),
    sendPreview: (a: Record<string, unknown>) => sendPreview(a),
    sendChat: vi.fn(),
    sendReaction: vi.fn(),
    sendVoice: vi.fn(),
    subscribeVoice: () => () => {},
    chatPanelOpenRef: { current: false },
    requestResync,
  }),
}));

const PLAYERS = [10, 20];
const home = (n: number) =>
  Array.from({ length: n }, (_, piece) => ({ piece, where: 'HOME' as const, node: -1, route: null, index: 0, charmed: false, hidden: false }));
const onBoard = (piece: number, node: number) => ({ piece, where: 'BOARD' as const, node, route: 'OUTER' as const, index: node, charmed: false, hidden: false });

function turn(over: Partial<YutTurnView> = {}): YutTurnView {
  return {
    seat: 0, no: 3, throwsLeft: 1, results: [], thrown: 0, cardUsed: false, bokTaken: false, jwibul: false, ogokbap: false,
    throwChoice: [], choiceSticks: [], bokPending: false, afterThrowWindow: false, ...over,
  };
}

function seed(view: Partial<YutMadangTableView>, priv: Partial<YutMadangPrivateView> = {}) {
  const board: YutBoardView = { sides: [[onBoard(0, 3), ...home(4).slice(1)], home(4)], totems: [] };
  const snap: ResyncEnvelope<YutMadangTableView, YutMadangPrivateView> = {
    roomId: 'r1',
    phase: 'PLAYING',
    eventSeq: 5,
    tableView: {
      phase: 'PLAYING', mode: 'SOLO', piecesPerSide: 4, firstSeat: 0,
      seats: [
        { seat: 0, side: 0, bot: false, out: false, handCount: 1, choosing: false },
        { seat: 1, side: 1, bot: true, out: false, handCount: 2, choosing: false },
      ],
      board, turn: turn(), handover: null, turnSeconds: 45, turnRemainingMs: 30000, draftRemainingMs: null, moves: [], result: null,
      ...view,
    },
    privateHand: { seat: 0, hand: ['BUJEOK'], offer: [], cardMoves: [], cardUses: [], ...priv },
  };
  act(() => {
    useYutMadangStore.getState().reset('r1');
    useYutMadangStore.getState().applySnapshot(snap);
  });
}

const renderTable = () =>
  render(<YutMadangTable roomId="r1" playerIds={PLAYERS} myUserId={10} usernames={{ 10: '가람', 20: '나래' }} turnSeconds={45} />);

describe('YutMadangTable (S3)', () => {
  beforeEach(() => {
    sendAction.mockClear();
    sendPreview.mockClear();
    useAuthStore.setState({ token: 't' } as never);
  });

  it('시작 카드 고르기 — 제시된 카드를 누르면 PICK_CARD', () => {
    seed({ phase: 'DRAFT', turn: null, draftRemainingMs: 15000 }, { offer: ['OGOKBAP', 'BUJEOK', 'KKACHI'], hand: [] });
    renderTable();
    const dialog = screen.getByRole('dialog', { name: '시작 카드 고르기' });
    fireEvent.click(within(dialog).getByRole('button', { name: /부적/ }));
    expect(sendAction).toHaveBeenCalledWith({ '@action': 'PICK_CARD', card: 'BUJEOK' });
  });

  it('내 차례 — [던지기]는 THROW, 남의 손은 장수만', () => {
    seed({});
    renderTable();
    fireEvent.click(screen.getByRole('button', { name: '던지기' }));
    expect(sendAction).toHaveBeenCalledWith({ '@action': 'THROW' });
    expect(screen.getAllByLabelText('카드 2장').length).toBeGreaterThan(0);
  });

  it('옮기기 — 말을 누르면 서버가 보낸 도착 표시가 뜨고, 누르면 MOVE', () => {
    seed(
      { turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1 }), moves: [{ piece: 0, result: 0, value: 'GAE', to: 5, card: null }, { piece: 1, result: 0, value: 'GAE', to: 2, card: null }] },
    );
    renderTable();
    expect(screen.getByText('옮길 말을 누르세요')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /걸의 말 1개/ }));
    const mark = screen.getByRole('button', { name: /모 — 개/ });
    fireEvent.click(mark);
    expect(sendAction).toHaveBeenCalledWith({ '@action': 'MOVE', piece: 0, result: 0, card: null });
  });

  it('카드 대상 — 부적을 누르면 내 말뭉치가 대상으로 뜨고, 누르면 USE_CARD', () => {
    seed({}, { cardUses: [{ card: 'BUJEOK', piece: 0, piece2: null, targetSide: null, targetPiece: null, node: null, targetSeat: null }] });
    renderTable();
    fireEvent.click(screen.getByRole('button', { name: /부적/ }));
    expect(screen.getByText('부적 — 대상을 고르세요')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /걸의 말 1개/ }));
    expect(sendAction).toHaveBeenCalledWith(expect.objectContaining({ '@action': 'USE_CARD', card: 'BUJEOK', piece: 0 }));
  });

  it('널뛰기 — 내 말뭉치를 고른 뒤 상대 말뭉치를 누르면 그 둘로 USE_CARD (D-373)', () => {
    const board: YutBoardView = { sides: [[onBoard(0, 3), ...home(4).slice(1)], [onBoard(0, 12), ...home(4).slice(1)]], totems: [] };
    seed(
      { board },
      {
        hand: ['NEOLTTWIGI'],
        cardUses: [{ card: 'NEOLTTWIGI', piece: 0, piece2: null, targetSide: 1, targetPiece: 0, node: null, targetSeat: null }],
      },
    );
    renderTable();
    fireEvent.click(screen.getByRole('button', { name: /널뛰기/ }));
    expect(screen.getByText('널뛰기 — 내 말뭉치를 고르세요')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /걸의 말 1개/ }));
    expect(screen.getByText('널뛰기 — 자리를 바꿀 상대 말뭉치를 고르세요')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /찌개의 말 1개/ }));
    expect(sendAction).toHaveBeenCalledWith(
      expect.objectContaining({ '@action': 'USE_CARD', card: 'NEOLTTWIGI', piece: 0, targetSide: 1, targetPiece: 0 }),
    );
  });

  it('카드에 계급 딱지가 붙는다 (D-373)', () => {
    seed({});
    renderTable();
    const card = screen.getByRole('button', { name: /부적/ });
    expect(within(card).getByText(CARD_TIER.BUJEOK)).toHaveClass('ym-card-tier');
  });

  it('남의 차례에는 던지기·도착 표시가 없다', () => {
    seed({ turn: turn({ seat: 1 }) });
    renderTable();
    expect(screen.queryByRole('button', { name: '던지기' })).toBeNull();
    expect(screen.getByText('나래 차례')).toBeInTheDocument();
  });
});
