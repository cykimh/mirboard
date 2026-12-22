import { GameIcon } from "@/components/GameIcon";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import {
  Eye,
  HelpCircle,
  Loader2,
  LogOut,
  Play,
  Plus,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import { ApiError } from "@/api/client";
import { errorText } from "@/api/errorText";
import { gamesApi } from "@/api/games";
import { roomsApi } from "@/api/rooms";
import { usersApi, type UserStats } from "@/api/users";
import { RankingCard } from "@/features/stats/RankingCard";
import { HUB_SCROLL } from "@/features/lobby/hubScroll";
import { useAuthStore } from "@/features/auth/authStore";
import { useIsAdmin } from "@/features/auth/useIsAdmin";
import { TierBadge } from "@/components/TierBadge";
import { CreateRoomModal } from "@/features/lobby/CreateRoomModal";
import { groupGames } from "@/features/lobby/gameGroups";
import {
  FoldBody,
  FoldChevron,
  FoldTitle,
  useHubFold,
  type HubFold,
} from "@/features/lobby/HubFold";
import { ICON_STICKER } from "@/features/lobby/iconSticker";
import {
  createCapacity,
  joinCandidates,
  quickRoomName,
} from "@/features/lobby/quickJoin";
import { WAKING_LABEL, useSlowNotice } from "@/features/lobby/useSlowNotice";
import { ROOM_STATUS_LABEL } from "@/features/lobby/roomStatusLabel";
import { markSpectateNoticeSeen } from "@/features/lobby/SpectateNotice";
import { useKeepScroll } from "@/features/lobby/useKeepScroll";
import { useStickyTop } from "@/features/lobby/useStickyTop";
import { t } from "@/i18n/messages";
import type { GameSummary, Room } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { avatarSrc } from "@/api/avatar";
import { LazyTutorialDialog } from "@/features/tutorial/LazyTutorialDialog";
import { SupportDialog } from "@/features/support/SupportDialog";
import { hasTutorial } from "@/features/tutorial/gameTutorials";
import { playerCountLabel } from "@/features/lobby/playerCountLabel";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { cn } from "@/lib/utils";
import { SignaturePrompt } from "@/features/profile/SignaturePrompt";

/** D-361 — 게임 아이콘 스티커(대기실 머리와 같은 꼴 — features/lobby/iconSticker). */
const STICKER = ICON_STICKER;

/** 숫자 알약(묶음·열린 방 개수). */
function CountChip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full border-2 border-line bg-card px-2 text-[12.5px] font-bold leading-none text-card-foreground">
      {children}
    </span>
  );
}

/** 열린 방 줄의 상태 배지 — 대기 중은 빈 고리, 게임 중은 채운 알약 + 재생 삼각형(색만으로 가르지 않는다). */
function RoomStatusChip({
  playing,
  children,
}: {
  playing: boolean;
  children: ReactNode;
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-6 shrink-0 gap-1 px-2 text-[12.5px] leading-none",
        playing ? "bg-sel text-sel-foreground" : "bg-card text-card-foreground",
      )}
    >
      {playing ? (
        <Play aria-hidden className="h-2.5 w-2.5 fill-current" />
      ) : (
        <span
          aria-hidden
          className="h-2 w-2 rounded-full border-2 border-current"
        />
      )}
      {children}
    </Badge>
  );
}

/**
 * Phase 16(#5–#7) — 통합 메인페이지. Phase 20b(D-76): shadcn/ui 재디자인. D-361 — "캐주얼 팝"(시안 B2): 넓은 화면은 두 단
 * (왼쪽 랭킹·열린 방, 오른쪽 게임 묶음), 휴대폰은 한 줄로 쌓는다. 상태/effect/API/핸들러는 불변, 마크업만 교체.
 * D-393 — 휴대폰은 열린 방([새 방 만들기]) → 게임 묶음 → 랭킹 순서이고, 비어 있는 열린 방·랭킹은 한 줄이다. 보이는 순서와
 * 키보드·읽기 순서가 같도록 CSS `order` 가 아니라 DOM 자체를 폭에 맞춰 그린다.
 */
