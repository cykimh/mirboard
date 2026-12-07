import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SHAKE_HOLD_MS, YutMadangTable } from './YutMadangTable';
import { useYutMadangStore } from './yutMadangStore';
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

/** 내 손의 카드를 눌러 설명 창을 열고 [쓰기]를 누른다(D-379). */
function playFromHand(name: RegExp) {
  fireEvent.click(within(document.querySelector('.ym-hand') as HTMLElement).getByRole('button', { name }));
  fireEvent.click(within(screen.getByRole('dialog', { name: /카드$/ })).getByRole('button', { name: '쓰기' }));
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

  it('내 차례 — [던지기]는 THROW', () => {
    seed({});
    renderTable();
    fireEvent.click(screen.getByRole('button', { name: '던지기, 1번 남음' }));
    expect(sendAction).toHaveBeenCalledWith({ '@action': 'THROW' });
  });

  it('남의 손은 장수 + 장마다 갈래(색·글자) — 이름은 없다 (D-379)', () => {
    seed({
      seats: [
        { seat: 0, side: 0, bot: false, out: false, handCount: 1, choosing: false, handGroups: ['GUARD'] },
        { seat: 1, side: 1, bot: true, out: false, handCount: 2, choosing: false, handGroups: ['THROW', 'BLOCK'] },
      ],
    });
    const { container } = renderTable();
    const backs = screen.getByLabelText('카드 2장 — 던지기·방해');
    const chips = [...backs.querySelectorAll('.ym-card-back')];
    expect(chips.map((c) => c.textContent)).toEqual(['던지기', '방해']);
    expect(chips[0]).toHaveClass('ym-card-g-throw');
    expect(chips[1]).toHaveClass('ym-card-g-block');
    // 내 이름표도 같은 꼴
    expect(within(container.querySelectorAll('.ym-seat')[0] as HTMLElement).getByLabelText('카드 1장 — 지키기')).toBeInTheDocument();
  });

  it('갈래를 모르면(구 서버) 뒷면 장수만', () => {
    seed({});
    renderTable();
    expect(screen.getByLabelText('카드 2장').querySelectorAll('.ym-card-back')).toHaveLength(2);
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

  it('카드 대상 — 부적 설명 창의 [쓰기]를 누르면 내 말뭉치가 대상으로 뜨고, 누르면 USE_CARD', () => {
    seed({}, { cardUses: [{ card: 'BUJEOK', piece: 0, piece2: null, targetSide: null, targetPiece: null, node: null, targetSeat: null }] });
    renderTable();
    playFromHand(/부적/);
    expect(screen.queryByRole('dialog', { name: '부적 카드' })).toBeNull();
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
    playFromHand(/널뛰기/);
    expect(screen.getByText('널뛰기 — 내 말뭉치를 고르세요')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /걸의 말 1개/ }));
    expect(screen.getByText('널뛰기 — 자리를 바꿀 상대 말뭉치를 고르세요')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /찌개의 말 1개/ }));
    expect(sendAction).toHaveBeenCalledWith(
      expect.objectContaining({ '@action': 'USE_CARD', card: 'NEOLTTWIGI', piece: 0, targetSide: 1, targetPiece: 0 }),
    );
  });

  it('손의 카드 앞면은 이름 + 갈래만 — 계급·쓰는 때·설명 없음 (D-379)', () => {
    seed({});
    const { container } = renderTable();
    const card = within(container.querySelector('.ym-hand') as HTMLElement).getByRole('button', { name: /부적/ });
    expect(card).toHaveTextContent('부적');
    expect(within(card).getByText('지키기')).toHaveClass('ym-card-group');
    expect(card.querySelector('.ym-card-text, .ym-card-timing, .ym-card-tier')).toBeNull();
    expect(container.querySelector('[class*="ym-tier"]')).toBeNull();
  });

  it('카드를 누르기만 해서는 아무것도 보내지 않는다 — 설명 창(이름·갈래·때·설명)이 뜨고 [×]·바깥·Esc 로 닫힌다', () => {
    seed({}, { cardUses: [{ card: 'BUJEOK', piece: null, piece2: null, targetSide: null, targetPiece: null, node: null, targetSeat: null }] });
    const { container } = renderTable();
    const open = () => fireEvent.click(within(container.querySelector('.ym-hand') as HTMLElement).getByRole('button', { name: /부적/ }));
    open();
    const dialog = screen.getByRole('dialog', { name: '부적 카드' });
    expect(dialog).toHaveTextContent('지키기');
    expect(dialog).toHaveTextContent('던지기 전');
    expect(dialog).toHaveTextContent('내 말뭉치 하나가 내 다음 차례까지 잡히지 않아요.');
    expect(sendAction).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('dialog', { name: '부적 카드' })).toBeNull();
    open();
    fireEvent.click(screen.getByTestId('ym-card-backdrop'));
    expect(screen.queryByRole('dialog', { name: '부적 카드' })).toBeNull();
    open();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '부적 카드' })).toBeNull();
    expect(sendAction).not.toHaveBeenCalled();
    // 대상이 필요 없는 카드는 [쓰기]가 바로 USE_CARD
    open();
    fireEvent.click(within(screen.getByRole('dialog', { name: '부적 카드' })).getByRole('button', { name: '쓰기' }));
    expect(sendAction).toHaveBeenCalledWith(expect.objectContaining({ '@action': 'USE_CARD', card: 'BUJEOK' }));
  });

  it('쓸 수 없으면 [쓰기]가 꺼지고 까닭 한 줄 — 던진 뒤의 "던지기 전" 카드', () => {
    seed({ turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1, afterThrowWindow: true }) });
    const { container } = renderTable();
    fireEvent.click(within(container.querySelector('.ym-hand') as HTMLElement).getByRole('button', { name: /부적/ }));
    const dialog = screen.getByRole('dialog', { name: '부적 카드' });
    expect(within(dialog).getByRole('button', { name: '쓰기' })).toBeDisabled();
    expect(dialog).toHaveTextContent('내 차례에 던지기 전에 써요');
  });

  it('남의 차례에도 설명은 볼 수 있지만 [쓰기]는 꺼져 있다', () => {
    seed({ turn: turn({ seat: 1 }) });
    const { container } = renderTable();
    fireEvent.click(within(container.querySelector('.ym-hand') as HTMLElement).getByRole('button', { name: /부적/ }));
    expect(within(screen.getByRole('dialog', { name: '부적 카드' })).getByRole('button', { name: '쓰기' })).toBeDisabled();
  });

  it('붙여 쓰는 카드(옮길 때)는 [쓰기]가 말 고르기 안내로 간다', () => {
    seed(
      { turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1, afterThrowWindow: true }), moves: [{ piece: 0, result: 0, value: 'GAE', to: 5, card: null }] },
      { hand: ['JIREUMGIL'], cardMoves: [{ piece: 0, result: 0, value: 'GAE', to: 22, card: 'JIREUMGIL' }] },
    );
    renderTable();
    playFromHand(/지름길 열쇠/);
    expect(sendAction).not.toHaveBeenCalled();
    expect(screen.getByText(/말을 고르면 지름길 열쇠/)).toBeInTheDocument();
  });

  it('시작·복 칸 고르기 창의 카드는 견줘 고르게 설명까지 보인다', () => {
    seed({ phase: 'DRAFT', turn: null, draftRemainingMs: 15000 }, { offer: ['OGOKBAP', 'BUJEOK', 'KKACHI'], hand: [] });
    renderTable();
    const dialog = screen.getByRole('dialog', { name: '시작 카드 고르기' });
    expect(dialog.querySelectorAll('.ym-card-text')).toHaveLength(3);
    expect(dialog).toHaveTextContent('상대 한 사람의 카드 1장을 무작위로 버리게 해요.');
  });

  it('D-378 — 대기 말은 멍석 트레이에 있고 [새 말 내기] 버튼은 없다. 누르면 갈 곳이 뜨고, 그 표시를 누르면 MOVE', () => {
    seed({
      turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1 }),
      moves: [{ piece: 0, result: 0, value: 'GAE', to: 5, card: null }, { piece: 1, result: 0, value: 'GAE', to: 2, card: null }],
    });
    const { container } = renderTable();
    expect(screen.queryByRole('button', { name: '새 말 내기' })).toBeNull();
    const tray = screen.getByRole('button', { name: '대기 말 3개 — 새 말 내기' });
    expect(tray.closest('.ym-mat > .ym-tray')).not.toBeNull();
    // 판의 말 그림(편 무늬)을 개수만큼
    expect(tray.querySelectorAll('.ym-piece')).toHaveLength(3);
    expect(tray.querySelectorAll('.ym-pick-ring')).toHaveLength(3);
    expect(tray).toHaveAttribute('aria-pressed', 'false');
    // 대기 말은 판의 누를 수 있는 말뭉치가 아니다
    expect(container.querySelectorAll('.ym-board .ym-stack-pickable')).toHaveLength(1);

    fireEvent.click(tray);
    expect(tray).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('갈 곳을 누르세요')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '개 — 개' }));
    expect(sendAction).toHaveBeenCalledWith({ '@action': 'MOVE', piece: 1, result: 0, card: null });
  });

  it('D-378 — 대기 말을 다시 누르면 고르기가 풀린다(키보드로도 누를 수 있는 버튼)', () => {
    seed({
      turn: turn({ throwsLeft: 0, results: ['DO'], thrown: 1 }),
      moves: [{ piece: 1, result: 0, value: 'DO', to: 1, card: null }],
    });
    renderTable();
    const tray = screen.getByRole('button', { name: /새 말 내기/ });
    expect(tray.tagName).toBe('BUTTON');
    fireEvent.click(tray);
    expect(screen.getByRole('button', { name: '도 — 도' })).toBeInTheDocument();
    fireEvent.click(tray);
    expect(tray).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: '도 — 도' })).toBeNull();
  });

  it('D-378 — 대기 말이 갈 수 없거나 남의 차례·관전이면 트레이는 그림만(누름 없음)', () => {
    seed({ turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1 }), moves: [{ piece: 0, result: 0, value: 'GAE', to: 5, card: null }] });
    let r = renderTable();
    expect(screen.queryByRole('button', { name: /새 말 내기/ })).toBeNull();
    expect(screen.getByRole('img', { name: '대기 말 3개' })).toBeInTheDocument();
    r.unmount();

    seed({ turn: turn({ seat: 1 }) });
    r = renderTable();
    expect(screen.queryByRole('button', { name: /새 말 내기/ })).toBeNull();
    expect(screen.getByRole('img', { name: '대기 말 3개' })).toBeInTheDocument();
    r.unmount();

    // 관전자 — 차례인 편(좌석 0 = 붉은 편)의 대기 말을 보여 준다
    seed({});
    render(<YutMadangTable roomId="r1" playerIds={PLAYERS} myUserId={99} spectator usernames={{ 10: '가람', 20: '나래' }} turnSeconds={45} />);
    expect(screen.getByRole('img', { name: '대기 말 3개' }).querySelector('.ym-side-red')).not.toBeNull();
  });

  it('D-378 — 대기 말이 카드 대상이면 트레이에서 고른다', () => {
    seed({}, { hand: ['BUJEOK'], cardUses: [
      { card: 'BUJEOK', piece: 0, piece2: null, targetSide: null, targetPiece: null, node: null, targetSeat: null },
      { card: 'BUJEOK', piece: 1, piece2: null, targetSide: null, targetPiece: null, node: null, targetSeat: null },
    ] });
    renderTable();
    playFromHand(/부적/);
    fireEvent.click(screen.getByRole('button', { name: '대기 말 3개 — 부적 대상' }));
    expect(sendAction).toHaveBeenCalledWith(expect.objectContaining({ '@action': 'USE_CARD', card: 'BUJEOK', piece: 1 }));
  });

  it('남의 차례에는 던지기가 흐리게 눌리지 않고(D-377), 도착 표시가 없다', () => {
    seed({ turn: turn({ seat: 1 }) });
    renderTable();
    const btn = screen.getByRole('button', { name: '던지기, 0번 남음' });
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    fireEvent.pointerDown(btn);
    fireEvent.pointerUp(btn);
    fireEvent.click(btn);
    expect(sendAction).not.toHaveBeenCalled();
    expect(screen.getByText('나래 차례')).toBeInTheDocument();
  });
});

