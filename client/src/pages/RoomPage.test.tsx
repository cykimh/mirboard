import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomPage } from './RoomPage';
import { ApiError } from '@/api/client';
import type { JoinOrReconnectResponse } from '@/api/rooms';
import { useAuthStore } from '@/features/auth/authStore';
import { useToastStore } from '@/components/toast/toastStore';
import { markSpectateNoticeSeen } from '@/features/lobby/SpectateNotice';
import { useRoomMeta } from '@/ws/useRoomMeta';
import { runResumeGate } from '@/ws/hiddenIdle';
import { roomsApi } from '@/api/rooms';
import { preloadTutorial } from '@/features/tutorial/gameTutorials';
import type { GameSummary, Room, RoomOption } from '@/types/api';

/**
 * D-106 정정 — 대기실의 좌석 정책 라벨.
 *
 * <p>이 파일이 없어서 결함이 UI 에서 안 잡혔다. 처음 구현은 팀 없는 게임에서 좌석 정책
 * 행을 **숨겼는데**, 좌석 정책은 게임 중립이다(`RANDOM` 은 좌석 순서를 섞을 뿐이고
 * `domain.game` 은 `TeamPolicy` 를 모른다). 개인전에서도 좌석 순서 = 턴 순서라 의미가
 * 있으므로, 숨기지 않고 라벨만 바꾼다.
 *
 * <p>세 번째 케이스(로딩 중 미표시)가 핵심이다 — 기본값을 "좌석 순서"로 두고 그리면
 * 티츄에서 "좌석 순서"가 한 프레임 떴다 "팀 배정"으로 바뀐다.
 */

vi.mock('@/ws/useRoomMeta', () => ({ useRoomMeta: vi.fn() }));
// D-363 — 튜토리얼은 진짜 로더로 받되, 대기실이 미리 받는지 볼 수 있게 미리 받기만 감싼다.
vi.mock('@/features/tutorial/gameTutorials', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/tutorial/gameTutorials')>();
  return { ...actual, preloadTutorial: vi.fn(actual.preloadTutorial) };
});

const { joinOrReconnect, spectate, loadGame, names, stats, headToHead } = vi.hoisted(() => ({
  joinOrReconnect: vi.fn(),
  spectate: vi.fn(),
  loadGame: vi.fn(),
  names: vi.fn(),
  // D-146 — 참가자 카드의 계급·전적. 기본은 기록 없음.
  stats: vi.fn((_token: string, _id: number) => Promise.resolve({ games: [] as unknown[] })),
  // D-154 — 나와 상대 전적. 기본은 없음.
  headToHead: vi.fn((_token: string, _id: number, _game?: string) => Promise.resolve({ entries: [] as unknown[] })),
}));

vi.mock('@/api/rooms', () => ({
  roomsApi: {
    joinOrReconnect,
    spectate,
    leave: vi.fn(),
    setReady: vi.fn(),
    updateTeamPolicy: vi.fn(),
    abort: vi.fn(),
    get: vi.fn(),
    stopSpectating: vi.fn(),
    startNow: vi.fn(),
    startCountdown: vi.fn(() => Promise.resolve()),
    join: vi.fn(),
    updateSettings: vi.fn(),
    kick: vi.fn(),
    addBot: vi.fn(),
    removeBot: vi.fn(),
  },
}));
vi.mock('@/api/games', () => ({ loadGame }));
vi.mock('@/api/users', () => ({ usersApi: { names, stats, headToHead } }));

// 게임판은 소켓을 여는 무거운 컴포넌트라 props 만 잡는 스텁으로 바꾼다 (D-120). 텍스트는
// 대기실 튜토리얼 테스트(D-121)가 IN_GAME 분기 진입을 확인하는 데 쓴다.
const { skullProps, tichuProps, oneCardProps, cloudRouteProps } = vi.hoisted(() => ({
  skullProps: [] as Record<string, unknown>[],
  tichuProps: [] as Record<string, unknown>[],
  oneCardProps: [] as Record<string, unknown>[],
  cloudRouteProps: [] as Record<string, unknown>[],
}));
vi.mock('@/features/skullking/SkullKingTable', () => ({
  SkullKingTable: (props: Record<string, unknown>) => {
    skullProps.push(props);
    return <div data-testid="skullking-table">스컬킹 게임판</div>;
  },
}));
vi.mock('@/features/onecard/OneCardTable', () => ({
  OneCardTable: (props: Record<string, unknown>) => {
    oneCardProps.push(props);
    return <div data-testid="onecard-table">원카드 게임판</div>;
  },
}));
vi.mock('@/features/cloudroute/CloudRouteTable', () => ({
  CloudRouteTable: (props: Record<string, unknown>) => {
    cloudRouteProps.push(props);
    return <div data-testid="cloudroute-table">구름항로 게임판</div>;
  },
}));
vi.mock('@/features/tichu/GameTable', () => ({
  GameTable: (props: Record<string, unknown>) => {
    tichuProps.push(props);
    return <div data-testid="tichu-table">티츄 게임판</div>;
  },
}));

const ROOM: Room = {
  roomId: 'r1',
  name: '테스트 방',
  gameType: 'TICHU',
  status: 'WAITING',
  hostId: 1,
  capacity: 4,
  playerCount: 1,
  playerIds: [1],
  teamPolicy: 'SEQUENTIAL',
  readyUserIds: [],
  spectatorIds: [],
  targetScore: 1000,
  turnSeconds: 0,
  stake: 0,
} as unknown as Room;

function game(id: string, options: RoomOption[]): GameSummary {
  return {
    id,
    displayName: id,
    shortDescription: '',
    minPlayers: 2,
    maxPlayers: 8,
    status: 'AVAILABLE',
    supportedRoomOptions: options,
  };
}

function renderRoom(room: Partial<Room> = {}, mode: JoinOrReconnectResponse['mode'] = 'JOINED') {
  joinOrReconnect.mockResolvedValue({ mode, room: { ...ROOM, ...room } });
  return render(
    <MemoryRouter initialEntries={['/rooms/r1']}>
      <Routes>
        <Route path="/rooms/:roomId" element={<RoomPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('RoomPage — 좌석 정책 라벨 (D-106 정정)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // 실제 계약: { names: [{userId, username}] } — 배열이다.
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  it('팀이 있는 게임이면 "팀 배정" 으로 부른다', async () => {
    loadGame.mockResolvedValue(game('TICHU', ['TARGET_SCORE', 'TEAMS', 'BETTING']));
    renderRoom({ gameType: 'TICHU' });

    expect(await screen.findByText('팀 배정')).toBeTruthy();
    expect(screen.queryByText('좌석 순서')).toBeNull();
  });

  it('개인전이면 숨기지 않고 "좌석 순서" 로 부른다', async () => {
    loadGame.mockResolvedValue(game('SKULL_KING', []));
    renderRoom({ gameType: 'SKULL_KING' });

    // 한때 이 행을 통째로 숨겼다 — 개인전에서도 좌석 순서 = 턴 순서라 유효한 기능이다.
    expect(await screen.findByText('좌석 순서')).toBeTruthy();
    expect(screen.queryByText('팀 배정')).toBeNull();
  });

  it('카탈로그 조회 전에는 행을 그리지 않는다 (라벨 깜빡임 방지)', async () => {
    let resolve!: (g: GameSummary) => void;
    loadGame.mockReturnValue(new Promise<GameSummary>((r) => { resolve = r; }));
    renderRoom({ gameType: 'TICHU' });

    // 방은 이미 렌더됐지만 게임 메타는 아직 — 여기서 "좌석 순서"를 그리면
    // 곧바로 "팀 배정"으로 바뀌어 깜빡인다.
    await screen.findByText('테스트 방');
    expect(screen.queryByText('좌석 순서')).toBeNull();
    expect(screen.queryByText('팀 배정')).toBeNull();

    resolve(game('TICHU', ['TEAMS']));
    expect(await screen.findByText('팀 배정')).toBeTruthy();
  });

  it('게임 메타 조회에 실패해도 좌석 정책은 계속 쓸 수 있다', async () => {
    loadGame.mockRejectedValue(new Error('network'));
    renderRoom({ gameType: 'SKULL_KING' });

    // 실패는 빈 배열 폴백 — 라벨만 보수적으로 중립이 되고 기능은 유지된다.
    expect(await screen.findByText('좌석 순서')).toBeTruthy();
  });
});

describe('RoomPage — 대기실 헤더 라벨 (D-110)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  it('게임 표시명과 한국어 상태를 쓰고 enum 원문을 노출하지 않는다', async () => {
    loadGame.mockResolvedValue({ ...game('SKULL_KING', []), displayName: '스컬킹' });
    renderRoom({ gameType: 'SKULL_KING' });

    expect(await screen.findByText(/스컬킹 · 대기 중 · 1\/4/)).toBeTruthy();
    expect(screen.queryByText(/SKULL_KING|WAITING/)).toBeNull();
  });

  it('게임 메타 조회에 실패하면 게임 id 로 폴백한다', async () => {
    loadGame.mockRejectedValue(new Error('network'));
    renderRoom({ gameType: 'SKULL_KING' });

    expect(await screen.findByText(/SKULL_KING · 대기 중 · 1\/4/)).toBeTruthy();
  });
});

/**
 * D-120 — 봇 방은 매치가 끝나면 서버가 방을 FINISHED 로 바꾸고, 그 메타가 게임 이벤트보다
 * 먼저 올 수 있다. 그때 게임판을 내리면 라운드 10 결과와 최종 점수를 볼 수 없다. 그래서
 * **이 세션에서 IN_GAME→FINISHED 전이를 본** 스컬킹·원카드(D-129) 게임판은 내리지 않는다 —
 * 메타와 게임 이벤트의 도착 순서와 무관한 판단이다.
 */
