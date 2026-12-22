import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GAUGE_PERIOD_MS, HAND_ALERT_FRESH_MS, NAK_RISK_POWER, SHAKE_HOLD_MS, YutMadangTable, gaugeAt } from './YutMadangTable';
import { useYutMadangStore } from './yutMadangStore';
import { useAuthStore } from '@/features/auth/authStore';
import { useCardAnimStore } from '@/features/theme/cardAnimStore';
import type { ResyncEnvelope } from '@/types/stomp';
import type { YutBoardView, YutMadangPrivateView, YutMadangTableView, YutTurnView } from '@/types/yutmadang';

const sendAction = vi.fn((_a: Record<string, unknown>) => true);
const sendPreview = vi.fn((_a: Record<string, unknown>) => undefined);
const requestResync = vi.fn();
// D-385 — 카드 알림음은 공용 재생 경로로 나간다(나머지는 진짜 모듈 그대로).
const playTableSfx = vi.hoisted(() => vi.fn((..._a: unknown[]) => true));
vi.mock('@/features/sound/tableSfx', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/sound/tableSfx')>()),
  playTableSfx: (...a: unknown[]) => playTableSfx(...a),
}));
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
    const backs = screen.getByRole('img', { name: '카드 2장 — 던지기·방해' });
    expect(screen.getByRole('group', { name: '남은 결과' })).toBeInTheDocument();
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

  it('붙여 쓰는 카드(옮길 때)는 설명 창의 [쓰기]로도 "들기" — 그 카드로 갈 수 있는 말만, 그 카드의 갈 곳만 (D-385)', () => {
    seed(
      {
        turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1, afterThrowWindow: true }),
        moves: [{ piece: 0, result: 0, value: 'GAE', to: 5, card: null }, { piece: 1, result: 0, value: 'GAE', to: 2, card: null }],
      },
      { hand: ['JIREUMGIL'], cardMoves: [{ piece: 0, result: 0, value: 'GAE', to: 22, card: 'JIREUMGIL' }] },
    );
    renderTable();
    playFromHand(/지름길 열쇠/);
    expect(sendAction).not.toHaveBeenCalled();
    expect(screen.getByText('지름길 열쇠 — 함께 옮길 말을 누르세요')).toBeInTheDocument();
    // 대기 말은 이 카드로 갈 수 없다 — 트레이는 그림만
    expect(screen.queryByRole('button', { name: /새 말 내기/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /걸의 말 1개/ }));
    expect(screen.getByText('지름길 열쇠 — 빛나는 갈 곳을 누르세요')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '모 — 개' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '방 — 지름길 열쇠' }));
    expect(sendAction).toHaveBeenCalledWith({ '@action': 'MOVE', piece: 0, result: 0, card: 'JIREUMGIL' });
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
  const hand = container.querySelector('.ym-hand')!;
  return {
    seats,
    mat: [...mat.children].map((c) => c.className.split(' ')[0]),
    hand: hand.querySelectorAll(':scope > .ym-hand-cell').length,
    // 두 칸 말고는 겹침 층(알림 띠·안내 띠, D-385)만 와야 한다
    handExtra: [...hand.children].filter((c) => !c.matches('.ym-hand-cell, .ym-hand-alert, .ym-hand-guide')).length,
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
    expect(shots[0].handExtra).toBe(0);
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
    expect(r.container.querySelectorAll('.ym-hand > .ym-hand-cell > .ym-card-slot')).toHaveLength(2);
    expect(screen.getByText(/카드가 없어요/)).toBeInTheDocument();
    r.unmount();

    seed({}, { hand: ['BUJEOK'] });
    r = renderTable();
    expect(r.container.querySelectorAll('.ym-hand > .ym-hand-cell > .ym-card')).toHaveLength(1);
    expect(r.container.querySelectorAll('.ym-hand > .ym-hand-cell > .ym-card-slot')).toHaveLength(1);
    r.unmount();

    seed({}, { hand: ['BUJEOK', 'KKACHI'] });
    r = renderTable();
    expect(r.container.querySelectorAll('.ym-hand > .ym-hand-cell > .ym-card')).toHaveLength(2);
    expect(r.container.querySelectorAll('.ym-hand > .ym-hand-cell > .ym-card-slot')).toHaveLength(0);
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
      // D-382 — 꾹 누른 던지기는 떼는 순간의 게이지 값을 싣는다(흔들기 시작 50ms 뒤)
      expect(sendAction).toHaveBeenCalledWith({ '@action': 'THROW', power: gaugeAt(50) });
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

describe('gaugeAt — 힘 게이지 (D-382)', () => {
  it('0 에서 출발해 반 왕복에 1, 한 왕복에 다시 0 — 오가는 길은 대칭', () => {
    expect(gaugeAt(0)).toBe(0);
    expect(gaugeAt(GAUGE_PERIOD_MS / 2)).toBe(1);
    expect(gaugeAt(GAUGE_PERIOD_MS)).toBe(0);
    for (const ms of [70, 200, 350, 500, 640]) expect(gaugeAt(ms)).toBeCloseTo(gaugeAt(GAUGE_PERIOD_MS - ms), 3);
    // 두 번째 왕복도 같다
    expect(gaugeAt(GAUGE_PERIOD_MS + 300)).toBe(gaugeAt(300));
  });

  it('올라가는 반쪽은 계속 커지고, 늘 0~1', () => {
    let prev = -1;
    for (let ms = 0; ms <= GAUGE_PERIOD_MS / 2; ms += 10) {
      const v = gaugeAt(ms);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      prev = v;
    }
  });

  it('양 끝은 빨리 지난다 — 낙 위험 구간(0.8 이상)에 머무는 시간이 순수 삼각파(20%)보다 짧다', () => {
    let risky = 0;
    const N = 1400;
    for (let i = 0; i < N; i++) if (gaugeAt((i / N) * GAUGE_PERIOD_MS) >= NAK_RISK_POWER) risky++;
    expect(risky / N).toBeLessThan(0.19);
    expect(risky / N).toBeGreaterThan(0.1);
  });
});

describe('YutMadangTable — 힘 게이지·낙 (D-382)', () => {
  beforeEach(() => {
    sendAction.mockClear();
    sendPreview.mockClear();
    useAuthStore.setState({ token: 't' } as never);
  });

  const hold = (btn: HTMLElement, ms: number) => {
    fireEvent.pointerDown(btn);
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };

  it('톡 누르기는 힘을 싣지 않는다(서버가 0 으로 본다)', () => {
    seed({});
    renderTable();
    const btn = screen.getByRole('button', { name: '던지기, 1번 남음' });
    fireEvent.pointerDown(btn);
    fireEvent.pointerUp(btn);
    fireEvent.click(btn);
    expect(sendAction).toHaveBeenCalledTimes(1);
    expect(sendAction).toHaveBeenCalledWith({ '@action': 'THROW' });
  });

  it('꾹 누르면 버튼 위에 게이지(낙 위험 띠 포함)가 뜨고, 세게 모아 떼면 그 힘으로 던진다', () => {
    vi.useFakeTimers();
    try {
      seed({});
      const { container } = renderTable();
      const btn = screen.getByRole('button', { name: '던지기, 1번 남음' });
      expect(container.querySelector('.ym-gauge')).toBeNull();
      hold(btn, SHAKE_HOLD_MS + 100);
      const gauge = container.querySelector('.ym-gauge') as HTMLElement;
      expect(gauge).not.toBeNull();
      expect(btn.contains(gauge)).toBe(true); // 버튼 안의 겹침 층 — 멍석 흐름은 그대로
      expect(gauge.querySelector('.ym-gauge-risk')).not.toBeNull();
      expect(gauge).toHaveTextContent('낙 위험');
      expect(gauge.style.getPropertyValue('--ym-nak-from')).toBe(String(NAK_RISK_POWER));
      // 반 왕복 근처(꼭대기)까지 모으면 낙 위험 띠 안
      act(() => {
        vi.advanceTimersByTime(GAUGE_PERIOD_MS / 2 - 100);
      });
      expect(gauge.dataset.risk).toBe('true');
      fireEvent.pointerUp(btn);
      fireEvent.click(btn);
      expect(sendAction).toHaveBeenCalledTimes(1);
      const sent = sendAction.mock.calls[0][0] as { '@action': string; power: number };
      expect(sent['@action']).toBe('THROW');
      expect(sent.power).toBe(gaugeAt(GAUGE_PERIOD_MS / 2));
      expect(sent.power).toBeGreaterThanOrEqual(NAK_RISK_POWER);
      expect(container.querySelector('.ym-gauge')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('누른 채 버튼 밖으로 나가면 던지지 않고 흔들기를 거둔다(남의 화면에도 멈춤)', () => {
    vi.useFakeTimers();
    try {
      seed({});
      const { container } = renderTable();
      const btn = screen.getByRole('button', { name: '던지기, 1번 남음' });
      hold(btn, SHAKE_HOLD_MS + 300);
      fireEvent.pointerLeave(btn);
      expect(container.querySelector('.ym-gauge')).toBeNull();
      expect(sendPreview).toHaveBeenLastCalledWith(expect.objectContaining({ '@action': 'SHAKE', shaking: false }));
      expect(sendAction).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('게이지는 연출 끄기·동작 줄이기와 무관하게 값이 움직인다(인라인 값)', () => {
    vi.useFakeTimers();
    try {
      useCardAnimStore.setState({ enabled: false });
      seed({});
      const { container } = renderTable();
      const btn = screen.getByRole('button', { name: '던지기, 1번 남음' });
      hold(btn, SHAKE_HOLD_MS + 20);
      const fill = container.querySelector('.ym-gauge-fill') as HTMLElement;
      act(() => {
        vi.advanceTimersByTime(440);
      });
      const v1 = fill.style.transform;
      act(() => {
        vi.advanceTimersByTime(220);
      });
      expect(fill.style.transform).toMatch(/^scaleX\(/);
      expect(fill.style.transform).not.toBe(v1);
      fireEvent.pointerCancel(btn);
    } finally {
      useCardAnimStore.setState({ enabled: true });
      vi.useRealTimers();
    }
  });

  it('내 낙 — 가락 하나가 튕겨 나가고 "낙!" 도장, 떨어진 뒤(D-397) 상태 줄이 알린다. 던질 게 남았으면 다시 던지라고', async () => {
    seed({});
    const { container } = renderTable();
    act(() => {
      useYutMadangStore.getState().applyEvent({ type: 'YUT_NAK', seq: 12, payload: { seat: 0, power: 0.93, throwsLeft: 1, results: [] } });
    });
    expect(await screen.findByText('낙! 던지기 하나를 잃었어요 — 다시 던지세요', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(container.querySelector('.ym-sticks-result-nak')).toHaveTextContent('낙!');
    expect(container.querySelectorAll('.ym-stick-nak')).toHaveLength(1);
    expect(container.querySelector('.ym-mat > .ym-sticks')).toHaveAttribute('aria-label', '윷 결과 낙');
    // 다음 연출 이벤트가 오면 낙 문구는 물러난다
    act(() => {
      useYutMadangStore.getState().applyEvent({
        type: 'YUT_THROWN',
        seq: 13,
        payload: { seat: 0, sticks: 3, result: 'GAE', forced: false, throwsLeft: 0, results: ['GAE'], power: 0.2 },
      });
    });
    expect(screen.queryByText(/낙!/)).toBeNull();
  });

  it('남의 낙은 이름과 함께 알린다', async () => {
    seed({ turn: turn({ seat: 1 }) });
    renderTable();
    act(() => {
      useYutMadangStore.getState().applyEvent({ type: 'YUT_NAK', seq: 7, payload: { seat: 1, power: 1, throwsLeft: 0, results: ['DO'] } });
    });
    expect(await screen.findByText('나래 — 낙! 던지기 하나를 잃었어요', {}, { timeout: 2000 })).toBeInTheDocument();
  });
});

describe('YutMadangTable — 카드 지금 쓸 수 있음 알림 (D-383)', () => {
  beforeEach(() => {
    sendAction.mockClear();
    useAuthStore.setState({ token: 't' } as never);
  });
  const handCard = (container: HTMLElement, name: RegExp) =>
    within(container.querySelector('.ym-hand') as HTMLElement).getByRole('button', { name });
  const BUJEOK_USE = { card: 'BUJEOK' as const, piece: 0, piece2: null, targetSide: null, targetPiece: null, node: null, targetSeat: null };

  it('쓸 수 있게 되는 순간 칸이 흔들리고(빛 맥박) 카드 위에 [쓰기], 목록에서 빠지면 사라진다 (D-385 — "지금!" 표 대신 [쓰기])', () => {
    seed({}, { hand: ['BUJEOK', 'KKACHI'] });
    const { container } = renderTable();
    const cell = (name: RegExp) => handCard(container, name).closest('.ym-hand-cell') as HTMLElement;
    expect(cell(/부적/)).not.toHaveClass('ym-card-wiggle');
    expect(within(container.querySelector('.ym-hand') as HTMLElement).queryByRole('button', { name: '쓰기' })).toBeNull();
    act(() => useYutMadangStore.getState().applyPrivate('CARD_OPTIONS', { seat: 0, cardMoves: [], cardUses: [BUJEOK_USE] }));
    expect(cell(/부적/)).toHaveClass('ym-hand-ready', 'ym-card-wiggle');
    expect(handCard(container, /부적/)).toHaveClass('ym-card-ready');
    expect(within(cell(/부적/)).getByRole('button', { name: '쓰기' })).toBeInTheDocument();
    expect(cell(/까치/)).not.toHaveClass('ym-hand-ready');
    expect(within(cell(/까치/)).queryByRole('button', { name: '쓰기' })).toBeNull();
    // 보내고 기다리는 동안에는 유지한다(액션마다 다시 흔들리지 않게) — [쓰기]는 흐리게
    act(() => useYutMadangStore.getState().markPending());
    expect(cell(/부적/)).toHaveClass('ym-card-wiggle');
    expect(within(cell(/부적/)).getByRole('button', { name: '쓰기' })).toHaveAttribute('aria-disabled', 'true');
    act(() => useYutMadangStore.getState().applyPrivate('CARD_OPTIONS', { seat: 0, cardMoves: [], cardUses: [] }));
    expect(handCard(container, /부적/)).not.toHaveClass('ym-card-ready');
    expect(cell(/부적/)).not.toHaveClass('ym-hand-ready');
    expect(within(container.querySelector('.ym-hand') as HTMLElement).queryByRole('button', { name: '쓰기' })).toBeNull();
  });

  it('옮길 때 붙이는 카드도 같이 알린다', () => {
    seed(
      { turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1, afterThrowWindow: true }), moves: [{ piece: 0, result: 0, value: 'GAE', to: 5, card: null }] },
      { hand: ['JIREUMGIL'], cardMoves: [{ piece: 0, result: 0, value: 'GAE', to: 22, card: 'JIREUMGIL' }] },
    );
    const { container } = renderTable();
    expect(handCard(container, /지름길 열쇠/)).toHaveClass('ym-card-ready');
    expect(handCard(container, /지름길 열쇠/).closest('.ym-hand-cell')).toHaveClass('ym-hand-ready', 'ym-card-wiggle');
  });

  it('남의 차례에는 없다', () => {
    seed({ turn: turn({ seat: 1 }) }, { hand: ['BUJEOK'], cardUses: [BUJEOK_USE] });
    const { container } = renderTable();
    expect(handCard(container, /부적/)).not.toHaveClass('ym-card-ready');
    expect(container.querySelector('.ym-card-use')).toBeNull();
    expect(container.querySelector('.ym-hand-alert')).toBeNull();
  });
});

describe('YutMadangTable — 카드 줄 위로·[쓰기]·알림 (D-385)', () => {
  beforeEach(() => {
    sendAction.mockClear();
    playTableSfx.mockClear();
    useAuthStore.setState({ token: 't' } as never);
  });
  const BUJEOK_PLAIN = { card: 'BUJEOK' as const, piece: null, piece2: null, targetSide: null, targetPiece: null, node: null, targetSeat: null };
  const cardCues = () => playTableSfx.mock.calls.filter((c) => c[0] === 'card.again');
  const useBtn = (container: HTMLElement, name: RegExp) =>
    within(
      within(container.querySelector('.ym-hand') as HTMLElement).getByRole('button', { name }).closest('.ym-hand-cell') as HTMLElement,
    ).getByRole('button', { name: '쓰기' });

  it('내 카드 줄은 좌석 띠 바로 아래·윷판 위 — 관전자·시작 카드 고르기에는 없다', () => {
    seed({});
    let r = renderTable();
    const hand = r.container.querySelector('.ym-hand')!;
    expect(hand.previousElementSibling).toHaveClass('ym-strip');
    expect(hand.nextElementSibling).toHaveClass('ym-stage');
    // 상태 줄보다 앞(예전엔 맨 아래)
    expect(hand.compareDocumentPosition(r.container.querySelector('.ym-status')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    r.unmount();

    seed({});
    r = render(<YutMadangTable roomId="r1" playerIds={PLAYERS} myUserId={99} spectator usernames={{ 10: '가람', 20: '나래' }} turnSeconds={45} />);
    expect(r.container.querySelector('.ym-hand')).toBeNull();
    r.unmount();

    seed({ phase: 'DRAFT', turn: null, draftRemainingMs: 15000 }, { offer: ['OGOKBAP', 'BUJEOK', 'KKACHI'], hand: [] });
    r = renderTable();
    expect(r.container.querySelector('.ym-hand')).toBeNull();
  });

  it('카드 위 [쓰기] — 대상이 없으면 설명 창 없이 바로 USE_CARD 한 번', () => {
    seed({}, { cardUses: [BUJEOK_PLAIN] });
    const { container } = renderTable();
    fireEvent.click(useBtn(container, /부적/));
    expect(screen.queryByRole('dialog', { name: '부적 카드' })).toBeNull();
    expect(sendAction).toHaveBeenCalledTimes(1);
    expect(sendAction).toHaveBeenCalledWith(expect.objectContaining({ '@action': 'USE_CARD', card: 'BUJEOK', piece: null }));
  });

  it('대상 카드 [쓰기] — 바로 대상 고르기, 카드 줄에 안내 띠 + [그만]. 대상을 누르면 USE_CARD', () => {
    const board: YutBoardView = { sides: [[onBoard(0, 3), ...home(4).slice(1)], [onBoard(0, 12), ...home(4).slice(1)]], totems: [] };
    const JUL = { card: 'JULDARIGI' as const, piece: null, piece2: null, targetSide: 1, targetPiece: 0, node: null, targetSeat: null };
    seed({ board }, { hand: ['JULDARIGI'], cardUses: [JUL] });
    const { container } = renderTable();
    fireEvent.click(useBtn(container, /줄다리기/));
    expect(sendAction).not.toHaveBeenCalled();
    const guide = screen.getByRole('group', { name: '카드 쓰는 중' });
    expect(guide.closest('.ym-hand')).not.toBeNull();
    expect(guide).toHaveTextContent('줄다리기 — 당길 상대 말을 누르세요');
    // [그만] — 고르기를 그만두고 카드 줄이 다시 보인다
    fireEvent.click(within(guide).getByRole('button', { name: '그만' }));
    expect(screen.queryByRole('group', { name: '카드 쓰는 중' })).toBeNull();
    expect(useYutMadangStore.getState().targeting).toBeNull();
    expect(screen.getByText('내 차례 — 윷을 던지세요')).toBeInTheDocument();
    // 다시 [쓰기] → 대상(찌개의 상대 말)을 누르면 보낸다
    fireEvent.click(useBtn(container, /줄다리기/));
    fireEvent.click(screen.getByRole('button', { name: /찌개의 말 1개/ }));
    expect(sendAction).toHaveBeenCalledWith(expect.objectContaining({ '@action': 'USE_CARD', card: 'JULDARIGI', targetSide: 1, targetPiece: 0 }));
  });

  it('옮길 때 카드 [쓰기] — 카드를 들면 그 카드로 갈 수 있는 말만 빛나고, [그만]으로 내려놓는다', () => {
    seed(
      {
        turn: turn({ throwsLeft: 0, results: ['GAE'], thrown: 1, afterThrowWindow: true }),
        moves: [{ piece: 0, result: 0, value: 'GAE', to: 5, card: null }, { piece: 1, result: 0, value: 'GAE', to: 2, card: null }],
      },
      { hand: ['JIREUMGIL'], cardMoves: [{ piece: 0, result: 0, value: 'GAE', to: 22, card: 'JIREUMGIL' }] },
    );
    const { container } = renderTable();
    // 들기 전 — 판의 말과 대기 말 모두 고를 수 있다
    expect(container.querySelectorAll('.ym-board .ym-stack-pickable')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /새 말 내기/ })).toBeInTheDocument();
    fireEvent.click(useBtn(container, /지름길 열쇠/));
    expect(sendAction).not.toHaveBeenCalled();
    expect(useYutMadangStore.getState().holding).toBe('JIREUMGIL');
    expect(screen.getByRole('group', { name: '카드 쓰는 중' })).toHaveTextContent('지름길 열쇠 — 함께 옮길 말을 누르세요');
    expect(container.querySelectorAll('.ym-board .ym-stack-pickable')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /새 말 내기/ })).toBeNull();
    expect(screen.getByText('지름길 열쇠 — 함께 옮길 말을 고르세요')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /걸의 말 1개/ }));
    expect(screen.getByRole('button', { name: '방 — 지름길 열쇠' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '모 — 개' })).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: '카드 쓰는 중' })).getByRole('button', { name: '그만' }));
    expect(useYutMadangStore.getState().holding).toBeNull();
    expect(screen.getByRole('button', { name: /새 말 내기/ })).toBeInTheDocument();
  });

  it('쓸 수 있게 된 순간 "카드를 쓸 수 있어요!" 띠(잠시 뒤 작아짐) + 알림음 한 번 — 같은 기회엔 다시 울리지 않는다', () => {
    vi.useFakeTimers();
    try {
      seed({ turn: turn({ no: 41 }) }, { cardUses: [BUJEOK_PLAIN] });
      let r = renderTable();
      const band = r.container.querySelector('.ym-hand-alert') as HTMLElement;
      expect(band).toHaveTextContent('카드를 쓸 수 있어요!');
      expect(band).toHaveAttribute('role', 'status');
      expect(band.closest('.ym-hand')).not.toBeNull();
      expect(band).toHaveClass('ym-hand-alert-fresh');
      expect(cardCues()).toHaveLength(1);
      expect(cardCues()[0][1]).toEqual(expect.objectContaining({ priority: true }));
      act(() => {
        vi.advanceTimersByTime(HAND_ALERT_FRESH_MS + 10);
      });
      expect(r.container.querySelector('.ym-hand-alert')).not.toHaveClass('ym-hand-alert-fresh');
      // 보내고 기다림·같은 목록 다시 받기·게임판 다시 붙이기 — 같은 기회라 조용
      act(() => useYutMadangStore.getState().markPending());
      act(() => useYutMadangStore.getState().clearPending());
      act(() => useYutMadangStore.getState().applyPrivate('CARD_OPTIONS', { seat: 0, cardMoves: [], cardUses: [BUJEOK_PLAIN] }));
      r.unmount();
      r = renderTable();
      expect(cardCues()).toHaveLength(1);
      r.unmount();
      // 다 던진 뒤 옮길 때 카드 — 새 기회라 한 번 더
      seed(
        {
          turn: turn({ no: 41, throwsLeft: 0, results: ['GAE'], thrown: 1, afterThrowWindow: true }),
          moves: [{ piece: 0, result: 0, value: 'GAE', to: 5, card: null }],
        },
        { hand: ['JIREUMGIL'], cardMoves: [{ piece: 0, result: 0, value: 'GAE', to: 22, card: 'JIREUMGIL' }] },
      );
      r = renderTable();
      expect(cardCues()).toHaveLength(2);
      // 카드를 들면 알림 띠는 안내 띠에 자리를 내준다
      fireEvent.click(useBtn(r.container, /지름길 열쇠/));
      expect(r.container.querySelector('.ym-hand-alert')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('남의 차례·쓸 카드가 없으면 알림 띠도 소리도 없다', () => {
    seed({ turn: turn({ seat: 1, no: 42 }) }, { cardUses: [BUJEOK_PLAIN] });
    let r = renderTable();
    expect(r.container.querySelector('.ym-hand-alert')).toBeNull();
    r.unmount();
    seed({ turn: turn({ no: 43 }) }, { cardUses: [] });
    r = renderTable();
    expect(r.container.querySelector('.ym-hand-alert')).toBeNull();
    expect(cardCues()).toHaveLength(0);
  });
});
