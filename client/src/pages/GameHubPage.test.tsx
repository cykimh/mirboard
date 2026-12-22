import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameHubPage } from "./GameHubPage";
import { ApiError } from "@/api/client";
import { useAuthStore } from "@/features/auth/authStore";
import { spectateNoticeSeen } from "@/features/lobby/SpectateNotice";
import type { GameSummary, Room } from "@/types/api";
import { loadTutorial } from "@/features/tutorial/gameTutorials";

/**
 * D-121 — 허브의 '게임 방법'은 게임 카드마다 달린다. 허브는 게임을 고를 수 없으므로
 * 첫 방문 자동 노출을 하지 않는다(자동 노출은 그 게임 대기실 첫 입장, RoomPage).
 */

const { catalog, list, listPlaying, stats, spectate, create, stopSpectating } =
  vi.hoisted(() => ({
    catalog: vi.fn(),
    list: vi.fn(),
    // D-298 — 게임 중인 방 목록.
    listPlaying: vi.fn(),
    stats: vi.fn(),
    spectate: vi.fn(),
    create: vi.fn(),
    stopSpectating: vi.fn(),
  }));

vi.mock("@/api/games", () => ({ gamesApi: { catalog } }));
vi.mock("@/api/rooms", () => ({
  roomsApi: {
    list,
    listPlaying,
    joinOrReconnect: vi.fn(),
    spectate,
    create,
    stopSpectating,
  },
}));
// vi.clearAllMocks 는 구현을 지우지 않는다 — 게임 중 목록은 테스트가 따로 정하지 않으면 늘 빈 목록.
beforeEach(() => {
  listPlaying.mockReset();
  listPlaying.mockResolvedValue({ rooms: [] });
});
vi.mock("@/api/users", () => ({ usersApi: { stats } }));
// D-265 — 관리자 여부(`GET /api/me`). 기본은 관리자 아님.
const isAdmin = vi.hoisted(() => vi.fn<() => boolean | null>(() => false));
vi.mock("@/features/auth/useIsAdmin", () => ({ useIsAdmin: () => isAdmin() }));
vi.mock("@/features/stats/RankingCard", () => ({
  RankingCard: ({ collapseEmpty }: { collapseEmpty?: boolean }) => (
    <section data-testid="ranking" data-collapse-empty={String(!!collapseEmpty)} />
  ),
}));
// D-363 — 튜토리얼은 진짜 로더로 받되, 허브가 누르기 전에는 받지 않는지 볼 수 있게 받기만 감싼다.
vi.mock("@/features/tutorial/gameTutorials", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/tutorial/gameTutorials")>();
  return { ...actual, loadTutorial: vi.fn(actual.loadTutorial) };
});

function game(
  id: string,
  displayName: string,
  status: GameSummary["status"] = "AVAILABLE",
): GameSummary {
  return {
    id,
    displayName,
    shortDescription: "",
    minPlayers: 2,
    maxPlayers: 8,
    status,
    supportedRoomOptions: [],
  };
}

const CATALOG = [
  game("SKULL_KING", "스컬킹"),
  game("TICHU", "티츄"),
  game("COMING_SOON", "준비 중 게임", "COMING_SOON"),
];

function room(roomId: string, gameType: string, capacity: number): Room {
  return {
    roomId,
    name: `방 ${roomId}`,
    gameType,
    hostId: 2,
    status: "WAITING",
    capacity,
    playerCount: 1,
    playerIds: [2],
    spectatorIds: [],
    teamPolicy: "SEQUENTIAL",
    createdAt: 0,
    fillWithBots: false,
    botSeats: [],
    targetScore: 1000,
    turnSeconds: 0,
    readyUserIds: [],
  };
}

function RoomStub() {
  return <div>ROOM_PAGE:{useParams().roomId}</div>;
}

/** 넓은 화면(두 단, 1024px 이상) 흉내 — jsdom 에는 matchMedia 가 없어 기본은 휴대폰이다. {@link clearWide} 로 걷는다. */
function stubWide() {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query === "(min-width: 1024px)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
}

function clearWide() {
  delete (window as { matchMedia?: unknown }).matchMedia;
}

