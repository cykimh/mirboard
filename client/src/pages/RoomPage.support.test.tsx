import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomPage } from './RoomPage';
import { useAuthStore } from '@/features/auth/authStore';
import { SUPPORT_COMPLETED_KEY, SUPPORT_SNOOZE_KEY, SUPPORT_SNOOZE_MS } from '@/features/support/supportPrompt';
import { useRoomMeta } from '@/ws/useRoomMeta';
import type { Room } from '@/types/api';

/**
 * D-368 — 판을 끝까지 마치고(D-153 대기실 복귀) [대기실로] 돌아오면, 앉아서 판을 한 사람만 이 브라우저의 마친 판 수를 하나 올리고
 * 3판째부터 대기실 아래쪽에 후원 한 줄 카드를 보인다. [다음에]·창 열기는 14일 숨김. 관전자·저장소 막힘에는 없다.
 */

vi.mock('@/ws/useRoomMeta', () => ({ useRoomMeta: vi.fn() }));

const { joinOrReconnect, loadGame, oneCardProps } = vi.hoisted(() => ({
  joinOrReconnect: vi.fn(),
  loadGame: vi.fn(),
  oneCardProps: [] as Record<string, unknown>[],
}));
vi.mock('@/api/rooms', () => ({
  roomsApi: {
    joinOrReconnect,
    spectate: vi.fn(),
    leave: vi.fn(),
    get: vi.fn(),
    stopSpectating: vi.fn(),
    setReady: vi.fn(),
    startNow: vi.fn(),
    startCountdown: vi.fn(() => Promise.resolve()),
  },
}));
vi.mock('@/api/games', () => ({ loadGame }));
vi.mock('@/api/users', () => ({
  usersApi: {
    names: vi.fn(() => Promise.resolve({ names: [{ userId: 1, username: 'host' }] })),
    stats: vi.fn(() => Promise.resolve({ games: [] })),
    headToHead: vi.fn(() => Promise.resolve({ entries: [] })),
  },
}));
// 게임판은 props 만 잡는 스텁(RoomPage.test 와 같은 꼴).
vi.mock('@/features/onecard/OneCardTable', () => ({
  OneCardTable: (props: Record<string, unknown>) => {
    oneCardProps.push(props);
    return <div data-testid="onecard-table">원카드 게임판</div>;
  },
}));

const metaCallback = () => vi.mocked(useRoomMeta).mock.calls.at(-1)![2];

const IN_GAME = {
  roomId: 'r1',
  name: '친구 방',
  gameType: 'ONE_CARD',
  status: 'IN_GAME',
  hostId: 1,
  capacity: 4,
  playerCount: 2,
  playerIds: [1, 2],
  botSeats: [],
  teamPolicy: 'SEQUENTIAL',
  readyUserIds: [],
  spectatorIds: [],
  targetScore: 0,
  turnSeconds: 0,
  stake: 0,
} as unknown as Room;

