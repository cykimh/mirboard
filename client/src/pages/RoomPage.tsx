import { GameIcon } from '@/components/GameIcon';
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '@/api/client';
import { errorText } from '@/api/errorText';
import { roomsApi, type JoinOrReconnectResponse } from '@/api/rooms';
import { usersApi, type GameRecord } from '@/api/users';
import { headToHeadText } from '@/features/stats/headToHead';
import { gameRecordOf, playerTiers } from '@/features/stats/playerTiers';
import { loadGame } from '@/api/games';
import { useAuthStore } from '@/features/auth/authStore';
import {
  ArtilleryTable,
  DambadukTable,
  CloudRouteTable,
  GameTable,
  OmokTable,
  OneCardTable,
  SkullKingTable,
  StarSquareTable,
  WordTempTable,
  YachtTable,
  YutMadangTable,
  preloadGameTable,
} from '@/pages/gameTables';
import { ROOM_STATUS_LABEL } from '@/features/lobby/roomStatusLabel';
import { InviteLinkButton } from '@/features/lobby/InviteLinkButton';
import { ParticipantCard } from '@/features/lobby/ParticipantCard';
import { RoomSettingsPanel } from '@/features/lobby/RoomSettingsPanel';
import { showToast } from '@/components/toast/toastStore';
import { JoinBlockedPanel, type JoinBlock } from '@/features/lobby/JoinBlockedPanel';
import {
  SpectateNotice,
  markSpectateNoticeSeen,
  spectateNoticeMessage,
  spectateNoticeOf,
  spectateNoticeSeen,
  type SpectateNoticeKind,
} from '@/features/lobby/SpectateNotice';
import { LazyTutorialDialog } from '@/features/tutorial/LazyTutorialDialog';
import { SupportDialog } from '@/features/support/SupportDialog';
import { SupportCard } from '@/features/support/SupportCard';
import { browserSupportStorage, recordCompletedMatch, snoozeSupport } from '@/features/support/supportPrompt';
import { hasTutorial, preloadTutorial } from '@/features/tutorial/gameTutorials';
import { useRoomMeta } from '@/ws/useRoomMeta';
import { StartCountdown } from '@/features/lobby/StartCountdown';
import { MatchRatingCard, useMatchRatingChange } from '@/features/stats/MatchRatingChange';
import { playTableSfx } from '@/features/sound/tableSfx';
import { setSfxGame } from '@/features/sound/sfxFiles';
import { useSignatureSeats } from '@/features/sound/signatureVoice';
import type { GameSummary, Room, RoomOption, RoomSettingsUpdate, TeamPolicy } from '@/types/api';
import {
  Card,
  CardContent,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { setHiddenIdleInGame, setResumeGate } from '@/ws/hiddenIdle';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { HelpCircle, LogOut, Play, Plus } from 'lucide-react';
import { ICON_STICKER } from '@/features/lobby/iconSticker';

/** D-362 — 대기실 머리 버튼 셋([게임 방법][초대 링크][나가기]) — 같은 폭으로 나눠 쓰고 누르는 곳 44px. */
const HEAD_BUTTON = 'h-11 min-w-0 flex-1 gap-1.5 px-2.5 text-base md:px-3.5';
/** 아주 좁은 휴대폰(380px 아래)은 버튼 글이 들어가게 아이콘을 뺀다. */
const HEAD_ICON = 'max-[379px]:hidden';
/** D-362 — 시작 칸의 큰 버튼(방장 [N명으로 시작]·손님 [준비]). 넓은 화면은 칸 폭을 다 쓴다. */
const START_BUTTON =
  'ml-auto h-[52px] shrink-0 gap-2 rounded-[18px] px-5 text-xl lg:ml-0 lg:h-[68px] lg:w-full lg:rounded-[20px] lg:text-[26px] lg:[&_svg]:size-5';

/** D-362 — 시작 칸의 자리 점(넓은 화면만, 장식): 앉은 자리는 채운 원, 빈자리는 점선 원. 같은 수는 옆 글("지금 N명 · 최대 M명")이 말한다. */
function SeatDots({ filled, capacity }: { filled: number; capacity: number }) {
  return (
    <div aria-hidden className="mb-2.5 hidden gap-2.5 lg:flex">
      {Array.from({ length: capacity }, (_, i) =>
        i < filled ? (
          <span key={i} className="h-[26px] w-[26px] rounded-full border-2 border-line bg-pop" />
        ) : (
          <span key={i} className="h-[26px] w-[26px] rounded-full border-[2.5px] border-dashed border-muted-foreground" />
        ),
      )}
    </div>
  );
}

/**
 * D-120·D-129 — 종료 화면을 가진 게임. 이 세션이 IN_GAME→FINISHED 전이를 보면 게임판을 내리지 않고 결과를
 * 보여 준다. 이 게임판들은 같은 props 계약(`roomFinished` 포함)을 따른다. 티츄도 결과 화면을 유지하지만(D-240) props 가
 * 달라 아래 별도 분기다.
 */
const BOARD_HELD_GAMES: ReadonlySet<string> = new Set([
  'SKULL_KING',
  'ONE_CARD',
  'YACHT',
  'OMOK',
  'CLOUD_ROUTE',
  'ARTILLERY',
  'DAMBADUK',
  'STAR_SQUARE',
  'WORD_TEMP',
  'YUT_MADANG',
]);

/**
 * D-133 — 첫 입장(`join-or-reconnect`)이 막힌 이유. 자리 없음은 관전을, 방 없음은 메인으로를 제안한다. 그 밖의 오류는
 * 지금처럼 서버 문구를 보인다. 서버는 꽉 찬 대기실·진행 중 방이면 이미 관전으로 받으므로 `full` 은 그 사이 자리가 찬 경합이다.
 */
function joinBlockOf(code: string): JoinBlock | null {
  if (code === 'ROOM_FULL' || code === 'GAME_ALREADY_STARTED') return 'full';
  // D-290 — 방장이 방금 내보냈다(잠깐 재입장 금지).
  if (code === 'KICKED_FROM_ROOM') return 'kicked';
  if (code === 'ROOM_NOT_FOUND') return 'gone';
  return null;
}

/** D-122 — 유지된 게임판이 쓰는 좌석 목록 스냅샷 (FINISHED 전이 직전 IN_GAME 메타). */
interface HeldSeats {
  playerIds: number[];
  botSeats: number[];
}

/**
 * 대기실 + 게임판 컨테이너. 대기실/에러/로딩 셸은 shadcn(D-76, `.app-shell` 안). IN_GAME 은 게임별 게임판 —
 * 티츄(`GameTable`)·스컬킹(`SkullKingTable`)·원카드(`OneCardTable`)·요트(`YachtTable`)로 가르는 곳은 이 파일 한 곳뿐이고(D-103), 각
 * 게임판이 자기 소켓·sink 를 소유한다. 게임판은 `.app-shell` 밖이다(스코프 base 가 닿지 않는다 — 게임판 CSS 는 자기
 * 스코프에서 명시). 종료 화면을 가진 게임(`BOARD_HELD_GAMES`)은 이 세션이 IN_GAME→FINISHED 를 보면 게임판을 내리지
 * 않고 `roomFinished` 를 넘긴다(D-120·D-129).
 */
/** 게임판 조각을 받는 동안(대개 대기실에서 미리 받아 두어 보이지 않는다). */
function TableLoading() {
  return (
    <p role="status" className="room-table-loading">
      게임판을 불러오는 중…
    </p>
  );
}

/** D-333 — 시작 카운트다운 길이(초, 서버 `RoomService.START_COUNTDOWN_SECONDS` 와 같은 값)·"시작!"을 남겨 두는 시간·입장 팝 시간. */
export const START_COUNTDOWN_SECONDS = 3;
const COUNTDOWN_LINGER_MS = 1200;
const JOIN_POP_MS = 900;

export function RoomPage() {
  const { roomId = '' } = useParams<{ roomId: string }>();
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState<string | null>(null);
  // D-133 — 초대 링크로 왔는데 입장이 막혔다(자리 없음·방 없음). 오류 문구 대신 패널.
  const [joinBlock, setJoinBlock] = useState<JoinBlock | null>(null);
  const [spectating, setSpectating] = useState(false);
  // D-133 결정 A — 서버가 묻지 않고 관전으로 받았을 때(꽉 찬 대기실·진행 중 방) 방 화면 위 안내. 탭에서 처음 한 번만.
  const [spectateNotice, setSpectateNotice] = useState<SpectateNoticeKind | null>(null);
  const [autoJoinAttempted, setAutoJoinAttempted] = useState(false);
  const [usernames, setUsernames] = useState<Record<number, string>>({});
  const [records, setRecords] = useState<Record<number, GameRecord | null>>({});
  // D-154 — 나와 상대 전적(이 방 게임) — 상대 userId → "3승 1패".
  const [versus, setVersus] = useState<Record<number, string>>({});
  // D-106 — 이 게임이 쓰는 방 옵션. 대기실에서는 좌석 정책 **라벨**을 고르는 데만 쓴다.
  // null = 아직 모름(요청 중) → 행을 그리지 않는다. 티츄에서 "좌석 순서"가 잠깐 떴다
  // "팀 배정"으로 바뀌는 깜빡임을 막으려는 것이다.
  const [roomOptions, setRoomOptions] = useState<RoomOption[] | null>(null);
  // D-110 — 헤더용 게임 표시명. 메타를 못 받으면 null 로 두고 gameType 으로 폴백한다.
  const [gameName, setGameName] = useState<string | null>(null);
  // D-136 — "지금 N명으로 시작"의 최소 인원(게임 선언). null = 모름 → 버튼·안내를 그리지 않는다.
  const [minPlayers, setMinPlayers] = useState<number | null>(null);
  // D-161 — 대기실 게임 설정이 쓰는 이 방 게임의 카탈로그(선택지·방 설정 집합). null = 모름.
  const [gameMeta, setGameMeta] = useState<GameSummary | null>(null);
  const [settingsPending, setSettingsPending] = useState(false);
  const [readyPending, setReadyPending] = useState(false);
  const [startPending, setStartPending] = useState(false);
  // D-333 — 시작 카운트다운이 끝나는 시각(없으면 null). 방장이 누르거나 메타 `ROOM_START_COUNTDOWN` 을 받으면 선다.
  const [countdownEndsAt, setCountdownEndsAt] = useState<number | null>(null);
  const startTimerRef = useRef<number | null>(null);
  const beginCountdown = useCallback((seconds: number) => {
    setCountdownEndsAt((prev) => (prev !== null && prev > Date.now() ? prev : Date.now() + seconds * 1000));
  }, []);
  useEffect(
    () => () => {
      if (startTimerRef.current !== null) window.clearTimeout(startTimerRef.current);
    },
    [],
  );
  // D-290 — [봇 추가]·봇 카드 [✕]·사람 카드 [✕](내보내기) 요청 중.
  const [botsPending, setBotsPending] = useState(false);
  // D-137 — 관전자 [자리에 앉기].
  const [sitPending, setSitPending] = useState(false);

  // D-106 — 방의 gameType 을 알게 되면 그 게임의 옵션 집합을 받아 온다. 캐시되므로
  // 같은 게임의 방을 여러 번 드나들어도 요청은 한 번이다.
  useEffect(() => {
    const gameType = room?.gameType;
    if (!token || !gameType) return;
    let cancelled = false;
    loadGame(token, gameType)
      .then((g) => {
        if (cancelled) return;
        setRoomOptions(g.supportedRoomOptions ?? []);
        setGameName(g.displayName);
        setMinPlayers(g.minPlayers);
        setGameMeta(g);
      })
      .catch(() => {
        // 게임 메타를 못 받아도 대기실은 동작해야 한다 — 옵션만 숨긴 채 둔다.
        if (!cancelled) setRoomOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [token, room?.gameType]);

  // `join-or-reconnect` 결과를 화면에 반영한다 — 첫 입장과 대기실 재동기화(D-134)가 같은 규칙을 쓴다.
  const applyJoinResult = useCallback(
    (r: JoinOrReconnectResponse) => {
      setRoom(r.room);
      // D-133 결정 A — 관전으로 받아졌으면 이유를 알린다. 이 탭에서 이 방 관전을 이미 알면(안내를 봤거나 허브·패널에서 관전을
      // 골랐다) 띄우지 않는다 — 새로고침에도 서버는 SPECTATING 을 다시 준다.
      if (r.mode === 'SPECTATING') {
        if (!spectateNoticeSeen(roomId)) setSpectateNotice(spectateNoticeOf(r.mode, r.room));
        markSpectateNoticeSeen(roomId);
      }
    },
    [roomId],
  );

  // Phase 8A — 진입 시 1회만 join-or-reconnect 호출. 폴링과 분리.
  useEffect(() => {
    if (!token || autoJoinAttempted) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await roomsApi.joinOrReconnect(token, roomId);
        if (!cancelled) applyJoinResult(r);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError) {
          const block = joinBlockOf(err.code);
          if (block) setJoinBlock(block);
          else setError(errorText(err, '방에 들어가지 못했어요'));
        }
      } finally {
        if (!cancelled) setAutoJoinAttempted(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, roomId, autoJoinAttempted, applyJoinResult]);

  useEffect(() => {
    if (!token) {
      navigate('/login');
    }
  }, [token, navigate]);

  // D-133 — 방 주소로 처음 연 탭은 서버가 넣은 방 제목으로 시작한다. SPA 는 제목을 관리하지 않으므로 방 화면을 떠날 때
  // 기본 제목으로 되돌린다(허브로 나가거나 다른 방에 가도 처음 방 이름이 탭·방문 기록에 남지 않게).
  useEffect(
    () => () => {
      document.title = '티츄·스컬킹·원카드';
    },
    [],
  );

  // D-120 — 이 세션에서 IN_GAME→FINISHED 전이를 봤는가. 봇 방은 매치가 끝나면 서버가
  // 방을 FINISHED 로 바꾸는데, 그 메타가 마지막 게임 이벤트보다 먼저 올 수 있다. 그때
  // 게임판을 내리면 마지막 라운드 결과와 최종 점수를 못 본다. 그래서 전이를 **관측한**
  // 게임판은 유지한다 — 메타와 게임 이벤트의 도착 순서에 기대지 않는 판단이다. 새로고침으로
  // 처음부터 FINISHED 를 받으면 전이를 본 적이 없으므로 기존 종료 카드다.
  //
  // D-122 — 전이를 볼 때 **직전 IN_GAME 메타의 좌석 목록**도 함께 얼린다. 유지된 게임판의
  // 좌석 번호(엔진)는 불변인데, FINISHED 뒤 누가 나가 메타의 playerIds 가 당겨지면 이름·
  // (나)·봇 표시가 한 칸씩 밀렸다. 서버도 FINISHED 방의 좌석을 더는 당기지 않지만(D-122),
  // 게임판이 라이브 메타의 좌석 목록에 기대지 않게 하는 심층 방어다. null = 유지 안 함.
  const [heldSeats, setHeldSeats] = useState<HeldSeats | null>(null);
  // D-327 — 결과를 유지하는 동안(대기실 복귀 뒤 [대기실로]를 누르기 전) 방장이 다음 판을 시작하면 방이 다시 IN_GAME 이 된다. 그때 유지를
  // 풀고 게임판을 **새로 붙인다**(아래 `<Suspense key={boardGen}>`) — 같은 게임판이 그대로 붙어 있으면 소켓 훅의 reset·resync 가 돌지 않아
  // 게임 스토어가 지난 판의 결과를 쥔 채 새 판의 이벤트를 버렸고(화면이 멈춤), 결과 화면의 [메인으로]가 확인 없이 진행 중인 판을 나가
  // 탈주가 됐다. 또 얼린 좌석으로 그려 대기실에서 자동으로 앉은 관전자(D-153)가 새 판에서도 관전자로 보였다. 상태 전이는 소켓 메타·재동기화·
  // 버튼 응답 어느 길로든 오므로 렌더 중에 직전 상태와 견준다(React 의 "이전 렌더의 값 기억" 꼴 — 커밋 전에 다시 그린다). 새 판의 게임판은
  // 대기실에서 시작한 판과 똑같이 새로 붙으므로 방 채팅 기록도 그때 비워진다(정상 흐름과 같다).
  const [boardGen, setBoardGen] = useState(0);
  const [seenStatus, setSeenStatus] = useState<Room['status'] | null>(null);
  const roomStatus = room?.status ?? null;
  if (roomStatus !== seenStatus) {
    setSeenStatus(roomStatus);
    // 결과를 쥐고 있을 때(heldSeats)만 — 진행 중인 판에서 상태가 잠깐 흔들려도(시작 직후 늦은 응답 등) 게임판을 다시 붙이지 않는다.
    if (heldSeats !== null && seenStatus !== null && seenStatus !== 'IN_GAME' && roomStatus === 'IN_GAME') {
      setHeldSeats(null);
      setBoardGen((g) => g + 1);
    }
  }
  const boardHeld = heldSeats !== null;
  // D-368 — 판을 끝까지 마치고 [대기실로] 돌아오면 이 브라우저의 마친 판 수를 하나 올리고(앉아서 한 사람만), 때가 되면 대기실 아래쪽에
  // 후원 카드를 보인다. 같은 판(같은 유지 스냅샷)은 한 번만 센다.
  const supportCountedRef = useRef<HeldSeats | null>(null);
  const [supportCard, setSupportCard] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const roomRef = useRef<Room | null>(null);
  roomRef.current = room;

  // D-134 — 방 화면 재동기화. 메타 소켓이 다시 연결되거나 화면이 다시 보이거나 온라인이 되면(useRoomMeta) 첫 입장과 같은
  // `join-or-reconnect` 로 방을 다시 맞춘다. 휴대폰이 백그라운드에 있던 동안 서버가 준비를 풀었거나, 유예가 지나 자리를 잃었거나
  // (꽉 찼으면 관전 + 안내), 방이 없어졌을 수 있다 — 소켓은 놓친 메타를 다시 주지 않는다(게임 상태는 게임판의 resync 가 따로 — D-79). 방 없음은 "방이 없어졌어요", 그 밖의 오류는 조용히 넘긴다(다음 알림에 다시 — 네트워크 실패로 화면을 오류로 바꾸지
  // 않는다). 진행 중이면 겹쳐 부르지 않는다.
  // D-273 — 진행 중인 판도 다시 맞춘다. 숨긴 탭은 10분(앉은 자리 60분) 뒤 두 소켓을 끊으므로(`ws/hiddenIdle`) 그동안의 메타(판 종료·
  // 대기실 복귀·방 소멸)를 놓치고, 진행 중인 판의 관전자는 끊기자마자 관전 목록에서 빠진다(서버 IN_GAME 끊김 갈래). 관전자는 다시
  // 관전으로 넣고, 플레이어는 방을 한 번 읽어 `applyRoomMeta` 로 넣는다(놓친 IN_GAME→FINISHED·WAITING 전이도 결과 유지로 처리).
  // 겹쳐 부르면 진행 중인 같은 약속을 돌려준다 — 끊긴 소켓을 다시 붙이기 전에 이것을 기다린다(`setResumeGate`, 관전 목록에 다시
  // 들어간 뒤 구독·resync 하도록).
  const resyncingRef = useRef<Promise<void> | null>(null);
  const roomIdRef = useRef(roomId);
  roomIdRef.current = roomId;
  // 끝난 판(FINISHED)은 맞추지 않는다 — 결과 화면을 유지하고(D-120), 방 키는 곧 만료돼(600초) 읽으면 "방이 없어졌어요"가 결과를 덮는다.
  function resyncRoom(): Promise<void> {
    if (resyncingRef.current) return resyncingRef.current;
    const current = roomRef.current;
    if (!token || !current || joinBlock || error || current.status === 'FINISHED') return Promise.resolve();
    const requested = roomId;
    // D-137 — 관전자는 관전으로 돌려놓는다(D-134 끊김에 관전 목록에서 빠졌어도). join-or-reconnect 는 빈자리면 앉혀 버린다 — 앉는 것은
    // [자리에 앉기]로만.
    const wasSpectator = !!user && (current.spectatorIds ?? []).includes(user.userId);
    // 기다리는 사이 소켓이 더 새 메타를 넣었으면 이 응답(그 전에 읽혔을 수 있다)으로 되돌리지 않는다.
    const tick = metaTickRef.current;
    const fresh = () => roomIdRef.current === requested && metaTickRef.current === tick;
    const run = async () => {
      try {
        if (wasSpectator) {
          let watched: Room;
          try {
            watched = await roomsApi.spectate(token, requested);
          } catch (err) {
            // 끊긴 사이 판이 끝나 다음 판 자리에 앉았다(D-153) — 방을 읽어 맞춘다.
            if (!(err instanceof ApiError && err.code === 'ALREADY_IN_ROOM')) throw err;
            watched = await roomsApi.get(token, requested);
          }
          if (!mountedRef.current) {
            // 기다리는 사이 방 화면을 떠났다 — 다시 넣은 관전을 거둔다(세션 없는 관전자가 남지 않게).
            if (watched.spectatorIds?.includes(user!.userId)) void roomsApi.stopSpectating(token, requested).catch(() => {});
            return;
          }
          if (fresh()) applyRoomMeta(watched);
        } else if (current.status === 'WAITING') {
          // D-290 — 자동 입장임을 알린다: 끊긴 사이 방장이 내보냈으면 금지 60초가 지났어도 다시 앉지 않는다(아래 KICKED 패널).
          const r = await roomsApi.joinOrReconnect(token, requested, { auto: true });
          if (!mountedRef.current) {
            // 기다리는 사이 방 화면을 떠났다 — 다시 받은 자리·관전을 거둔다(소켓이 없어 끊김 유예도 걸리지 않는다).
            const undo = r.mode === 'SPECTATING' ? roomsApi.stopSpectating(token, requested) : roomsApi.leave(token, requested);
            void undo.catch(() => {});
            return;
          }
          if (roomIdRef.current === requested) applyJoinResult(r);
        } else {
          const r = await roomsApi.get(token, requested);
          if (fresh()) applyRoomMeta(r);
        }
      } catch (err) {
        if (roomIdRef.current === requested && err instanceof ApiError && err.code === 'ROOM_NOT_FOUND') {
          setJoinBlock('gone');
        }
        // D-290 — 소켓이 끊긴 사이 방장이 내보냈다(알림을 놓쳤다) — 같은 안내 패널로.
        if (roomIdRef.current === requested && err instanceof ApiError && err.code === 'KICKED_FROM_ROOM') {
          setJoinBlock('kicked');
        }
      } finally {
        resyncingRef.current = null;
      }
    };
    resyncingRef.current = run();
    return resyncingRef.current;
  }
  const mountedRef = useRef(true);
  /** 소켓 메타가 올 때마다 오른다 — 재동기화 응답이 그보다 낡았는지 가린다. */
  const metaTickRef = useRef(0);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const resyncRoomRef = useRef(resyncRoom);
  resyncRoomRef.current = resyncRoom;
  useEffect(() => {
    setResumeGate(() => resyncRoomRef.current());
    return () => setResumeGate(null);
  }, []);

  // Phase 13C(#3) — 2초 폴링 제거. join-or-reconnect 1회로 초기 room 확보 후
  // 방 메타 변경(참가/IN_GAME 전이/팀정책/관전/목표점수)은 WS 로 즉시 반영.
  function applyRoomMeta(r: Room) {
    // 두 setState 는 한 렌더로 묶인다 — 게임판이 언마운트됐다 다시 붙지 않는다.
    const prev = roomRef.current;
    // D-153 — 판이 끝나 대기실(WAITING)로 돌아온 것도 같은 유지 — 결과를 보고 [대기실로]로 넘어간다.
    if (prev?.status === 'IN_GAME' && (r.status === 'FINISHED' || r.status === 'WAITING')) {
      setHeldSeats({ playerIds: prev.playerIds, botSeats: prev.botSeats ?? [] });
    }
    roomRef.current = r;
    setRoom(r);
  }

  useRoomMeta(
    roomId,
    token,
    (r) => {
      metaTickRef.current += 1;
      applyRoomMeta(r);
    },
    () => setError('방이 종료되었습니다.'),
    resyncRoom,
    // D-290 — 방장이 대기실에서 나를 내보냈다: 안내하고 메인으로. 다른 사람이 내보내진 것은 뒤따르는 메타가 좌석을 맞춘다.
    (kickedUserId) => {
      if (kickedUserId !== user?.userId) return;
      showToast('방장이 내보냈어요', 'error');
      navigate('/games');
    },
    beginCountdown,
  );

  // D-146 — 대기실 참가자 카드의 계급·전적(이 방 게임 기준). 사람만 묻고, 참가자 집합·게임이 바뀔 때만 다시 묻는다.
  // D-166 — 게임 중에도 묻는다(게임판 좌석의 계급 아이콘).
  const recordsWanted = room?.status === 'WAITING' || room?.status === 'IN_GAME';
  const humansKey = room
    ? room.playerIds.filter((_, seat) => !(room.botSeats ?? []).includes(seat)).join(',')
    : '';
  useEffect(() => {
    if (!token || !room || !recordsWanted || humansKey === '') return;
    let cancelled = false;
    const gameType = room.gameType;
    for (const id of humansKey.split(',').map(Number)) {
      Promise.resolve()
        .then(() => usersApi.stats(token, id))
        .then((st) => {
          if (cancelled) return;
          const rec = gameRecordOf(st, gameType);
          setRecords((prev) => ({ ...prev, [id]: rec }));
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
    // 상태가 바뀔 때(대기실 ↔ 게임)도 다시 묻는다 — 판이 끝나 돌아온 대기실 카드에 새 점수·계급이 보이게.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, humansKey, recordsWanted, room?.gameType, room?.status]);

  // D-154 — 대기실 참가자 카드의 "나와 N승 M패". 방 게임이 정해지면 한 번(참가자가 바뀌어도 내 전적 목록은 같다).
  const myId = user?.userId;
  useEffect(() => {
    if (!token || myId == null || !recordsWanted || !room?.gameType) return;
    let cancelled = false;
    usersApi
      .headToHead(token, myId, room.gameType)
      .then((res) => {
        if (cancelled) return;
        setVersus(Object.fromEntries(res.entries.map((e) => [e.opponentId, headToHeadText(e)])));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [token, myId, recordsWanted, room?.gameType]);

  // 좌석/참가자 표시용 username 일괄 조회. 참가자 집합이 바뀔 때만 재요청(최대 4명).
  const playersKey = room?.playerIds.join(',') ?? '';
  useEffect(() => {
    if (!token || !room || room.playerIds.length === 0) return;
    let cancelled = false;
    usersApi
      .names(token, room.playerIds)
      .then((res) => {
        if (cancelled) return;
        setUsernames((prev) => {
          const next = { ...prev };
          for (const n of res.names) next[n.userId] = n.username;
          return next;
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, playersKey]);

  const iAmPlayer = !!(room && user && room.playerIds.includes(user.userId));

  // D-333 — 카운트다운은 "시작!"을 잠깐 보인 뒤 스스로 꺼진다(판이 시작되면 게임판 위에서). 방이 끝나면 바로.
  useEffect(() => {
    if (countdownEndsAt === null) return;
    if (room?.status === 'FINISHED') {
      setCountdownEndsAt(null);
      return;
    }
    const t = window.setTimeout(() => setCountdownEndsAt(null), Math.max(0, countdownEndsAt + COUNTDOWN_LINGER_MS - Date.now()));
    return () => window.clearTimeout(t);
  }, [countdownEndsAt, room?.status]);

  // D-333 — 대기실에 누가 들어오면 그 카드가 튀어나오고 "뽁". 처음 본 목록·판에서 돌아온 직후는 연출 없음, 나는 빼고 봇은 넣는다.
  const [freshIds, setFreshIds] = useState<number[]>([]);
  const seenPlayersRef = useRef<number[] | null>(null);
  const freshTimersRef = useRef<number[]>([]);
  const waitingPlayersKey = room?.status === 'WAITING' ? room.playerIds.join(',') : null;
  useEffect(() => {
    if (waitingPlayersKey === null) {
      seenPlayersRef.current = null;
      return;
    }
    const now = waitingPlayersKey === '' ? [] : waitingPlayersKey.split(',').map(Number);
    const prev = seenPlayersRef.current;
    seenPlayersRef.current = now;
    if (prev === null) return;
    const added = now.filter((id) => !prev.includes(id) && id !== user?.userId);
    if (added.length === 0) return;
    setFreshIds((f) => [...f, ...added]);
    playTableSfx('lobby.join');
    freshTimersRef.current.push(
      window.setTimeout(() => setFreshIds((f) => f.filter((id) => !added.includes(id))), JOIN_POP_MS),
    );
  }, [waitingPlayersKey, user?.userId]);
  useEffect(() => () => freshTimersRef.current.forEach((t) => window.clearTimeout(t)), []);

  // D-331 — 판 끝 레이팅 변화(내가 앉은 판, 게스트 아님).
  const rating = useMatchRatingChange({
    token,
    userId: user?.userId,
    username: user?.username,
    status: room?.status ?? null,
    gameType: room?.gameType ?? null,
    seated: iAmPlayer,
  });
  // D-273 — 진행 중인 판에 앉아 있으면 숨긴 탭의 연결을 더 오래(60분) 유지한다 — 다른 탭을 잠깐 보다 탈주로 지지 않게.
  const inGameSeat = iAmPlayer && room?.status === 'IN_GAME';
  useEffect(() => {
    setHiddenIdleInGame(inGameSeat);
  }, [inGameSeat]);
  useEffect(() => () => setHiddenIdleInGame(false), []);
  const iAmSpectator = !!(
    room &&
    user &&
    !iAmPlayer &&
    (room.spectatorIds ?? []).includes(user.userId)
  );

  async function handleLeave() {
    if (!token) return;
    try {
      if (iAmSpectator) {
        await roomsApi.stopSpectating(token, roomId);
      } else {
        await roomsApi.leave(token, roomId);
      }
      navigate('/games');
    } catch (err) {
      if (err instanceof ApiError) setError(errorText(err, '방을 나가지 못했어요'));
    }
  }

  // D-133 — 자리 없음 패널의 [관전하기]. 허브 관전과 같은 `spectate` 를 부르고 그 응답의 방으로 다시 그린다.
  async function handleSpectate() {
    if (!token) return;
    setSpectating(true);
    try {
      const spectated = await roomsApi.spectate(token, roomId);
      // 본인이 고른 관전 — 이 탭에서는 새로고침해도 "관전으로 들어왔어요"를 띄우지 않는다(결정 A).
      markSpectateNoticeSeen(roomId);
      setJoinBlock(null);
      setRoom(spectated);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'ROOM_NOT_FOUND') {
          setJoinBlock('gone');
        } else {
          setJoinBlock(null);
          setError(errorText(err, '관전하지 못했어요'));
        }
      }
    } finally {
      setSpectating(false);
    }
  }

  // D-136·D-143 — 서버 거절은 원문 대신 할 일을 알린다(확인과 누름 사이의 경합 — 누가 나갔다). D-269 — 안내는 토스트로.
  function showStartError(err: unknown) {
    if (!(err instanceof ApiError)) {
      showToast('시작하지 못했어요 — 다시 눌러 주세요', 'error'); // 네트워크 등
      return;
    }
    if (err.code === 'GAME_ALREADY_STARTED') return; // 이미 시작 — 메타가 게임판으로 옮긴다.
    showToast(
      err.code === 'NOT_ENOUGH_PLAYERS' ? `${startMinKnown ? startMin : 2}명 이상 모여야 해요` : '시작하지 못했어요 — 다시 눌러 주세요',
      'error',
    );
  }

  async function runStartNow() {
    if (!token) return;
    try {
      const started = await roomsApi.startNow(token, roomId);
      setRoom(started);
    } catch (err) {
      showStartError(err);
    } finally {
      setStartPending(false);
    }
  }

  // D-333 — [N명으로 시작]은 먼저 방 안 모두에게 3·2·1 을 알리고(start-countdown — 확인만, 상태 무변경), 카운트다운이 끝나면 이 화면이
  // 실제 시작(startNow)을 부른다. 그 사이 누가 나가면 그때의 인원·규칙으로 시작하거나 거절된다(토스트). 이 화면을 떠나면 시작하지 않는다.
  async function handleStartNow() {
    if (!token || startPending) return;
    setStartPending(true);
    try {
      await roomsApi.startCountdown(token, roomId);
    } catch (err) {
      setStartPending(false);
      showStartError(err);
      return;
    }
    beginCountdown(START_COUNTDOWN_SECONDS);
    startTimerRef.current = window.setTimeout(() => {
      startTimerRef.current = null;
      void runStartNow();
    }, START_COUNTDOWN_SECONDS * 1000);
  }

  // D-290 — 대기실의 봇 한 명 앉히기·한 명 빼기(방장). 응답으로 바로 맞추고, 다른 사람은 방 메타 갱신으로 받는다. 실패는 토스트(D-157).
  async function handleBot(request: () => Promise<Room>, fallback: string) {
    if (!token || botsPending) return;
    setBotsPending(true);
    try {
      setRoom(await request());
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GAME_ALREADY_STARTED') return; // 메타가 게임판으로 옮긴다.
      showToast(err instanceof ApiError ? errorText(err, fallback) : `${fallback} — 다시 눌러 주세요`, 'error');
    } finally {
      setBotsPending(false);
    }
  }
  const handleAddBot = () => handleBot(() => roomsApi.addBot(token!, roomId), '봇을 앉히지 못했어요');
  const handleRemoveBot = (botUserId: number) =>
    handleBot(() => roomsApi.removeBot(token!, roomId, botUserId), '봇을 빼지 못했어요');

  // D-290 — 대기실 강퇴(방장). 확인 뒤 내보낸다 — 그 사람은 잠깐(60초) 이 방에 다시 못 들어온다. 좌석은 방 메타 갱신으로 맞춘다.
  async function handleLobbyKick(userId: number) {
    if (!token || botsPending) return;
    const name = usernames[userId] ?? `#${userId}`;
    if (!window.confirm(`${name}님을 방에서 내보낼까요?`)) return;
    setBotsPending(true);
    try {
      await roomsApi.kick(token, roomId, userId);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GAME_ALREADY_STARTED') return; // 메타가 게임판으로 옮긴다.
      showToast(
        err instanceof ApiError ? errorText(err, '내보내지 못했어요') : '내보내지 못했어요 — 다시 눌러 주세요',
        'error',
      );
    } finally {
      setBotsPending(false);
    }
  }

  // D-161 — 대기실 게임 설정(방장). 응답으로 바로 맞추고, 다른 사람은 방 메타 갱신으로 받는다.
  async function handleSettingsChange(settings: RoomSettingsUpdate) {
    if (!token || settingsPending) return;
    setSettingsPending(true);
    try {
      setRoom(await roomsApi.updateSettings(token, roomId, settings));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GAME_ALREADY_STARTED') return; // 메타가 게임판으로 옮긴다.
      // D-290 — 화면을 오류로 덮지 않고 토스트로(D-269): 정원을 지금 인원보다 작게 줄이려 한 것 등은 고쳐서 다시 누르면 된다.
      showToast(
        err instanceof ApiError ? errorText(err, '설정을 바꾸지 못했어요') : '설정을 바꾸지 못했어요 — 다시 눌러 주세요',
        'error',
      );
    } finally {
      setSettingsPending(false);
    }
  }

  // D-161 — 준비 토글(표시만 — 친구 방은 다 준비해도 시작하지 않는다. 시작은 방장).
  async function handleReady(next: boolean) {
    if (!token || readyPending) return;
    setReadyPending(true);
    try {
      setRoom(await roomsApi.setReady(token, roomId, next));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GAME_ALREADY_STARTED') return;
      if (err instanceof ApiError) setError(errorText(err, '준비를 바꾸지 못했어요'));
    } finally {
      setReadyPending(false);
    }
  }

  // D-137 — 대기실 관전자가 빈자리에 앉는다. 서버가 같은 원자 구간에서 관전자 목록에서 뺀다(room_join.lua).
  async function handleSit() {
    if (!token || sitPending) return;
    setSitPending(true);
    try {
      const seated = await roomsApi.join(token, roomId);
      setRoom(seated);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GAME_ALREADY_STARTED') return; // 메타가 게임판으로 옮긴다.
      showToast(
        err instanceof ApiError && err.code === 'ROOM_FULL'
          ? '자리가 방금 찼어요 — 관전을 이어 가요'
          : '앉지 못했어요 — 다시 눌러 주세요',
        'error',
      );
    } finally {
      setSitPending(false);
    }
  }

  async function handleTeamPolicyChange(next: TeamPolicy) {
    if (!token) return;
    try {
      const updated = await roomsApi.updateTeamPolicy(token, roomId, next);
      setRoom(updated);
    } catch (err) {
      if (err instanceof ApiError) setError(errorText(err, '좌석 순서를 바꾸지 못했어요'));
    }
  }

  async function handleAbort() {
    if (!token) return;
    if (
      !window.confirm(
        '게임을 강제로 종료할까요? 봇과 하던 이 판은 기록 없이 끝납니다.',
      )
    ) {
      return;
    }
    try {
      await roomsApi.abort(token, roomId);
    } catch (err) {
      if (err instanceof ApiError) setError(errorText(err, '게임을 끝내지 못했어요'));
      return;
    }
    // 종료 알림(방 메타 소켓)은 판이 막 열려 구독이 붙기 전이면 지나가 버린다 — 성공했으면 방 상태를 한 번 직접 읽어 맞춘다.
    // 알림이 먼저 왔으면 같은 상태를 다시 넣을 뿐이다. 실패는 조용히 넘긴다(다음 알림·재동기화에 맡긴다).
    const requested = roomId;
    try {
      const r = await roomsApi.get(token, requested);
      if (roomIdRef.current === requested && roomRef.current?.status === 'IN_GAME' && r.status !== 'IN_GAME') {
        applyRoomMeta(r);
      }
    } catch {
      // 무시
    }
  }

  const iAmHost = !!(room && user && room.hostId === user.userId);
  // D-106 정정 — 좌석 정책은 게임 중립(RANDOM 은 좌석 순서를 섞을 뿐)이라 숨기지 않는다.
  // 팀이 있는 게임에서만 "팀 배정"으로 부른다.
  // D-176 — 팀전을 고를 수 있는 게임(TEAM_MODE)은 팀전일 때 "팀 배정"이다(좌석 0·2 대 1·3).
  const seatPolicyLabel =
    roomOptions?.includes('TEAMS') || room?.options?.TEAM_MODE === 'TEAMS_2V2' ? '팀 배정' : '좌석 순서';
  // D-135 — 방장 강제 종료는 게임판 머리 줄에서, 방장 말고 모두 봇인 판만(서버도 같은 조건 — HUMAN_PLAYERS_PRESENT). 강제 종료는
  // 기록을 남기지 않아 사람 판에서는 판 깨기가 된다. 예전 대기실 셸의 버튼은 게임 중에 셸이 그려지지 않아 보인 적이 없었다.
  const canAbortGame =
    !!room &&
    !!user &&
    iAmHost &&
    room.status === 'IN_GAME' &&
    room.playerIds.includes(user.userId) &&
    room.playerIds.every((uid, seat) => uid === user.userId || (room.botSeats ?? []).includes(seat));
  const onAbort = canAbortGame ? handleAbort : undefined;

  // D-162 — 방장이 게임 중 끊긴 사람을 내보낸다(바로 탈주 처리 — 기록은 3분 유예가 끝났을 때와 같다). 티츄는 탈주가 곧 판 끝이라 알린다.
  async function handleKick(userId: number) {
    if (!token || !room) return;
    const name = usernames[userId] ?? `#${userId}`;
    const tichu = room.gameType === 'TICHU';
    const message = tichu
      ? `${name}님을 내보낼까요? 티츄는 팀전이라 이 판이 끝나요(상대 팀 승리). ${name}님은 탈주로 기록돼요.`
      : `${name}님을 내보낼까요? 탈주로 기록되고 남은 사람끼리 계속해요.`;
    if (!window.confirm(message)) return;
    try {
      await roomsApi.kick(token, roomId, userId);
    } catch (err) {
      if (!(err instanceof ApiError)) {
        showToast('내보내지 못했어요 — 다시 눌러 주세요', 'error');
        return;
      }
      showToast(
        err.code === 'PLAYER_CONNECTED' ? `${name}님이 다시 연결됐어요 — 내보내지 않았어요` : errorText(err, '내보내지 못했어요'),
        'error',
      );
    }
  }
  const onKick = iAmHost && !iAmSpectator ? handleKick : undefined;

  // D-143 — 친구와 하기 대기실은 [준비] 없이 방장이 시작한다. 사람이 게임 최소 인원 이상이면 켜진다(정원이 다 차도 저절로 시작하지 않는다 —
  // 서버도 같은 조건, room_start_now.lua). 최소 인원을 모르면(카탈로그 실패) 켜 두고 서버가 판단한다.
  // D-161 — 준비는 방장 아닌 사람(봇 제외)만 센다. 방장은 시작 버튼이 곧 준비다.
  const guests = room ? room.playerIds.filter((id, seat) => id !== room.hostId && !(room.botSeats ?? []).includes(seat)) : [];
  const readyGuests = room ? guests.filter((id) => (room.readyUserIds ?? []).includes(id)).length : 0;
  const allGuestsReady = guests.length > 0 && readyGuests === guests.length;
  const iAmReady = !!(room && user && (room.readyUserIds ?? []).includes(user.userId));
  // D-225 → D-363 — 시작 인원은 서버가 방 옵션으로 정한 값(방 응답 `minCapacity` = `playersToStart` — 2:2 팀전이면 4)을 그대로 쓴다.
  // 화면이 옵션으로 다시 셈하지 않는다. 옛 서버라 없으면 게임 최소 인원.
  const startMin = room?.minCapacity ?? minPlayers ?? 1;
  const startMinKnown = room?.minCapacity != null || minPlayers !== null;
  // D-290 — 대기실 봇(방장만 한 명씩 앉히고 뺀다). 판돈 방은 봇 금지(D-81).
  const emptySeats = room ? room.capacity - room.playerIds.length : 0;
  const stakedRoom = !!room && (room.stake ?? 0) > 0;
  const canStart = !!room && room.status === 'WAITING' && room.playerCount >= startMin;

  // D-121 → D-154 — 튜토리얼(게임 소개)은 대기실 "게임 방법" 버튼으로만 연다. 방을 만들거나 처음 들어와도 저절로 띄우지 않는다
  // (사용자 결정 — 방 만들 때마다 소개가 가렸다). 열람 기록은 그대로 남긴다(사용자가 닫을 때 — LazyTutorialDialog).
  // D-363 — 튜토리얼 내용은 따로 받는 조각이다. 여기서는 "있나"만 동기로 안다.
  const withTutorial = hasTutorial(room?.gameType);
  const waiting = room?.status === 'WAITING';
  const [tutorialOpen, setTutorialOpen] = useState(false);
  // 연 채로 게임이 시작되면 기록 없이 닫는다 — 리매치로 대기실에 돌아와도 다시 열려 있지 않게.
  useEffect(() => {
    if (!waiting) setTutorialOpen(false);
  }, [waiting]);

  // 게임판·튜토리얼은 따로 받는 조각이다(gameTables·gameTutorials) — 방에 들어오면 그 게임의 것을 미리 받아, 시작하거나 "게임 방법"을
  // 열 때 기다리지 않게 한다.
  const gameType = room?.gameType;
  useEffect(() => {
    if (!gameType) return;
    preloadGameTable(gameType);
    preloadTutorial(gameType);
  }, [gameType]);

  // D-372 — 운영자가 올린 효과음 파일은 지금 방 게임의 칸 → 공용 칸 순서로 고른다. 그 파일들도 미리 받아 둔다.
  useEffect(() => {
    setSfxGame(gameType ?? null);
    return () => setSfxGame(null);
  }, [gameType]);

  // D-388 — 나만의 한마디: 좌석 → userId 표를 등록하고(게임 sink 의 순간이 이 표로 주인공을 찾는다), 앉은 사람이 바뀌거나 판이 시작되면
  // 그 사람들의 한마디를 한 번 물어 미리 받아 둔다. 결과를 쥔 게임판은 얼린 좌석(heldSeats)으로 — 판 끝 뒤 누가 나가도 좌석이 당겨지지 않게.
  const signatureSeats = room
    ? {
        roomId: room.roomId,
        playerIds: heldSeats?.playerIds ?? room.playerIds,
        botSeats: heldSeats?.botSeats ?? room.botSeats ?? [],
        myUserId: user?.userId ?? null,
      }
    : null;
  useSignatureSeats(signatureSeats, token, room?.status ?? null);

  // FR-5 — 관전 안내를 읽어 주는 상태 영역. 영역과 문구를 함께 삽입하면 일부 스크린 리더가 읽지 않으므로 아래 모든 렌더 갈래의 맨
  // 앞 같은 자리에 늘 둔다 — 첫 입장 응답 전 로딩 화면부터 같은 DOM 노드가 유지되고 문구만 들어간다. 보이는 안내 카드
  // (SpectateNotice)는 상태 영역이 아니다(같은 문구가 두 번 읽히지 않게 카드 문구는 보조 기술에서 숨긴다).
  const withLiveRegion = (body: ReactNode) => (
    <>
      <p role="status" className="sr-only" data-testid="room-live-status">
        {spectateNotice ? spectateNoticeMessage(spectateNotice) : ''}
      </p>
      {body}
      {countdownEndsAt !== null && <StartCountdown endsAt={countdownEndsAt} />}
      {rating.change && <MatchRatingCard change={rating.change} onClose={rating.dismiss} />}
    </>
  );

  if (joinBlock) {
    return withLiveRegion(
      <JoinBlockedPanel kind={joinBlock} onSpectate={handleSpectate} spectating={spectating} />,
    );
  }
  if (error) {
    return withLiveRegion(
      <div className="app-shell flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
        <Card className="w-full max-w-sm">
          <CardContent className="flex flex-col gap-4 pt-6">
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
            <Button asChild variant="outline">
              <Link to="/games">← 메인으로</Link>
            </Button>
          </CardContent>
        </Card>
      </div>,
    );
  }
  if (!room || !user) {
    return withLiveRegion(
      <div className="app-shell flex min-h-screen items-center justify-center bg-background text-muted-foreground">
        방 정보 불러오는 중...
      </div>,
    );
  }

  // D-133 결정 A — 아래 세 분기(스컬킹·원카드 게임판, 티츄 게임판, 대기실·종료 셸) 모두의 맨 위. 진행 중 방은 셸 없이 게임판을 바로 그린다.
  const notice = spectateNotice && (
    <SpectateNotice kind={spectateNotice} onClose={() => setSpectateNotice(null)} />
  );

  // IN_GAME — 게임판은 레거시 레이아웃이라 .app-shell 밖이다.
  // D-103: 게임 분기는 **이 한 곳**뿐이다. 각 게임판이 자기 소켓·sink 를 소유하므로
  // 다른 게임의 코드 경로는 실행조차 되지 않는다.
  // D-120: 종료 화면을 가진 게임(스컬킹·원카드 …)은 이 세션에서 본 IN_GAME→FINISHED 직후에도
  // 게임판을 유지한다(위 boardHeld). D-240 — 티츄도 같다(아래 티츄 분기).
  // D-153 — 판이 끝나 대기실로 돌아온 방도 이 세션이 전이를 봤으면 결과 화면을 유지한다(세 게임 모두). [대기실로]가 유지를 푼다.
  const backInWaiting = boardHeld && room.status === 'WAITING';
  const roomFinished = room.status === 'FINISHED' || backInWaiting;
  const onBackToRoom = backInWaiting
    ? () => {
        // D-368 — 끝까지 마친 판으로 센다(관전하던 사람은 얼린 좌석에 없다 — 세지 않는다).
        if (heldSeats && supportCountedRef.current !== heldSeats && heldSeats.playerIds.includes(user.userId)) {
          supportCountedRef.current = heldSeats;
          setSupportCard(recordCompletedMatch(browserSupportStorage(), Date.now()));
        }
        setHeldSeats(null);
      }
    : undefined;
  // D-122 — 유지된 게임판은 얼린 좌석 목록으로 그린다. 게임 중에는 라이브 메타 그대로. D-153 — 관전하다 자동으로 앉은 사람은 유지된
  // 게임판에서는 관전자 그대로다(얼린 좌석에 없다).
  const seats: HeldSeats =
    boardHeld && roomFinished && heldSeats
      ? heldSeats
      : { playerIds: room.playerIds, botSeats: room.botSeats ?? [] };
  const boardSpectator = boardHeld && heldSeats ? !heldSeats.playerIds.includes(user.userId) : iAmSpectator;
  if (
    BOARD_HELD_GAMES.has(room.gameType) &&
    (room.status === 'IN_GAME' || (boardHeld && roomFinished))
  ) {
    // D-166 — 좌석 이름 옆 계급 아이콘(봇·게스트 제외).
    const tiers = playerTiers(seats.playerIds, seats.botSeats, usernames, records);
    const board = {
      roomId: room.roomId,
      playerIds: seats.playerIds,
      myUserId: user.userId,
      spectator: boardSpectator,
      botSeats: seats.botSeats,
      usernames,
      turnSeconds: room.turnSeconds ?? 0,
      spectatorCount: (room.spectatorIds ?? []).length,
      onExit: handleLeave,
      onAbort,
      onKick,
      tiers,
      practice: room.fillWithBots ?? false,
      roomFinished,
      onBackToRoom,
    };
    return withLiveRegion(
      <main className="room-page game-surface">
        {notice}
        <Suspense key={boardGen} fallback={<TableLoading />}>
          {room.gameType === 'ONE_CARD' ? (
            <OneCardTable
              {...board}
              raceButtonSize={room.raceButtonSize}
              raceButtonVisibility={room.raceButtonVisibility}
            />
          ) : room.gameType === 'YACHT' ? (
            <YachtTable {...board} />
          ) : room.gameType === 'OMOK' ? (
            <OmokTable {...board} />
          ) : room.gameType === 'CLOUD_ROUTE' ? (
            <CloudRouteTable {...board} />
          ) : room.gameType === 'ARTILLERY' ? (
            <ArtilleryTable {...board} />
          ) : room.gameType === 'DAMBADUK' ? (
            <DambadukTable {...board} />
          ) : room.gameType === 'STAR_SQUARE' ? (
            <StarSquareTable {...board} />
          ) : room.gameType === 'WORD_TEMP' ? (
            <WordTempTable {...board} />
          ) : room.gameType === 'YUT_MADANG' ? (
            <YutMadangTable {...board} />
          ) : (
            <SkullKingTable {...board} />
          )}
        </Suspense>
      </main>,
    );
  }

  // D-240 — 티츄도 전이를 본 게임판은 FINISHED(봇 판·탈주·강제 종료)·대기실 복귀 뒤에도 유지하고 `roomFinished` 를 넘긴다.
  if (room.status === 'IN_GAME' || (room.gameType === 'TICHU' && boardHeld && roomFinished)) {
    return withLiveRegion(
      <main className="room-page game-surface">
        {notice}
        <Suspense key={boardGen} fallback={<TableLoading />}>
          <GameTable
            roomId={room.roomId}
            playerIds={seats.playerIds}
            myUserId={user.userId}
            spectator={boardSpectator}
            botSeats={seats.botSeats}
            fillWithBots={room.fillWithBots ?? false}
            turnSeconds={room.turnSeconds ?? 0}
            stake={room.stake ?? 0}
            spectatorCount={(room.spectatorIds ?? []).length}
            usernames={usernames}
            isHost={iAmHost}
            onExit={handleLeave}
            onAbort={onAbort}
            onKick={onKick}
            tiers={playerTiers(seats.playerIds, seats.botSeats, usernames, records)}
            roomFinished={roomFinished}
            onBackToRoom={onBackToRoom}
          />
        </Suspense>
      </main>,
    );
  }

  // D-161 — 준비 수(표시만). D-272 — 시작 줄 문구 위에 붙는다. D-362 — 시작 칸의 큰 글자.
  const readyLine = guests.length > 0 && (
    <p className="m-0 break-keep break-words font-display text-[19px] leading-[1.2] text-foreground lg:text-[26px]" data-testid="ready-count">
      준비 {readyGuests}/{guests.length}
      {allGuestsReady && <span className="text-[15px] lg:text-lg"> — 모두 준비됐어요</span>}
    </p>
  );

  // D-290 — 대기실 봇은 방장이 한 명씩. D-362 — [＋ 봇 추가]는 빈자리 칸 안으로 옮긴다(자리가 있고 판돈 방이 아닐 때). 자리가 없거나 판돈
  // 방이면 예전처럼 "참가자" 머리 줄에 잠긴 채 남는다 — 버튼은 늘 하나다(정원은 아래 "최대 인원"으로 늘린다).
  const canAddBots = iAmPlayer && iAmHost;
  const botInSeat = canAddBots && emptySeats > 0 && !stakedRoom;
  const addBotButton = (
    <Button
      type="button"
      variant="outline"
      className="h-11 shrink-0 px-3.5 text-[15px]"
      onClick={handleAddBot}
      disabled={botsPending || stakedRoom || emptySeats <= 0}
    >
      ＋ 봇 추가
    </Button>
  );
  const spectatorCount = (room.spectatorIds ?? []).length;
  // 시작 칸 — 앉은 사람은 시작 줄, 관전자는 준비 수만(준비할 손님이 있을 때).
  const showStart = iAmPlayer || guests.length > 0;

  // D-362 — 대기실 B2(시안 B2-room): 머리 카드(스티커 아이콘·방 이름·버튼 셋) → 참가자 스티커 + 빈자리 칸 → 설정 카드 | 시작 칸. 넓은
  // 화면(lg)은 설정 왼쪽·시작 오른쪽 두 칸, 휴대폰은 한 줄로 쌓고 시작 칸이 화면 아래에 붙어 따라온다(sticky — 칸이 페이지 틀의 직계라
  // 참가자가 길어도 따라온다). 꼴은 styles/app-pop.css 와 tailwind 토큰(B2 팔레트), 게임판에는 닿지 않는다.
  return withLiveRegion(
    <div className="room-wait app-shell min-h-screen bg-background text-foreground">
      {notice}
      <div className="mx-auto flex max-w-[1080px] flex-col gap-3.5 px-4 pb-6 pt-3.5 md:gap-5 md:px-8 md:pt-6 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-x-6 lg:gap-y-5">
        <header className="flex flex-col gap-2.5 rounded-[22px] border-2 border-line bg-card px-3 pb-3.5 pt-2.5 text-card-foreground shadow-lift-lg md:flex-row md:items-center md:gap-4 md:rounded-3xl md:px-5 md:pb-[18px] md:pt-4 lg:col-span-2">
          <div className="flex min-w-0 flex-1 items-center gap-3 md:gap-4">
            <GameIcon gameId={room.gameType} size={68} className={`${ICON_STICKER} h-12 w-12 md:h-[68px] md:w-[68px]`} />
            <div className="min-w-0">
              <h1 className="m-0 line-clamp-2 break-words font-display text-[26px] leading-[1.15] md:text-[34px]">{room.name}</h1>
              <p className="m-0 mt-0.5 text-sm font-bold leading-snug md:mt-1 md:text-base">
                {gameName ?? room.gameType} · {ROOM_STATUS_LABEL[room.status] ?? room.status} · {room.playerCount}/
                {room.capacity}
                {spectatorCount > 0 && ` · 관전 ${spectatorCount}`}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 md:w-[400px] md:shrink-0 md:gap-2.5">
            {withTutorial && (
              <Button type="button" variant="outline" className={HEAD_BUTTON} onClick={() => setTutorialOpen(true)}>
                <HelpCircle aria-hidden className={HEAD_ICON} />
                게임 방법
              </Button>
            )}
            {/* D-133 — 초대는 시작 전에만(시작하면 자리가 없다). 방 주소 그대로를 공유·복사한다. 정원이 다 찼으면(봇 자리
                포함 — 봇은 자리를 비켜 주지 않는다) 받은 친구는 관전으로 들어오므로 설명을 그렇게 바꾼다. D-146 — 버튼 줄로. */}
            {room.status === 'WAITING' && (
              <InviteLinkButton
                roomId={room.roomId}
                roomName={room.name}
                gameName={gameName ?? room.gameType}
                full={room.playerCount >= room.capacity}
                className={HEAD_BUTTON}
                iconClassName={HEAD_ICON}
              />
            )}
            <Button type="button" variant="outline" className={HEAD_BUTTON} onClick={handleLeave}>
              <LogOut aria-hidden className={HEAD_ICON} />
              나가기
            </Button>
          </div>
        </header>

        {iAmSpectator && (
          <Alert className="rounded-[18px] border-2 border-line bg-row px-3.5 py-2.5 lg:col-span-2">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2 font-bold">
              <span>관전 중 — 본인 손패는 표시되지 않습니다.</span>
              {/* D-137 — 대기실에 빈자리가 있으면 관전자가 앉는다(꽉 찬 방 링크로 관전하게 된 친구). */}
              {room.status === 'WAITING' && room.playerCount < room.capacity && (
                <Button type="button" className="h-11 px-4 text-base" onClick={handleSit} disabled={sitPending}>
                  자리에 앉기
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}

        {room.status === 'WAITING' && (
          <>
            {/* D-272 — 머리 줄 하나: "참가자 N/정원"(D-362 — 숫자 알약). [＋ 봇 추가]는 빈자리 칸 안, 자리가 없거나 판돈 방이면 여기 오른쪽. */}
            <div className="flex flex-col gap-2 md:gap-3 lg:col-span-2">
              <div className="flex min-h-11 flex-wrap items-center gap-2">
                <h2 className="m-0 inline-flex items-center gap-2 font-display text-xl leading-none md:text-2xl">
                  참가자{' '}
                  <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-line bg-card px-2 font-sans text-[12.5px] font-bold leading-none text-card-foreground">
                    {room.playerCount}/{room.capacity}
                  </span>
                </h2>
                <span aria-hidden className="hidden flex-1 border-t-2 border-dashed border-muted-foreground/60 md:block" />
                {canAddBots && !botInSeat && (
                  <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 md:ml-0">
                    {stakedRoom && (
                      <span className="text-xs font-bold text-muted-foreground">판돈 방에는 봇을 앉힐 수 없어요</span>
                    )}
                    {addBotButton}
                  </div>
                )}
              </div>

              {/* D-146 — 목록 줄 대신 카드(아바타·이름·봇/준비·이 방 게임의 계급·전적). D-272 — 휴대폰은 가로 배치 카드 2열, 방장은 카드 맨 위
                  띠. D-362 — 스티커(자리 순서로 파스텔 셋을 돌려 쓴다) + 끝에 빈자리 칸, 넓으면 3열·lg 4열 세로 카드. 좌우 여백 10px 은 방장
                  리본이 카드 밖으로 나오는 몫. */}
              <ul
                aria-label="참가자"
                className="m-0 grid list-none grid-cols-2 gap-x-3.5 gap-y-3 px-2.5 py-0 sm:grid-cols-3 lg:grid-cols-4 lg:gap-[22px]"
              >
                {room.playerIds.map((id, seat) => {
                  const isBot = (room.botSeats ?? []).includes(seat);
                  return (
                    <ParticipantCard
                      key={id}
                      userId={id}
                      username={usernames[id] ?? `#${id}`}
                      host={id === room.hostId}
                      bot={isBot}
                      record={records[id]}
                      versusMe={id === user.userId || isBot ? undefined : versus[id]}
                      ready={(room.readyUserIds ?? []).includes(id)}
                      // D-290 — 방장만: 봇은 빼고 사람은 내보낸다(자기 카드에는 없다).
                      onRemove={
                        canAddBots && id !== user.userId
                          ? () => (isBot ? handleRemoveBot(id) : handleLobbyKick(id))
                          : undefined
                      }
                      removePending={botsPending}
                      fresh={freshIds.includes(id)}
                      tone={((seat % 3) + 1) as 1 | 2 | 3}
                    />
                  );
                })}
                {emptySeats > 0 && (
                  <li
                    aria-label={`빈자리 ${emptySeats}`}
                    className="flex min-h-24 min-w-0 flex-col items-center justify-center gap-1 rounded-[20px] border-[2.5px] border-dashed border-muted-foreground px-2.5 pb-2.5 pt-1.5 lg:min-h-[236px] lg:gap-3"
                  >
                    <span
                      aria-hidden
                      className="hidden h-[72px] w-[72px] items-center justify-center rounded-full border-2 border-dashed border-muted-foreground text-muted-foreground lg:flex"
                    >
                      <Plus className="h-7 w-7" strokeWidth={2.2} />
                    </span>
                    <span aria-hidden className="font-display text-[15px] leading-tight text-muted-foreground lg:text-lg">
                      빈자리 {emptySeats}
                    </span>
                    {botInSeat && addBotButton}
                  </li>
                )}
              </ul>
            </div>

            {/* D-272 — 좌석 정책과 게임 설정은 한 묶음: "이름 왼쪽 · 고르는 것 오른쪽" 한 줄씩(D-362 — 좌석 정책도 설정 칸의 첫 줄, 줄 사이 점선). */}
            {/* 손님은 값 요약 두세 줄이라 넓은 화면에서 옆 시작 칸 높이로 늘이지 않는다(빈 카드가 크게 남았다). */}
            <Card
              className={`px-3.5 pb-1.5 pt-1 lg:pb-2 lg:pt-1.5${showStart ? '' : ' lg:col-span-2'}${iAmHost ? '' : ' lg:self-start'}`}
            >
              <RoomSettingsPanel
                room={room}
                game={gameMeta}
                canEdit={iAmHost}
                onChange={handleSettingsChange}
                pending={settingsPending}
                seatPolicy={
                  roomOptions !== null
                    ? { label: seatPolicyLabel, value: room.teamPolicy, onChange: handleTeamPolicyChange }
                    : undefined
                }
              />
            </Card>

            {/* D-161 — 준비는 표시만 한다. 방장은 준비와 상관없이 시작하고, 다 준비되면 시작 버튼을 알린다. D-272 — 준비 수는 시작 줄
                문구 위에 붙인다(관전자에게는 그 줄만). D-362 — 시작 칸: 휴대폰은 화면 아래에 붙어 따라오는 줄, 넓은 화면은 오른쪽 칸. */}
            {showStart && (
              <Card
                className={`sticky bottom-3 z-10 bg-row px-3.5 pb-3 pt-2 lg:static lg:flex lg:flex-col lg:justify-center lg:px-[22px] lg:pb-[26px] lg:pt-[22px]${iAmHost ? '' : ' lg:self-start'}`}
              >
                {!iAmPlayer && readyLine}
                {/* D-174 — 시작 줄: 안내 문구는 왼쪽, 버튼(방장 [N명으로 시작] / 손님 [준비])은 같은 줄 오른쪽(lg 는 위아래). */}
                {iAmPlayer && (
                  <div
                    data-testid="start-row"
                    className="flex items-center justify-between gap-2.5 lg:flex-col lg:items-stretch lg:gap-3.5"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5 lg:items-center lg:gap-1 lg:text-center">
                      <SeatDots filled={room.playerCount} capacity={room.capacity} />
                      {readyLine}
                      <p className="m-0 break-keep break-words text-[13px] font-bold leading-snug text-muted-foreground lg:text-[15px]">
                        {iAmHost
                          ? canStart || !startMinKnown
                            ? `지금 ${room.playerCount}명 · 최대 ${room.capacity}명`
                            : `${startMin}명 이상 모이면 시작할 수 있어요 (지금 ${room.playerCount}명 · 최대 ${room.capacity}명)`
                          : `방장이 시작하면 게임이 시작돼요 (지금 ${room.playerCount}명 · 최대 ${room.capacity}명)`}
                      </p>
                    </div>
                    {iAmHost ? (
                      <Button
                        type="button"
                        variant="pop"
                        className={`${START_BUTTON}${allGuestsReady && canStart ? ' ring-2 ring-emerald-500 ring-offset-2 ring-offset-row' : ''}`}
                        onClick={handleStartNow}
                        disabled={!canStart || startPending}
                      >
                        <Play aria-hidden className="fill-current" />
                        {countdownEndsAt !== null && startPending ? '곧 시작…' : `${room.playerCount}명으로 시작`}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        className={START_BUTTON}
                        variant={iAmReady ? 'outline' : 'pop'}
                        onClick={() => handleReady(!iAmReady)}
                        disabled={readyPending}
                      >
                        {iAmReady ? '준비 취소' : '준비'}
                      </Button>
                    )}
                  </div>
                )}
              </Card>
            )}

            {/* D-368 — 판을 끝까지 마치고 돌아온 사람에게만 대기실 아래쪽 한 줄(시작 줄을 밀어내지 않는 자리). 관전자에게는 없다. */}
            {supportCard && iAmPlayer && (
              <SupportCard
                className="lg:col-span-2"
                onOpen={() => {
                  setSupportCard(false);
                  setSupportOpen(true);
                }}
                onLater={() => {
                  snoozeSupport(browserSupportStorage(), Date.now());
                  setSupportCard(false);
                }}
              />
            )}
          </>
        )}

        {room.status === 'FINISHED' && (
          <Card className="lg:col-span-2">
            <CardContent className="pt-6 text-muted-foreground">
              게임이 종료되었습니다.
            </CardContent>
          </Card>
        )}
      </div>

      <LazyTutorialDialog gameId={room.gameType} open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
      <SupportDialog open={supportOpen} onClose={() => setSupportOpen(false)} />
    </div>,
  );
}