/** a 가 b 보다 문서에서 앞에 있나(= 보이는 순서·키보드·읽기 순서 — 화면은 CSS order 를 쓰지 않는다). */
function comesBefore(a: Element, b: Element) {
  return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

/** 폴링 한 번(다시 보임 = 바로 새로고침). */
function refresh() {
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

function renderHub() {
  return render(
    <MemoryRouter initialEntries={["/games"]}>
      <Routes>
        <Route path="/games" element={<GameHubPage />} />
        <Route path="/profile" element={<div>PROFILE_PAGE</div>} />
        <Route path="/rooms/:roomId" element={<RoomStub />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("GameHubPage — 게임별 튜토리얼 (D-121)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    catalog.mockResolvedValue({ games: CATALOG });
    list.mockResolvedValue({ rooms: [] });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  it("관리 버튼은 관리자에게만 보이고 음성 관리 화면으로 간다 (D-265)", async () => {
    isAdmin.mockReturnValue(false);
    const plain = renderHub();
    await screen.findByRole("button", { name: "티츄 게임 방법" });
    expect(screen.queryByRole("button", { name: "관리" })).toBeNull();
    plain.unmount();

    isAdmin.mockReturnValue(true);
    render(
      <MemoryRouter initialEntries={["/games"]}>
        <Routes>
          <Route path="/games" element={<GameHubPage />} />
          <Route path="/admin/sounds" element={<div>ADMIN_SOUNDS_PAGE</div>} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "관리" }));
    expect(await screen.findByText("ADMIN_SOUNDS_PAGE")).toBeInTheDocument();
    isAdmin.mockReturnValue(false);
  });

  it('튜토리얼이 등록된 게임 카드에만 "게임 방법" 버튼이 달린다', async () => {
    renderHub();

    expect(
      await screen.findByRole("button", { name: "티츄 게임 방법" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "스컬킹 게임 방법" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "준비 중 게임 게임 방법" }),
    ).toBeNull();
    // 헤더의 공용 '게임 방법' 버튼은 카드로 옮겨졌다.
    expect(screen.queryByRole("button", { name: "게임 방법" })).toBeNull();
  });

  it("카드 버튼이 그 게임의 튜토리얼을 연다", async () => {
    renderHub();

    fireEvent.click(
      await screen.findByRole("button", { name: "스컬킹 게임 방법" }),
    );
    expect(
      await screen.findByRole("heading", {
        name: "스컬킹에 오신 걸 환영합니다",
      }),
    ).toBeInTheDocument();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "티츄 게임 방법" }));
    expect(
      await screen.findByRole("heading", { name: "티츄에 오신 걸 환영합니다" }),
    ).toBeInTheDocument();
  });

  it('게임 카드의 인원은 서버가 준 playerCounts 로 — 끊기면 "2·4인" (D-196)', async () => {
    catalog.mockResolvedValue({
      games: [
        {
          ...game("OMOK", "오목"),
          minPlayers: 2,
          maxPlayers: 4,
          playerCounts: [2, 4],
        },
        {
          ...game("TICHU", "티츄"),
          minPlayers: 4,
          maxPlayers: 4,
          playerCounts: [4],
        },
        game("SKULL_KING", "스컬킹"),
      ],
    });
    renderHub();

    // D-189 — "플레이"를 뺀 짧은 표기(오른쪽 위 알약).
    expect(await screen.findByText("2·4인")).toBeInTheDocument();
    expect(screen.getByText("4인")).toBeInTheDocument();
    // playerCounts 없는 픽스처는 min..max.
    expect(screen.getByText("2~8인")).toBeInTheDocument();
    expect(screen.queryByText("2~4인")).toBeNull();
  });

  it("빈 localStorage 로 마운트해도 허브는 튜토리얼을 자동으로 열지 않는다", async () => {
    renderHub();

    await screen.findByRole("button", { name: "티츄 게임 방법" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("D-363 — 허브는 [게임 방법]을 누르기 전에는 튜토리얼을 받지 않는다(첫 화면에 게임 코드를 싣지 않는다)", async () => {
    vi.mocked(loadTutorial).mockClear();
    renderHub();

    await screen.findByRole("button", { name: "티츄 게임 방법" });
    expect(loadTutorial).not.toHaveBeenCalled();
  });

  it("닫으면 그 게임의 열람 키를 기록한다 — 대기실에서 다시 뜨지 않는다", async () => {
    renderHub();

    fireEvent.click(
      await screen.findByRole("button", { name: "스컬킹 게임 방법" }),
    );
    // D-363 — 내용은 따로 받는 조각이라 받은 뒤(제목이 보인 뒤) 닫는다.
    await screen.findByRole("heading", { name: "스컬킹에 오신 걸 환영합니다" });
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));

    expect(localStorage.getItem("mirboard.tutorial.skull_king.seen.v1")).toBe(
      "1",
    );
    // 다른 게임의 열람 기록은 건드리지 않는다.
    expect(localStorage.getItem("mirboard.tutorial.seen.v1")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("GameHubPage — 대기 중인 방 목록 (D-130)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    catalog.mockResolvedValue({ games: CATALOG });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  /** 대기실 헤더(D-110)처럼 카탈로그의 표시 이름을 쓴다 — `SKULL_KING`·`ONE_CARD` 원문이 나란히 보였다. */
  it("게임 종류를 표시 이름으로, 카탈로그에 없는 게임은 원문으로 보여 준다", async () => {
    list.mockResolvedValue({
      rooms: [room("a", "SKULL_KING", 8), room("b", "MYSTERY", 4)],
    });
    renderHub();

    // D-361 — 상태는 줄 끝의 배지로 따로(대기 중 묶음 제목 "대기 중 2" 아래).
    const skull = (await screen.findByText(/스컬킹 · 1\/8/)).closest("li")!;
    expect(within(skull).getByText("대기 중")).toBeInTheDocument();
    expect(screen.getByText(/MYSTERY · 1\/4/)).toBeInTheDocument();
    expect(screen.getByText("대기 중 2")).toBeInTheDocument();
    expect(screen.queryByText(/SKULL_KING ·/)).toBeNull();
    expect(screen.queryByText(/WAITING/)).toBeNull(); // enum 원문이 아니라 한글 상태 라벨
  });

  // D-136 — 봇과 연습 방은 목록에 오르지 않는다(서버). 예전 "🤖 솔로" 배지도 지웠다 — 혹시 와도 그리지 않는다.
  it('봇 채우기 방이 와도 "🤖 솔로" 배지를 그리지 않는다 (D-136)', async () => {
    list.mockResolvedValue({
      rooms: [
        {
          ...room("p", "SKULL_KING", 8),
          fillWithBots: true,
          botSeats: [1, 2, 3, 4, 5, 6, 7],
        },
      ],
    });
    renderHub();

    expect(await screen.findByText(/스컬킹 · 1\/8/)).toBeInTheDocument();
    expect(screen.queryByText(/솔로/)).toBeNull();
  });
});

/** D-298 — 게임 중인 방도 같은 카드에: 대기 중 위·게임 중 아래, [관전]으로 들어간다. */
describe("GameHubPage — 게임 중인 방 (D-298)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    catalog.mockResolvedValue({ games: CATALOG });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  function playing(roomId: string, over: Partial<Room> = {}): Room {
    return {
      ...room(roomId, "SKULL_KING", 3),
      status: "IN_GAME",
      playerCount: 3,
      playerIds: [2, 3, 900],
      ...over,
    };
  }

  it("대기 중인 방 아래에 게임 중 표시·게임 이름·인원(봇)·관전자 수와 함께 보인다", async () => {
    list.mockResolvedValue({ rooms: [room("w", "TICHU", 4)] });
    listPlaying.mockResolvedValue({
      rooms: [playing("p", { botSeats: [2], spectatorIds: [7, 8] })],
    });
    renderHub();

    const row = (await screen.findByText("방 p")).closest("li")!;
    expect(row).toHaveAttribute("data-room-kind", "playing");
    expect(within(row).getByText("게임 중")).toBeInTheDocument();
    expect(
      within(row).getByText(/스컬킹 · 3명\(봇 1\) · 관전 2/),
    ).toBeInTheDocument();
    expect(row).toHaveClass("shrink-0");
    const waitingRow = screen.getByText("방 w").closest("li")!;
    expect(
      waitingRow.compareDocumentPosition(row) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByTestId("room-list")).toContainElement(row);
    expect(screen.queryByText("아직 방이 없습니다.")).toBeNull();
  });

  it("[관전]을 누르면 관전으로 들어가고 탭에 관전 기록을 남긴다 (D-133)", async () => {
    list.mockResolvedValue({ rooms: [] });
    listPlaying.mockResolvedValue({ rooms: [playing("p")] });
    spectate.mockResolvedValue(playing("p"));
    renderHub();

    fireEvent.click(await screen.findByRole("button", { name: "방 p 관전" }));

    expect(await screen.findByText("ROOM_PAGE:p")).toBeInTheDocument();
    expect(spectate).toHaveBeenCalledWith("tok", "p");
    expect(spectateNoticeSeen("p")).toBe(true);
  });

  it("내가 앉아 있는 판은 [돌아가기] — 관전이 아니라 제자리로 간다", async () => {
    list.mockResolvedValue({ rooms: [] });
    listPlaying.mockResolvedValue({
      rooms: [playing("p", { playerIds: [1, 2, 3] })],
    });
    const { roomsApi } = await import("@/api/rooms");
    vi.mocked(roomsApi.joinOrReconnect).mockResolvedValue({
      mode: "RECONNECTED",
      room: playing("p"),
    });
    renderHub();

    fireEvent.click(
      await screen.findByRole("button", { name: "방 p 돌아가기" }),
    );

    expect(await screen.findByText("ROOM_PAGE:p")).toBeInTheDocument();
    expect(spectate).not.toHaveBeenCalled();
  });

  it("게임 중 목록을 못 받아도 대기 중인 방은 그린다 — 양쪽에 다 온 방은 대기 쪽에 한 번만", async () => {
    list.mockResolvedValue({ rooms: [room("w", "TICHU", 4)] });
    listPlaying.mockRejectedValue(new Error("down"));
    renderHub();
    expect(await screen.findByText("방 w")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();

    listPlaying.mockResolvedValue({ rooms: [playing("w"), playing("q")] });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await screen.findByText("방 q");
    expect(screen.getAllByText("방 w")).toHaveLength(1);
    expect(screen.getByText("방 w").closest("li")).toHaveAttribute(
      "data-room-kind",
      "waiting",
    );
  });

  it("게임 중인 방이 없어지면 다음 새로고침에 줄이 사라진다", async () => {
    list.mockResolvedValue({ rooms: [] });
    listPlaying.mockResolvedValue({ rooms: [playing("p")] });
    renderHub();
    await screen.findByText("방 p");

    listPlaying.mockResolvedValue({ rooms: [] });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(await screen.findByText("아직 방이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByText("방 p")).toBeNull();
  });
});

/**
 * D-133 결정 A — 서버가 관전으로 받으면 방 화면 위에 "…관전으로 들어왔어요"를 띄운다. 허브 "구경하기"(방 ID 로 관전)는 본인이 고른
 * 관전이라 탭에 관전 기록을 남기고 들어가 방 화면이 안내를 띄우지 않게 한다.
 */
describe("GameHubPage — 허브에서 고른 관전 (D-133)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    catalog.mockResolvedValue({ games: CATALOG });
    list.mockResolvedValue({ rooms: [] });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  it("방 ID 로 구경하기를 고르면 탭에 관전 기록을 남기고 그 방으로 간다", async () => {
    spectate.mockResolvedValue(room("r9", "TICHU", 4));
    render(
      <MemoryRouter initialEntries={["/games"]}>
        <Routes>
          <Route path="/games" element={<GameHubPage />} />
          <Route path="/rooms/:roomId" element={<div>ROOM_PAGE</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(await screen.findByPlaceholderText("방 ID 로 관전 진입"), {
      target: { value: "r9" },
    });
    fireEvent.click(screen.getByRole("button", { name: "구경하기" }));

    expect(await screen.findByText("ROOM_PAGE")).toBeInTheDocument();
    expect(spectate).toHaveBeenCalledWith("tok", "r9");
    expect(spectateNoticeSeen("r9")).toBe(true);
  });
});

/** D-138 — 허브 "입장"·"구경하기"가 실패하면 서버 영어 원문(`Room not found` 등) 대신 한국어(api/errorText). */
describe("GameHubPage — 오류 문구 (D-138)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    catalog.mockResolvedValue({ games: CATALOG });
    list.mockResolvedValue({ rooms: [room("a", "SKULL_KING", 8)] });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  it('입장하려던 방이 그사이 없어지면 "방이 없어졌어요"', async () => {
    const { roomsApi } = await import("@/api/rooms");
    vi.mocked(roomsApi.joinOrReconnect).mockRejectedValue(
      new ApiError(404, {
        error: { code: "ROOM_NOT_FOUND", message: "Room not found" },
      }),
    );
    renderHub();

    fireEvent.click(await screen.findByRole("button", { name: "입장" }));

    expect(await screen.findByText("방이 없어졌어요")).toBeInTheDocument();
    expect(screen.queryByText("Room not found")).toBeNull();
  });

  it('구경하려던 방 ID 가 없으면 "방이 없어졌어요"', async () => {
    spectate.mockRejectedValue(
      new ApiError(404, {
        error: { code: "ROOM_NOT_FOUND", message: "Room not found" },
      }),
    );
    renderHub();

    fireEvent.change(await screen.findByPlaceholderText("방 ID 로 관전 진입"), {
      target: { value: "nope" },
    });
    fireEvent.click(screen.getByRole("button", { name: "구경하기" }));

    expect(await screen.findByText("방이 없어졌어요")).toBeInTheDocument();
  });
});

describe("GameHubPage — 사이트 이름 없음 (D-145)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    catalog.mockResolvedValue({ games: CATALOG });
    list.mockResolvedValue({ rooms: [] });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  it("화면에 사이트 이름을 쓰지 않는다 — 큰 제목은 보조기기에만 남는다", async () => {
    const { container } = renderHub();
    await screen.findByRole("button", { name: "티츄 게임 방법" });

    expect(container.textContent).not.toMatch(/미르보드|Mirboard/);
    expect(screen.getByRole("heading", { level: 1 })).toHaveClass("sr-only");
  });
});

describe("GameHubPage — 로비 정리 (D-146)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    catalog.mockResolvedValue({ games: CATALOG });
    list.mockResolvedValue({ rooms: [] });
    stats.mockResolvedValue({
      userId: 1,
      username: "me",
      rating: 1130,
      tier: "GOLD_STAR",
      games: [
        {
          gameType: "TICHU",
          rating: 1200,
          tier: "GOLD_STAR",
          winCount: 3,
          loseCount: 2,
          desertCount: 1,
        },
      ],
    });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  it("D-305 — 머리의 계급 배지는 통합 계급(stats.tier)이고 기준 게임 문구가 없다", async () => {
    stats.mockResolvedValue({
      userId: 1,
      username: "me",
      rating: 1210,
      tier: "SILVER_MEDAL",
      games: [],
    });
    renderHub();

    const badge = await screen.findByRole("img", { name: "은메달" });
    expect(badge.closest('[title$="기준"]')).toBeNull();
  });

  it("색약 모드 버튼·전적 합계·로비 채팅이 없다 — 계급 배지는 남는다", async () => {
    const { container } = renderHub();
    await screen.findByRole("button", { name: "티츄 게임 방법" });

    expect(screen.queryByRole("button", { name: "색약 모드" })).toBeNull();
    expect(container.textContent).not.toMatch(/3승|2패|탈주 1/);
    expect(screen.queryByText("로비 채팅")).toBeNull();
    expect(screen.queryByPlaceholderText(/메시지|연결 중/)).toBeNull();
  });
});

/** D-154·D-393 — 메인 순서: 넓은 화면은 랭킹 → 열린 방 → 게임 소개, 휴대폰은 열린 방 → 게임 소개 → 랭킹. 위쪽에는 내 아바타만 두고 누르면 내 프로필로 간다. */
describe("GameHubPage — 배치와 아바타 (D-154)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    catalog.mockResolvedValue({ games: CATALOG });
    list.mockResolvedValue({ rooms: [] });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  afterEach(clearWide);

  it("넓은 화면은 랭킹 → 열린 방 → 게임 소개 순서 그대로다", async () => {
    stubWide();
    renderHub();
    const gameCard = await screen.findByRole("button", {
      name: "티츄 게임 방법",
    });
    const ranking = screen.getByTestId("ranking");
    const rooms = screen.getByRole("heading", { level: 2, name: "열린 방" });

    expect(comesBefore(ranking, rooms)).toBe(true);
    expect(comesBefore(rooms, gameCard)).toBe(true);
    expect(ranking).toHaveAttribute("data-collapse-empty", "false");
  });

  it("휴대폰은 열린 방([새 방 만들기]) → 게임 소개 → 랭킹 순서다 — 방이 있든 없든 (D-393)", async () => {
    for (const rooms of [[], [room("w", "TICHU", 4)]]) {
      list.mockResolvedValue({ rooms });
      const { container, unmount } = renderHub();
      const games = await screen.findAllByRole("button", {
        name: /게임 방법$/,
      });
      const create = screen.getByRole("button", { name: "새 방 만들기" });
      const ranking = screen.getByTestId("ranking");

      expect(comesBefore(screen.getByTestId("room-list"), games[0])).toBe(true);
      expect(comesBefore(create, games[0])).toBe(true);
      expect(comesBefore(games[games.length - 1], ranking)).toBe(true);
      expect(ranking).toHaveAttribute("data-collapse-empty", "true");
      // 보이는 순서를 CSS 로 뒤집지 않는다(키보드·읽기 순서가 어긋난다).
      const reordered = [...container.querySelectorAll("main *")].filter((el) =>
        /(^|[\s:])-?order-/.test(el.getAttribute("class") ?? ""),
      );
      expect(reordered).toEqual([]);
      unmount();
    }
  });

  /** D-199 — 목록 길이가 바뀌어도(5초 새로고침) 아래 카드가 밀리지 않는다: 방 목록은 고정 높이 + 안쪽 스크롤. */
  it("대기 중인 방 목록은 비었을 때도 많을 때도 같은 고정 높이 스크롤 상자다", async () => {
    stubWide();
    renderHub();
    await screen.findByRole("button", { name: "티츄 게임 방법" });
    const box = screen.getByTestId("room-list");
    // D-366 — 휴대폰은 방 두 줄 + 다음 줄이 살짝 보이는 높이(넓은 화면은 그대로).
    for (const cls of [
      "h-[13rem]",
      "lg:h-[24rem]",
      "overflow-y-auto",
      "[scrollbar-width:thin]",
      "[scrollbar-gutter:stable]",
    ]) {
      expect(box).toHaveClass(cls);
    }
    expect(within(box).getByText("아직 방이 없습니다.")).toBeTruthy();

    list.mockResolvedValue({
      rooms: Array.from({ length: 8 }, (_, i) => room(`r${i}`, "TICHU", 4)),
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await screen.findByText("방 r7");
    expect(screen.getByTestId("room-list")).toBe(box);
    expect(box).toHaveClass("h-[13rem]");
    // 줄이 눌려 줄어들지 않고 넘치는 만큼 스크롤된다.
    expect(screen.getByText("방 r7").closest("li")).toHaveClass("shrink-0");
  });

  it("랭킹 카드는 카탈로그를 받기 전부터 자리를 잡는다 — 나중에 끼어들어 아래 카드를 밀지 않는다", async () => {
    catalog.mockReturnValue(new Promise(() => {}));
    renderHub();

    expect(screen.getByTestId("ranking")).toBeTruthy();
  });

  it("위쪽은 내 프로필 버튼 하나 — 이름 버튼이 따로 없고(D-361 — 아바타·별명은 그 알약 안), 누르면 내 프로필로 간다", async () => {
    renderHub();
    await screen.findByRole("button", { name: "티츄 게임 방법" });

    expect(screen.queryByRole("button", { name: "me" })).toBeNull();
    const profile = screen.getByRole("button", { name: "내 프로필 — me" });
    expect(within(profile).getByText("me")).toBeInTheDocument();
    fireEvent.click(profile);
    expect(await screen.findByText("PROFILE_PAGE")).toBeInTheDocument();
  });
});

/** D-189 — 게임 카드: 인원은 오른쪽 위 작은 알약, [참여하기]는 빈 대기실로 들어가거나 모달 없이 방을 만든다. */
describe("GameHubPage — 게임 카드 인원 표기·참여하기 (D-189)", () => {
  async function joinMock() {
    const { roomsApi } = await import("@/api/rooms");
    return vi.mocked(roomsApi.joinOrReconnect);
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    (await joinMock()).mockReset();
    create.mockReset();
    catalog.mockResolvedValue({ games: CATALOG });
    list.mockResolvedValue({ rooms: [] });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    stopSpectating.mockResolvedValue(undefined);
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  it("인원은 제목 줄 오른쪽에 작은 글자로 — 따로 줄을 쓰지 않는다", async () => {
    renderHub();

    const count = await screen.findByTestId("player-count-SKULL_KING");
    expect(count).toHaveTextContent(/^2~8인$/);
    expect(count.className).toContain("text-xs");
    expect(count.className).toContain("whitespace-nowrap");
    // 제목과 같은 줄(양 끝 정렬)의 오른쪽 칸.
    const row = count.parentElement!;
    expect(row.className).toContain("justify-between");
    expect(within(row).getByText("스컬킹")).toBeInTheDocument();
    expect(row.lastElementChild).toBe(count);
    expect(screen.queryByText(/인 플레이$/)).toBeNull();
  });

  it("준비 중인 게임에는 [참여하기]가 없다", async () => {
    renderHub();

    expect(
      await screen.findByRole("button", { name: "스컬킹 참여하기" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "준비 중 게임 참여하기" }),
    ).toBeNull();
  });

  it("빈 대기실이 있으면 사람이 많은 방으로 들어간다 — 방을 만들지 않는다", async () => {
    const join = await joinMock();
    const few = {
      ...room("few", "SKULL_KING", 8),
      playerCount: 1,
      createdAt: 1,
    };
    const many = {
      ...room("many", "SKULL_KING", 8),
      playerCount: 3,
      createdAt: 9,
    };
    const full = { ...room("full", "SKULL_KING", 4), playerCount: 4 };
    const started = {
      ...room("started", "SKULL_KING", 8),
      playerCount: 5,
      status: "IN_GAME" as const,
    };
    const other = { ...room("other", "TICHU", 4), playerCount: 3 };
    list.mockResolvedValue({ rooms: [few, full, started, other, many] });
    join.mockResolvedValue({ mode: "JOINED", room: many });
    renderHub();

    fireEvent.click(
      await screen.findByRole("button", { name: "스컬킹 참여하기" }),
    );

    expect(await screen.findByText("ROOM_PAGE:many")).toBeInTheDocument();
    expect(join).toHaveBeenCalledTimes(1);
    expect(join).toHaveBeenCalledWith("tok", "many");
    expect(create).not.toHaveBeenCalled();
  });

  it("빈 대기실이 없으면 모달 없이 방을 만들어 그 대기실로 간다", async () => {
    const join = await joinMock();
    list.mockResolvedValue({
      rooms: [{ ...room("other", "TICHU", 4), playerCount: 3 }],
    });
    create.mockResolvedValue(room("new1", "SKULL_KING", 8));
    renderHub();

    fireEvent.click(
      await screen.findByRole("button", { name: "스컬킹 참여하기" }),
    );

    expect(await screen.findByText("ROOM_PAGE:new1")).toBeInTheDocument();
    expect(join).not.toHaveBeenCalled();
    // 이름은 "{별명}님의 {게임} 방", 정원은 모달과 같은 규칙(가변 인원 게임 = 최대 인원).
    expect(create).toHaveBeenCalledWith(
      "tok",
      "me님의 스컬킹 방",
      "SKULL_KING",
      { capacity: 8 },
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("그사이 자리를 뺏기면(오류·관전으로 받아짐) 다음 방을 거쳐 방 만들기로 넘어간다", async () => {
    const join = await joinMock();
    const a = { ...room("a", "SKULL_KING", 8), playerCount: 3 };
    const b = { ...room("b", "SKULL_KING", 8), playerCount: 2 };
    list.mockResolvedValue({ rooms: [a, b] });
    join
      .mockRejectedValueOnce(
        new ApiError(404, {
          error: { code: "ROOM_NOT_FOUND", message: "Room not found" },
        }),
      )
      .mockResolvedValueOnce({ mode: "SPECTATING", room: b });
    create.mockResolvedValue(room("new2", "SKULL_KING", 8));
    renderHub();

    fireEvent.click(
      await screen.findByRole("button", { name: "스컬킹 참여하기" }),
    );

    expect(await screen.findByText("ROOM_PAGE:new2")).toBeInTheDocument();
    expect(join.mock.calls.map((c) => c[1])).toEqual(["a", "b"]);
    // 관전으로 받아진 방은 관전을 풀고 떠난다.
    expect(stopSpectating).toHaveBeenCalledWith("tok", "b");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("방 만들기도 실패하면 오류 문구를 보여 주고 버튼이 돌아온다", async () => {
    create.mockRejectedValue(
      new ApiError(500, { error: { code: "INTERNAL", message: "boom" } }),
    );
    renderHub();

    fireEvent.click(
      await screen.findByRole("button", { name: "스컬킹 참여하기" }),
    );

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "스컬킹 참여하기" }),
      ).not.toBeDisabled(),
    );
  });

  it("진행 중에는 로딩 표시와 함께 모든 [참여하기]가 막힌다 — 두 번 눌러도 한 번만 만든다", async () => {
    let resolveCreate!: (r: Room) => void;
    create.mockReturnValue(new Promise<Room>((res) => (resolveCreate = res)));
    renderHub();

    const button = await screen.findByRole("button", {
      name: "스컬킹 참여하기",
    });
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveTextContent("들어가는 중…");
    expect(
      screen.getByRole("button", { name: "티츄 참여하기" }),
    ).toBeDisabled();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: "티츄 참여하기" }));

    await act(async () => resolveCreate(room("new3", "SKULL_KING", 8)));
    expect(await screen.findByText("ROOM_PAGE:new3")).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(1);
  });
});

/** D-197 — 쉬던 서버(콜드 스타트 약 30초): 화면이 다시 보이면 미리 깨우고, 2초를 넘기면 버튼으로 알린다. */
describe("GameHubPage — 쉬던 서버 깨우기 (D-197)", () => {
  function setVisibility(state: "visible" | "hidden") {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => state,
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    create.mockReset();
    catalog.mockResolvedValue({ games: CATALOG });
    list.mockResolvedValue({ rooms: [] });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    setVisibility("visible");
  });

  it("화면이 다시 보이거나 네트워크가 돌아오면 방 목록을 바로 받는다 — 숨을 때는 받지 않는다", async () => {
    const { unmount } = renderHub();
    await screen.findByRole("button", { name: "스컬킹 참여하기" });
    const base = list.mock.calls.length;

    setVisibility("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(list).toHaveBeenCalledTimes(base);

    setVisibility("visible");
    await act(
      async () => void document.dispatchEvent(new Event("visibilitychange")),
    );
    expect(list).toHaveBeenCalledTimes(base + 1);

    await act(async () => void window.dispatchEvent(new Event("online")));
    expect(list).toHaveBeenCalledTimes(base + 2);

    // 화면을 떠나면 더 듣지 않는다.
    unmount();
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("online"));
    expect(list).toHaveBeenCalledTimes(base + 2);
  });

  it('[참여하기]가 2초를 넘기면 "서버 깨우는 중… (최대 30초)", 끝나면 원래 글자로', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let rejectCreate!: (e: unknown) => void;
    create.mockReturnValue(new Promise<Room>((_, rej) => (rejectCreate = rej)));
    renderHub();

    const button = await screen.findByRole("button", {
      name: "스컬킹 참여하기",
    });
    fireEvent.click(button);
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(button).toHaveTextContent("들어가는 중…");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(button).toHaveTextContent("서버 깨우는 중… (최대 30초)");

    await act(async () =>
      rejectCreate(
        new ApiError(500, { error: { code: "INTERNAL", message: "boom" } }),
      ),
    );
    await waitFor(() => expect(button).toHaveTextContent("참여하기"));
    expect(button).not.toHaveTextContent("서버 깨우는 중");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});

/** D-361 — 게임 소개 카드는 묶음 제목(표 한 곳 `features/lobby/gameGroups`)으로 나뉘고, 표에 없는 게임은 "새로 나온 게임" 묶음이다. */
describe("GameHubPage — 게임 묶음 (D-361)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    list.mockResolvedValue({ rooms: [] });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  it('묶음 제목 아래에 그 묶음 게임 카드가 오고, 모르는 게임은 맨 끝 "새로 나온 게임"으로 떨어진다', async () => {
    catalog.mockResolvedValue({
      games: [
        game("TICHU", "티츄"),
        game("YACHT", "얏추"),
        game("BRAND_NEW", "새 게임"),
        game("ONE_CARD", "원카드"),
      ],
    });
    renderHub();
    await screen.findByRole("button", { name: "티츄 참여하기" });

    const titles = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    expect(titles).toEqual([
      "열린 방",
      "가볍게 한 판",
      "눈치와 팀전",
      "새로 나온 게임",
    ]);
    const light = screen.getByRole("region", { name: "가볍게 한 판" });
    expect(
      within(light)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["얏추", "원카드"]);
    expect(
      within(screen.getByRole("region", { name: "새로 나온 게임" })).getByText(
        "새 게임",
      ),
    ).toBeInTheDocument();
  });

  it('열린 방은 "대기 중 N"·"게임 중 N" 묶음 제목으로 나뉘고 줄마다 상태 배지가 있다', async () => {
    catalog.mockResolvedValue({ games: CATALOG });
    list.mockResolvedValue({ rooms: [room("w", "TICHU", 4)] });
    listPlaying.mockResolvedValue({
      rooms: [
        {
          ...room("p", "SKULL_KING", 3),
          status: "IN_GAME",
          playerCount: 3,
          playerIds: [2, 3, 4],
        },
      ],
    });
    renderHub();
    await screen.findByText("방 p");

    const box = screen.getByTestId("room-list");
    expect(
      within(box)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["대기 중 1", "게임 중 1"]);
    expect(
      within(screen.getByText("방 w").closest("li")!).getByText("대기 중"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByText("방 p").closest("li")!).getByText("게임 중"),
    ).toBeInTheDocument();
  });
});

/** D-361 — 위쪽 알약(아바타·계급·별명)이 넓어진 뒤에도 옆 배지·계급 아이콘이 제 모양을 지킨다. */
describe("GameHubPage — 위쪽 알약 (D-361)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    catalog.mockResolvedValue({ games: CATALOG });
    list.mockResolvedValue({ rooms: [] });
    stats.mockResolvedValue({
      userId: 1,
      username: "me",
      rating: 1210,
      tier: "SILVER_MEDAL",
      games: [],
    });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  it('게스트 배지는 줄어들거나 줄을 바꾸지 않는다 — 긴 guest- 별명 옆 휴대폰 폭에서 "게스/트"로 깨지지 않게', async () => {
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "guest-a1b2c3d4", guest: true } as never,
    });
    renderHub();
    const pill = await screen.findByRole("button", {
      name: "내 프로필 — guest-a1b2c3d4",
    });
    const badge = within(pill.parentElement as HTMLElement).getByText("게스트");
    expect(badge).toHaveClass("shrink-0", "whitespace-nowrap");
  });

  it("알약 안 계급 아이콘은 적은 크기(20px) — 버튼의 svg 16px 강제([&_svg]:size-4)를 알약에서 덮는다", async () => {
    renderHub();
    const pill = await screen.findByRole("button", { name: "내 프로필 — me" });
    expect(
      within(pill).getByRole("img", { name: "은메달" }).querySelector("svg"),
    ).toHaveAttribute("width", "20");
    expect(pill).toHaveClass("[&_svg]:size-5");
  });

  it("게임 목록을 받는 동안의 자리표시는 앱 화면 색(ui-skeleton)으로 그린다 — 흰 카드 위에서 보이게", async () => {
    catalog.mockReturnValue(new Promise(() => {}));
    const { container } = renderHub();
    expect(container.querySelectorAll(".ui-skeleton").length).toBeGreaterThan(
      0,
    );
  });
});

