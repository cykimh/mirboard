import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFinalCount } from '@/components/game/FinalCount';
import { useAuthStore } from '@/features/auth/authStore';
import { useCardAnimStore } from '@/features/theme/cardAnimStore';
import type { OneCardMatchResult, OneCardSeatView, OneCardTableView } from '@/types/onecard';
import { ONECARD_END_HOLD_MS, OneCardTable } from './OneCardTable';
import { oneCardEndView } from './OneCardMatchEnd';
import { onecardRoomSink } from './onecardRoomSink';
import { useOneCardStore } from './onecardStore';

// D-340 — 원카드 손맛: 마지막 3초·시간 초과 안내·판 끝 붙잡기와 승패음·"1장!" 자리. 소켓만 모킹하고 스토어는 실물.
const sfx = vi.hoisted(() => ({ played: [] as Array<{ cue: string; opts?: unknown }> }));
vi.mock('@/features/sound/tableSfx', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/features/sound/tableSfx')>();
  return {
    ...real,
    playTableSfx: (cue: string, opts?: unknown) => {
      sfx.played.push({ cue, opts });
    },
  };
});
vi.mock('@/features/sound/voiceClips', () => ({ playVoice: vi.fn() }));
vi.mock('@/ws/useStompRoom', () => ({
  useStompRoom: () => ({
    connected: true,
    sendAction: vi.fn(),
    sendChat: vi.fn(),
    sendReaction: vi.fn(),
    sendVoice: vi.fn(),
    subscribeVoice: () => () => {},
    chatPanelOpenRef: { current: false },
    requestResync: vi.fn(),
  }),
}));

const NOW = 1_000_000;
const seatOf = (n: number, over: Partial<OneCardSeatView> = {}): OneCardSeatView => ({
  seat: n,
  handCount: 5,
  eliminated: null,
  ...over,
});

function seed(opts: {
  seatCount: number;
  mySeat: number;
  turnSeat?: number;
  turnRemainingMs?: number | null;
  seats?: OneCardSeatView[];
  result?: OneCardMatchResult | null;
}) {
  const table: OneCardTableView = {
    phase: opts.result ? 'ENDED' : 'PLAYING',
    seats: opts.seats ?? Array.from({ length: opts.seatCount }, (_, i) => seatOf(i)),
    topCard: { suit: 'HEART', rank: 9, joker: null },
    declaredSuit: null,
    attackStack: 0,
    direction: 1,
    turnSeat: opts.turnSeat ?? -1,
    drawPileCount: 30,
    race: null,
    result: opts.result ?? null,
  };
  useOneCardStore.getState().reset('r-1');
  useOneCardStore.getState().applySnapshot({
    roomId: 'r-1',
    phase: table.phase,
    eventSeq: 1,
    tableView: table,
    privateHand: opts.mySeat >= 0 ? { seat: opts.mySeat, hand: [], handVersion: 1 } : null,
    disconnectedSeats: [],
    chips: null,
    turnRemainingMs: opts.turnRemainingMs ?? null,
  } as never);
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => 100 + i);
function renderTable(n: number, over: Partial<Parameters<typeof OneCardTable>[0]> = {}) {
  return render(<OneCardTable roomId="r-1" playerIds={ids(n)} myUserId={100} {...over} />);
}
const send = (type: string, seq: number | undefined, payload: unknown) =>
  act(() => {
    onecardRoomSink.applyEvent({ type, seq, payload } as never);
  });
const cues = () => sfx.played.map((p) => p.cue);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(NOW);
  sfx.played.length = 0;
  resetFinalCount();
  useAuthStore.setState({ token: 'tok' } as never);
  useCardAnimStore.setState({ enabled: true } as never);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('원카드 마지막 3초 (D-340)', () => {
  const big = () => document.querySelector('.oc-final-count');

  it('내 차례 3초 전부터 가운데 큰 숫자와 "똑" — 숫자마다 한 번, 1 은 마지막 소리', () => {
    seed({ seatCount: 3, mySeat: 0, turnSeat: 0, turnRemainingMs: 3_500 });
    renderTable(3, { turnSeconds: 30 });
    expect(big()).toBeNull();

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(big()).toHaveTextContent('3');
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(big()).toHaveTextContent('2');
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(big()).toHaveTextContent('1');
    expect(cues()).toEqual(['clock.tick', 'clock.tick', 'clock.last']);
    // 시계 배지는 같은 훅의 값.
    expect(document.querySelector('.oc-countdown')).toHaveTextContent('1초');
  });

  it('남의 차례·턴 제한 10초 미만 방(5초)에는 숫자도 소리도 없다', () => {
    seed({ seatCount: 3, mySeat: 0, turnSeat: 1, turnRemainingMs: 2_500 });
    const { unmount } = renderTable(3, { turnSeconds: 30 });
    expect(big()).toBeNull();
    unmount();

    seed({ seatCount: 3, mySeat: 0, turnSeat: 0, turnRemainingMs: 2_500 });
    renderTable(3, { turnSeconds: 5 });
    expect(big()).toBeNull();
    expect(document.querySelector('.oc-countdown')).toHaveTextContent('3초');
    expect(cues()).toEqual([]);
  });
});