/**
 * D-370 — 판 위치 고정. jsdom 은 크기를 재지 못하므로 "흐름에 놓이는 구조"가 상태와 무관하게 같은지를 본다:
 * 좌석 카드는 흐름 안 두 줄(이름 줄·말 줄)과 오른쪽 고정 자리 하나, 멍석은 가락 칸·결과 줄·버튼 자리, 손은 늘 두 칸.
 * 높이 자체는 31 의 고정 높이 규칙(`yutmadangLayout.test`)이 지킨다.
 */
function layoutSignature(container: HTMLElement) {
  const seats = [...container.querySelectorAll('.ym-seat')].map((li) => {
    const inFlow = [...li.children].filter((c) => c.matches('.ym-seat-top, .ym-seat-info'));
    return {
      rows: inFlow.map((c) => c.className),
      slots: li.querySelectorAll(':scope > .ym-seat-top > .ym-seat-slot').length,
      // 흐름 안 두 줄 말고는 전부 겹침 층(내보내기·카드 대상·채팅)만 와야 한다
      extra: [...li.children].filter((c) => !c.matches('.ym-seat-top, .ym-seat-info, .ym-seat-kick, .ym-target-seat, .ym-seat-chat')).length,
    };
  });
  const mat = container.querySelector('.ym-mat')!;
  return {
    seats,
    mat: [...mat.children].map((c) => c.className.split(' ')[0]),
    hand: [...container.querySelectorAll('.ym-hand > *')].length,
    status: container.querySelectorAll('.ym-status').length,
  };
}