/** 게임 중에 들어와 판이 끝나(WAITING) 결과를 보다가 [대기실로]를 누른다. */
async function finishMatch(start: Room = IN_GAME, mode: 'RECONNECTED' | 'SPECTATING' = 'RECONNECTED') {
  joinOrReconnect.mockResolvedValue({ mode, room: start });
  render(
    <MemoryRouter initialEntries={['/rooms/r1']}>
      <Routes>
        <Route path="/rooms/:roomId" element={<RoomPage />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByTestId('onecard-table');
  act(() => metaCallback()({ ...start, status: 'WAITING', playerIds: [1, 2], playerCount: 2, spectatorIds: [] } as Room));
  const back = oneCardProps.at(-1)!.onBackToRoom as () => void;
  expect(back).toBeTypeOf('function');
  return back;
}

const card = () => screen.queryByRole('region', { name: '서버비 후원' });

describe('RoomPage — 판 끝 대기실 후원 카드 (D-368)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    oneCardProps.length = 0;
    localStorage.clear();
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
    loadGame.mockResolvedValue({
      id: 'ONE_CARD',
      displayName: '원카드',
      shortDescription: '',
      minPlayers: 2,
      maxPlayers: 6,
      status: 'AVAILABLE',
      supportedRoomOptions: [],
    });
  });

  it('3판 미만이면 대기실로 돌아와도 카드가 없고, 마친 판만 센다', async () => {
    const back = await finishMatch();
    act(() => back());

    expect(await screen.findByRole('list', { name: '참가자' })).toBeInTheDocument();
    expect(card()).toBeNull();
    expect(localStorage.getItem(SUPPORT_COMPLETED_KEY)).toBe('1');
  });

  it('3판째 — 대기실 아래쪽(시작 줄 뒤)에 한 줄 카드, [다음에]는 14일 숨김', async () => {
    localStorage.setItem(SUPPORT_COMPLETED_KEY, '2');
    const back = await finishMatch();
    act(() => back());

    const region = await screen.findByRole('region', { name: '서버비 후원' });
    expect(region).toHaveTextContent('광고 없이 운영해요. 서버비에 커피 한 잔 보태 주실래요?');
    // 시작 줄을 밀어내지 않는 자리 — 대기실 내용의 맨 아래.
    const startRow = screen.getByTestId('start-row');
    expect(startRow.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // D-272 — 누르는 것 높이 40px(h-10)
    for (const button of within(region).getAllByRole('button')) expect(button).toHaveClass('h-10');

    const before = Date.now();
    fireEvent.click(within(region).getByRole('button', { name: '다음에' }));
    expect(card()).toBeNull();
    expect(Number(localStorage.getItem(SUPPORT_SNOOZE_KEY))).toBeGreaterThanOrEqual(before + SUPPORT_SNOOZE_MS);
  });

  it('[커피 한 잔 보태기] — 후원 창이 열리고 카드는 내려간다(창이 14일 숨김을 남긴다)', async () => {
    localStorage.setItem(SUPPORT_COMPLETED_KEY, '4');
    const back = await finishMatch();
    act(() => back());

    fireEvent.click(await screen.findByRole('button', { name: '커피 한 잔 보태기' }));
    expect(card()).toBeNull();
    // 받는 동안의 자리 창이 받은 창으로 바뀐다(다른 요소) — 화면 전체에서 찾는다.
    expect(await screen.findByText(/커피 한 잔 3,000원이면 충분해요/)).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(localStorage.getItem(SUPPORT_SNOOZE_KEY)).not.toBeNull();
  });

  it('숨김 기간 안이면 판은 세되 카드는 없다', async () => {
    localStorage.setItem(SUPPORT_COMPLETED_KEY, '9');
    localStorage.setItem(SUPPORT_SNOOZE_KEY, String(Date.now() + SUPPORT_SNOOZE_MS));
    const back = await finishMatch();
    act(() => back());

    await screen.findByRole('list', { name: '참가자' });
    expect(card()).toBeNull();
    expect(localStorage.getItem(SUPPORT_COMPLETED_KEY)).toBe('10');
  });

  it('같은 판은 한 번만 센다([대기실로]가 두 번 불려도)', async () => {
    const back = await finishMatch();
    act(() => {
      back();
      back();
    });
    await screen.findByRole('list', { name: '참가자' });
    expect(localStorage.getItem(SUPPORT_COMPLETED_KEY)).toBe('1');
  });

  it('관전하던 사람은 세지 않고 카드도 없다', async () => {
    localStorage.setItem(SUPPORT_COMPLETED_KEY, '5');
    const watching = { ...IN_GAME, playerIds: [2, 3], spectatorIds: [1] } as unknown as Room;
    const back = await finishMatch(watching, 'SPECTATING');
    act(() => back());

    await screen.findByRole('list', { name: '참가자' });
    expect(card()).toBeNull();
    expect(localStorage.getItem(SUPPORT_COMPLETED_KEY)).toBe('5');
  });

  it('저장소를 못 쓰면 카드가 없다(매 판 조르지 않게)', async () => {
    localStorage.setItem(SUPPORT_COMPLETED_KEY, '5');
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const back = await finishMatch();
    act(() => back());

    await screen.findByRole('list', { name: '참가자' });
    expect(card()).toBeNull();
  });
});