describe('RoomPage — 종료 전이 후 게임판 유지 (D-120)', () => {
  const metaCallback = () => vi.mocked(useRoomMeta).mock.calls.at(-1)![2];

  beforeEach(() => {
    vi.clearAllMocks();
    skullProps.length = 0;
    tichuProps.length = 0;
    oneCardProps.length = 0;
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  it('스컬킹 게임 중 FINISHED 를 받으면 게임판을 유지하고 roomFinished 를 넘긴다', async () => {
    loadGame.mockResolvedValue(game('SKULL_KING', []));
    renderRoom({ gameType: 'SKULL_KING', status: 'IN_GAME' });
    await screen.findByTestId('skullking-table');
    expect(skullProps.at(-1)!.roomFinished).toBe(false);

    act(() => {
      metaCallback()({ ...ROOM, gameType: 'SKULL_KING', status: 'FINISHED' } as Room);
    });

    expect(screen.getByTestId('skullking-table')).toBeInTheDocument();
    expect(skullProps.at(-1)!.roomFinished).toBe(true);
    expect(screen.queryByText('게임이 종료되었습니다.')).toBeNull();
  });

  /**
   * D-122 — FINISHED 방에서 누가 나가면 서버가 `LREM` 으로 좌석 목록을 당겼고(서버는 D-122 로
   * 막았다), 유지된 게임판은 매번 최신 메타의 playerIds·botSeats 로 그렸다. 엔진 좌석 번호는
   * 그대로라 남은 사람 화면의 이름·(나)·봇 표시가 한 칸씩 밀렸다. 전이 직전 IN_GAME 의
   * 좌석 목록을 얼려 넘긴다.
   */
  it('유지된 게임판은 전이 직전 IN_GAME 좌석 목록을 고정해 넘긴다 — 뒤이은 퇴장 메타에 밀리지 않는다', async () => {
    // 나(1)는 좌석 1. 좌석 0 은 다른 사람(2), 2·3 은 봇.
    const inGame = {
      ...ROOM,
      gameType: 'SKULL_KING',
      status: 'IN_GAME',
      playerIds: [2, 1, 900, 901],
      botSeats: [2, 3],
    } as Room;
    loadGame.mockResolvedValue(game('SKULL_KING', []));
    renderRoom(inGame);
    await screen.findByTestId('skullking-table');
    expect(skullProps.at(-1)!.playerIds).toEqual([2, 1, 900, 901]);

    act(() => {
      metaCallback()({ ...inGame, status: 'FINISHED' } as Room);
    });
    // 좌석 0 의 사람이 '메인으로'를 눌러 나간 메타 — 목록이 당겨지고 봇 좌석도 재계산된다.
    // (참가자 집합이 바뀌어 이름 재조회가 돈다 — async act 로 그 갱신까지 흘려보낸다.)
    await act(async () => {
      metaCallback()({
        ...inGame,
        status: 'FINISHED',
        playerIds: [1, 900, 901],
        botSeats: [1, 2],
      } as Room);
    });

    const last = skullProps.at(-1)!;
    expect(last.roomFinished).toBe(true);
    expect(last.playerIds).toEqual([2, 1, 900, 901]);
    expect(last.botSeats).toEqual([2, 3]);
  });

  it('게임 중에는 고정하지 않고 최신 메타를 그대로 넘긴다', async () => {
    const inGame = {
      ...ROOM,
      gameType: 'SKULL_KING',
      status: 'IN_GAME',
      playerIds: [1, 2],
      botSeats: [],
    } as unknown as Room;
    loadGame.mockResolvedValue(game('SKULL_KING', []));
    renderRoom(inGame);
    await screen.findByTestId('skullking-table');

    act(() => {
      metaCallback()({ ...inGame, botSeats: [1] } as Room);
    });

    expect(skullProps.at(-1)!.botSeats).toEqual([1]);
  });

  it('처음부터 FINISHED 로 들어오면(새로고침) 기존 종료 카드', async () => {
    loadGame.mockResolvedValue(game('SKULL_KING', []));
    renderRoom({ gameType: 'SKULL_KING', status: 'FINISHED' });

    expect(await screen.findByText('게임이 종료되었습니다.')).toBeInTheDocument();
    expect(screen.queryByTestId('skullking-table')).toBeNull();
  });

  // D-129 — 원카드는 종료 화면(순위)을 가진 두 번째 게임이다. 이 분기가 없으면 원카드 방이 티츄 게임판으로 떨어진다.
  it('원카드 게임 중이면 원카드 게임판을 그린다 — 티츄 게임판으로 떨어지지 않는다', async () => {
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    renderRoom({ gameType: 'ONE_CARD', status: 'IN_GAME', playerIds: [1, 2, 3] });

    await screen.findByTestId('onecard-table');
    expect(screen.queryByTestId('tichu-table')).toBeNull();
    expect(oneCardProps.at(-1)!.playerIds).toEqual([1, 2, 3]);
    expect(oneCardProps.at(-1)!.roomFinished).toBe(false);
  });

  it('원카드도 게임 중 FINISHED 를 받으면 게임판을 유지하고 roomFinished 를 넘긴다', async () => {
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    renderRoom({ gameType: 'ONE_CARD', status: 'IN_GAME' });
    await screen.findByTestId('onecard-table');

    act(() => {
      metaCallback()({ ...ROOM, gameType: 'ONE_CARD', status: 'FINISHED' } as Room);
    });

    expect(screen.getByTestId('onecard-table')).toBeInTheDocument();
    expect(oneCardProps.at(-1)!.roomFinished).toBe(true);
  });

  // D-213 — 구름항로도 종료 화면(순위)을 가진 게임이다. 분기가 없으면 스컬킹 게임판으로 떨어진다.
  it('구름항로 게임 중이면 구름항로 게임판을 그리고, FINISHED 를 받아도 유지한다', async () => {
    loadGame.mockResolvedValue(game('CLOUD_ROUTE', []));
    renderRoom({ gameType: 'CLOUD_ROUTE', status: 'IN_GAME', playerIds: [1, 2] });

    await screen.findByTestId('cloudroute-table');
    expect(screen.queryByTestId('skullking-table')).toBeNull();
    expect(cloudRouteProps.at(-1)!.playerIds).toEqual([1, 2]);

    act(() => {
      metaCallback()({ ...ROOM, gameType: 'CLOUD_ROUTE', status: 'FINISHED' } as Room);
    });
    expect(screen.getByTestId('cloudroute-table')).toBeInTheDocument();
    expect(cloudRouteProps.at(-1)!.roomFinished).toBe(true);
  });

  // D-240 — 티츄도 봇 판(fillWithBots)이 끝나 FINISHED 를 받으면 결과 화면(게임판)을 유지한다. [대기실로]는 없다(대기실이 없다).
  it('티츄도 봇 판이 끝나 FINISHED 를 받으면 게임판을 유지하고 roomFinished 를 넘긴다', async () => {
    loadGame.mockResolvedValue(game('TICHU', ['TARGET_SCORE', 'TEAMS', 'BETTING']));
    const botRoom = {
      gameType: 'TICHU',
      status: 'IN_GAME',
      playerIds: [1, 900, 901, 902],
      playerCount: 4,
      botSeats: [1, 2, 3],
      fillWithBots: true,
    } as Partial<Room>;
    renderRoom(botRoom);
    await screen.findByTestId('tichu-table');
    expect(tichuProps.at(-1)!.roomFinished).toBe(false);

    act(() => {
      metaCallback()({ ...ROOM, ...botRoom, status: 'FINISHED' } as Room);
    });

    expect(screen.getByTestId('tichu-table')).toBeInTheDocument();
    expect(screen.queryByText('게임이 종료되었습니다.')).toBeNull();
    const last = tichuProps.at(-1)!;
    expect(last.roomFinished).toBe(true);
    expect(last.onBackToRoom).toBeUndefined();
    expect(last.onExit).toBeTypeOf('function');
    // 끝난 방에는 강제 종료가 없다(서버도 IN_GAME 만 받는다).
    expect(last.onAbort).toBeUndefined();
    expect(last.playerIds).toEqual([1, 900, 901, 902]);
  });

  it('티츄도 처음부터 FINISHED 로 들어오면(새로고침) 기존 종료 카드', async () => {
    loadGame.mockResolvedValue(game('TICHU', ['TEAMS']));
    renderRoom({ gameType: 'TICHU', status: 'FINISHED' });

    expect(await screen.findByText('게임이 종료되었습니다.')).toBeInTheDocument();
    expect(screen.queryByTestId('tichu-table')).toBeNull();
  });
});

describe('RoomPage — 대기실 첫 입장 튜토리얼 (D-121)', () => {
  const SK_KEY = 'mirboard.tutorial.skull_king.seen.v1';
  const SK_TITLE = '스컬킹에 오신 걸 환영합니다';

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useRoomMeta).mockReset();
    // setup.ts 의 MemoryStorage 는 파일 안에서 테스트 간에 유지된다 — 직접 비운다.
    localStorage.clear();
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
    loadGame.mockResolvedValue({ ...game('SKULL_KING', []), displayName: '스컬킹' });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  // D-154 — 방을 만들거나 처음 들어와도 게임 소개(튜토리얼)를 저절로 띄우지 않는다(사용자 결정). "게임 방법" 버튼으로만 연다.
  it('그 게임 대기실에 처음 들어와도 자동으로 뜨지 않는다 — 버튼으로 열고 닫으면 본 것으로 기록', async () => {
    renderRoom({ gameType: 'SKULL_KING' });

    await screen.findByText('테스트 방');
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '게임 방법' }));
    // D-363 — 내용은 따로 받는 조각이라 받은 뒤(제목이 보인 뒤) 닫는다.
    await screen.findByRole('heading', { name: SK_TITLE });
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));

    expect(localStorage.getItem(SK_KEY)).toBe('1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('D-363 — 대기실에 들어오면 그 게임 튜토리얼을 미리 받는다(게임 방법을 열 때 기다리지 않게)', async () => {
    renderRoom({ gameType: 'SKULL_KING' });

    await screen.findByText('테스트 방');
    expect(preloadTutorial).toHaveBeenCalledWith('SKULL_KING');
  });

  it('티츄는 레거시 키를 본 사람에게 다시 띄우지 않는다', async () => {
    localStorage.setItem('mirboard.tutorial.seen.v1', '1');
    loadGame.mockResolvedValue(game('TICHU', ['TEAMS']));
    renderRoom({ gameType: 'TICHU' });

    await screen.findByText('팀 배정');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('헤더 "게임 방법" 버튼으로 다시 연다', async () => {
    localStorage.setItem(SK_KEY, '1');
    renderRoom({ gameType: 'SKULL_KING' });

    fireEvent.click(await screen.findByRole('button', { name: '게임 방법' }));
    expect(await screen.findByRole('heading', { name: SK_TITLE })).toBeInTheDocument();
  });

  it('튜토리얼이 없는 게임이면 버튼도 다이얼로그도 없다', async () => {
    loadGame.mockResolvedValue(game('NEW_GAME', []));
    renderRoom({ gameType: 'NEW_GAME' });

    await screen.findByText('테스트 방');
    expect(screen.queryByRole('button', { name: '게임 방법' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('IN_GAME 방으로 바로 들어오면 대기실 튜토리얼을 띄우지 않는다', async () => {
    renderRoom({ gameType: 'SKULL_KING', status: 'IN_GAME' });

    await screen.findByText('스컬킹 게임판');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(SK_KEY)).toBeNull();
  });

  it('연 채로 게임이 시작되면 닫고, 판이 끝나 대기실에 돌아와도 다시 열리지 않는다', async () => {
    let pushRoom!: (r: Room) => void;
    vi.mocked(useRoomMeta).mockImplementation((_id, _token, onRoom) => {
      pushRoom = onRoom;
    });
    localStorage.setItem(SK_KEY, '1');
    renderRoom({ gameType: 'SKULL_KING' });

    fireEvent.click(await screen.findByRole('button', { name: '게임 방법' }));
    expect(await screen.findByRole('heading', { name: SK_TITLE })).toBeInTheDocument();

    act(() => pushRoom({ ...ROOM, gameType: 'SKULL_KING', status: 'IN_GAME' }));
    expect(await screen.findByText('스컬킹 게임판')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => pushRoom({ ...ROOM, gameType: 'SKULL_KING', status: 'WAITING' }));
    // D-153 — 결과 화면을 유지하다가 [대기실로]로 넘어간다.
    act(() => (skullProps.at(-1)!.onBackToRoom as () => void)());
    expect(await screen.findByText('테스트 방')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

/**
 * D-133 — 대기실 "초대 링크". 방 주소 그대로(`/rooms/<방ID>`)를 공유창·복사·수동 입력란으로 건넨다. 초대는 시작 전에만
 * 의미가 있어(시작하면 자리가 없다) 대기실(WAITING)에만 둔다. 결과별 표시는 `InviteLinkButton.test` 가 자세히 본다.
 */
describe('RoomPage — 초대 링크 (D-133)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
    loadGame.mockResolvedValue({ ...game('ONE_CARD', []), displayName: '원카드' });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  it('대기실에는 "초대 링크" 버튼이 있다', async () => {
    renderRoom({ gameType: 'ONE_CARD' });

    expect(await screen.findByRole('button', { name: '초대 링크' })).toBeInTheDocument();
  });

  it('게임 중(IN_GAME) 화면에는 없다', async () => {
    renderRoom({ gameType: 'ONE_CARD', status: 'IN_GAME' });

    await screen.findByTestId('onecard-table');
    expect(screen.queryByRole('button', { name: '초대 링크' })).toBeNull();
  });

  it('끝난 방(FINISHED) 화면에도 없다', async () => {
    loadGame.mockResolvedValue(game('TICHU', ['TEAMS']));
    renderRoom({ gameType: 'TICHU', status: 'FINISHED' });

    await screen.findByText('게임이 종료되었습니다.');
    expect(screen.queryByRole('button', { name: '초대 링크' })).toBeNull();
  });

  it('공유창·클립보드가 없으면(앱 내 브라우저) 이 방 주소가 선택된 입력란을 보인다', async () => {
    renderRoom({ gameType: 'ONE_CARD' });

    fireEvent.click(await screen.findByRole('button', { name: '초대 링크' }));

    const input = (await screen.findByLabelText('직접 복사해 주세요')) as HTMLInputElement;
    expect(input.value).toBe(`${window.location.origin}/rooms/r1`);
    expect(document.activeElement).toBe(input);
    expect(input.selectionEnd).toBe(input.value.length);
  });

  it('클립보드가 있으면 이 방 주소를 복사하고 알린다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      renderRoom({ gameType: 'ONE_CARD' });

      fireEvent.click(await screen.findByRole('button', { name: '초대 링크' }));

      // D-157 — 알림은 토스트(앱에 하나뿐인 Toaster 가 그린다 — 여기선 스토어로 본다).
      await waitFor(() =>
        expect(useToastStore.getState().toasts.map((t) => t.message)).toContain('링크를 복사했어요'),
      );
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/rooms/r1`);
    } finally {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  // IP-3 — 사람으로 꽉 찬 대기실의 링크를 연 친구는 관전으로 들어온다. "바로 이 방에 들어와요"는 거짓이다.
  it('사람으로 꽉 찬 대기실이면 "링크를 받은 친구는 관전으로 들어와요"', async () => {
    renderRoom({ gameType: 'ONE_CARD', capacity: 2, playerCount: 2, playerIds: [1, 2], botSeats: [] });

    // D-146 — 설명은 버튼 title.
    expect(await screen.findByRole('button', { name: '초대 링크' })).toHaveAttribute(
      'title',
      '자리가 다 찼어요 — 링크를 받은 친구는 관전으로 들어와요',
    );
  });

  it('빈자리가 있으면 "친구가 바로 이 방에 들어와요"', async () => {
    renderRoom({ gameType: 'ONE_CARD', capacity: 4, playerCount: 1, playerIds: [1] });

    expect(await screen.findByRole('button', { name: '초대 링크' })).toHaveAttribute(
      'title',
      '링크를 보내면 친구가 바로 이 방에 들어와요',
    );
  });

  // 게스트 방은 기본 봇 채우기라 만들자마자 꽉 찬다. 봇은 자리를 비켜 주지 않으므로(봇 자리 비켜주기는 기각 — 사람과 할 때는 봇을
  // 없앤다) 링크를 받은 친구는 관전으로 들어온다 — 봇 자리도 찬 자리다.
  it('봇까지 다 찬 대기실(게스트 봇 채우기 방)도 "링크를 받은 친구는 관전으로 들어와요"', async () => {
    renderRoom({ gameType: 'ONE_CARD', capacity: 2, playerCount: 2, playerIds: [1, 900], botSeats: [1], fillWithBots: true });

    // D-146 — 설명은 버튼 title.
    expect(await screen.findByRole('button', { name: '초대 링크' })).toHaveAttribute(
      'title',
      '자리가 다 찼어요 — 링크를 받은 친구는 관전으로 들어와요',
    );
  });
});

/**
 * D-133 — 방 주소로 처음 연 탭은 서버가 넣은 방 제목("{게임} · {방 이름}")으로 시작한다. SPA 는 제목을 관리하지 않으므로
 * 방 화면을 떠날 때 기본 제목으로 되돌린다 — 허브로 나가거나 다른 방에 가도 처음 방 이름이 탭·방문 기록에 남지 않게(IP-5).
 */
describe('RoomPage — 탭 제목 (D-133)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
    loadGame.mockResolvedValue({ ...game('ONE_CARD', []), displayName: '원카드' });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  it('방 화면을 떠나면 서버가 넣은 방 제목을 기본 제목으로 되돌린다', async () => {
    document.title = '원카드 · 금요일 한 판';
    const view = renderRoom({ gameType: 'ONE_CARD' });
    await screen.findByText('테스트 방');

    view.unmount();

    expect(document.title).toBe('티츄·스컬킹·원카드');
  });
});

/**
 * D-133 — 초대 링크로 들어왔는데 자리가 없거나 방이 사라졌을 때. 서버 오류 문구("Room capacity exceeded" 등)를
 * 그대로 보이지 않고 다음 행동을 제안한다 — 자리 없음은 관전, 방 없음은 메인으로. (서버 `join-or-reconnect` 는 꽉 찬
 * 대기실·진행 중 방이면 이미 관전으로 받으므로 이 패널은 확인과 입장 사이에 자리가 찬 경합에서 뜬다.)
 */
describe('RoomPage — 자리 없음·방 없음 (D-133)', () => {
  function renderRejected(err: ApiError) {
    joinOrReconnect.mockRejectedValue(err);
    return render(
      <MemoryRouter initialEntries={['/rooms/r1']}>
        <Routes>
          <Route path="/rooms/:roomId" element={<RoomPage />} />
          <Route path="/games" element={<div>GAMES_PAGE</div>} />
        </Routes>
      </MemoryRouter>,
    );
  }

  const apiError = (status: number, code: string, message: string) =>
    new ApiError(status, { error: { code, message } });

  beforeEach(() => {
    vi.clearAllMocks();
    skullProps.length = 0;
    names.mockResolvedValue({ names: [{ userId: 2, username: 'host' }] });
    loadGame.mockResolvedValue({ ...game('SKULL_KING', []), displayName: '스컬킹' });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'friend' } as never });
  });

  it.each([
    ['ROOM_FULL', 'Room capacity exceeded'],
    ['GAME_ALREADY_STARTED', 'Game already started'],
  ])('%s 면 오류 문구 대신 "자리가 없어요 — 관전할까요?"와 관전하기·메인으로', async (code, message) => {
    renderRejected(apiError(409, code, message));

    expect(await screen.findByText('자리가 없어요 — 관전할까요?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '관전하기' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '메인으로' })).toHaveAttribute('href', '/games');
    expect(screen.queryByText(message)).toBeNull();
  });

  it('관전하기를 누르면 관전으로 들어가 그 방을 다시 그린다 — 진행 중이면 관전자 게임판', async () => {
    renderRejected(apiError(409, 'GAME_ALREADY_STARTED', 'Game already started'));
    spectate.mockResolvedValue({
      ...ROOM,
      gameType: 'SKULL_KING',
      status: 'IN_GAME',
      hostId: 2,
      playerIds: [2, 3],
      playerCount: 2,
      spectatorIds: [1],
    } as Room);

    fireEvent.click(await screen.findByRole('button', { name: '관전하기' }));

    expect(await screen.findByTestId('skullking-table')).toBeInTheDocument();
    expect(spectate).toHaveBeenCalledWith('tok', 'r1');
    expect(skullProps.at(-1)!.spectator).toBe(true);
    expect(screen.queryByText('자리가 없어요 — 관전할까요?')).toBeNull();
    // D-133 결정 A — 패널에서 본인이 고른 관전이라 "…관전으로 들어왔어요" 안내는 없다.
    expect(screen.queryByText(/관전으로 들어왔어요/)).toBeNull();
  });

  it('꽉 찬 대기실에서 관전하기를 누르면 관전 중 대기실을 본다', async () => {
    renderRejected(apiError(409, 'ROOM_FULL', 'Room capacity exceeded'));
    spectate.mockResolvedValue({
      ...ROOM,
      gameType: 'SKULL_KING',
      hostId: 2,
      capacity: 2,
      playerIds: [2, 3],
      playerCount: 2,
      spectatorIds: [1],
    } as Room);

    fireEvent.click(await screen.findByRole('button', { name: '관전하기' }));

    expect(await screen.findByText('관전 중 — 본인 손패는 표시되지 않습니다.')).toBeInTheDocument();
  });

  it('메인으로를 누르면 허브로 간다', async () => {
    renderRejected(apiError(409, 'ROOM_FULL', 'Room capacity exceeded'));

    fireEvent.click(await screen.findByRole('link', { name: '메인으로' }));

    expect(await screen.findByText('GAMES_PAGE')).toBeInTheDocument();
  });

  it('ROOM_NOT_FOUND 면 "방이 없어졌어요"와 메인으로 — 관전하기는 없고 서버 문구도 보이지 않는다', async () => {
    renderRejected(apiError(404, 'ROOM_NOT_FOUND', 'Room not found'));

    expect(await screen.findByText('방이 없어졌어요')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '메인으로' })).toHaveAttribute('href', '/games');
    expect(screen.queryByRole('button', { name: '관전하기' })).toBeNull();
    expect(screen.queryByText('Room not found')).toBeNull();
  });

  it('관전하기 사이에 방이 사라지면 "방이 없어졌어요"로 바뀐다', async () => {
    renderRejected(apiError(409, 'ROOM_FULL', 'Room capacity exceeded'));
    spectate.mockRejectedValue(apiError(404, 'ROOM_NOT_FOUND', 'Room not found'));

    fireEvent.click(await screen.findByRole('button', { name: '관전하기' }));

    expect(await screen.findByText('방이 없어졌어요')).toBeInTheDocument();
  });

  // D-138 — 그 밖의 오류도 서버 영어 원문 대신 한국어(api/errorText).
  it('그 밖의 오류는 한국어 문구로 보인다', async () => {
    renderRejected(apiError(409, 'ALREADY_IN_ROOM', 'User already in room'));

    expect(await screen.findByText('이미 이 방에 있어요')).toBeInTheDocument();
    expect(screen.queryByText('User already in room')).toBeNull();
    expect(screen.queryByText('자리가 없어요 — 관전할까요?')).toBeNull();
  });
});

/**
 * D-133 결정 A — 서버 `join-or-reconnect` 는 꽉 찬 대기실·진행 중 방이면 묻지 않고 관전으로 받는다(`mode=SPECTATING`, 서버 무변경).
 * 그렇게 들어온 사람에게 방 화면 위에 이유를 알린다. 진행 중 방은 대기실 셸이 아니라 게임판을 바로 그리므로 세 렌더 분기(스컬킹·원카드
 * 게임판, 티츄 게임판, 대기실·종료 셸) 모두에 있어야 한다. 허브에서 고른 관전·새로고침한 관전자에게는 띄우지 않는다(탭 안 기록).
 */
describe('RoomPage — 관전으로 받아졌을 때 안내 (D-133 결정 A)', () => {
  // D-153 — 친구 방이라 다음 판 안내.
  const STARTED = '게임이 이미 시작돼 관전 중이에요 — 이 판이 끝나면 다음 판에 함께해요';
  const FULL = '자리가 없어 관전으로 들어왔어요';
  const watching = { hostId: 2, playerIds: [2, 3], playerCount: 2, spectatorIds: [1] } as Partial<Room>;

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    skullProps.length = 0;
    tichuProps.length = 0;
    oneCardProps.length = 0;
    names.mockResolvedValue({ names: [{ userId: 2, username: 'host' }] });
    loadGame.mockResolvedValue({ ...game('ONE_CARD', []), displayName: '원카드' });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'friend' } as never });
  });

  // FR-5 — 안내 문구를 읽어 주는 것은 방 화면이 늘 두는 상태 영역(`room-live-status`)이다. 카드는 보이는 안내일 뿐이다.
  const live = () => screen.getByTestId('room-live-status');

  it('진행 중인 원카드 방에 관전으로 받아지면 게임판 위에 안내한다', async () => {
    renderRoom({ ...watching, gameType: 'ONE_CARD', status: 'IN_GAME' }, 'SPECTATING');

    expect(await screen.findByTestId('onecard-table')).toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent(STARTED);
    expect(screen.getByRole('status')).toBe(live());
    expect(oneCardProps.at(-1)!.spectator).toBe(true);
  });

  it('진행 중인 티츄 방도 게임판 위에 안내한다 — 티츄 분기', async () => {
    loadGame.mockResolvedValue(game('TICHU', ['TEAMS']));
    renderRoom({ ...watching, gameType: 'TICHU', status: 'IN_GAME', capacity: 2 }, 'SPECTATING');

    expect(await screen.findByTestId('tichu-table')).toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent(STARTED);
    expect(screen.getByRole('status')).toBe(live());
  });

  it('꽉 찬 대기실에 관전으로 받아지면 안내하고 "관전 중" 알림도 그대로 둔다', async () => {
    renderRoom({ ...watching, gameType: 'ONE_CARD', capacity: 2 }, 'SPECTATING');

    expect(await screen.findByText('관전 중 — 본인 손패는 표시되지 않습니다.')).toBeInTheDocument();
    expect(live()).toHaveTextContent(FULL);
    expect(live()).toHaveAttribute('role', 'status');
  });

  /**
   * FR-5 — 라이브 영역은 내용이 바뀌기 전에 DOM 에 있어야 스크린 리더가 읽는다(IP-4 와 같은 결). 안내는 첫 입장 응답과 함께 정해져
   * 로딩 화면 → 방 화면 전환과 같은 렌더에 들어오므로, 영역을 방 화면 갈래 안에만 두면 영역과 문구가 함께 삽입된다. 그래서 로딩
   * 화면부터 모든 갈래의 맨 앞 같은 자리에 둔다 — 로딩 때의 그 노드에 문구가 들어간다.
   */
  it('로딩 화면에서도 상태 영역이 비어 있는 채로 있고, 안내 문구는 바로 그 노드에 들어간다', async () => {
    let resolve!: (v: JoinOrReconnectResponse) => void;
    joinOrReconnect.mockReturnValue(new Promise<JoinOrReconnectResponse>((r) => { resolve = r; }));
    render(
      <MemoryRouter initialEntries={['/rooms/r1']}>
        <Routes>
          <Route path="/rooms/:roomId" element={<RoomPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('방 정보 불러오는 중...')).toBeInTheDocument();
    const before = live();
    expect(before).toHaveAttribute('role', 'status');
    expect(before.textContent).toBe('');

    await act(async () => {
      resolve({ mode: 'SPECTATING', room: { ...ROOM, ...watching, gameType: 'ONE_CARD', status: 'IN_GAME' } as Room });
    });

    await screen.findByTestId('onecard-table');
    expect(live()).toBe(before);
    expect(before).toHaveTextContent(STARTED);
  });

  it.each([
    ['스컬킹·원카드 게임판', { gameType: 'ONE_CARD', status: 'IN_GAME' }, 'onecard-table'],
    ['티츄 게임판', { gameType: 'TICHU', status: 'IN_GAME' }, 'tichu-table'],
    ['대기실 셸', { gameType: 'ONE_CARD', status: 'WAITING' }, null],
  ] as const)('안내가 없어도 %s 에 상태 영역이 비어 있는 채로 있다', async (_label, over, boardId) => {
    useAuthStore.setState({ token: 'tok', user: { userId: 2, username: 'host' } as never });
    renderRoom({ ...watching, ...over } as Partial<Room>, 'RECONNECTED');

    if (boardId) await screen.findByTestId(boardId);
    else await screen.findByText('테스트 방');
    expect(live()).toHaveAttribute('role', 'status');
    expect(live().textContent).toBe('');
  });

  it('빈자리가 있는 대기실 관전은 안내하지 않는다 — 본인이 고른 관전', async () => {
    renderRoom({ ...watching, gameType: 'ONE_CARD', capacity: 4 }, 'SPECTATING');

    await screen.findByText('관전 중 — 본인 손패는 표시되지 않습니다.');
    expect(screen.queryByText(/관전으로 들어왔어요/)).toBeNull();
  });

  it('끝난 방은 안내하지 않는다 — 종료 카드가 설명한다', async () => {
    renderRoom({ ...watching, gameType: 'ONE_CARD', status: 'FINISHED' }, 'SPECTATING');

    await screen.findByText('게임이 종료되었습니다.');
    expect(screen.queryByText(/관전으로 들어왔어요/)).toBeNull();
  });

  it.each(['JOINED', 'RECONNECTED'] as const)('%s 면 안내하지 않는다', async (mode) => {
    useAuthStore.setState({ token: 'tok', user: { userId: 2, username: 'host' } as never });
    renderRoom({ ...watching, gameType: 'ONE_CARD', status: 'IN_GAME' }, mode);

    await screen.findByTestId('onecard-table');
    expect(screen.queryByText(/관전으로 들어왔어요/)).toBeNull();
  });

  it('[닫기]를 누르면 내린다 — 상태 영역도 비운다', async () => {
    renderRoom({ ...watching, gameType: 'ONE_CARD', status: 'IN_GAME' }, 'SPECTATING');

    fireEvent.click(await screen.findByRole('button', { name: '닫기' }));

    expect(screen.queryByText(STARTED)).toBeNull();
    expect(live().textContent).toBe('');
    expect(screen.getByTestId('onecard-table')).toBeInTheDocument();
  });

  it('새로고침하면(같은 탭에서 다시 관전으로 받아짐) 다시 띄우지 않는다', async () => {
    const first = renderRoom({ ...watching, gameType: 'ONE_CARD', status: 'IN_GAME' }, 'SPECTATING');
    expect(await screen.findByRole('status')).toHaveTextContent(STARTED);
    first.unmount();

    renderRoom({ ...watching, gameType: 'ONE_CARD', status: 'IN_GAME' }, 'SPECTATING');

    await screen.findByTestId('onecard-table');
    expect(screen.queryByText(STARTED)).toBeNull();
  });

  it('허브에서 고른 관전(기록을 남기고 들어옴)이면 띄우지 않는다', async () => {
    markSpectateNoticeSeen('r1');
    renderRoom({ ...watching, gameType: 'ONE_CARD', status: 'IN_GAME' }, 'SPECTATING');

    await screen.findByTestId('onecard-table');
    expect(screen.queryByText(STARTED)).toBeNull();
  });

  it('경합 패널에서 관전을 고르면 그 뒤 새로고침에도 띄우지 않는다', async () => {
    joinOrReconnect.mockRejectedValue(new ApiError(409, { error: { code: 'GAME_ALREADY_STARTED', message: 'x' } }));
    spectate.mockResolvedValue({ ...ROOM, ...watching, gameType: 'ONE_CARD', status: 'IN_GAME' } as Room);
    const first = render(
      <MemoryRouter initialEntries={['/rooms/r1']}>
        <Routes>
          <Route path="/rooms/:roomId" element={<RoomPage />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: '관전하기' }));
    await screen.findByTestId('onecard-table');
    first.unmount();

    renderRoom({ ...watching, gameType: 'ONE_CARD', status: 'IN_GAME' }, 'SPECTATING');

    await screen.findByTestId('onecard-table');
    expect(screen.queryByText(STARTED)).toBeNull();
  });
});

/**
 * D-134 — 대기실 화면 재동기화. 휴대폰 방장이 초대 링크를 카톡으로 보내고 기다리는 동안 소켓이 죽으면(D-79) 그 사이 서버가 준비를
 * 풀었거나, 유예가 지나 자리를 잃었거나, 방이 없어졌을 수 있다 — 메타 소켓은 다시 구독만 해서 놓친 것을 받을 길이 없다. 그래서
 * `useRoomMeta` 가 다시 연결·다시 보이기·온라인 때 알리면(5번째 인자) 대기실은 첫 입장과 같은 `join-or-reconnect` 로 방을 다시
 * 맞춘다. 게임 중에는 방을 다시 읽거나 관전으로 다시 넣는다(D-273). 네트워크 실패로 화면을 오류로 바꾸지 않는다.
 */
describe('RoomPage — 대기실 화면 재동기화 (D-134)', () => {
  const resync = () => vi.mocked(useRoomMeta).mock.calls.at(-1)![4]!;
  const apiError = (status: number, code: string, message: string) =>
    new ApiError(status, { error: { code, message } });

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
    loadGame.mockResolvedValue({ ...game('ONE_CARD', []), displayName: '원카드' });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  it('대기실에서 알림을 받으면 join-or-reconnect 를 다시 불러 방을 다시 그린다', async () => {
    renderRoom({ gameType: 'ONE_CARD' });
    await screen.findByText('테스트 방');
    joinOrReconnect.mockResolvedValue({
      mode: 'RECONNECTED',
      room: { ...ROOM, gameType: 'ONE_CARD', playerIds: [1, 2], playerCount: 2, readyUserIds: [2] },
    });

    await act(async () => {
      await resync()();
    });

    expect(joinOrReconnect).toHaveBeenCalledTimes(2);
    expect(joinOrReconnect).toHaveBeenLastCalledWith('tok', 'r1', { auto: true }); // D-290 — 자동 입장 표시
    expect(await screen.findByText(/원카드 · 대기 중 · 2\/4/)).toBeInTheDocument();
  });

  it('유예가 지나 자리를 잃었고 방이 꽉 찼으면 관전으로 받아지고 첫 입장처럼 안내한다', async () => {
    renderRoom({ gameType: 'ONE_CARD' });
    await screen.findByText('테스트 방');
    joinOrReconnect.mockResolvedValue({
      mode: 'SPECTATING',
      room: { ...ROOM, gameType: 'ONE_CARD', capacity: 2, playerIds: [2, 3], playerCount: 2, spectatorIds: [1] },
    });

    await act(async () => {
      await resync()();
    });

    expect(await screen.findByText('관전 중 — 본인 손패는 표시되지 않습니다.')).toBeInTheDocument();
    expect(screen.getAllByText('자리가 없어 관전으로 들어왔어요').length).toBeGreaterThan(0);
  });

  it('방이 없어졌으면 "방이 없어졌어요" — 서버 문구를 보이지 않는다', async () => {
    renderRoom({ gameType: 'ONE_CARD' });
    await screen.findByText('테스트 방');
    joinOrReconnect.mockRejectedValue(apiError(404, 'ROOM_NOT_FOUND', 'Room not found'));

    await act(async () => {
      await resync()();
    });

    expect(await screen.findByText('방이 없어졌어요')).toBeInTheDocument();
    expect(screen.queryByText('Room not found')).toBeNull();
  });

  it.each([
    ['서버 오류', () => apiError(500, 'INTERNAL', 'boom')],
    ['네트워크 실패', () => new TypeError('Failed to fetch')],
  ])('그 밖의 오류(%s)는 조용히 넘기고 대기실을 그대로 둔다 — 다음 알림에 다시', async (_label, makeError) => {
    renderRoom({ gameType: 'ONE_CARD' });
    await screen.findByText('테스트 방');
    joinOrReconnect.mockRejectedValue(makeError());

    await act(async () => {
      await resync()();
    });

    expect(screen.getByText('테스트 방')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '초대 링크' })).toBeInTheDocument();
    expect(screen.queryByText('boom')).toBeNull();
    expect(screen.queryByText('Failed to fetch')).toBeNull();
  });

  /**
   * D-273 — 숨긴 탭은 10분(앉은 자리 60분) 뒤 소켓을 끊으므로 게임 중에도 방 메타를 놓친다. 게임 중에는 join-or-reconnect 대신 방을
   * 한 번 읽어(`get`) 메타로 넣는다 — 놓친 IN_GAME→FINISHED 전이도 결과 유지로 처리된다.
   */
  it('게임 중(IN_GAME) 플레이어는 방을 다시 읽어 놓친 판 종료를 반영한다', async () => {
    renderRoom({ gameType: 'ONE_CARD', status: 'IN_GAME', playerIds: [1, 2], playerCount: 2 });
    await screen.findByTestId('onecard-table');
    expect(oneCardProps.at(-1)!.roomFinished).toBe(false);
    vi.mocked(roomsApi.get).mockResolvedValue({
      ...ROOM,
      gameType: 'ONE_CARD',
      status: 'FINISHED',
      playerIds: [1, 2],
      playerCount: 2,
    } as Room);

    await act(async () => {
      await resync()();
    });

    expect(joinOrReconnect).toHaveBeenCalledTimes(1);
    expect(roomsApi.get).toHaveBeenCalledWith('tok', 'r1');
    expect(screen.getByTestId('onecard-table')).toBeInTheDocument();
    expect(oneCardProps.at(-1)!.roomFinished).toBe(true);
  });

  it('게임 중(IN_GAME) 관전자는 관전으로 다시 넣는다 — 끊기자마자 관전 목록에서 빠졌다', async () => {
    renderRoom({ gameType: 'ONE_CARD', status: 'IN_GAME', playerIds: [2, 3], playerCount: 2, spectatorIds: [1] }, 'SPECTATING');
    await screen.findByTestId('onecard-table');
    spectate.mockResolvedValue({
      ...ROOM,
      gameType: 'ONE_CARD',
      status: 'IN_GAME',
      playerIds: [2, 3],
      playerCount: 2,
      spectatorIds: [1],
    });

    await act(async () => {
      await resync()();
    });

    expect(spectate).toHaveBeenCalledWith('tok', 'r1');
    expect(joinOrReconnect).toHaveBeenCalledTimes(1);
    expect(roomsApi.get).not.toHaveBeenCalled();
  });

  it('소켓을 다시 붙이기 전의 관문(`setResumeGate`)으로 같은 재동기화를 건다', async () => {
    renderRoom({ gameType: 'ONE_CARD', status: 'IN_GAME', playerIds: [2, 3], playerCount: 2, spectatorIds: [1] }, 'SPECTATING');
    await screen.findByTestId('onecard-table');
    spectate.mockResolvedValue({ ...ROOM, gameType: 'ONE_CARD', status: 'IN_GAME', spectatorIds: [1] });

    await act(async () => {
      await runResumeGate();
    });

    expect(spectate).toHaveBeenCalledTimes(1);
  });

  it('끝난 판(FINISHED)은 맞추지 않는다 — 결과 화면을 "방이 없어졌어요"로 덮지 않게', async () => {
    renderRoom({ gameType: 'ONE_CARD', status: 'FINISHED', playerIds: [1, 2], playerCount: 2 });
    await screen.findByText('테스트 방');

    await act(async () => {
      await resync()();
    });

    expect(roomsApi.get).not.toHaveBeenCalled();
    expect(joinOrReconnect).toHaveBeenCalledTimes(1);
    expect(spectate).not.toHaveBeenCalled();
  });

  it('관전하던 사이 다음 판 자리에 앉았으면(ALREADY_IN_ROOM) 방을 읽어 맞춘다', async () => {
    renderRoom({ gameType: 'ONE_CARD', status: 'IN_GAME', playerIds: [2, 3], playerCount: 2, spectatorIds: [1] }, 'SPECTATING');
    await screen.findByTestId('onecard-table');
    spectate.mockRejectedValue(apiError(409, 'ALREADY_IN_ROOM', 'already'));
    vi.mocked(roomsApi.get).mockResolvedValue({
      ...ROOM,
      gameType: 'ONE_CARD',
      status: 'WAITING',
      playerIds: [2, 3, 1],
      playerCount: 3,
      spectatorIds: [],
    } as Room);

    await act(async () => {
      await resync()();
    });

    expect(roomsApi.get).toHaveBeenCalledWith('tok', 'r1');
    expect(oneCardProps.at(-1)!.roomFinished).toBe(true);
  });

  it('관전 복귀를 기다리는 사이 방 화면을 떠났으면 다시 넣은 관전을 거둔다', async () => {
    const view = renderRoom(
      { gameType: 'ONE_CARD', status: 'IN_GAME', playerIds: [2, 3], playerCount: 2, spectatorIds: [1] },
      'SPECTATING',
    );
    await screen.findByTestId('onecard-table');
    let resolve!: (r: Room) => void;
    spectate.mockReturnValue(new Promise<Room>((r) => (resolve = r)));
    vi.mocked(roomsApi.stopSpectating).mockResolvedValue(undefined);

    let pending!: Promise<void>;
    act(() => {
      pending = resync()() as Promise<void>;
    });
    view.unmount();
    await act(async () => {
      resolve({ ...ROOM, gameType: 'ONE_CARD', status: 'IN_GAME', spectatorIds: [1] } as Room);
      await pending;
    });

    expect(roomsApi.stopSpectating).toHaveBeenCalledWith('tok', 'r1');
  });

  it('재동기화를 기다리는 사이 소켓이 더 새 메타를 넣었으면 늦은 응답으로 되돌리지 않는다', async () => {
    renderRoom({ gameType: 'ONE_CARD', status: 'IN_GAME', playerIds: [1, 2], playerCount: 2 });
    await screen.findByTestId('onecard-table');
    let resolve!: (r: Room) => void;
    vi.mocked(roomsApi.get).mockReturnValue(new Promise<Room>((r) => (resolve = r)));
    const meta = vi.mocked(useRoomMeta).mock.calls.at(-1)![2];

    let pending!: Promise<void>;
    act(() => {
      pending = resync()() as Promise<void>;
    });
    act(() => {
      meta({ ...ROOM, gameType: 'ONE_CARD', status: 'WAITING', playerIds: [1, 2], playerCount: 2 } as Room);
    });
    expect(oneCardProps.at(-1)!.roomFinished).toBe(true);
    await act(async () => {
      resolve({ ...ROOM, gameType: 'ONE_CARD', status: 'IN_GAME', playerIds: [1, 2], playerCount: 2 } as Room);
      await pending;
    });

    expect(oneCardProps.at(-1)!.roomFinished).toBe(true);
  });

  it('대기실 재동기화를 기다리는 사이 방 화면을 떠났으면 다시 받은 자리를 거둔다', async () => {
    const view = renderRoom({ gameType: 'ONE_CARD' });
    await screen.findByText('테스트 방');
    let resolve!: (r: JoinOrReconnectResponse) => void;
    joinOrReconnect.mockReturnValue(new Promise<JoinOrReconnectResponse>((r) => (resolve = r)));
    vi.mocked(roomsApi.leave).mockResolvedValue(undefined);

    let pending!: Promise<void>;
    act(() => {
      pending = resync()() as Promise<void>;
    });
    view.unmount();
    await act(async () => {
      resolve({ mode: 'JOINED', room: { ...ROOM, gameType: 'ONE_CARD' } });
      await pending;
    });

    expect(roomsApi.leave).toHaveBeenCalledWith('tok', 'r1');
  });

  it('게임 중 방이 없어졌으면 "방이 없어졌어요"', async () => {
    renderRoom({ gameType: 'ONE_CARD', status: 'IN_GAME', playerIds: [1, 2], playerCount: 2 });
    await screen.findByTestId('onecard-table');
    vi.mocked(roomsApi.get).mockRejectedValue(apiError(404, 'ROOM_NOT_FOUND', 'Room not found'));

    await act(async () => {
      await resync()();
    });

    expect(await screen.findByText('방이 없어졌어요')).toBeInTheDocument();
  });

  it('진행 중이면 겹쳐 부르지 않는다', async () => {
    renderRoom({ gameType: 'ONE_CARD' });
    await screen.findByText('테스트 방');
    let resolve!: (v: JoinOrReconnectResponse) => void;
    joinOrReconnect.mockReturnValue(new Promise<JoinOrReconnectResponse>((r) => { resolve = r; }));

    // 콜백 타입은 `() => void` 지만 방 화면의 구현은 끝을 기다릴 수 있는 Promise 를 돌려준다.
    let first: unknown;
    act(() => {
      first = resync()();
      void resync()();
    });
    expect(joinOrReconnect).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolve({ mode: 'RECONNECTED', room: { ...ROOM, gameType: 'ONE_CARD' } });
      await first;
    });

    // 끝난 뒤에는 다시 부를 수 있다.
    joinOrReconnect.mockResolvedValue({ mode: 'RECONNECTED', room: { ...ROOM, gameType: 'ONE_CARD' } });
    await act(async () => {
      await resync()();
    });
    expect(joinOrReconnect).toHaveBeenCalledTimes(3);
  });
});

/**
 * D-135 — 방장 강제 종료 버튼은 게임판 머리 줄에 있다(예전 대기실 셸의 버튼은 게임 중에 그려지지 않는 죽은 코드였다). 방장이고 방장 말고
 * 모두 봇인 판에서만 게임판에 `onAbort` 를 넘긴다 — 서버도 같은 조건으로 거절한다(HUMAN_PLAYERS_PRESENT).
 */
describe('RoomPage — 게임판 강제 종료 (D-135)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    skullProps.length = 0;
    tichuProps.length = 0;
    oneCardProps.length = 0;
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  const botGame = (gameType: string, extra: Partial<Room> = {}) =>
    ({
      gameType,
      status: 'IN_GAME',
      playerIds: [1, 900, 901, 902],
      playerCount: 4,
      botSeats: [1, 2, 3],
      fillWithBots: true,
      ...extra,
    }) as Partial<Room>;

  it.each([
    ['ONE_CARD', 'onecard-table', oneCardProps],
    ['SKULL_KING', 'skullking-table', skullProps],
    ['TICHU', 'tichu-table', tichuProps],
  ] as const)('%s — 방장이고 나머지가 모두 봇이면 게임판에 강제 종료를 넘긴다', async (gameType, testId, props) => {
    loadGame.mockResolvedValue(game(gameType, []));
    renderRoom(botGame(gameType));
    await screen.findByTestId(testId);

    expect(typeof props.at(-1)!.onAbort).toBe('function');
  });

  it('사람이 한 명이라도 더 있으면 넘기지 않는다', async () => {
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    renderRoom(botGame('ONE_CARD', { playerIds: [1, 2, 900, 901], botSeats: [2, 3] }));
    await screen.findByTestId('onecard-table');

    expect(oneCardProps.at(-1)!.onAbort).toBeUndefined();
  });

  it('방장이 아니면 넘기지 않는다', async () => {
    loadGame.mockResolvedValue(game('SKULL_KING', []));
    renderRoom(botGame('SKULL_KING', { hostId: 900 } as Partial<Room>));
    await screen.findByTestId('skullking-table');

    expect(skullProps.at(-1)!.onAbort).toBeUndefined();
  });

  it('관전 중이면 넘기지 않는다', async () => {
    loadGame.mockResolvedValue(game('TICHU', []));
    renderRoom(botGame('TICHU', { hostId: 1, playerIds: [5, 900, 901, 902], spectatorIds: [1] } as Partial<Room>), 'SPECTATING');
    await screen.findByTestId('tichu-table');

    expect(tichuProps.at(-1)!.onAbort).toBeUndefined();
  });

  it('누르면 확인을 받은 뒤 강제 종료를 부르고, 취소하면 부르지 않는다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    renderRoom(botGame('ONE_CARD'));
    await screen.findByTestId('onecard-table');
    const onAbort = oneCardProps.at(-1)!.onAbort as () => Promise<void>;

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    await act(async () => {
      await onAbort();
    });
    expect(roomsApi.abort).not.toHaveBeenCalled();

    confirm.mockReturnValueOnce(true);
    await act(async () => {
      await onAbort();
    });
    expect(roomsApi.abort).toHaveBeenCalledWith('tok', 'r1');
    confirm.mockRestore();
  });

  it('강제 종료가 성공하면 방 상태를 다시 읽어 끝난 판으로 맞춘다 — 종료 알림이 구독 전에 지나가도', async () => {
    const { roomsApi } = await import('@/api/rooms');
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    const started = botGame('ONE_CARD');
    renderRoom(started);
    await screen.findByTestId('onecard-table');
    const onAbort = oneCardProps.at(-1)!.onAbort as () => Promise<void>;
    vi.mocked(roomsApi.abort).mockResolvedValueOnce(undefined);
    vi.mocked(roomsApi.get).mockResolvedValueOnce({ ...ROOM, ...started, status: 'FINISHED' } as Room);

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    await act(async () => {
      await onAbort();
    });

    expect(roomsApi.get).toHaveBeenCalledWith('tok', 'r1');
    expect(oneCardProps.at(-1)!.roomFinished).toBe(true);
    confirm.mockRestore();
  });

  it('대기실 셸에는 강제 종료 버튼이 없다 — 게임 중에는 셸이 그려지지 않는다', async () => {
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    renderRoom({ gameType: 'ONE_CARD', status: 'WAITING' });
    await screen.findByText('테스트 방');

    expect(screen.queryByRole('button', { name: '게임 종료' })).toBeNull();
  });
});

/**
 * D-143 — 친구와 하기 대기실은 [준비] 없이 방장이 시작한다. 사람이 게임 최소 인원 이상이면 방장의 [N명으로 시작]이 켜지고(정원이 다 차도 저절로
 * 시작하지 않는다 — 티츄도 같다), 방장이 아닌 사람에게는 방장이 시작한다고 알린다. 서버도 같은 조건 — room_start_now.lua.
 */
describe('RoomPage — 방장 시작 (D-143)', () => {

  beforeEach(() => {
    vi.clearAllMocks();
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  const oneCard = { ...game('ONE_CARD', []), minPlayers: 2, maxPlayers: 6 };
  const tichu = { ...game('TICHU', ['TEAMS']), minPlayers: 4, maxPlayers: 4 };
  const waiting = (extra: Partial<Room>) =>
    ({ ...ROOM, gameType: 'ONE_CARD', status: 'WAITING', capacity: 6, playerIds: [1, 2, 3], playerCount: 3, readyUserIds: [], ...extra }) as Room;

  /** D-333 — 누르면 먼저 카운트다운을 알리고 3초 뒤 시작을 부른다(가짜 타이머로 3초를 흘린다). */
  async function pressStart(button: HTMLElement) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await act(async () => {
        fireEvent.click(button);
      });
      await act(async () => {
        vi.advanceTimersByTime(3000);
      });
    } finally {
      vi.useRealTimers();
    }
  }

  it('최소 인원 이상이면 아무도 준비하지 않았어도 "3명으로 시작" — 누르면 3·2·1 뒤 시작을 부른다(D-333)', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.startNow).mockResolvedValue({ ...waiting({ status: 'IN_GAME', capacity: 3 }) });
    loadGame.mockResolvedValue(oneCard);
    renderRoom(waiting({}));

    const button = await screen.findByRole('button', { name: '3명으로 시작' });
    expect(button).toBeEnabled();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await act(async () => {
        fireEvent.click(button);
      });
      expect(roomsApi.startCountdown).toHaveBeenCalledWith('tok', 'r1');
      expect(roomsApi.startNow).not.toHaveBeenCalled();
      expect(document.querySelector('.fx-count-digit')).toHaveTextContent('3');
      expect(screen.getByRole('button', { name: '곧 시작…' })).toBeDisabled();
      await act(async () => {
        vi.advanceTimersByTime(3000);
      });
    } finally {
      vi.useRealTimers();
    }
    expect(roomsApi.startNow).toHaveBeenCalledWith('tok', 'r1');
  });

  it('D-333 — 방장이 아니어도 메타 카운트다운을 받으면 3·2·1 이 뜬다', async () => {
    loadGame.mockResolvedValue(oneCard);
    renderRoom(waiting({ hostId: 2 }));
    await screen.findByText('방장이 시작하면 게임이 시작돼요 (지금 3명 · 최대 6명)');
    const onCountdown = vi.mocked(useRoomMeta).mock.calls.at(-1)![6]!;
    act(() => onCountdown(3));
    expect(document.querySelector('.fx-countdown')).not.toBeNull();
    expect(document.querySelector('.fx-count-digit')).toHaveTextContent('3');
  });

  it('D-333 — 카운트다운이 거절되면(인원 부족) 시작을 부르지 않고 토스트', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.startCountdown).mockRejectedValueOnce(
      new ApiError(409, { error: { code: 'NOT_ENOUGH_PLAYERS', message: 'x' } }),
    );
    loadGame.mockResolvedValue(oneCard);
    renderRoom(waiting({}));
    const button = await screen.findByRole('button', { name: '3명으로 시작' });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(roomsApi.startNow).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain('2명 이상 모여야 해요');
    expect(document.querySelector('.fx-countdown')).toBeNull();
  });

  // D-161 — 준비는 표시만 한다. 방장은 준비 버튼이 없고(시작 버튼이 곧 준비), 준비와 상관없이 시작한다.
  it('방장에게는 [준비]가 없고, 손님 준비 수와 카드의 "준비" 표시를 본다', async () => {
    loadGame.mockResolvedValue(oneCard);
    renderRoom(waiting({ readyUserIds: [2] }));
    await screen.findByRole('button', { name: '3명으로 시작' });

    expect(screen.queryByRole('button', { name: /^준비/ })).toBeNull();
    expect(screen.getByTestId('ready-count')).toHaveTextContent('준비 1/2');
    expect(within(screen.getByRole('listitem', { name: '#2' })).getByText('준비')).toBeInTheDocument();
    expect(screen.queryByText(/자동으로 게임이 시작/)).toBeNull();
  });

  it('최소 인원 미만이면 버튼이 잠기고 몇 명이 더 필요한지 알린다', async () => {
    loadGame.mockResolvedValue(oneCard);
    renderRoom(waiting({ playerIds: [1], playerCount: 1 }));

    expect(await screen.findByRole('button', { name: '1명으로 시작' })).toBeDisabled();
    expect(screen.getByText('2명 이상 모이면 시작할 수 있어요 (지금 1명 · 최대 6명)')).toBeInTheDocument();
  });

  // D-225 — 2:2 팀전은 게임 최소 인원(개인전 2)이 아니라 4명이 다 차야 시작한다(서버 playersToStart 와 같다).
  // D-363 — 그 값은 화면이 옵션으로 다시 셈하지 않고 방 응답의 minCapacity(서버 playersToStart)로 받는다.
  it('2:2 팀전이면 4명이 다 차야 시작할 수 있다고 알린다', async () => {
    loadGame.mockResolvedValue(oneCard);
    renderRoom(
      waiting({ playerIds: [1, 2, 3], playerCount: 3, capacity: 4, minCapacity: 4, maxCapacity: 4, options: { TEAM_MODE: 'TEAMS_2V2' } }),
    );

    expect(await screen.findByRole('button', { name: '3명으로 시작' })).toBeDisabled();
    expect(screen.getByText('4명 이상 모이면 시작할 수 있어요 (지금 3명 · 최대 4명)')).toBeInTheDocument();
  });

  it('D-363 — 방 응답에 minCapacity 가 오면 게임 최소 인원·옵션 대신 그것을 시작 인원으로 쓴다', async () => {
    loadGame.mockResolvedValue(oneCard); // 게임 최소 인원 2
    renderRoom(waiting({ playerIds: [1, 2], playerCount: 2, capacity: 6, minCapacity: 3, maxCapacity: 6 }));

    expect(await screen.findByRole('button', { name: '2명으로 시작' })).toBeDisabled();
    expect(screen.getByText('3명 이상 모이면 시작할 수 있어요 (지금 2명 · 최대 6명)')).toBeInTheDocument();
  });

  it('D-363 — 인원이 모자라 거절된 안내도 minCapacity 로(2:2 는 "4명")', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.startCountdown).mockRejectedValueOnce(
      new ApiError(409, { error: { code: 'NOT_ENOUGH_PLAYERS', message: 'x' } }),
    );
    loadGame.mockResolvedValue(oneCard);
    renderRoom(
      waiting({ playerIds: [1, 2, 3, 4], playerCount: 4, capacity: 4, minCapacity: 4, maxCapacity: 4, options: { TEAM_MODE: 'TEAMS_2V2' } }),
    );
    const button = await screen.findByRole('button', { name: '4명으로 시작' });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain('4명 이상 모여야 해요');
  });

  it('정원이 다 차도 저절로 시작하지 않고 방장 버튼으로 시작한다', async () => {
    loadGame.mockResolvedValue(oneCard);
    renderRoom(waiting({ capacity: 3 }));

    expect(await screen.findByRole('button', { name: '3명으로 시작' })).toBeEnabled();
  });

  it('티츄도 4명이 모이면 방장이 시작한다', async () => {
    loadGame.mockResolvedValue(tichu);
    renderRoom(waiting({ gameType: 'TICHU', capacity: 4, playerIds: [1, 2, 3, 4], playerCount: 4 }));

    expect(await screen.findByRole('button', { name: '4명으로 시작' })).toBeEnabled();
  });

  it('방장이 아니면 버튼 대신 "방장이 시작하면 게임이 시작돼요"', async () => {
    loadGame.mockResolvedValue(oneCard);
    renderRoom(waiting({ hostId: 2 }));

    expect(await screen.findByText('방장이 시작하면 게임이 시작돼요 (지금 3명 · 최대 6명)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /명으로 시작/ })).toBeNull();
  });

  // D-269 — 버튼 결과 오류는 대기실 흐름에 끼우지 않고 토스트로 띄운다(여기선 스토어로 본다 — 스스로 내려간다).
  it('인원이 모자라 거절되면 서버 문구가 아니라 한국어로, 토스트로 알린다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.startNow).mockRejectedValue(new ApiError(409, { error: { code: 'NOT_ENOUGH_PLAYERS', message: 'Not enough players to start' } }));
    loadGame.mockResolvedValue(oneCard);
    renderRoom(waiting({}));
    const button = await screen.findByRole('button', { name: '3명으로 시작' });
    await pressStart(button);
    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain('2명 이상 모여야 해요');
    expect(useToastStore.getState().toasts.at(-1)?.tone).toBe('error');
    expect(screen.queryByText('Not enough players to start')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull(); // 흐름 안 안내 줄은 없다
  });

  it('네트워크 오류도 알린다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.startNow).mockRejectedValue(new TypeError('Failed to fetch'));
    loadGame.mockResolvedValue(oneCard);
    renderRoom(waiting({}));
    const button = await screen.findByRole('button', { name: '3명으로 시작' });
    await pressStart(button);

    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain('시작하지 못했어요 — 다시 눌러 주세요');
  });

  it('요청 중에는 버튼이 잠긴다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.startNow).mockReturnValue(new Promise(() => {}));
    loadGame.mockResolvedValue(oneCard);
    renderRoom(waiting({}));
    const button = await screen.findByRole('button', { name: '3명으로 시작' });
    await pressStart(button);

    expect(screen.getByRole('button', { name: /곧 시작…|3명으로 시작/ })).toBeDisabled();
  });
});

describe('RoomPage — 게임판에 연습 표시 넘기기 (D-136)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    oneCardProps.length = 0;
    skullProps.length = 0;
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  it('봇과 연습 방이면 게임판에 practice 를 넘긴다', async () => {
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    renderRoom({ gameType: 'ONE_CARD', status: 'IN_GAME', fillWithBots: true, playerIds: [1, 900], botSeats: [1] } as Partial<Room>);
    await screen.findByTestId('onecard-table');

    expect(oneCardProps.at(-1)!.practice).toBe(true);
  });

  it('친구와 하기 방이면 넘기지 않는다', async () => {
    loadGame.mockResolvedValue(game('SKULL_KING', []));
    renderRoom({ gameType: 'SKULL_KING', status: 'IN_GAME', fillWithBots: false, playerIds: [1, 2] } as Partial<Room>);
    await screen.findByTestId('skullking-table');

    expect(skullProps.at(-1)!.practice).toBe(false);
  });
});

/**
 * D-137 — 대기실을 관전 중이고 빈자리가 있으면 [자리에 앉기](`/join` — 서버가 같은 원자 구간에서 관전자 목록에서 뺀다). 진행 중이거나 꽉 찼으면
 * 없다. 대기실 화면 재동기화(D-134)는 관전자를 빈자리에 저절로 앉히지 않고 관전으로 돌려놓는다.
 */
describe('RoomPage — 관전자 자리에 앉기 (D-137)', () => {
  const resync = () => vi.mocked(useRoomMeta).mock.calls.at(-1)![4]!;

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    names.mockResolvedValue({ names: [{ userId: 2, username: '방장' }] });
    loadGame.mockResolvedValue({ ...game('ONE_CARD', []), minPlayers: 2, maxPlayers: 6 });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'me' } as never });
  });

  const watching = (extra: Partial<Room> = {}) =>
    ({ gameType: 'ONE_CARD', status: 'WAITING', hostId: 2, capacity: 4, playerIds: [2, 3], playerCount: 2, spectatorIds: [1], ...extra }) as Partial<Room>;

  it('빈자리가 있는 대기실을 관전 중이면 [자리에 앉기] — 누르면 입장하고 내 자리가 된다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.join).mockResolvedValue({ ...ROOM, ...watching({ playerIds: [2, 3, 1], playerCount: 3, spectatorIds: [] }) } as Room);
    renderRoom(watching(), 'SPECTATING');

    const sit = await screen.findByRole('button', { name: '자리에 앉기' });
    await act(async () => {
      fireEvent.click(sit);
    });

    expect(roomsApi.join).toHaveBeenCalledWith('tok', 'r1');
    expect(screen.queryByRole('button', { name: '자리에 앉기' })).toBeNull();
    expect(screen.getByText(/방장이 시작하면 게임이 시작돼요/)).toBeInTheDocument();
  });

  it('꽉 찬 대기실이면 없다', async () => {
    renderRoom(watching({ playerIds: [2, 3, 4, 5], playerCount: 4 }), 'SPECTATING');
    await screen.findByText('테스트 방');

    expect(screen.queryByRole('button', { name: '자리에 앉기' })).toBeNull();
  });

  it('플레이어에게는 없다', async () => {
    renderRoom(watching({ playerIds: [2, 1], spectatorIds: [] }));
    await screen.findByText('테스트 방');

    expect(screen.queryByRole('button', { name: '자리에 앉기' })).toBeNull();
  });

  it('그사이 자리가 차면 서버 문구가 아니라 한국어로 알리고 관전을 이어 간다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.join).mockRejectedValue(new ApiError(409, { error: { code: 'ROOM_FULL', message: 'Room is full' } }));
    renderRoom(watching(), 'SPECTATING');

    const sit = await screen.findByRole('button', { name: '자리에 앉기' });
    await act(async () => {
      fireEvent.click(sit);
    });

    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain('자리가 방금 찼어요 — 관전을 이어 가요');
    expect(screen.queryByText('Room is full')).toBeNull();
    expect(screen.getByText(/관전 중/)).toBeInTheDocument();
  });

  it('재동기화는 관전자를 관전으로 돌려놓는다 — 빈자리에 저절로 앉히지 않는다', async () => {
    renderRoom(watching(), 'SPECTATING');
    await screen.findByText('테스트 방');
    joinOrReconnect.mockClear();
    spectate.mockResolvedValue({ ...ROOM, ...watching() });

    await act(async () => {
      resync()();
    });

    expect(spectate).toHaveBeenCalledWith('tok', 'r1');
    expect(joinOrReconnect).not.toHaveBeenCalled();
  });
});

/**
 * D-146 — 대기실 참가자는 목록 줄이 아니라 카드로, 이 방 게임 기준 계급·전적을 함께 보인다. 봇은 전적을 묻지 않는다.
 */
describe('RoomPage — 참가자 카드 (D-146)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    names.mockResolvedValue({
      names: [
        { userId: 1, username: 'host' },
        { userId: 2, username: 'friend' },
        { userId: 900, username: 'bot_east' },
      ],
    });
    stats.mockImplementation((_token, id) =>
      Promise.resolve(
        id === 1
          ? {
              games: [
                { gameType: 'TICHU', rating: 1400, tier: 'SILVER_BADGE', winCount: 9, loseCount: 9, desertCount: 0 },
                { gameType: 'ONE_CARD', rating: 1250, tier: 'SILVER_MEDAL', winCount: 4, loseCount: 1, desertCount: 2 },
              ],
            }
          : { games: [] },
      ),
    );
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  it('참가자마다 카드 — 이 방 게임의 계급·전적, 안 해 본 게임이면 "첫 판", 봇은 봇 표시만', async () => {
    renderRoom({ gameType: 'ONE_CARD', capacity: 6, playerCount: 3, playerIds: [1, 2, 900], botSeats: [2] });

    const list = await screen.findByRole('list', { name: '참가자' });
    const host = await within(list).findByRole('listitem', { name: 'host' });
    expect(await within(host).findByRole('img', { name: '은메달' })).toBeInTheDocument();
    expect(within(host).getByText('4승 1패 · 탈주 2')).toBeInTheDocument();
    expect(within(host).getByText('방장')).toBeInTheDocument();
    expect(within(host).queryByRole('img', { name: '은훈장' })).toBeNull();

    const friend = within(list).getByRole('listitem', { name: 'friend' });
    expect(await within(friend).findByText('첫 판')).toBeInTheDocument();

    const bot = within(list).getByRole('listitem', { name: 'bot_east' });
    expect(within(bot).getByText('봇')).toBeInTheDocument();
    expect(within(bot).queryByText('첫 판')).toBeNull();
    expect(stats).not.toHaveBeenCalledWith('tok', 900);
  });
});

/**
 * D-153 — 사람만의 방은 판이 끝나면 서버가 대기실(WAITING)로 돌린다. 이 세션이 IN_GAME→WAITING 을 보면 세 게임 모두 결과 화면(게임판)을
 * 유지하고 `onBackToRoom`([대기실로])을 넘긴다. 누르면 대기실로. 관전하다 자동으로 앉은 사람은 유지된 게임판에서는 여전히 관전자다.
 */
describe('RoomPage — 다음 판: 대기실 복귀 뒤 결과 화면 유지 (D-153)', () => {
  const metaCallback = () => vi.mocked(useRoomMeta).mock.calls.at(-1)![2];

  beforeEach(() => {
    vi.clearAllMocks();
    skullProps.length = 0;
    tichuProps.length = 0;
    oneCardProps.length = 0;
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  it.each([
    ['ONE_CARD', 'onecard-table', () => oneCardProps],
    ['SKULL_KING', 'skullking-table', () => skullProps],
    ['TICHU', 'tichu-table', () => tichuProps],
  ] as const)('%s — 게임 중 WAITING 을 받으면 게임판을 유지하고, [대기실로]를 누르면 대기실', async (gameType, testId, props) => {
    loadGame.mockResolvedValue(game(gameType, []));
    const inGame = { ...ROOM, gameType, status: 'IN_GAME', playerIds: [1, 2], playerCount: 2 } as Room;
    renderRoom(inGame);
    await screen.findByTestId(testId);
    expect(props().at(-1)!.onBackToRoom).toBeUndefined();

    act(() => {
      metaCallback()({ ...inGame, status: 'WAITING', capacity: 6 } as Room);
    });

    expect(screen.getByTestId(testId)).toBeInTheDocument();
    const back = props().at(-1)!.onBackToRoom as () => void;
    expect(back).toBeTypeOf('function');
    expect(props().at(-1)!.roomFinished).toBe(true);

    act(() => back());

    expect(screen.queryByTestId(testId)).toBeNull();
    expect(await screen.findByRole('list', { name: '참가자' })).toBeInTheDocument();
  });

  it('관전하다 자동으로 앉은 사람 — 유지된 게임판에서는 관전자 그대로', async () => {
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    const watching = {
      ...ROOM,
      gameType: 'ONE_CARD',
      status: 'IN_GAME',
      playerIds: [2, 3],
      playerCount: 2,
      spectatorIds: [1],
    } as unknown as Room;
    renderRoom(watching, 'SPECTATING');
    await screen.findByTestId('onecard-table');

    act(() => {
      metaCallback()({ ...watching, status: 'WAITING', playerIds: [2, 3, 1], playerCount: 3, spectatorIds: [] } as unknown as Room);
    });

    const last = oneCardProps.at(-1)!;
    expect(last.spectator).toBe(true);
    expect(last.playerIds).toEqual([2, 3]);
  });

  // D-327 — [대기실로]를 누르기 전에 방장이 다음 판을 시작했다. 유지를 풀고 게임판을 새로 붙인다(같은 게임판이 남으면 소켓 훅의
  // reset·resync 가 돌지 않아 화면이 지난 결과에 멈췄다 — 진짜 게임판·훅으로는 RoomPage.nextMatch.test).
  it.each([
    ['ONE_CARD', 'onecard-table', () => oneCardProps],
    ['SKULL_KING', 'skullking-table', () => skullProps],
    ['TICHU', 'tichu-table', () => tichuProps],
  ] as const)('%s — 결과 유지 중 다시 IN_GAME 이 되면 유지를 풀고 게임판을 새로 붙인다', async (gameType, testId, props) => {
    loadGame.mockResolvedValue(game(gameType, []));
    const inGame = { ...ROOM, gameType, status: 'IN_GAME', playerIds: [1, 2], playerCount: 2 } as Room;
    renderRoom(inGame);
    const first = await screen.findByTestId(testId);
    act(() => {
      metaCallback()({ ...inGame, status: 'WAITING', capacity: 6 } as Room);
    });
    expect(screen.getByTestId(testId)).toBe(first); // 결과 유지 — 같은 게임판
    act(() => {
      metaCallback()({ ...inGame, status: 'IN_GAME' } as Room);
    });
    const next = await screen.findByTestId(testId);
    expect(next).not.toBe(first);
    expect(props().at(-1)!.roomFinished).toBe(false);
    expect(props().at(-1)!.onBackToRoom).toBeUndefined();
  });

  it('관전하다 대기실에서 자동으로 앉은 사람 — 다음 판이 시작되면 관전자가 아니라 앉은 사람으로 그린다(D-327)', async () => {
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    const watching = {
      ...ROOM,
      gameType: 'ONE_CARD',
      status: 'IN_GAME',
      playerIds: [2, 3],
      playerCount: 2,
      spectatorIds: [1],
    } as unknown as Room;
    renderRoom(watching, 'SPECTATING');
    await screen.findByTestId('onecard-table');
    const seated = { ...watching, playerIds: [2, 3, 1], playerCount: 3, spectatorIds: [] } as unknown as Room;
    act(() => {
      metaCallback()({ ...seated, status: 'WAITING' } as Room);
    });
    expect(oneCardProps.at(-1)!.spectator).toBe(true); // 지난 판의 결과는 관전자로 본다(D-153)
    await act(async () => {
      metaCallback()({ ...seated, status: 'IN_GAME' } as Room);
    });
    const last = oneCardProps.at(-1)!;
    expect(last.spectator).toBe(false);
    expect(last.playerIds).toEqual([2, 3, 1]);
    expect(last.roomFinished).toBe(false);
  });

  it('처음부터 WAITING 으로 들어오면(새로고침) 대기실', async () => {
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    renderRoom({ gameType: 'ONE_CARD', status: 'WAITING' });

    expect(await screen.findByRole('list', { name: '참가자' })).toBeInTheDocument();
    expect(screen.queryByTestId('onecard-table')).toBeNull();
  });
});

/** D-154 — 대기실 참가자 카드에 나와의 상대 전적(이 방 게임 기준). 나 자신·봇·기록 없는 사람에게는 없다. */
describe('RoomPage — 참가자 카드의 상대 전적 (D-154)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }, { userId: 2, username: 'friend' }, { userId: 3, username: 'newbie' }] });
    headToHead.mockResolvedValue({
      entries: [{ gameType: 'ONE_CARD', opponentId: 2, opponentName: 'friend', wins: 3, losses: 1, draws: 0 }],
    });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  it('나와 붙어 본 사람 카드에 "나와 3승 1패"', async () => {
    renderRoom({ gameType: 'ONE_CARD', capacity: 6, playerCount: 3, playerIds: [1, 2, 3] });

    const list = await screen.findByRole('list', { name: '참가자' });
    const friend = await within(list).findByRole('listitem', { name: 'friend' });
    expect(await within(friend).findByText('나와 3승 1패')).toBeInTheDocument();
    expect(within(within(list).getByRole('listitem', { name: 'newbie' })).queryByText(/나와/)).toBeNull();
    expect(within(within(list).getByRole('listitem', { name: 'host' })).queryByText(/나와/)).toBeNull();
    expect(headToHead).toHaveBeenCalledWith('tok', 1, 'ONE_CARD');
  });
});

/** D-161 — 대기실 게임 설정(방장만 바꾼다)과 손님의 준비 토글(표시만). */
describe('RoomPage — 대기실 설정·준비 (D-161)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
  });

  const oneCard = {
    ...game('ONE_CARD', ['RACE_BUTTON_SIZE']),
    minPlayers: 2,
    maxPlayers: 6,
    turnSecondsChoices: [0, 5, 10, 20, 30],
  };
  const waiting = (extra: Partial<Room>) =>
    ({
      ...ROOM,
      gameType: 'ONE_CARD',
      status: 'WAITING',
      capacity: 6,
      playerIds: [1, 2, 3],
      playerCount: 3,
      readyUserIds: [],
      turnSeconds: 30,
      ...extra,
    }) as Room;

  it('방장은 턴 제한·버튼 크기를 바꾸고, 응답으로 바로 맞춘다', async () => {
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
    const { roomsApi } = await import('@/api/rooms');
    const updateSettings = vi.mocked(roomsApi.updateSettings).mockResolvedValue(waiting({ turnSeconds: 10 }));
    loadGame.mockResolvedValue(oneCard);
    renderRoom(waiting({}));

    const turn = await screen.findByRole('group', { name: '턴 제한' });
    await act(async () => {
      fireEvent.click(within(turn).getByRole('radio', { name: '10초' }));
    });
    expect(updateSettings).toHaveBeenCalledWith('tok', 'r1', { turnSeconds: 10 });
    expect(within(turn).getByRole('radio', { name: '10초' })).toHaveAttribute('aria-checked', 'true');

    const size = screen.getByRole('group', { name: '원카드! 버튼 크기' });
    await act(async () => {
      fireEvent.click(within(size).getByRole('radio', { name: '크게' }));
    });
    expect(updateSettings).toHaveBeenLastCalledWith('tok', 'r1', { raceButtonSize: 'LARGE' });
  });

  it('손님은 설정을 보기만 하고 [준비]를 누른다 — 다시 누르면 준비 취소', async () => {
    useAuthStore.setState({ token: 'tok', user: { userId: 2, username: 'guest' } as never });
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.setReady).mockResolvedValue(waiting({ readyUserIds: [2] }));
    loadGame.mockResolvedValue(oneCard);
    renderRoom(waiting({ raceButtonSize: 'SMALL' }));

    const panel = await screen.findByRole('region', { name: '게임 설정' });
    expect(within(panel).queryByRole('radio')).toBeNull();
    expect(within(panel).getByText('30초')).toBeInTheDocument();
    expect(within(panel).getByText('작게')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '준비' }));
    });
    expect(roomsApi.setReady).toHaveBeenCalledWith('tok', 'r1', true);
    expect(screen.getByRole('button', { name: '준비 취소' })).toBeInTheDocument();
  });
});

/** D-162 — 방장은 게임 중 끊긴 사람을 내보낸다. 확인 창을 거치고, 티츄는 판이 끝난다고 알린다. */
describe('RoomPage — 끊긴 사람 내보내기 (D-162)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    oneCardProps.length = 0;
    tichuProps.length = 0;
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }, { userId: 2, username: '철수' }] });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
    useToastStore.getState().clear();
  });

  const inGame = (gameType: string) =>
    ({ ...ROOM, gameType, status: 'IN_GAME', playerIds: [1, 2, 3, 4], playerCount: 4 }) as Room;

  it('방장 게임판에 onKick 을 넘기고, 확인하면 내보낸다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.kick).mockResolvedValue(undefined);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    renderRoom(inGame('ONE_CARD'));
    await screen.findByTestId('onecard-table');
    await waitFor(() => expect(oneCardProps.at(-1)?.onKick).toBeTypeOf('function'));

    await act(async () => {
      await (oneCardProps.at(-1)!.onKick as (id: number) => Promise<void>)(2);
    });
    expect(confirm.mock.calls[0][0]).toContain('남은 사람끼리 계속해요');
    expect(roomsApi.kick).toHaveBeenCalledWith('tok', 'r1', 2);
    confirm.mockRestore();
  });

  it('티츄는 판이 끝난다고 알리고, 취소하면 부르지 않는다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    loadGame.mockResolvedValue(game('TICHU', ['TEAMS']));
    renderRoom(inGame('TICHU'));
    await screen.findByTestId('tichu-table');

    await act(async () => {
      await (tichuProps.at(-1)!.onKick as (id: number) => Promise<void>)(2);
    });
    expect(confirm.mock.calls[0][0]).toContain('이 판이 끝나요');
    expect(roomsApi.kick).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('그새 다시 연결됐으면(PLAYER_CONNECTED) 토스트로 알린다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.kick).mockRejectedValue(new ApiError(409, { error: { code: 'PLAYER_CONNECTED', message: 'connected' } }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    renderRoom(inGame('ONE_CARD'));
    await screen.findByTestId('onecard-table');

    await act(async () => {
      await (oneCardProps.at(-1)!.onKick as (id: number) => Promise<void>)(2);
    });
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual(['철수님이 다시 연결됐어요 — 내보내지 않았어요']);
    confirm.mockRestore();
  });

  it('방장이 아니면 onKick 이 없다', async () => {
    useAuthStore.setState({ token: 'tok', user: { userId: 2, username: '철수' } as never });
    loadGame.mockResolvedValue(game('ONE_CARD', []));
    renderRoom(inGame('ONE_CARD'));
    await screen.findByTestId('onecard-table');

    expect(oneCardProps.at(-1)?.onKick).toBeUndefined();
  });
});

/**
 * D-174·D-290 — 방 종류 없이 만든 방에서 방장이 대기실의 [봇 추가]로 봇을 한 명씩 앉히고, 봇 카드의 [✕]로 한 명씩 뺀다. 사람 카드의
 * [✕]는 내보내기(확인 창), "최대 인원" −/＋ 는 정원. 시작은 그대로 [N명으로 시작]. 시작 줄은 안내 문구가 왼쪽, 버튼이 오른쪽이다.
 */
describe('RoomPage — 대기실 봇·강퇴·정원·시작 줄 (D-174·D-290)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastStore.getState().clear();
    names.mockResolvedValue({
      names: [
        { userId: 1, username: 'host' },
        { userId: 2, username: '철수' },
        { userId: 900, username: '봇1' },
      ],
    });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
    loadGame.mockResolvedValue({ ...game('ONE_CARD', []), minPlayers: 2, maxPlayers: 6 });
  });

  const waiting = (extra: Partial<Room>) =>
    ({
      ...ROOM,
      gameType: 'ONE_CARD',
      status: 'WAITING',
      capacity: 6,
      minCapacity: 2,
      maxCapacity: 6,
      playerIds: [1, 2],
      playerCount: 2,
      botSeats: [],
      readyUserIds: [],
      ...extra,
    }) as Room;
  const toasts = () => useToastStore.getState().toasts.map((t) => t.message);

  it('방장이 [봇 추가]를 누르면 봇을 한 명 앉히고 응답 방으로 바로 맞춘다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.addBot).mockResolvedValue(waiting({ playerIds: [1, 2, 900], playerCount: 3, botSeats: [2] }));
    renderRoom(waiting({}));

    const add = await screen.findByRole('button', { name: '＋ 봇 추가' });
    await act(async () => {
      fireEvent.click(add);
    });

    expect(roomsApi.addBot).toHaveBeenCalledWith('tok', 'r1');
    expect(await screen.findByRole('button', { name: '3명으로 시작' })).toBeEnabled();
    expect(await screen.findByRole('button', { name: '봇1 빼기' })).toBeInTheDocument();
  });

  it('자리가 다 차면 [봇 추가]를 잠근다', async () => {
    renderRoom(waiting({ capacity: 2 }));

    expect(await screen.findByRole('button', { name: '＋ 봇 추가' })).toBeDisabled();
  });

  it('봇 카드의 [✕]는 그 봇만 뺀다 — 확인 창 없이', async () => {
    const { roomsApi } = await import('@/api/rooms');
    const confirm = vi.spyOn(window, 'confirm');
    vi.mocked(roomsApi.removeBot).mockResolvedValue(waiting({}));
    renderRoom(waiting({ playerIds: [1, 2, 900], playerCount: 3, botSeats: [2] }));

    const remove = await screen.findByRole('button', { name: '봇1 빼기' });
    await act(async () => {
      fireEvent.click(remove);
    });

    expect(confirm).not.toHaveBeenCalled();
    expect(roomsApi.removeBot).toHaveBeenCalledWith('tok', 'r1', 900);
    expect(await screen.findByRole('button', { name: '2명으로 시작' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '봇1 빼기' })).toBeNull();
    confirm.mockRestore();
  });

  it('사람 카드의 [✕]는 확인한 뒤 내보낸다 — 취소하면 보내지 않는다. 방장 자신의 카드에는 없다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.mocked(roomsApi.kick).mockResolvedValue(undefined);
    renderRoom(waiting({}));

    const kick = await screen.findByRole('button', { name: '철수 내보내기' });
    expect(screen.queryByRole('button', { name: 'host 내보내기' })).toBeNull();
    fireEvent.click(kick);
    expect(roomsApi.kick).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(kick);
    });

    expect(confirm).toHaveBeenLastCalledWith('철수님을 방에서 내보낼까요?');
    expect(roomsApi.kick).toHaveBeenCalledWith('tok', 'r1', 2);
    confirm.mockRestore();
  });

  it('방장이 아니면 [봇 추가]·[✕]·정원 조절이 없다 — 최대 인원은 값만 본다', async () => {
    renderRoom(waiting({ hostId: 2, playerIds: [2, 1, 900], playerCount: 3, botSeats: [2] }));

    await screen.findByText(/방장이 시작하면 게임이 시작돼요/);
    expect(screen.queryByRole('button', { name: '＋ 봇 추가' })).toBeNull();
    expect(screen.queryByRole('button', { name: /빼기$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /내보내기$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: '최대 인원 줄이기' })).toBeNull();
    expect(screen.getByText('최대 인원')).toBeInTheDocument();
  });

  it('판돈 방에는 봇을 앉힐 수 없다고 버튼을 잠근다', async () => {
    loadGame.mockResolvedValue({ ...game('TICHU', ['TEAMS', 'BETTING', 'TARGET_SCORE']), minPlayers: 4, maxPlayers: 4 });
    renderRoom(waiting({ gameType: 'TICHU', capacity: 4, minCapacity: 4, maxCapacity: 4, stake: 100 }));

    expect(await screen.findByRole('button', { name: '＋ 봇 추가' })).toBeDisabled();
    expect(screen.getByText('판돈 방에는 봇을 앉힐 수 없어요')).toBeInTheDocument();
    // 정원 범위가 한 점(티츄 4명)이면 최대 인원 줄이 없다.
    expect(screen.queryByRole('group', { name: '최대 인원' })).toBeNull();
  });

  it('"최대 인원" −/＋ 로 정원을 바꾼다 — 지금 인원(2) 아래와 범위 위(6)로는 잠긴다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.updateSettings).mockResolvedValue(waiting({ capacity: 5 }));
    renderRoom(waiting({}));

    const group = await screen.findByRole('group', { name: '최대 인원' });
    expect(within(group).getByTestId('capacity-value')).toHaveTextContent('6명');
    expect(within(group).getByRole('button', { name: '최대 인원 늘리기' })).toBeDisabled();
    await act(async () => {
      fireEvent.click(within(group).getByRole('button', { name: '최대 인원 줄이기' }));
    });

    expect(roomsApi.updateSettings).toHaveBeenCalledWith('tok', 'r1', { capacity: 5 });
    expect(await screen.findByText('5명')).toBeInTheDocument();
    expect(screen.getByText('지금 2명 · 최대 5명')).toBeInTheDocument();
  });

  it('정원이 지금 인원과 같으면 줄이기가 잠긴다', async () => {
    renderRoom(waiting({ capacity: 2 }));

    const group = await screen.findByRole('group', { name: '최대 인원' });
    expect(within(group).getByRole('button', { name: '최대 인원 줄이기' })).toBeDisabled();
    expect(within(group).getByRole('button', { name: '최대 인원 늘리기' })).toBeEnabled();
  });

  it('설정 거절은 화면을 오류로 덮지 않고 토스트로 알린다', async () => {
    const { roomsApi } = await import('@/api/rooms');
    vi.mocked(roomsApi.updateSettings).mockRejectedValue(
      new ApiError(409, { error: { code: 'TOO_MANY_PLAYERS', message: '5명만 남기고 바꿔 주세요' } }),
    );
    renderRoom(waiting({}));

    const group = await screen.findByRole('group', { name: '최대 인원' });
    await act(async () => {
      fireEvent.click(within(group).getByRole('button', { name: '최대 인원 줄이기' }));
    });

    expect(toasts()).toContain('5명만 남기고 바꿔 주세요');
    expect(screen.getByRole('button', { name: '2명으로 시작' })).toBeInTheDocument();
  });

  const renderWithHub = (room: Room) => {
    joinOrReconnect.mockResolvedValue({ mode: 'JOINED', room });
    return render(
      <MemoryRouter initialEntries={['/rooms/r1']}>
        <Routes>
          <Route path="/rooms/:roomId" element={<RoomPage />} />
          <Route path="/games" element={<p>메인 화면</p>} />
        </Routes>
      </MemoryRouter>,
    );
  };
  const kickedCallback = () => vi.mocked(useRoomMeta).mock.calls.at(-1)![5]!;

  it('방장이 나를 내보내면 "방장이 내보냈어요"와 함께 메인으로 간다', async () => {
    useAuthStore.setState({ token: 'tok', user: { userId: 2, username: '철수' } as never });
    renderWithHub(waiting({}));
    await screen.findByText(/방장이 시작하면 게임이 시작돼요/);

    act(() => kickedCallback()(2));

    expect(await screen.findByText('메인 화면')).toBeInTheDocument();
    expect(toasts()).toEqual(['방장이 내보냈어요']);
  });

  it('다른 사람이 내보내진 알림에는 아무것도 하지 않는다', async () => {
    renderWithHub(waiting({}));
    await screen.findByRole('button', { name: '2명으로 시작' });

    act(() => kickedCallback()(2));

    expect(screen.queryByText('메인 화면')).toBeNull();
    expect(toasts()).toEqual([]);
  });

  it('끊긴 사이 내보내졌으면 — 화면이 돌아와 재동기화가 자동 입장(auto)을 부르고, 거절되면 다시 앉지 않고 패널을 띄운다', async () => {
    useAuthStore.setState({ token: 'tok', user: { userId: 2, username: '철수' } as never });
    renderWithHub(waiting({}));
    await screen.findByText(/방장이 시작하면 게임이 시작돼요/);
    joinOrReconnect.mockRejectedValue(
      new ApiError(403, { error: { code: 'KICKED_FROM_ROOM', message: '방장이 내보냈어요 — 잠시 뒤에 다시 들어올 수 있어요' } }),
    );

    await act(async () => {
      await vi.mocked(useRoomMeta).mock.calls.at(-1)![4]!();
    });

    expect(joinOrReconnect).toHaveBeenLastCalledWith('tok', 'r1', { auto: true });
    expect(await screen.findByText('방장이 내보냈어요')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '준비' })).toBeNull();
  });

  it('내보내진 직후 같은 링크로 오면 "방장이 내보냈어요" 패널 — 관전 제안은 없다', async () => {
    joinOrReconnect.mockRejectedValue(
      new ApiError(403, { error: { code: 'KICKED_FROM_ROOM', message: '방장이 내보냈어요 — 잠시 뒤에 다시 들어올 수 있어요' } }),
    );
    render(
      <MemoryRouter initialEntries={['/rooms/r1']}>
        <Routes>
          <Route path="/rooms/:roomId" element={<RoomPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('방장이 내보냈어요')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '관전하기' })).toBeNull();
    expect(screen.getByRole('link', { name: '메인으로' })).toBeInTheDocument();
  });

  it('시작 줄은 안내 문구가 왼쪽, [N명으로 시작]이 오른쪽(같은 줄)이다', async () => {
    renderRoom(waiting({}));

    const start = await screen.findByRole('button', { name: '2명으로 시작' });
    const row = screen.getByTestId('start-row');
    expect(row).toHaveClass('justify-between');
    expect(row).toContainElement(start);
    expect(within(row).getByText('지금 2명 · 최대 6명')).toBeInTheDocument();
    // 문구가 버튼보다 앞(왼쪽)에 온다.
    const hint = within(row).getByText('지금 2명 · 최대 6명');
    expect(hint.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('손님도 같은 줄 — 안내 문구 왼쪽, [준비] 오른쪽', async () => {
    renderRoom(waiting({ hostId: 2, playerIds: [2, 1], playerCount: 2 }));

    const ready = await screen.findByRole('button', { name: '준비' });
    const row = screen.getByTestId('start-row');
    expect(row).toContainElement(ready);
    expect(within(row).getByText('방장이 시작하면 게임이 시작돼요 (지금 2명 · 최대 6명)')).toBeInTheDocument();
  });
});

describe('RoomPage — 대기실 입장 연출 (D-333)', () => {
  const metaCallback = () => vi.mocked(useRoomMeta).mock.calls.at(-1)![2];

  beforeEach(() => {
    vi.clearAllMocks();
    names.mockResolvedValue({ names: [{ userId: 1, username: 'host' }] });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
  });

  it('처음 본 참가자는 그대로, 뒤에 들어온 사람의 카드만 튀어나온다', async () => {
    loadGame.mockResolvedValue({ ...game('ONE_CARD', []), minPlayers: 2, maxPlayers: 6 });
    renderRoom({ gameType: 'ONE_CARD', status: 'WAITING', capacity: 6, playerIds: [1, 2], playerCount: 2 });
    const list = await screen.findByRole('list', { name: '참가자' });
    expect(list.querySelectorAll('.fx-pop-in')).toHaveLength(0);

    act(() => {
      metaCallback()({ ...ROOM, gameType: 'ONE_CARD', status: 'WAITING', capacity: 6, playerIds: [1, 2, 3], playerCount: 3 } as Room);
    });
    const popped = [...list.querySelectorAll('.fx-pop-in')];
    expect(popped).toHaveLength(1);
    expect(popped[0]).toHaveAccessibleName('#3');
  });
});

/**
 * D-362 — 대기실 B2(2단계): 참가자 목록 끝에 빈자리 칸 하나("빈자리 N" — 남은 자리 수)를 그리고, 방장의 [＋ 봇 추가]는 그 칸 안으로 옮긴다
 * (버튼 위치 이동 — 이름·동작 그대로, 버튼은 늘 하나). 자리가 없거나 판돈 방이면 버튼은 예전처럼 "참가자" 머리 줄에 잠긴 채 남는다.
 */
describe('RoomPage — 빈자리 칸 (D-362)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    names.mockResolvedValue({
      names: [
        { userId: 1, username: 'host' },
        { userId: 2, username: '철수' },
      ],
    });
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
    loadGame.mockResolvedValue({ ...game('ONE_CARD', []), minPlayers: 2, maxPlayers: 6 });
  });

  const waiting = (extra: Partial<Room>) =>
    ({
      ...ROOM,
      gameType: 'ONE_CARD',
      status: 'WAITING',
      capacity: 4,
      minCapacity: 2,
      maxCapacity: 6,
      playerIds: [1, 2],
      playerCount: 2,
      botSeats: [],
      readyUserIds: [],
      ...extra,
    }) as Room;

  it('방장 화면 — 남은 자리 수를 적은 빈자리 칸 하나, 그 안에 [＋ 봇 추가](하나뿐)', async () => {
    renderRoom(waiting({}));

    const list = await screen.findByRole('list', { name: '참가자' });
    const empty = within(list).getByRole('listitem', { name: '빈자리 2' });
    expect(within(empty).getByRole('button', { name: '＋ 봇 추가' })).toBeEnabled();
    expect(screen.getAllByRole('button', { name: /봇 추가/ })).toHaveLength(1);
    // 빈자리 칸은 맨 끝 — 참가자 카드 두 장 뒤.
    expect(within(list).getAllByRole('listitem').at(-1)).toBe(empty);
  });

  it('손님 화면 — 빈자리 칸은 보이고 버튼은 없다', async () => {
    useAuthStore.setState({ token: 'tok', user: { userId: 2, username: '철수' } as never });
    renderRoom(waiting({}));

    const list = await screen.findByRole('list', { name: '참가자' });
    const empty = within(list).getByRole('listitem', { name: '빈자리 2' });
    expect(within(empty).queryByRole('button')).toBeNull();
    expect(screen.queryByRole('button', { name: /봇 추가/ })).toBeNull();
  });

  it('자리가 다 차면 빈자리 칸이 없고, 잠긴 [＋ 봇 추가]는 머리 줄에 남는다', async () => {
    renderRoom(waiting({ capacity: 2 }));

    const list = await screen.findByRole('list', { name: '참가자' });
    expect(within(list).queryByRole('listitem', { name: /^빈자리/ })).toBeNull();
    const add = screen.getByRole('button', { name: '＋ 봇 추가' });
    expect(add).toBeDisabled();
    expect(list).not.toContainElement(add);
  });

  it('참가자 카드는 자리 순서로 세 가지 바탕을 돌려 쓴다(뜻 없는 꾸밈)', async () => {
    renderRoom(waiting({ capacity: 6, playerIds: [1, 2, 3, 4], playerCount: 4 }));

    const list = await screen.findByRole('list', { name: '참가자' });
    const tones = within(list)
      .getAllByRole('listitem')
      .map((li) => li.getAttribute('data-tone'));
    expect(tones).toEqual(['1', '2', '3', '1', null]);
  });
});
