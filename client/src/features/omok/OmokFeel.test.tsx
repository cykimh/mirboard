import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import './testPointerEvent';
import { OmokTable } from './OmokTable';
import { useOmokStore } from './omokStore';
import { resetFinalCount } from '@/components/game/FinalCount';
import { NOTICE_LAYER_ID } from '@/components/notice/noticeLayer';
import { useAuthStore } from '@/features/auth/authStore';
import { useCardAnimStore } from '@/features/theme/cardAnimStore';
import type { OmokMatchResult, OmokTableView } from '@/types/omok';

/**
 * D-340 — 오목 손맛: 마지막 3초 큰 숫자(공용 FinalCount), 시간 초과 자동 착수 안내(공용 TimeoutNotice), 판 끝 제목·버튼(공용 표),
 * 흰 돌 미리보기 테두리.
 */
const playTableSfx = vi.fn();
vi.mock('@/features/sound/tableSfx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/sound/tableSfx')>();
  return { ...actual, playTableSfx: (cue: string) => playTableSfx(cue), playCues: vi.fn() };
});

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

const PLAYERS = [10, 20];
const NAMES = { 10: '가람', 20: '나래' };

function seed(over: Partial<OmokTableView> = {}, turnRemainingMs: number | null = null) {
  const tableView: OmokTableView = {
    mode: 'SOLO',
    rule: 'RENJU',
    seatColors: ['BLACK', 'WHITE'],
    moves: [],
    turnSeat: 0,
    forbidden: [],
    timeouts: [0, 0],
    result: null,
    ...over,
  };
  act(() => {
    useOmokStore.getState().reset('r1');
    useOmokStore.getState().applySnapshot({
      roomId: 'r1',
      phase: 'PLAYING',
      eventSeq: 1,
      tableView,
      privateHand: null,
      turnRemainingMs,
    });
  });
}

function renderTable(props: Partial<React.ComponentProps<typeof OmokTable>> = {}) {
  const utils = render(
    <OmokTable roomId="r1" playerIds={PLAYERS} myUserId={10} usernames={NAMES} turnSeconds={30} onExit={vi.fn()} {...props} />,
  );
  const svg = utils.container.querySelector('svg.om-board') as SVGSVGElement;
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 380, height: 380, right: 380, bottom: 380, x: 0, y: 0, toJSON: () => ({}) });
  return { ...utils, svg };
}

const big = (c: HTMLElement) => c.querySelector('.game-final-count');
const notice = () => document.getElementById(NOTICE_LAYER_ID)?.querySelector('[data-floating-notice="warning"]') ?? null;

beforeEach(() => {
  playTableSfx.mockClear();
  resetFinalCount();
  useAuthStore.setState({ token: 't' } as never);
  useCardAnimStore.setState({ enabled: true } as never);
});
afterEach(() => {
  resetFinalCount();
  vi.useRealTimers();
});

describe('D-340 — 마지막 3초', () => {
  it('내 차례 3초 남으면 판 위에 큰 3 + "똑", 시계 배지와 같은 값', () => {
    seed({}, 2500);
    const { container } = renderTable();
    const count = big(container);
    expect(count).toHaveTextContent('3');
    expect(count!.className).toContain('om-final-count');
    expect(count!.className).toContain('game-final-count-live');
    expect(count!.closest('.om-board-wrap')).not.toBeNull();
    expect(screen.getByRole('timer')).toHaveAccessibleName('이번 차례 남은 시간 3초');
    expect(playTableSfx.mock.calls.map((c) => c[0])).toEqual(['clock.tick']);
  });

  it('남의 차례·시간이 넉넉할 때·턴 제한 10초 미만 방에는 없다', () => {
    seed({ turnSeat: 1 }, 2500);
    const other = renderTable();
    expect(big(other.container)).toBeNull();
    other.unmount();

    seed({}, 8000);
    const plenty = renderTable();
    expect(big(plenty.container)).toBeNull();
    plenty.unmount();

    seed({}, 2500);
    const short = renderTable({ turnSeconds: 5 });
    expect(big(short.container)).toBeNull();
    expect(playTableSfx).not.toHaveBeenCalled();
  });

  it('연출을 끄면 움직이지 않는 숫자만(소리는 그대로)', () => {
    useCardAnimStore.setState({ enabled: false } as never);
    seed({}, 1500);
    const { container } = renderTable();
    expect(big(container)).toHaveTextContent('2');
    expect(big(container)!.className).not.toContain('game-final-count-live');
    expect(playTableSfx).toHaveBeenCalledWith('clock.tick');
  });

  it('판이 끝나면 숫자가 사라진다', () => {
    seed({}, 2500);
    const { container } = renderTable();
    expect(big(container)).not.toBeNull();
    act(() => {
      useOmokStore.getState().applyEvent({
        type: 'MATCH_ENDED',
        seq: 2,
        payload: { winnerColor: 'WHITE', winnerSeats: [1], reason: 'RESIGN', causeSeat: 0, winLine: [], totalMoves: 0 },
      });
    });
    expect(big(container)).toBeNull();
  });
});

