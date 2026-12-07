import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DambadukTable, END_HOLD_MS, OUT_TEXT } from './DambadukTable';
import { useDambadukStore } from './dambadukStore';
import { pathWaypoints } from './dambadukGeometry';
import { useAuthStore } from '@/features/auth/authStore';
import { resetFinalCount } from '@/components/game/FinalCount';
import type { DambadukMatchEndedPayload, DambadukTableView, DambadukTerritory } from '@/types/dambaduk';
import { ONE_REGION, playingView, snapshot } from './dambadukFixtures';

const played = vi.fn();
vi.mock('@/features/sound/tableSfx', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/features/sound/tableSfx')>();
  return { ...real, playTableSfx: (...args: unknown[]) => played(...args), playCues: vi.fn() };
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

const NAMES = { 10: '가람', 20: '나래', 30: '다솜' };

function seed(view: DambadukTableView, turnRemainingMs: number | null = null) {
  act(() => {
    useDambadukStore.getState().reset('r1');
    useDambadukStore.getState().applySnapshot(snapshot(view, turnRemainingMs));
  });
}
const apply = (type: string, payload: unknown, seq = 2) =>
  act(() => {
    useDambadukStore.getState().applyEvent({ type, seq, payload });
  });

function renderTable(playerIds = [10, 20], props: Partial<React.ComponentProps<typeof DambadukTable>> = {}) {
  return render(
    <DambadukTable roomId="r1" playerIds={playerIds} myUserId={10} usernames={NAMES} turnSeconds={60} onExit={vi.fn()} {...props} />,
  );
}

const moved = (over: Record<string, unknown> = {}) => ({
  seat: 0,
  stoneId: 4,
  path: ['UP'],
  fromX: 2,
  fromY: 3,
  toX: 2,
  toY: 2,
  wall: 'UP',
  wallFace: 42 + 7 + 2,
  jumpedFace: -1,
  timedOut: false,
  ...over,
});

const ended = (over: Partial<DambadukMatchEndedPayload> = {}): DambadukMatchEndedPayload => ({
  reason: 'SEPARATED',
  standings: [
    { seat: 1, score: 20, largest: 20, rank: 1, exit: null },
    { seat: 0, score: 12, largest: 12, rank: 2, exit: null },
  ],
  winners: [1],
  draw: false,
  causeSeat: -1,
  territory: { regions: [], scores: [12, 20], largest: [12, 20] },
  moveCount: 30,
  ...over,
});

describe('D-338 담바둑 손맛', () => {
  beforeEach(() => {
    played.mockClear();
    resetFinalCount();
    useAuthStore.setState({ token: 't' } as never);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('스토어', () => {
    it('연속 시간 초과 수 — 스냅샷으로 받고, 자동 수면 +1·손으로 두면 0, 방금 받은 자동 수만 fresh', () => {
      seed(playingView({ timeouts: [0, 1] }));
      expect(useDambadukStore.getState().timeouts).toEqual([0, 1]);
      apply('STONE_MOVED', moved({ timedOut: true }));
      let st = useDambadukStore.getState();
      expect(st.timeouts).toEqual([1, 1]);
      expect(st.freshTimeouts[0]).toMatchObject({ kind: 'move' });
      expect(st.lastStoneId).toBe(4);
      apply('STONE_MOVED', moved({ seat: 1, stoneId: 5, fromX: 4, fromY: 3, toX: 4, toY: 2, wallFace: 42 + 7 + 4 }), 3);
      st = useDambadukStore.getState();
      expect(st.timeouts).toEqual([1, 0]);
      expect(st.lastStoneId).toBe(5);
      seed(playingView({ timeouts: [1, 0] }));
      expect(useDambadukStore.getState().freshTimeouts).toEqual({});
    });

    it('결과의 출처 — 이벤트로 받으면 true, 스냅샷이면 false', () => {
      seed(playingView());
      apply('MATCH_ENDED', ended());
      expect(useDambadukStore.getState().resultFromEvent).toBe(true);
      seed(playingView({ phase: 'ENDED', turnSeat: -1, result: ended() }));
      expect(useDambadukStore.getState().resultFromEvent).toBe(false);
    });

    it('집을 닫는 수 — 옮김 바로 뒤 터에서 점수가 늘면 그 옮김의 fxSeq, 탈주로 끝난 판은 잇지 않는다', () => {
      seed(playingView());
      apply('STONE_MOVED', moved());
      const fx = useDambadukStore.getState().fxSeq;
      const territory: DambadukTerritory = { ...ONE_REGION, scores: [6, 0], largest: [6, 0] };
      apply('TURN_CHANGED', { seat: 1, phase: 'PLAYING', territory, placeKinds: [], options: [] }, 3);
      expect(useDambadukStore.getState().closingFx).toBe(fx);
      // 차례가 선 뒤(탈주)의 판 끝은 담 착지가 아니다.
      seed(playingView({ turnSeat: 1 }));
      apply('STONE_MOVED', moved());
      apply('TURN_CHANGED', { seat: 1, phase: 'PLAYING', territory: ONE_REGION, placeKinds: [], options: [] }, 3);
      apply('MATCH_ENDED', ended({ reason: 'DESERTED' }), 4);
      expect(useDambadukStore.getState().closingFx).toBeNull();
    });
  });

  it('꺾은 길의 꺾이는 칸 — 곧은 길은 출발·도착 둘', () => {
    expect(pathWaypoints({ x: 2, y: 3 }, ['UP', 'UP'])).toEqual([
      { x: 2, y: 3 },
      { x: 2, y: 1 },
    ]);
    expect(pathWaypoints({ x: 2, y: 3 }, ['UP', 'LEFT'])).toEqual([
      { x: 2, y: 3 },
      { x: 2, y: 2 },
      { x: 1, y: 2 },
    ]);
  });

  describe('판 끝 — 붙잡기 뒤 결과·승패음', () => {
    it('이벤트로 받은 결과는 마지막 수 연출 동안 판을 붙잡고, 그 뒤에 배너·결과 카드·승패음(2인 짐 = 패배음)', () => {
      vi.useFakeTimers();
      seed(playingView());
      renderTable();
      apply('MATCH_ENDED', ended());
      expect(screen.queryByRole('status', { name: '판 결과' })).toBeNull();
      expect(screen.queryByTestId('db-end-banner')).toBeNull();
      expect(played).not.toHaveBeenCalledWith('match.lose', expect.anything());
      act(() => {
        vi.advanceTimersByTime(END_HOLD_MS);
      });
      const end = screen.getByRole('status', { name: '판 결과' });
      expect(within(end).getByText('졌어요')).toBeInTheDocument();
      expect(screen.getByTestId('db-end-banner')).toBeInTheDocument();
      expect(played).toHaveBeenCalledWith('match.lose', { gain: 1 });
      expect(played.mock.calls.filter(([c]) => String(c).startsWith('match.'))).toHaveLength(1);
    });

    it('3인 2위는 제목 "2위"·마침음(패배음 아님), 버튼은 [대기실로] + [나가기]', () => {
      vi.useFakeTimers();
      seed(playingView({ seatCount: 3, seatColors: [0, 1, 2], jumpsLeft: [1, 1, 1], timeouts: [0, 0, 0] }));
      renderTable([10, 20, 30], { onBackToRoom: vi.fn() });
      apply(
        'MATCH_ENDED',
        ended({
          standings: [
            { seat: 1, score: 20, largest: 20, rank: 1, exit: null },
            { seat: 0, score: 12, largest: 12, rank: 2, exit: null },
            { seat: 2, score: 3, largest: 3, rank: 3, exit: null },
          ],
          territory: { regions: [], scores: [12, 20, 3], largest: [12, 20, 3] },
        }),
      );
      act(() => {
        vi.advanceTimersByTime(END_HOLD_MS);
      });
      const end = screen.getByRole('status', { name: '판 결과' });
      expect(within(end).getByText('2위')).toBeInTheDocument();
      expect(played).toHaveBeenCalledWith('match.draw', { gain: 1 });
      expect(within(end).getByRole('button', { name: '대기실로' })).toHaveClass('game-btn-primary');
      expect(within(end).getByRole('button', { name: '나가기' })).not.toHaveClass('game-btn-primary');
    });

    it('스냅샷으로 받은 결과는 붙잡지 않고 현판만 — 배너·승패음 없음', () => {
      seed(playingView({ phase: 'ENDED', turnSeat: -1, options: [], result: ended() }));
      renderTable();
      expect(screen.getByRole('status', { name: '판 결과' })).toBeInTheDocument();
      expect(screen.queryByTestId('db-end-banner')).toBeNull();
      expect(played).not.toHaveBeenCalled();
    });
  });

  describe('시간 초과', () => {
    it('내 자동 수면 안내 + 좌석 "경고 1/2", 남의 자동 수는 경고만', () => {
      seed(playingView());
      renderTable();
      apply('STONE_MOVED', moved({ timedOut: true }));
      expect(screen.getByText('시간이 지나 자동으로 옮겼어요 — 한 번 더 넘기면 져요')).toBeInTheDocument();
      const strip = screen.getByRole('list', { name: '차례 순서와 점수' });
      expect(within(strip).getByText('가람').closest('li')).toHaveTextContent('경고 1/2');
      apply('STONE_MOVED', moved({ seat: 1, stoneId: 5, fromX: 4, fromY: 3, toX: 4, toY: 2, wallFace: 53, timedOut: true }), 3);
      expect(within(strip).getByText('나래').closest('li')).toHaveTextContent('경고 1/2');
      expect(screen.getAllByText(/시간이 지나 자동으로/)).toHaveLength(1);
    });

    it('3인은 "한 번 더 넘기면 빠져요", 빠지면 "빠졌어요 — 끝까지 볼 수 있어요"', () => {
      seed(playingView({ seatCount: 3, seatColors: [0, 1, 2], jumpsLeft: [1, 1, 1], timeouts: [0, 0, 0] }));
      renderTable([10, 20, 30]);
      apply('STONE_MOVED', moved({ timedOut: true }));
      expect(screen.getByText('시간이 지나 자동으로 옮겼어요 — 한 번 더 넘기면 빠져요')).toBeInTheDocument();
      apply('SEAT_OUT', { seat: 0, reason: 'TIMEOUT', removedStoneIds: [] }, 3);
      expect(screen.getAllByText(OUT_TEXT, { exact: false }).length).toBeGreaterThanOrEqual(2); // 안내 + 상태 줄
    });

    it('내 차례 마지막 3초에 큰 숫자, 남의 차례엔 없다', () => {
      seed(playingView(), 2500);
      const view = renderTable();
      expect(document.querySelector('.game-final-count')).toHaveTextContent('3');
      view.unmount();
      seed(playingView({ turnSeat: 1 }), 2500);
      renderTable();
      expect(document.querySelector('.game-final-count')).toBeNull();
    });
  });

  describe('판 표시', () => {
    const homes: DambadukTerritory = {
      regions: [
        { cells: [0, 1, 7, 8], kind: 'HOME', owner: 0, seats: [0] },
        { cells: [6], kind: 'EMPTY', owner: -1, seats: [] },
        {
          cells: Array.from({ length: 49 }, (_, i) => i).filter((i) => ![0, 1, 7, 8, 6].includes(i)),
          kind: 'CONTESTED',
          owner: -1,
          seats: [0, 1],
        },
      ],
      scores: [4, 0],
      largest: [4, 0],
    };

    it('집마다 "N칸" 패·주인 색 테두리, 빈 터만 빗금', () => {
      seed(playingView({ territory: homes }));
      renderTable();
      const board = document.querySelector('.db-board')!;
      expect(board.querySelector('.db-home-size.db-c-black')).toHaveTextContent('4칸');
      // 2×2 집의 바깥 변 8개(안쪽 변은 없다).
      expect(board.querySelectorAll('.db-home-edge rect')).toHaveLength(8);
      expect(board.querySelectorAll('.db-empty-hatch line')).toHaveLength(4);
    });

    it('마지막으로 옮긴 돌에 표식 — 다음 수까지 남는다(봇이 놓은 돌도)', () => {
      seed(playingView());
      renderTable();
      apply('STONE_MOVED', moved({ seat: 1, stoneId: 5, fromX: 4, fromY: 3, toX: 4, toY: 2, wallFace: 53 }));
      expect(document.querySelector('[data-stone-id="5"]')).toHaveClass('db-stone-last');
      apply('TURN_CHANGED', { seat: 0, phase: 'PLAYING', territory: ONE_REGION, placeKinds: [], options: [] }, 3);
      expect(document.querySelector('[data-stone-id="5"]')).toHaveClass('db-stone-last');
      expect(document.querySelectorAll('.db-stone-last')).toHaveLength(1);
    });

    it('꺾은 길로 받은 수는 두 토막 표시(left·top 전환을 끄고 길 연출), 곧은 길은 그대로', () => {
      seed(playingView());
      renderTable();
      apply('STONE_MOVED', moved({ seat: 1, stoneId: 2, path: ['DOWN', 'LEFT'], fromX: 5, fromY: 1, toX: 4, toY: 2, wallFace: 53 }));
      expect(document.querySelector('[data-stone-id="2"]')).toHaveClass('db-stone-bend');
      apply('STONE_MOVED', moved({ seat: 0, stoneId: 4, path: ['UP'], wallFace: 51 }), 3);
      expect(document.querySelector('.db-stone-bend')).toBeNull();
    });

    it('집을 닫는 담만 큰 착지', () => {
      seed(playingView());
      renderTable();
      apply('STONE_MOVED', moved());
      const board = document.querySelector('.db-board')!;
      expect(board.className).not.toMatch(/db-board-thud-big/);
      apply(
        'TURN_CHANGED',
        { seat: 1, phase: 'PLAYING', territory: { ...homes, scores: [4, 0] }, placeKinds: [], options: [] },
        3,
      );
      expect(board.className).toMatch(/db-board-thud-big/);
      expect(board.querySelector('.db-wall-closing')).not.toBeNull();
      expect(board.querySelector('.db-wall-ring-big')).not.toBeNull();
    });
  });
});
