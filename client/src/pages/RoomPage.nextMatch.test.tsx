import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomPage } from './RoomPage';
import { useAuthStore } from '@/features/auth/authStore';
import { GAME_TUTORIALS } from '@/features/tutorial/gameTutorials';
import { markTutorialSeen } from '@/features/tutorial/useTutorialGate';
import { onecardRoomSink } from '@/features/onecard/onecardRoomSink';
import { wordTempRoomSink } from '@/features/wordtemp/wordTempRoomSink';
import { useWordTempStore } from '@/features/wordtemp/wordTempStore';
import { mine, view } from '@/features/wordtemp/wordTempTestFixtures';
import { useRoomMeta } from '@/ws/useRoomMeta';
import type { Room } from '@/types/api';

/**
 * D-327 — 결과를 유지한 채(D-153 대기실 복귀, [대기실로]를 누르기 전) 방장이 다음 판을 시작하면 게임판을 **새로 붙인다**. 같은 게임판이 그대로
 * 붙어 있으면 소켓 훅의 reset·resync 가 돌지 않아 게임 스토어가 지난 판의 결과를 쥔 채 새 판의 이벤트를 버렸다(화면이 멈춤). 이 고침은
 * RoomPage 한 곳(`<Suspense key={boardGen}>`)이라 결과를 유지하는 게임판 전부에 걸린다 — 낱말 온도와 원카드로 고정한다.
 *
 * <p>게임판·소켓 훅은 진짜다. 소켓 클라이언트만 가짜(연결하지 않는다 — 접속 뒤 resync 가 섞이지 않게)라 resync 는 마운트 때의 한 번만 센다.
 */

vi.mock('@/ws/useRoomMeta', () => ({ useRoomMeta: vi.fn() }));
vi.mock('@stomp/stompjs', () => ({
  Client: class {
    connected = false;
    activate() {}
    deactivate() {}
    subscribe() {
      return { unsubscribe: () => {} };
    }
    publish() {}
  },
}));

const { joinOrReconnect, resync, loadGame } = vi.hoisted(() => ({
  joinOrReconnect: vi.fn(),
  resync: vi.fn(),
  loadGame: vi.fn(),
}));
vi.mock('@/api/rooms', () => ({
  roomsApi: {
    joinOrReconnect,
    resync,
    spectate: vi.fn(),
    leave: vi.fn(),
    get: vi.fn(),
    stopSpectating: vi.fn(),
  },
}));
vi.mock('@/api/games', () => ({ loadGame }));
vi.mock('@/api/users', () => ({
  usersApi: {
    names: vi.fn(() => Promise.resolve({ names: [] })),
    stats: vi.fn(() => Promise.resolve({ games: [] })),
    headToHead: vi.fn(() => Promise.resolve({ entries: [] })),
  },
}));

const metaCallback = () => vi.mocked(useRoomMeta).mock.calls.at(-1)![2];

function room(gameType: string, status: Room['status']): Room {
  return {
    roomId: 'r1',
    name: '한 판 더',
    gameType,
    status,
    hostId: 1,
    capacity: 4,
    playerCount: 3,
    playerIds: [1, 2, 3],
    botSeats: [],
    teamPolicy: 'SEQUENTIAL',
    readyUserIds: [],
    spectatorIds: [],
    targetScore: 0,
    turnSeconds: 0,
    stake: 0,
  } as unknown as Room;
}