describe('D-340 — 시간 초과 자동 착수 안내', () => {
  const autoPlaced = (seat: number, moveNumber = 1) =>
    act(() => {
      useOmokStore.getState().applyEvent({
        type: 'STONE_PLACED',
        seq: moveNumber + 1,
        payload: { seat, color: seat === 0 ? 'BLACK' : 'WHITE', x: 9, y: 9 + moveNumber, moveNumber, timedOut: true },
      });
    });

  it('내 자리가 자동으로 두어지면 경고 한 줄 — 한 번 더 넘기면 져요(룰 §8-4), 닫으면 스토어도 비운다', () => {
    seed();
    renderTable();
    expect(notice()).toBeNull();
    autoPlaced(0);
    expect(notice()).toHaveTextContent('시간이 지나 자동으로 뒀어요 — 한 번 더 넘기면 져요');
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(useOmokStore.getState().timeoutNotice).toBeNull();
    expect(notice()).toBeNull();
  });

  it('남의 자동 착수·관전자에게는 안내가 없다', () => {
    seed({ turnSeat: 1 });
    const mine = renderTable();
    autoPlaced(1);
    expect(notice()).toBeNull();
    mine.unmount();

    seed();
    renderTable({ spectator: true, myUserId: 99 });
    autoPlaced(0);
    expect(notice()).toBeNull();
  });

  it('스냅샷으로 받은 시간 초과 수에는 띄우지 않는다', () => {
    seed({ moves: [{ seat: 0, x: 9, y: 9, timedOut: true }], turnSeat: 1, timeouts: [1, 0] });
    renderTable();
    expect(notice()).toBeNull();
  });
});

describe('D-340 — 판 끝 현판', () => {
  const FIVE: OmokMatchResult = {
    winnerColor: 'WHITE',
    winnerSeats: [1],
    reason: 'FIVE',
    causeSeat: -1,
    winLine: [0, 1, 2, 3, 4].map((x) => ({ x: 3 + x, y: 4 })),
  };
  const plaque = () => screen.getByRole('status', { name: '판 결과' });

  it('진 쪽: "졌어요" + 한 줄 상세, 상태 줄은 같은 말을 하지 않는다', () => {
    seed({ result: FIVE, turnSeat: -1 });
    renderTable();
    expect(plaque()).toHaveTextContent('졌어요');
    expect(plaque()).toHaveTextContent('백 5목 — 나래');
    expect(screen.queryByText('판이 끝났어요.')).toBeNull();
    expect(screen.queryByText('5목', { exact: true })).toBeNull();
  });

  it('대기실 복귀가 있으면 [대기실로](주) + [나가기], 나가기는 게임판의 나가기 경로', () => {
    seed({ result: FIVE, turnSeat: -1 });
    const back = vi.fn();
    const exit = vi.fn();
    renderTable({ onBackToRoom: back, onExit: exit });
    const backBtn = screen.getByRole('button', { name: '대기실로' });
    const exitBtn = screen.getByRole('button', { name: '나가기' });
    expect(backBtn.className).toContain('game-btn-primary');
    expect(exitBtn.className).not.toContain('game-btn-primary');
    fireEvent.click(exitBtn);
    expect(exit).toHaveBeenCalledTimes(1);
    fireEvent.click(backBtn);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('복귀가 없는 판(봇과 연습 FINISHED)은 [나가기] 하나가 주 버튼', () => {
    seed({ result: FIVE, turnSeat: -1 });
    renderTable({ roomFinished: true });
    expect(screen.queryByRole('button', { name: '대기실로' })).toBeNull();
    expect(screen.getByRole('button', { name: '나가기' }).className).toContain('game-btn-primary');
  });

  it('관전자 "판이 끝났어요", 비김 "비겼어요", 2:2 는 우리 팀이 이기면 "이겼어요!"', () => {
    seed({ result: FIVE, turnSeat: -1 });
    const watch = renderTable({ spectator: true, myUserId: 99 });
    expect(plaque()).toHaveTextContent('판이 끝났어요');
    watch.unmount();

    seed({ result: { winnerColor: null, winnerSeats: [], reason: 'BOARD_FULL', causeSeat: -1, winLine: [] }, turnSeat: -1 });
    const draw = renderTable();
    expect(plaque()).toHaveTextContent('비겼어요');
    expect(plaque()).toHaveTextContent('판이 가득 참');
    draw.unmount();

    seed({
      mode: 'TEAMS_2V2',
      seatColors: ['BLACK', 'WHITE', 'BLACK', 'WHITE'],
      timeouts: [0, 0, 0, 0],
      result: { winnerColor: 'BLACK', winnerSeats: [0, 2], reason: 'RESIGN', causeSeat: 1, winLine: [] },
      turnSeat: -1,
    });
    renderTable({ playerIds: [10, 20, 30, 40], myUserId: 30, usernames: { 10: '가', 20: '나', 30: '다', 40: '라' } });
    expect(plaque()).toHaveTextContent('이겼어요!');
    expect(plaque()).toHaveTextContent('흑 팀 승 — 가 · 다');
    expect(plaque()).toHaveTextContent('나 — 기권');
  });

  it('스냅샷으로 받은 5목 결과는 현판을 늦추지 않는다(이벤트로 받은 결과만 줄을 기다린다)', () => {
    seed({ result: FIVE, turnSeat: -1 });
    renderTable();
    expect(plaque().className).not.toContain('om-end-after-line');
  });
});

describe('D-340 — 흰 돌 미리보기 테두리', () => {
  it('흰 돌 미리보기에 먹 테두리가 붙는다', () => {
    seed({ moves: [{ seat: 0, x: 9, y: 9, timedOut: false }], turnSeat: 1 });
    const { svg } = renderTable({ myUserId: 20 });
    const point = { clientX: 10 + 4 * 20, clientY: 10 + 4 * 20, pointerId: 1, pointerType: 'touch' };
    fireEvent.pointerDown(svg, point);
    fireEvent.pointerUp(svg, point);
    const preview = screen.getByTestId('om-preview');
    expect(preview.getAttribute('class')).toContain('om-stone-white');
    expect(preview.querySelector('.om-preview-edge')).not.toBeNull();
  });
});