describe('YutMadangTable — 자리 고정 (D-370)', () => {
  beforeEach(() => {
    sendAction.mockClear();
    useAuthStore.setState({ token: 't' } as never);
  });

  it('내 차례·남의 차례·옮기기·카드 대상에서 좌석·멍석·손의 흐름 구조가 같다', () => {
    const shots: ReturnType<typeof layoutSignature>[] = [];
    const take = () => {
      const { container, unmount } = renderTable();
      shots.push(layoutSignature(container));
      unmount();
    };
    seed({}); // 내 차례(던지기 전)
    take();
    seed({ turn: turn({ seat: 1 }) }); // 남의 차례
    take();
    seed({ turn: turn({ throwsLeft: 0, results: ['GAE', 'YUT', 'MO'], thrown: 3 }), moves: [{ piece: 0, result: 0, value: 'GAE', to: 5, card: null }] });
    take(); // 옮기기
    seed({}, { cardUses: [{ card: 'BUJEOK', piece: 0, piece2: null, targetSide: null, targetPiece: null, node: null, targetSeat: null }] });
    {
      const { container, unmount } = renderTable();
      playFromHand(/부적/);
      expect(screen.getByText('부적 — 대상을 고르세요')).toBeInTheDocument();
      shots.push(layoutSignature(container)); // 카드 대상 고르기
      unmount();
    }
    expect(shots[0].seats).toHaveLength(2);
    for (const seat of shots[0].seats) {
      expect(seat.rows).toEqual(['ym-seat-top', 'ym-seat-info']);
      expect(seat.slots).toBe(1);
      expect(seat.extra).toBe(0);
    }
    // 대기 말 트레이(D-378)는 늘 같은 자리의 겹침 층(절대 위치 — yutmadangLayout.test)
    expect(shots[0].mat).toEqual(['ym-sticks', 'ym-results', 'ym-actions', 'ym-throw', 'ym-tray']);
    expect(shots[0].hand).toBe(2);
    for (const s of shots.slice(1)) expect(s).toEqual(shots[0]);
  });

  it('차례 시계는 차례인 좌석의 이름 줄 고정 자리에만 있다', () => {
    seed({ turn: turn({ seat: 1 }) });
    const { container } = renderTable();
    const timers = screen.getAllByRole('timer');
    expect(timers).toHaveLength(1);
    expect(timers[0].closest('.ym-seat-slot')).not.toBeNull();
    expect(timers[0].closest('.ym-seat')).toBe(container.querySelectorAll('.ym-seat')[1]);
  });

  it('끊긴 좌석의 내보내기·카드 대상 버튼은 겹침 층이다', () => {
    seed({});
    act(() => useYutMadangStore.setState({ disconnectedSeats: new Set([1]) }));
    const onKick = vi.fn();
    const { container } = render(
      <YutMadangTable roomId="r1" playerIds={PLAYERS} myUserId={10} usernames={{ 10: '가람', 20: '나래' }} turnSeconds={45} onKick={onKick} />,
    );
    const kick = screen.getByRole('button', { name: '내보내기' });
    expect(kick).toHaveClass('ym-seat-kick');
    expect(within(container.querySelectorAll('.ym-seat')[1] as HTMLElement).getByText('끊김').closest('.ym-seat-slot')).not.toBeNull();
    expect(layoutSignature(container).seats[1].extra).toBe(0);
  });

  it('손은 늘 두 칸 — 0장이면 빈 칸 둘(첫 칸에 안내), 1장이면 카드 + 빈 칸, 2장이면 카드 둘', () => {
    seed({}, { hand: [] });
    let r = renderTable();
    expect(r.container.querySelectorAll('.ym-hand > .ym-card-slot')).toHaveLength(2);
    expect(screen.getByText(/카드가 없어요/)).toBeInTheDocument();
    r.unmount();

    seed({}, { hand: ['BUJEOK'] });
    r = renderTable();
    expect(r.container.querySelectorAll('.ym-hand > .ym-card')).toHaveLength(1);
    expect(r.container.querySelectorAll('.ym-hand > .ym-card-slot')).toHaveLength(1);
    r.unmount();

    seed({}, { hand: ['BUJEOK', 'KKACHI'] });
    r = renderTable();
    expect(r.container.querySelectorAll('.ym-hand > .ym-card')).toHaveLength(2);
    expect(r.container.querySelectorAll('.ym-hand > .ym-card-slot')).toHaveLength(0);
    r.unmount();
  });

  it('던지고 답을 기다리는 동안 가락이 들린 채 기다리고(도장 없음), 답이 오면 풀린다', () => {
    seed({});
    const { container } = renderTable();
    expect(container.querySelector('.ym-sticks-waiting')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '던지기, 1번 남음' }));
    expect(container.querySelector('.ym-mat > .ym-sticks')).toHaveClass('ym-sticks-waiting');
    expect(container.querySelector('.ym-sticks-result')).toBeNull();
    act(() => useYutMadangStore.getState().clearPending());
    expect(container.querySelector('.ym-sticks-waiting')).toBeNull();
  });

  it('[던지기] 버튼의 이름은 "던지기" 그대로(안내 글은 보조기기에서 감춤), 안내 줄은 한 줄 글', () => {
    seed({});
    renderTable();
    expect(screen.getByRole('button', { name: '던지기, 1번 남음' })).toBeInTheDocument();
    expect(screen.getByText('내 차례 — 윷을 던지세요')).toHaveAttribute('title', '내 차례 — 윷을 던지세요');
  });
});