/** D-366 — 휴대폰(1024px 아래)에서는 "열린 방"·게임 묶음 제목을 눌러 그 칸을 접는다. 접은 칸은 이 브라우저가 기억한다. */
describe("GameHubPage — 휴대폰 제목 접기 (D-366)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    catalog.mockResolvedValue({
      games: [
        game("TICHU", "티츄"),
        game("YACHT", "얏추"),
        game("SKULL_KING", "스컬킹"),
      ],
    });
    list.mockResolvedValue({ rooms: [room("w", "TICHU", 4)] });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  afterEach(() => {
    clearWide();
  });

  it('"열린 방" 제목을 누르면 방 목록·방 ID 관전이 접히고, 다시 누르면 펴진다 — [새 방 만들기]는 그대로', async () => {
    renderHub();
    await screen.findByText("방 w");
    const toggle = screen.getByRole("button", { name: "열린 방" });
    const body = screen
      .getByTestId("room-list")
      .closest("[data-fold]") as HTMLElement;
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAttribute("aria-controls", body.id);
    expect(body).not.toHaveAttribute("data-folded");
    expect(
      within(body).getByRole("textbox", { name: "방 ID 로 관전" }),
    ).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(body).toHaveAttribute("data-folded");
    expect(screen.getByRole("button", { name: /새 방 만들기/ })).toBeEnabled();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(body).not.toHaveAttribute("data-folded");
  });

  it("게임 묶음 제목은 그 묶음만 접고, 미출시 묶음(스컬킹)도 같은 식으로 접힌다", async () => {
    renderHub();
    await screen.findByRole("button", { name: "티츄 참여하기" });
    const team = screen.getByRole("button", { name: "눈치와 팀전" });
    const soon = screen.getByRole("button", { name: "미출시" });
    const teamBody = document.getElementById(
      team.getAttribute("aria-controls")!,
    )!;
    const lightBody = document.getElementById(
      screen
        .getByRole("button", { name: "가볍게 한 판" })
        .getAttribute("aria-controls")!,
    )!;

    fireEvent.click(team);
    expect(teamBody).toHaveAttribute("data-folded");
    expect(lightBody).not.toHaveAttribute("data-folded");
    // 미출시 묶음은 스컬킹 카드를 담고 참여도 그대로다(묶음만 옮겼다).
    const soonBody = document.getElementById(
      soon.getAttribute("aria-controls")!,
    )!;
    expect(
      within(soonBody).getByRole("button", { name: "스컬킹 참여하기" }),
    ).toBeInTheDocument();
    fireEvent.click(soon);
    expect(soonBody).toHaveAttribute("data-folded");
  });

  it("접은 칸은 다시 그려도 접혀 있다(이 브라우저가 기억)", async () => {
    const first = renderHub();
    await screen.findByRole("button", { name: "티츄 참여하기" });
    fireEvent.click(screen.getByRole("button", { name: "열린 방" }));
    fireEvent.click(screen.getByRole("button", { name: "가볍게 한 판" }));
    first.unmount();

    renderHub();
    await screen.findByRole("button", { name: "티츄 참여하기" });
    expect(screen.getByRole("button", { name: "열린 방" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(
      screen.getByRole("button", { name: "가볍게 한 판" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "눈치와 팀전" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("넓은 화면(1024px 이상)에서는 제목이 버튼이 아니고, 휴대폰에서 접어 둔 칸도 펴서 보인다", async () => {
    localStorage.setItem(
      "mirboard.hub.folded",
      JSON.stringify({ rooms: true, light: true }),
    );
    stubWide();
    renderHub();
    await screen.findByRole("button", { name: "티츄 참여하기" });
    expect(screen.queryByRole("button", { name: "열린 방" })).toBeNull();
    expect(screen.queryByRole("button", { name: "가볍게 한 판" })).toBeNull();
    expect(
      screen.getByRole("heading", { level: 2, name: "열린 방" }),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("room-list").closest("[data-fold]"),
    ).not.toHaveAttribute("data-folded");
  });

  it("저장소를 못 쓰는 브라우저에서도 접기는 된다(기억만 못 한다)", async () => {
    const spy = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    const set = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    try {
      renderHub();
      await screen.findByText("방 w");
      const toggle = screen.getByRole("button", { name: "열린 방" });
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "false");
    } finally {
      spy.mockRestore();
      set.mockRestore();
    }
  });
});

/** D-393 — 휴대폰에서 방이 하나도 없으면 "열린 방"은 접힌 한 줄, 방이 생기면 펼친다. 넓은 화면은 늘 펼친 카드다. */
describe("GameHubPage — 휴대폰 빈 열린 방 한 줄 (D-393)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    catalog.mockResolvedValue({ games: CATALOG });
    list.mockReset();
    list.mockResolvedValue({ rooms: [] });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  afterEach(clearWide);

  const toggle = () => screen.getByRole("button", { name: "열린 방" });
  const foldBody = () =>
    screen.getByTestId("room-list").closest("[data-fold]") as HTMLElement;

  it("방이 없으면 접혀 있고, 폴링으로 방이 생기면 펴지고, 없어지면 다시 접힌다 — 기억은 남기지 않는다", async () => {
    renderHub();
    await screen.findByRole("button", { name: "티츄 참여하기" });
    expect(foldBody()).toHaveAttribute("data-folded");
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "새 방 만들기" })).toBeEnabled();

    list.mockResolvedValue({ rooms: [room("w", "TICHU", 4)] });
    refresh();
    await screen.findByText("방 w");
    expect(foldBody()).not.toHaveAttribute("data-folded");
    expect(screen.getByTestId("room-list")).toHaveClass("h-[13rem]");

    list.mockResolvedValue({ rooms: [] });
    refresh();
    await waitFor(() => expect(foldBody()).toHaveAttribute("data-folded"));
    // 말리는 동안 높이가 먼저 줄지 않게 목록 상자는 제 높이를 지킨다.
    expect(screen.getByTestId("room-list")).toHaveClass("h-[13rem]");
    expect(localStorage.getItem("mirboard.hub.folded")).toBeNull();
  });

  it("게임 중인 방만 있어도 펼친다", async () => {
    listPlaying.mockResolvedValue({
      rooms: [{ ...room("p", "TICHU", 4), status: "IN_GAME" }],
    });
    renderHub();
    await screen.findByText("방 p");
    expect(foldBody()).not.toHaveAttribute("data-folded");
  });

  it("빈 줄의 제목을 누르면 방 ID 관전이 열리고, 쓰는 중에 방이 생겼다 없어져도 접히지 않는다", async () => {
    renderHub();
    await screen.findByRole("button", { name: "티츄 참여하기" });
    fireEvent.click(toggle());
    expect(foldBody()).not.toHaveAttribute("data-folded");
    expect(screen.getByTestId("room-list")).toHaveClass("h-auto");
    const input = screen.getByRole("textbox", { name: "방 ID 로 관전" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "r9" } });

    list.mockResolvedValue({ rooms: [room("w", "TICHU", 4)] });
    refresh();
    await screen.findByText("방 w");
    list.mockResolvedValue({ rooms: [] });
    refresh();
    await screen.findByText("아직 방이 없습니다.");
    expect(foldBody()).not.toHaveAttribute("data-folded");
    expect(input).toHaveValue("r9");

    fireEvent.click(toggle());
    expect(foldBody()).toHaveAttribute("data-folded");
  });

  it("사용자가 접어 둔 기억은 방이 있을 때만 따르고, 빈 줄을 여닫아도 바뀌지 않는다", async () => {
    localStorage.setItem("mirboard.hub.folded", JSON.stringify({ rooms: true }));
    renderHub();
    await screen.findByRole("button", { name: "티츄 참여하기" });
    fireEvent.click(toggle());
    expect(foldBody()).not.toHaveAttribute("data-folded");

    list.mockResolvedValue({ rooms: [room("w", "TICHU", 4)] });
    refresh();
    await screen.findByText("방 w");
    // 펴 둔 채 방이 생겼으면 그대로 보이고, 한 번 누르면 접힌다.
    expect(foldBody()).not.toHaveAttribute("data-folded");
    fireEvent.click(toggle());
    expect(foldBody()).toHaveAttribute("data-folded");
    expect(JSON.parse(localStorage.getItem("mirboard.hub.folded")!)).toEqual({
      rooms: true,
    });
    fireEvent.click(toggle());
    expect(foldBody()).not.toHaveAttribute("data-folded");
  });

  it("방 목록의 첫 답이 오기 전에는 게임 카드 대신 자리표시 — 카드가 나온 뒤 밀리지 않는다. 답이 실패여도 카드는 나온다", async () => {
    let fail!: (e: unknown) => void;
    list.mockReturnValue(new Promise((_, rej) => (fail = rej)));
    const { container } = renderHub();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "새 방 만들기" })).toBeEnabled(),
    );
    expect(screen.queryByRole("button", { name: "티츄 참여하기" })).toBeNull();
    expect(container.querySelector(".ui-skeleton")).not.toBeNull();
    expect(screen.getByRole("img", { name: "불러오는 중" })).toBeInTheDocument();

    await act(async () => fail(new Error("down")));
    expect(
      await screen.findByRole("button", { name: "티츄 참여하기" }),
    ).toBeInTheDocument();
    expect(foldBody()).toHaveAttribute("data-folded");
  });

  it("넓은 화면은 방이 없어도 펼친 카드이고, 방 목록을 기다리지 않고 게임 카드를 그린다", async () => {
    stubWide();
    list.mockReturnValue(new Promise(() => {}));
    renderHub();
    await screen.findByRole("button", { name: "티츄 참여하기" });
    expect(foldBody()).not.toHaveAttribute("data-folded");
    expect(screen.getByText("아직 방이 없습니다.")).toBeInTheDocument();
  });
});