export function GameHubPage() {
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  // D-265 — 관리자에게만 관리 화면(게임 음성) 버튼을 보인다.
  const isAdmin = useIsAdmin();
  const navigate = useNavigate();
  // D-361 — 넓은 화면(두 단)의 왼쪽 단은 긴 오른쪽 단을 따라온다(화면보다 길면 아래 끝이 보인 뒤에 붙는다).
  const side = useStickyTop<HTMLDivElement>();
  const [games, setGames] = useState<GameSummary[] | null>(null);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  // D-298 — 게임 중인 방(관전용). 대기 목록과 같은 5초 주기로 같이 받는다.
  const [playingRooms, setPlayingRooms] = useState<Room[]>([]);
  // D-393 — 방 목록의 첫 답(실패 포함)이 왔나. 휴대폰은 그때까지 게임 자리에 자리표시를 둔다.
  const [roomsReady, setRoomsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [spectateInput, setSpectateInput] = useState("");
  // D-121 — 카드별 '게임 방법'으로 연 게임. 허브는 게임을 고를 수 없어 자동 노출하지 않는다.
  // D-363 — 튜토리얼은 누를 때 받는다(LazyTutorialDialog — 첫 화면 번들에 게임 코드를 싣지 않는다).
  const [tutorialGameId, setTutorialGameId] = useState<string | null>(null);
  // D-368 — 맨 아래 한 줄로 여는 후원 창(열 때 받는 조각).
  const [supportOpen, setSupportOpen] = useState(false);

  const refreshRooms = useCallback(async () => {
    if (!token) return;
    // D-298 — 두 목록을 한 번에. 게임 중 목록만 실패하면(구 서버 등) 가진 것을 그대로 두고 대기 목록은 그린다.
    const [waiting, playing] = await Promise.allSettled([
      roomsApi.list(token),
      roomsApi.listPlaying(token),
    ]);
    if (waiting.status === "fulfilled") {
      setRooms(waiting.value.rooms);
    } else if (waiting.reason instanceof ApiError) {
      setError(errorText(waiting.reason, "방 목록을 불러오지 못했어요"));
    }
    if (playing.status === "fulfilled") setPlayingRooms(playing.value.rooms);
    setRoomsReady(true);
  }, [token]);

  useEffect(() => {
    if (!token || !user) {
      navigate("/login");
      return;
    }
    gamesApi
      .catalog(token)
      .then((res) => {
        setGames(res.games);
      })
      .catch((err: unknown) =>
        setError(errorText(err, "게임 목록을 불러오지 못했어요")),
      );
    usersApi
      .stats(token, user.userId)
      .then(setStats)
      .catch(() => {});
  }, [token, user, navigate]);

  useEffect(() => {
    if (!token) return;
    refreshRooms();
    // D-273 — 숨긴 동안은 묻지 않는다(브라우저가 늦춰도 1분마다 요청이 가면 운영 서버가 잠들지 못한다). 다시 보이면 아래 깨우기가 한 번 받는다.
    const id = window.setInterval(() => {
      if (document.visibilityState !== "hidden") refreshRooms();
    }, 5000);
    return () => window.clearInterval(id);
  }, [token, refreshRooms]);

  // D-197 — 운영 서버는 요청이 없으면 멈춘다(콜드 스타트 약 30초). 휴대폰은 뒤로 가 있는 동안 위 5초 타이머가 멈추므로,
  // 화면이 다시 보이거나 네트워크가 돌아오면 방 목록을 바로 한 번 받아 서버를 미리 깨운다. 숨은 동안에는 따로 깨우지 않는다(비용 그대로).
  useEffect(() => {
    if (!token) return;
    const wake = () => {
      if (document.visibilityState === "visible") refreshRooms();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [token, refreshRooms]);

  async function handleJoin(roomId: string) {
    if (!token) return;
    try {
      // D-74: 멱등 경로. 이미 참가 상태(나갔다 재입장 등)여도 RECONNECTED
      // 로 정상 진입 — ALREADY_IN_ROOM 재입장 버그 제거.
      await roomsApi.joinOrReconnect(token, roomId);
      navigate(`/rooms/${roomId}`);
    } catch (err) {
      if (err instanceof ApiError)
        setError(errorText(err, "방에 들어가지 못했어요"));
    }
  }

  // D-189 — 게임 카드 [참여하기]. 그 게임의 빈 대기실에 들어가고, 없거나 그사이 자리를 뺏기면 모달 없이 방을 만들어 들어간다.
  // 상태는 누른 게임 id(진행 중이면 모든 [참여하기]를 막는다), ref 는 같은 틱의 두 번째 클릭(상태 반영 전)을 막는다.
  const [quickJoinGameId, setQuickJoinGameId] = useState<string | null>(null);
  const quickJoinBusy = useRef(false);
  // D-197 — 2초를 넘기면 쉬던 서버가 깨어나는 중이라고 버튼 글자로 알린다.
  const quickJoinWaking = useSlowNotice(quickJoinGameId !== null);

  async function handleQuickJoin(game: GameSummary) {
    if (!token || !user || quickJoinBusy.current) return;
    quickJoinBusy.current = true;
    setQuickJoinGameId(game.id);
    setError(null);
    try {
      // 화면의 목록은 5초까지 묵었을 수 있어 누른 순간 다시 받는다. 못 받으면 가진 목록으로.
      let latest = rooms;
      try {
        latest = (await roomsApi.list(token)).rooms;
      } catch {
        /* 가진 목록으로 진행 */
      }
      for (const candidate of joinCandidates(latest, game.id, user.userId)) {
        try {
          const res = await roomsApi.joinOrReconnect(token, candidate.roomId);
          if (res.mode !== "SPECTATING") {
            navigate(`/rooms/${candidate.roomId}`);
            return;
          }
          // 그사이 자리가 찼거나 시작해서 관전으로 받아졌다(D-133) — 참여하려던 것이니 관전을 풀고 다음 방으로.
          await roomsApi
            .stopSpectating(token, candidate.roomId)
            .catch(() => {});
        } catch {
          /* 방이 없어졌거나 못 들어감 — 다음 방으로 */
        }
      }
      const room = await roomsApi.create(
        token,
        quickRoomName(user.username, game),
        game.id.toUpperCase(),
        {
          capacity: createCapacity(game),
        },
      );
      navigate(`/rooms/${room.roomId}`);
    } catch (err) {
      setError(errorText(err, "방을 만들지 못했어요"));
    } finally {
      quickJoinBusy.current = false;
      setQuickJoinGameId(null);
    }
  }

  function handleSpectate(event: React.FormEvent) {
    event.preventDefault();
    if (!spectateInput.trim()) return;
    void spectateRoom(spectateInput.trim());
  }

  // 방 ID 입력과 게임 중 방의 [관전](D-298)이 같이 쓴다.
  async function spectateRoom(roomId: string) {
    if (!token) return;
    try {
      await roomsApi.spectate(token, roomId);
      // D-133 결정 A — 본인이 고른 관전이라 방 화면의 "…관전으로 들어왔어요" 안내를 띄우지 않는다(탭 기록).
      markSpectateNoticeSeen(roomId);
      navigate(`/rooms/${roomId}`);
    } catch (err) {
      if (err instanceof ApiError)
        setError(errorText(err, "관전하지 못했어요"));
    }
  }

  const availableGames = (games ?? []).filter((g) => g.status === "AVAILABLE");
  const gameName = (id: string) =>
    games?.find((g) => g.id === id)?.displayName ?? id;
  // D-298 — 두 요청 사이에 상태가 바뀐 방이 양쪽에 다 올 수 있다. 대기 목록이 이긴다(위에 한 번만).
  const waitingIds = new Set(rooms.map((r) => r.roomId));
  const playingList = playingRooms.filter(
    (r) => r.status === "IN_GAME" && !waitingIds.has(r.roomId),
  );

  const gameGroups = groupGames(games ?? []);
  // D-366 — 휴대폰에서 "열린 방"·게임 묶음 제목을 눌러 접는다(넓은 화면은 늘 펼침).
  const fold = useHubFold();
  const wide = !fold.foldable;

  // D-393 — 휴대폰에서 방이 하나도 없으면 "열린 방"은 접힌 한 줄이다. 제목을 누르면(또는 방 ID 를 쓰고 있으면) 펴지는데, 이 펼침은
  // 이번 방문에만 산다 — 사용자가 접어 둔 기억(HubFold)은 방이 있을 때의 것이라 건드리지 않는다.
  const roomCount = rooms.length + playingList.length;
  const noRooms = roomCount === 0;
  const [emptyOpen, setEmptyOpen] = useState(false);
  const roomsFold: HubFold = {
    foldable: fold.foldable,
    isFolded: (key) =>
      fold.foldable && !emptyOpen && (noRooms || fold.isFolded(key)),
    toggle: (key) => {
      if (noRooms) {
        setEmptyOpen((v) => !v);
        return;
      }
      // 펼침이 겹쳐 있던 칸(방이 없을 때 폈는데 그사이 방이 생김)도 한 번 누르면 보이는 대로 접힌다.
      setEmptyOpen(false);
      if (!(emptyOpen && fold.isFolded(key))) fold.toggle(key);
    },
  };
  const roomsCard = useKeepScroll<HTMLDivElement>();

  // 랭킹 — D-199·D-376 리셋 없는 누적, 전체·게임별. 넓은 화면은 카탈로그를 받기 전에도 자리를 잡아 둔다(나중에 끼어들어 아래
  // 카드를 밀지 않게). D-393 — 휴대폰은 맨 아래라 밀 것이 없어, 받는 중·기록 없음이면 한 줄이다.
  const ranking = token && (
    <RankingCard
      token={token}
      games={availableGames}
      myUserId={user?.userId}
      collapseEmpty={!wide}
    />
  );

  return (
    <div className="app-shell hub-page min-h-screen text-foreground">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-4 px-4 py-3.5 sm:px-6 sm:py-5 lg:gap-[18px] lg:px-8 lg:py-6">
        {/* 헤더 */}
        <header className="flex items-center justify-between gap-3">
          {/* D-145 — 화면에 사이트 이름을 쓰지 않는다. 제목은 보조기기에만 남긴다. */}
          <h1 className="sr-only">{t("hub.title")}</h1>
          {user ? (
            <div className="flex min-w-0 items-center gap-2">
              {/* D-154·D-361 — 위쪽 왼쪽은 내 아바타·계급·별명 알약 하나. 누르면 내 프로필(이미지 설정도 거기서). */}
              <Button
                type="button"
                variant="outline"
                onClick={() => navigate("/profile")}
                // 보이는 별명이 이름에 들어가게(음성 조작 — 보이는 글자로 부를 수 있게).
                aria-label={`내 프로필 — ${user.username}`}
                title={`내 프로필 — ${user.username}`}
                // [&_svg]:size-5 — 버튼 기본의 svg 16px 강제([&_svg]:size-4)를 덮어 계급 아이콘을 적은 크기(20px)로.
                className="h-12 min-w-0 max-w-full justify-start gap-2 rounded-full pl-1 pr-4 [&_svg]:size-5"
              >
                <Avatar className="h-[38px] w-[38px] border-2 border-line">
                  <AvatarImage src={avatarSrc(user.userId)} alt="" />
                  <AvatarFallback className="bg-pastel font-display text-[15px] text-foreground">
                    {user.username.slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                {/* D-305 — 계급은 통합 레이팅 하나(명예 계급 D-198 포함). 게스트는 계급이 없다. D-146 — 전적 합계는 프로필에. */}
                {stats?.tier && !user.guest && (
                  <TierBadge tier={stats.tier} size={20} />
                )}
                <span className="min-w-0 truncate text-[18px] leading-tight">
                  {user.username}
                </span>
              </Button>
              {/* 알약이 min-w-0 으로 줄어드는 줄이라 배지는 줄지도 줄을 바꾸지도 않는다(긴 guest- 별명 옆 휴대폰 폭에서 "게스/트"로 깨졌다). */}
              {user.guest && (
                <Badge
                  variant="secondary"
                  className="shrink-0 whitespace-nowrap"
                >
                  {t("hub.guest.badge")}
                </Badge>
              )}
            </div>
          ) : (
            <span />
          )}
          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            {isAdmin && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-11 w-11 [&_svg]:size-5"
                aria-label="관리"
                title="관리 — 게임 음성"
                onClick={() => navigate("/admin/sounds")}
              >
                <SlidersHorizontal aria-hidden="true" />
              </Button>
            )}
            <ThemeToggle
              variant="outline"
              className="h-11 w-11 [&_svg]:size-5"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-11 w-11 [&_svg]:size-5"
              aria-label="로그아웃"
              title="로그아웃"
              onClick={() => {
                // D-117 — 게스트는 비밀번호가 없어 로그아웃하면 같은 신원으로 못 돌아온다.
                if (
                  user?.guest &&
                  !window.confirm(t("hub.guest.logoutConfirm"))
                )
                  return;
                logout();
                navigate("/login");
              }}
            >
              <LogOut aria-hidden="true" />
            </Button>
          </div>
        </header>

        {error && (
          <Alert variant="destructive" className="border-2 bg-card">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {/* D-361 — 넓은 화면은 랭킹 → 열린 방(D-298 — 대기 중 + 게임 중)이 왼쪽 단, 게임 소개가 오른쪽 단.
            D-393 — 휴대폰은 열린 방 → 게임 소개 → 랭킹. */}
        <main className="grid grid-cols-1 items-start gap-3.5 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)] lg:gap-6 xl:grid-cols-[500px_minmax(0,1fr)]">
          <div
            ref={side.ref}
            style={{ top: side.top }}
            className="flex min-w-0 flex-col gap-[18px] lg:sticky lg:gap-5"
          >
            {wide && ranking}

            {/* 열린 방 — D-298 대기 중인 방(위)과 게임 중인 방(아래)을 한 카드에. D-146 — 로비 채팅은 없다. */}
            <Card
              ref={roomsCard}
              className="flex flex-col px-3 pb-3.5 pt-3.5 sm:px-3.5 lg:pt-4"
            >
              {/* D-366 — 휴대폰은 제목 줄 어디를 눌러도 목록·방 ID 관전이 접힌다([새 방 만들기]는 줄 위에 따로 눌린다). */}
              <div className="relative flex items-center gap-2 px-1">
                <FoldTitle
                  fold={roomsFold}
                  foldKey="rooms"
                  className="m-0 whitespace-nowrap font-display text-[26px] leading-none"
                >
                  열린 방
                </FoldTitle>
                <CountChip>
                  {roomsReady || wide ? (
                    roomCount
                  ) : (
                    <span role="img" aria-label="불러오는 중">
                      …
                    </span>
                  )}
                </CountChip>
                <FoldChevron fold={roomsFold} foldKey="rooms" />
                <span className="flex-1" />
                <Button
                  type="button"
                  variant="pop"
                  className="relative z-[1] h-11 px-3.5 text-base"
                  onClick={() => setShowCreateModal(true)}
                  disabled={availableGames.length === 0}
                >
                  <Plus />새 방 만들기
                </Button>
              </div>
              {/* D-393 — 휴대폰은 첫 답이 온 뒤에 그린다: 처음부터 제 모습(목록 또는 접힌 한 줄)이라 말림이 끼지 않는다. */}
              {(wide || roomsReady) && (
                <FoldBody
                  fold={roomsFold}
                  foldKey="rooms"
                  className="flex flex-col gap-3 pt-3"
                >
                  {/* D-199 — 방 목록은 5초마다 길이가 바뀐다. 높이를 고정하고 안에서만 스크롤해 아래 카드가 밀리지 않게 한다.
                    D-366 — 휴대폰은 방 두 줄 + 다음 줄이 살짝 보이는 높이(D-361 의 세 줄은 메인을 너무 길게 밀었다), 넓은 화면은 그대로. */}
                  <div
                    data-testid="room-list"
                    className={cn(
                      "flex flex-col gap-2 pr-1 lg:h-[24rem]",
                      // D-393 — 방이 없는데 편 칸(방 ID 관전을 쓰려고)은 안내 한 줄 높이면 된다. 접힌 동안은 방 목록 높이를 지켜
                      // 방이 생기고 없어질 때 처음부터 끝까지 매끄럽게 말린다.
                      noRooms && emptyOpen ? "h-auto" : "h-[13rem]",
                      HUB_SCROLL,
                    )}
                  >
                    {rooms.length === 0 && playingList.length === 0 && (
                      <p className="m-0 flex flex-1 items-center justify-center rounded-[18px] border-2 border-dashed border-muted-foreground/60 p-4 text-center text-sm font-bold text-muted-foreground">
                        아직 방이 없습니다.
                      </p>
                    )}
                    {rooms.length > 0 && (
                      <>
                        <h3 className="m-0 shrink-0 px-1 font-display text-sm text-muted-foreground">
                          대기 중 {rooms.length}
                        </h3>
                        <ul className="m-0 flex list-none flex-col gap-2 p-0">
                          {rooms.map((room) => (
                            <li
                              key={room.roomId}
                              data-room-kind="waiting"
                              className="flex shrink-0 items-center gap-2.5 rounded-[18px] border-2 border-line bg-row px-2.5 pb-3 pt-2"
                            >
                              <GameIcon
                                gameId={room.gameType}
                                size={40}
                                className={STICKER}
                              />
                              {/* 이름은 잘라 줄 높이가 늘지 않게(고정 높이 목록). */}
                              <div className="min-w-0 flex-1">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <span
                                    className="min-w-0 truncate font-display text-[17px] leading-tight"
                                    title={room.name}
                                  >
                                    {room.name}
                                  </span>
                                </div>
                                <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] font-bold">
                                  {/* D-130 — 대기실 헤더(D-110)처럼 카탈로그 표시 이름. 모르는 게임·상태는 원문. */}
                                  <span className="min-w-0 truncate whitespace-nowrap">
                                    {gameName(room.gameType)} · {room.playerCount}
                                    /{room.capacity}
                                  </span>
                                  <RoomStatusChip playing={false}>
                                    {ROOM_STATUS_LABEL[room.status] ??
                                      room.status}
                                  </RoomStatusChip>
                                </div>
                              </div>
                              <Button
                                type="button"
                                className="h-11 shrink-0 px-4 text-base"
                                onClick={() => handleJoin(room.roomId)}
                                disabled={
                                  room.status !== "WAITING" ||
                                  room.playerCount >= room.capacity
                                }
                              >
                                입장
                              </Button>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    {/* D-298 — 게임 중인 방. 앉아 있던 사람(허브로 잠깐 나온 플레이어)은 관전이 아니라 제자리로 돌아간다. */}
                    {playingList.length > 0 && (
                      <>
                        <h3
                          className={cn(
                            "m-0 shrink-0 px-1 font-display text-sm text-muted-foreground",
                            rooms.length > 0 && "mt-1",
                          )}
                        >
                          게임 중 {playingList.length}
                        </h3>
                        <ul className="m-0 flex list-none flex-col gap-2 p-0">
                          {playingList.map((room) => {
                            const seated =
                              !!user && room.playerIds.includes(user.userId);
                            const botCount = room.botSeats.length;
                            return (
                              <li
                                key={room.roomId}
                                data-room-kind="playing"
                                className="flex shrink-0 items-center gap-2.5 rounded-[18px] border-2 border-line bg-row px-2.5 pb-3 pt-2"
                              >
                                <GameIcon
                                  gameId={room.gameType}
                                  size={40}
                                  className={STICKER}
                                />
                                <div className="min-w-0 flex-1">
                                  <span
                                    className="block min-w-0 truncate font-display text-[17px] leading-tight"
                                    title={room.name}
                                  >
                                    {room.name}
                                  </span>
                                  <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] font-bold">
                                    <span className="min-w-0 truncate whitespace-nowrap">
                                      {gameName(room.gameType)} ·{" "}
                                      {room.playerCount}명
                                      {botCount > 0 ? `(봇 ${botCount})` : ""} ·
                                      관전 {room.spectatorIds.length}
                                    </span>
                                    <RoomStatusChip playing>
                                      {ROOM_STATUS_LABEL.IN_GAME}
                                    </RoomStatusChip>
                                  </div>
                                </div>
                                <Button
                                  type="button"
                                  variant={seated ? "default" : "outline"}
                                  className="h-11 shrink-0 px-3.5 text-base"
                                  aria-label={`${room.name} ${seated ? "돌아가기" : "관전"}`}
                                  onClick={() =>
                                    seated
                                      ? handleJoin(room.roomId)
                                      : spectateRoom(room.roomId)
                                  }
                                >
                                  {seated ? (
                                    <Undo2 aria-hidden />
                                  ) : (
                                    <Eye aria-hidden />
                                  )}
                                  {seated ? "돌아가기" : "관전"}
                                </Button>
                              </li>
                            );
                          })}
                        </ul>
                      </>
                    )}
                  </div>

                  <form
                    className="m-0 flex gap-2 border-t-2 border-dashed border-muted-foreground/60 pt-3"
                    onSubmit={handleSpectate}
                  >
                    <Input
                      type="text"
                      value={spectateInput}
                      placeholder="방 ID 로 관전 진입"
                      aria-label="방 ID 로 관전"
                      className="h-11 min-w-0 flex-1 text-[15px]"
                      // D-393 — 쓰는 중에 마지막 방이 없어져도 칸이 접히지 않게(접히면 입력란이 사라진다).
                      onFocus={() => setEmptyOpen(true)}
                      onChange={(e) => setSpectateInput(e.target.value)}
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      className="h-11 shrink-0 px-3.5 text-base"
                      disabled={!spectateInput.trim()}
                    >
                      <Eye aria-hidden />
                      구경하기
                    </Button>
                  </form>
                </FoldBody>
              )}
            </Card>
          </div>

          {/* 게임 소개 — D-361 묶음(features/lobby/gameGroups 표 한 곳, 표에 없는 게임은 "새로 나온 게임"). */}
          <div className="flex min-w-0 flex-col gap-3">
            {/* D-393 — 휴대폰은 열린 방의 높이가 정해질 때까지(첫 답) 기다린다 — 카드가 나온 뒤 아래로 밀리면 엉뚱한 곳을 누른다. */}
            {(games === null && !error) || (!wide && !roomsReady) ? (
              <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Card key={i} className="flex flex-col gap-2 p-3">
                    <div className="flex items-center gap-2.5">
                      <Skeleton className="h-12 w-12 rounded-[25%]" />
                      <Skeleton className="h-6 w-32" />
                    </div>
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-11 w-28 self-end" />
                  </Card>
                ))}
              </div>
            ) : (
              gameGroups.map(({ def, games: groupGamesList }) => (
                <section
                  key={def.key}
                  data-game-group={def.key}
                  aria-labelledby={`hub-group-${def.key}`}
                  className="flex flex-col"
                >
                  {/* D-366 — 휴대폰은 제목 줄을 눌러 묶음을 접는다(줄 높이 40px — 누르는 곳, D-272). */}
                  <div className="relative flex min-h-10 items-center gap-2 lg:min-h-0">
                    <FoldTitle
                      fold={fold}
                      foldKey={def.key}
                      id={`hub-group-${def.key}`}
                      className="m-0 whitespace-nowrap font-display text-[22px] leading-none"
                    >
                      {def.title}
                    </FoldTitle>
                    <CountChip>{groupGamesList.length}</CountChip>
                    <span
                      aria-hidden
                      className="flex-1 border-t-2 border-dashed border-muted-foreground/60"
                    />
                    <FoldChevron fold={fold} foldKey={def.key} />
                  </div>
                  <FoldBody
                    fold={fold}
                    foldKey={def.key}
                    className="grid grid-cols-1 gap-x-4 gap-y-3 pt-2 md:gap-y-3.5 lg:pt-3 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"
                  >
                    {groupGamesList.map((game) => {
                      const available = game.status === "AVAILABLE";
                      const withTutorial = hasTutorial(game.id);
                      return (
                        <Card
                          key={game.id}
                          className={cn(
                            // D-188 — group: 카드에 올리면 아이콘이 살짝 떠오른다.
                            "group flex flex-col gap-2 p-3 pb-3.5",
                            !available && "opacity-60",
                          )}
                        >
                          {/* D-189 — 인원은 제목 줄 오른쪽 작은 알약(줄을 따로 쓰지 않는다). D-196 — 서버가 준 할 수 있는 인원으로(오목은 2·4인). */}
                          <div className="flex items-center justify-between gap-2.5">
                            <GameIcon
                              gameId={game.id}
                              size={48}
                              interactive
                              className={STICKER}
                            />
                            <h3 className="m-0 min-w-0 flex-1 truncate font-display text-[22px] leading-[1.15]">
                              {game.displayName}
                            </h3>
                            <span
                              data-testid={`player-count-${game.id}`}
                              title={`${playerCountLabel(game)} 플레이`}
                              className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full border-2 border-line bg-card px-2 text-xs font-bold leading-none text-card-foreground"
                            >
                              {playerCountLabel(game)}
                            </span>
                          </div>
                          {/* D-154 — 소개는 두 줄까지. 두 장씩 나란할 때(md·xl)만 한 줄이어도 두 줄 자리를 잡아 옆 카드와 높이를 맞춘다 —
                              한 장씩(휴대폰·lg) 쌓일 때 빈 줄을 남기지 않게. */}
                          <p className="m-0 line-clamp-2 h-auto text-[13.5px] font-medium leading-[1.45] md:h-[2.9em] lg:h-auto xl:h-[2.9em]">
                            {game.shortDescription}
                          </p>
                          <div className="mt-auto flex flex-wrap items-center gap-2">
                            {!available && (
                              <Badge variant="secondary">Coming Soon</Badge>
                            )}
                            {withTutorial && (
                              <Button
                                type="button"
                                variant="outline"
                                className="h-11 px-2.5 text-[15px]"
                                onClick={() => setTutorialGameId(game.id)}
                                aria-label={`${game.displayName} 게임 방법`}
                              >
                                <HelpCircle aria-hidden />
                                게임 방법
                              </Button>
                            )}
                            {/* D-189 — 빈 대기실이 있으면 들어가고 없으면 모달 없이 방을 만든다. 준비 중인 게임에는 없다. */}
                            {available && (
                              <Button
                                type="button"
                                className="ml-auto h-11 px-3.5 text-base"
                                onClick={() => handleQuickJoin(game)}
                                disabled={quickJoinGameId !== null}
                                aria-busy={quickJoinGameId === game.id}
                                aria-label={`${game.displayName} 참여하기`}
                              >
                                {quickJoinGameId === game.id ? (
                                  <Loader2
                                    aria-hidden
                                    className="animate-spin"
                                  />
                                ) : (
                                  <Play aria-hidden className="fill-current" />
                                )}
                                {quickJoinGameId === game.id
                                  ? quickJoinWaking
                                    ? WAKING_LABEL
                                    : "들어가는 중…"
                                  : "참여하기"}
                              </Button>
                            )}
                          </div>
                        </Card>
                      );
                    })}
                  </FoldBody>
                </section>
              ))
            )}
          </div>

          {/* 게임 묶음과 한 덩어리로 보이지 않게 조금 띄운다. */}
          {!wide && ranking && <div className="min-w-0 pt-2">{ranking}</div>}
        </main>

        {/* D-368 — 서버비 후원은 맨 아래 작은 한 줄(늘 있음, 떠 있지 않음). 누르면 후원 창. */}
        <footer className="flex justify-center">
          <Button
            type="button"
            variant="ghost"
            className="h-auto min-h-10 gap-1.5 whitespace-normal rounded-full bg-transparent px-4 py-1.5 text-center text-[14px] text-muted-foreground hover:text-foreground"
            onClick={() => setSupportOpen(true)}
          >
            <span aria-hidden>☕</span>
            광고 없이 운영해요 · 서버비 보태기
          </Button>
        </footer>
      </div>

      {token && (
        <CreateRoomModal
          open={showCreateModal}
          token={token}
          availableGames={availableGames}
          onClose={() => setShowCreateModal(false)}
          onError={(msg) => {
            setError(msg);
            setShowCreateModal(false);
          }}
        />
      )}

      {/* 열 때마다 0단계부터. 닫으면 그 게임을 본 것으로 기록한다(LazyTutorialDialog 가 받은 튜토리얼의 seenKey 로). */}
      <LazyTutorialDialog
        gameId={tutorialGameId}
        open={tutorialGameId !== null}
        onClose={() => setTutorialGameId(null)}
      />

      <SupportDialog
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
      />

      {/* D-388 — 가입 직후 첫 메인에서 한 번 "시그니처 사운드 녹음하기"(건너뛰기 가능). */}
      <SignaturePrompt />
    </div>
  );
}