describe('YutMadangTable — 던지기 버튼 (D-377)', () => {
  beforeEach(() => {
    sendAction.mockClear();
    sendPreview.mockClear();
    useAuthStore.setState({ token: 't' } as never);
  });

  it('남은 던지기 수가 둥근 숫자와 이름에 같이 나온다', () => {
    seed({ turn: turn({ throwsLeft: 2 }) });
    const { container } = renderTable();
    const btn = screen.getByRole('button', { name: '던지기, 2번 남음' });
    expect(btn).not.toHaveAttribute('aria-disabled');
    expect(btn.querySelector('.ym-throw-left')).toHaveTextContent('2');
    expect(container.querySelector('.ym-mat')).toHaveClass('ym-mat-throw');
  });

  it('옮기는 동안(던질 수 없음)에도 같은 자리에 흐리게 남는다', () => {
    seed({ turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1 }), moves: [{ piece: 0, result: 0, value: 'GAE', to: 5, card: null }] });
    renderTable();
    const btn = screen.getByRole('button', { name: '던지기, 0번 남음' });
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(btn);
    expect(sendAction).not.toHaveBeenCalled();
  });

  it('던지면 답을 기다리는 동안 "던지는 중…" + 흐리게, 답이 오면 "던지기"', () => {
    seed({});
    renderTable();
    const btn = screen.getByRole('button', { name: '던지기, 1번 남음' });
    expect(btn).toHaveTextContent('던지기');
    fireEvent.pointerDown(btn);
    fireEvent.pointerUp(btn);
    fireEvent.click(btn); // 떼기가 이미 던졌다 — 뒤따르는 click 은 삼킨다
    expect(sendAction).toHaveBeenCalledTimes(1);
    expect(btn).toHaveTextContent('던지는 중…');
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    expect(btn).toHaveClass('ym-throw-pending');
    act(() => useYutMadangStore.getState().clearPending());
    expect(btn).toHaveTextContent('던지기');
    expect(btn).not.toHaveAttribute('aria-disabled');
  });

  it('꾹 누르면 "흔드는 중…", 떼는 순간 한 번 던진다', () => {
    vi.useFakeTimers();
    try {
      seed({});
      renderTable();
      const btn = screen.getByRole('button', { name: '던지기, 1번 남음' });
      fireEvent.pointerDown(btn);
      act(() => {
        vi.advanceTimersByTime(SHAKE_HOLD_MS + 50);
      });
      expect(btn).toHaveTextContent('흔드는 중…');
      expect(btn).toHaveClass('ym-throw-shaking');
      expect(sendPreview).toHaveBeenCalledWith(expect.objectContaining({ '@action': 'SHAKE', shaking: true }));
      expect(sendAction).not.toHaveBeenCalled();
      fireEvent.pointerUp(btn);
      fireEvent.click(btn);
      expect(sendAction).toHaveBeenCalledTimes(1);
      expect(sendAction).toHaveBeenCalledWith({ '@action': 'THROW' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('관전자에게는 던지기 버튼도 그 줄도 없다', () => {
    seed({});
    const { container } = render(
      <YutMadangTable roomId="r1" playerIds={PLAYERS} myUserId={99} usernames={{ 10: '가람', 20: '나래' }} turnSeconds={45} spectator />,
    );
    expect(screen.queryByRole('button', { name: /^던지기/ })).toBeNull();
    expect(container.querySelector('.ym-mat')).not.toHaveClass('ym-mat-throw');
  });
});