/**
 * D-368 — 서버비 후원은 메인 맨 아래 작은 한 줄(늘 있음, 떠 있지 않음). 누르면 후원 창(열 때 받는 조각)이 열리고, 열면 대기실 후원
 * 카드를 14일 숨긴다.
 */
describe("GameHubPage — 맨 아래 후원 한 줄 (D-368)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    catalog.mockResolvedValue({ games: CATALOG });
    list.mockResolvedValue({ rooms: [] });
    stats.mockResolvedValue({ userId: 1, username: "me", games: [] });
    useAuthStore.setState({
      token: "tok",
      user: { userId: 1, username: "me" } as never,
    });
  });

  it("맨 아래 footer 의 한 줄 — 누르면 후원 창이 열리고 숨김 기한을 남긴다", async () => {
    renderHub();
    await screen.findByRole("button", { name: "티츄 참여하기" });

    const line = screen.getByRole("button", {
      name: "광고 없이 운영해요 · 서버비 보태기",
    });
    // 페이지 맨 아래(footer) — 고정·떠 있는 버튼이 아니다.
    expect(line.closest("footer")).not.toBeNull();
    expect(line.className).not.toMatch(/\b(fixed|sticky)\b/);
    // 누르는 곳 40px 이상(D-272)
    expect(line).toHaveClass("min-h-10");
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(line);

    // 받는 동안의 자리 창이 받은 창으로 바뀐다(다른 요소) — 화면 전체에서 찾는다.
    expect(
      await screen.findByText(/커피 한 잔 3,000원이면 충분해요/),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(
      localStorage.getItem("mirboard.support.snoozedUntil"),
    ).not.toBeNull();
  });
});