describe('원카드 시간 초과 안내 (D-340)', () => {
  const drawn = (seat: number, count: number, timedOut?: boolean) => ({
    seat,
    count,
    reason: count > 1 ? 'ATTACK' : 'TURN',
    handCount: 6,
    drawPileCount: 20,
    ...(timedOut === undefined ? {} : { timedOut }),
  });

  it('내 자리의 자동 먹기 이벤트에만 뜬다 — 장수를 말하고 벌칙 문구는 없다', () => {
    seed({ seatCount: 3, mySeat: 0, turnSeat: 0 });
    renderTable(3, { turnSeconds: 30 });

    send('CARDS_DRAWN', 2, drawn(0, 1, false));
    send('CARDS_DRAWN', 3, drawn(1, 1, true));
    send('CARDS_DRAWN', 4, drawn(0, 1));
    expect(screen.queryByText(/시간이 지나/)).toBeNull();

    send('CARDS_DRAWN', 5, drawn(0, 4, true));
    expect(screen.getByText('시간이 지나 자동으로 4장 먹었어요')).toBeInTheDocument();
  });

  it('6초 뒤 닫히고, 스냅샷은 띄우지 않는다', () => {
    seed({ seatCount: 3, mySeat: 0, turnSeat: 0 });
    renderTable(3, { turnSeconds: 30 });
    send('CARDS_DRAWN', 5, drawn(0, 1, true));
    expect(screen.getByText('시간이 지나 자동으로 1장 먹었어요')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(6_100);
    });
    expect(screen.queryByText(/시간이 지나/)).toBeNull();
    expect(useOneCardStore.getState().timeoutDraw).toBeNull();

    send('CARDS_DRAWN', 6, drawn(0, 1, true));
    act(() => {
      seed({ seatCount: 3, mySeat: 0, turnSeat: 1 });
    });
    expect(useOneCardStore.getState().timeoutDraw).toBeNull();
  });

  it('관전자에게는 없다', () => {
    seed({ seatCount: 3, mySeat: -1, turnSeat: 0 });
    renderTable(3, { spectator: true, turnSeconds: 30 });
    send('CARDS_DRAWN', 5, drawn(0, 1, true));
    expect(screen.queryByText(/시간이 지나/)).toBeNull();
  });
});

describe('원카드 판 끝 (D-340)', () => {
  const RESULT: OneCardMatchResult = {
    reason: 'FINISHED',
    standings: [
      { seat: 1, rank: 1, cardsLeft: 0, status: 'FINISHED' },
      { seat: 0, rank: 2, cardsLeft: 3, status: 'ALIVE' },
      { seat: 2, rank: 3, cardsLeft: 21, status: 'BANKRUPT' },
    ],
  };

  it('이벤트로 받은 결과는 마지막 카드 착지까지 붙잡았다가 결과 카드와 승패음을 같이 낸다', () => {
    seed({ seatCount: 3, mySeat: 0, turnSeat: 1 });
    renderTable(3, { turnSeconds: 30 });

    send('MATCH_ENDED', 9, RESULT);
    expect(screen.queryByRole('region', { name: '판 종료' })).toBeNull();
    expect(cues()).not.toContain('match.draw');

    act(() => {
      vi.advanceTimersByTime(ONECARD_END_HOLD_MS);
    });
    const end = screen.getByRole('region', { name: '판 종료' });
    expect(within(end).getByRole('heading')).toHaveTextContent('2위');
    // 순위전 2위는 패배음 대신 조용한 마침음 하나.
    expect(cues().filter((c) => c.startsWith('match.'))).toEqual(['match.draw']);
  });

  it('스냅샷으로 받은 결과는 바로 보이고 승패음은 없다', () => {
    seed({ seatCount: 3, mySeat: 1, result: RESULT });
    renderTable(3);
    expect(screen.getByRole('heading')).toHaveTextContent('1위!');
    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(cues().filter((c) => c.startsWith('match.'))).toEqual([]);
  });

  it('2인은 1:1 — "졌어요"·패배음, 버튼은 [대기실로]·[나가기]', () => {
    seed({ seatCount: 2, mySeat: 0, turnSeat: 1 });
    renderTable(2, { turnSeconds: 30, onExit: vi.fn(), onBackToRoom: vi.fn() });
    send('MATCH_ENDED', 9, {
      reason: 'FINISHED',
      standings: [
        { seat: 1, rank: 1, cardsLeft: 0, status: 'FINISHED' },
        { seat: 0, rank: 2, cardsLeft: 4, status: 'ALIVE' },
      ],
    });
    act(() => {
      vi.advanceTimersByTime(ONECARD_END_HOLD_MS);
    });
    const end = screen.getByRole('region', { name: '판 종료' });
    expect(within(end).getByRole('heading')).toHaveTextContent('졌어요');
    // D-384 — 맨 앞은 아래 시트의 접기 손잡이.
    expect(within(end).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      '결과 접기',
      '대기실로',
      '나가기',
    ]);
    expect(cues()).toContain('match.lose');
  });

  it('판 끝 제목 입력 — 관전자·모두 1위(비김)·순위전', () => {
    expect(oneCardEndView(RESULT, -1)).toMatchObject({ spectator: true });
    expect(oneCardEndView(RESULT, 2)).toMatchObject({ ranked: true, rank: 3, spectator: false });
    const tie: OneCardMatchResult = {
      reason: 'STALEMATE',
      standings: [
        { seat: 0, rank: 1, cardsLeft: 3, status: 'ALIVE' },
        { seat: 1, rank: 1, cardsLeft: 3, status: 'ALIVE' },
      ],
    };
    expect(oneCardEndView(tie, 0)).toMatchObject({ draw: true, ranked: false });
  });
});

describe('원카드 "1장!" 자리 (D-340)', () => {
  it('손패 줄이 아니라 이름 줄에 선다 — "×1" 을 덮지 않는다', () => {
    seed({ seatCount: 3, mySeat: 0, seats: [seatOf(0), seatOf(1, { handCount: 1 }), seatOf(2)] });
    const { container } = renderTable(3);
    const seat = container.querySelector('[data-seat="1"]') as HTMLElement;
    expect(seat.querySelector('.oc-seat-top .oc-seat-one')).toHaveTextContent('1장!');
    expect(seat.querySelector('.oc-seat-count .oc-seat-one')).toBeNull();
  });
});