function renderRoom(r: Room) {
  joinOrReconnect.mockResolvedValue({ mode: 'RECONNECTED', room: r });
  return render(
    <MemoryRouter initialEntries={['/rooms/r1']}>
      <Routes>
        <Route path="/rooms/:roomId" element={<RoomPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('RoomPage — 결과를 유지한 채 다음 판이 시작되면 게임판을 새로 붙인다 (D-327)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    Object.values(GAME_TUTORIALS).forEach((t) => markTutorialSeen(t.seenKey));
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: 'host' } as never });
    loadGame.mockImplementation((_t: string, id: string) =>
      Promise.resolve({ id, displayName: id, shortDescription: '', minPlayers: 2, maxPlayers: 6, status: 'AVAILABLE', supportedRoomOptions: [] }),
    );
  });

  it('낱말 온도 — 새 판에 sink.reset 1번·resync 1번, 지난 결과가 사라지고 새 판을 그린다', async () => {
    const reset = vi.spyOn(wordTempRoomSink, 'reset');
    // 첫 판: 진행 중 → 끝(결과)
    resync.mockResolvedValueOnce({ roomId: 'r1', phase: 'HINT', eventSeq: 5, tableView: view({ seats: view().seats.slice(0, 3) }), privateHand: mine() });
    renderRoom(room('WORD_TEMP', 'IN_GAME'));
    await screen.findByRole('region', { name: '힌트' });
    expect(reset).toHaveBeenCalledTimes(1);
    expect(resync).toHaveBeenCalledTimes(1);

    const result = { endReason: 'FINISHED', draw: false, standings: [{ seat: 0, rank: 1, total: 3, setterPoints: 3, guessPoints: 0, out: false }] };
    act(() => void wordTempRoomSink.applyEvent({ type: 'MATCH_ENDED', payload: { result } }));
    act(() => metaCallback()({ ...room('WORD_TEMP', 'WAITING') }));
    // 결과 화면 유지(D-153) — [대기실로]가 있다
    expect(screen.getByRole('status', { name: '판 결과' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '대기실로' })).toBeInTheDocument();

    // [대기실로]를 누르기 전에 방장이 다음 판을 시작했다
    resync.mockResolvedValueOnce({
      roomId: 'r1',
      phase: 'WORD_SELECT',
      eventSeq: 1,
      tableView: view({ phase: 'WORD_SELECT', setterSeat: -1, attempt: 0, seats: view().seats.slice(0, 3).map((s) => ({ ...s, chosen: false })) }),
      privateHand: mine({ chosen: -1 }),
    });
    act(() => metaCallback()({ ...room('WORD_TEMP', 'IN_GAME') }));
    expect(reset).toHaveBeenCalledTimes(2);
    expect(resync).toHaveBeenCalledTimes(2);
    // 다시 붙자마자 스토어가 비워져 지난 결과는 없다 — 새 판을 받으면 낱말 고르기
    expect(screen.queryByRole('status', { name: '판 결과' })).not.toBeInTheDocument();
    await screen.findByRole('region', { name: '낱말 고르기' });
    expect(useWordTempStore.getState().result).toBeNull();
    expect(screen.queryByRole('button', { name: '대기실로' })).not.toBeInTheDocument();
  });

  it('원카드 — 같은 고침이 걸린다: 새 판에 sink.reset 1번·resync 1번', async () => {
    const reset = vi.spyOn(onecardRoomSink, 'reset');
    resync.mockReturnValue(new Promise(() => {})); // 스냅샷은 이 테스트의 관심이 아니다(마운트 때 청했는지만 센다)
    const { container } = renderRoom(room('ONE_CARD', 'IN_GAME'));
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
    expect(resync).toHaveBeenCalledTimes(1);
    const firstBoard = container.querySelector('main.room-page')!.lastElementChild;

    act(() => metaCallback()({ ...room('ONE_CARD', 'WAITING') }));
    // 결과 유지 동안에는 다시 붙지 않는다
    expect(reset).toHaveBeenCalledTimes(1);
    expect(container.querySelector('main.room-page')!.lastElementChild).toBe(firstBoard);

    act(() => metaCallback()({ ...room('ONE_CARD', 'IN_GAME') }));
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(2));
    expect(resync).toHaveBeenCalledTimes(2);
    expect(container.querySelector('main.room-page')!.lastElementChild).not.toBe(firstBoard);
  });
});
