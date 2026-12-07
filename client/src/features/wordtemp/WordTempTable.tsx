import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Tier } from '@/api/users';
import { GameIcon } from '@/components/GameIcon';
import { GameMenu } from '@/components/GameMenu';
import { ReconnectBanner } from '@/components/ReconnectBanner';
import { ErrorNotice } from '@/components/notice/FloatingNotice';
import { useAuthStore } from '@/features/auth/authStore';
import { RoomChat } from '@/features/chat/RoomChat';
import { useRoomChatStore } from '@/features/chat/roomChatStore';
import { useSeatChatLines } from '@/features/chat/useSeatChatLines';
import { playTableSfx } from '@/features/sound/tableSfx';
import { useSfx } from '@/features/sound/useSfx';
import { useTurnTitleAlert } from '@/features/notify/useTurnTitleAlert';
import { useCardAnimStore } from '@/features/theme/cardAnimStore';
import { TutorialDialog } from '@/features/tutorial/TutorialDialog';
import { useTutorialGate } from '@/features/tutorial/useTutorialGate';
import { useStompRoom } from '@/ws/useStompRoom';
import { HintBoard } from './HintBoard';
import { SeatStrip } from './SeatStrip';
import { finalCountActive, finalCountKey, useFinalCount, useRemaining } from './WordTempFinalCount';
import { WordTempMatchEnd } from './WordTempMatchEnd';
import { AUTO_SUBMIT_LEAD_MS, AttemptResultPanel, GuessPanel, SetterPanel, TurnEndPanel, WordPicker } from './WordTempPanels';
import { clockText, guessPointsOf, setterPointsOf } from './wordTempMath';
import { wordTempRoomSink } from './wordTempRoomSink';
import {
  SEND_GUARD_MS,
  attemptPassed,
  flagKey,
  floorOf,
  iAmPlaying,
  iAmSeatedLive,
  iAmSetter,
  scoringInProgress,
  useWordTempStore,
} from './wordTempStore';
import { WORD_TEMP_TOKENS_CLASS } from './wordTempTheme';
import { WORD_TEMP_TUTORIAL } from './tutorial/wordTempTutorial';

/** `BUSY` 뒤 다시 보내기까지(ms) — 방 락이 풀릴 틈. */
export const BUSY_RETRY_DELAY_MS = 150;
/**
 * 첫 판을 아직 못 받았을 때 다시 청하는 간격(ms)과 횟수 — <b>안전망</b>이다. 방이 막 시작돼 서버가 상태를 쓰기 전에 첫 resync 가 닿으면 판이
 * 비는데, 서버가 상태를 저장한 뒤 `WORD_SELECT_STARTED` 를 방송해(D-319) 그 프레임이 다시 받게 한다. 그 프레임을 놓쳤을 때(구독 전에
 * 지나갔고 resync 는 실패)만 여기가 돈다 — 몇 번만 하고 그친다.
 */
export const LOAD_RETRY_MS = 1500;
export const LOAD_RETRY_MAX = 4;
/** 남은 시간이 이 아래면 시계가 재촉한다(초). */
const CLOCK_WARN_SEC = 10;
/** 알림 진동(ms) — 다른 게임의 "내 차례"와 같은 값. iOS 는 진동이 없다 — 알림은 소리와 화면만으로 서야 한다(진동은 덤). */
const ALERT_VIBRATE_MS = 120;

interface Props {
  roomId: string;
  playerIds: number[];
  myUserId: number;
  spectator?: boolean;
  botSeats?: number[];
  usernames?: Record<number, string>;
  turnSeconds?: number;
  spectatorCount?: number;
  onExit?: () => void;
  practice?: boolean;
  onAbort?: () => void;
  /** D-120 — 방은 끝났는데 이 세션이 종료 전이를 봐서 게임판을 유지하는 중. 입력을 숨긴다. */
  roomFinished?: boolean;
  /** D-153 — 판이 끝나 방이 대기실로 돌아왔다. [대기실로]가 부른다. */
  onBackToRoom?: () => void;
  /** D-162 — 방장만: 끊긴 사람을 내보낸다. */
  onKick?: (userId: number) => void;
  tiers?: Record<number, Tier>;
}

const CLOCK_LABEL: Record<string, string> = {
  WORD_SELECT: '고르기',
  HINT: '힌트',
  GUESS: '추리',
  ATTEMPT_RESULT: '결과',
  TURN_END: '다음',
};

/**
 * 낱말 온도 게임판 조립 루트(D-319, `docs/rules-wordtemp.md`). 다른 게임판처럼 자기 소켓을 소유하고 자기 sink 를 주입한다(D-103).
 *
 * <p>화면은 위에서 아래로: 머리 줄(라운드·단계 시계, 붙박이) → 좌석 띠(누가 출제자인지·누가 냈는지) → 차수 알약 → (결과 보기·차례 끝이면
 * 차수 결과·정답 공개 — 힌트 판보다 먼저, D-327) → <b>온도계 판</b>(모두에게 공개된 힌트와 온도) → 내 칸(낱말 고르기 / 출제자: 정답·입력 /
 * 추리자: 답 입력). 입력란이 공개 힌트 바로 아래라 휴대폰 자판이 올라와도 힌트와 시계가 같이 보인다. 넓은 화면(17 의 900px 블록)은 힌트 판이
 * 왼쪽 칸, 결과·내 칸이 오른쪽 칸이다.
 *
 * <p><b>비밀</b> — 출제자의 힌트·온도, 남의 후보, 공개 전 답은 서버가 보내지 않는다. 화면도 한 번 더 지킨다: 출제자 칸은 내가 출제자일 때만
 * 그리고, 관전자·빠진 좌석에게는 입력 칸이 없다.
 */
export function WordTempTable({
  roomId,
  playerIds,
  myUserId,
  spectator = false,
  botSeats = [],
  usernames = {},
  spectatorCount = 0,
  onExit,
  onAbort,
  practice = false,
  roomFinished = false,
  onBackToRoom,
  onKick,
  tiers = {},
}: Props) {
  const token = useAuthStore((st) => st.token);
  const mySeat = spectator ? -1 : playerIds.indexOf(myUserId);
  // 스토어가 내 좌석을 알아야 본인 큐를 내 것으로 읽는다 — 첫 스냅샷 전에(레이아웃 단계에서) 알린다
  useLayoutEffect(() => {
    useWordTempStore.getState().setMySeat(mySeat);
  }, [mySeat]);
  const { connected, sendAction, sendChat, chatPanelOpenRef, requestResync } = useStompRoom(
    roomId,
    token,
    wordTempRoomSink,
  );
  const [chatOpen, setChatOpen] = useState(false);
  // D-337 — "온도가 이상해요" 고르는 모드(⋮ 메뉴). 켜져 있을 때만 힌트 줄마다 [이상해요] 가 보인다.
  const [flagMode, setFlagMode] = useState(false);
  const { muted, toggleMute, playChime } = useSfx();
  const chatLines = useSeatChatLines(playerIds);
  const chatUnread = useRoomChatStore((st) => st.unreadCount);
  const rules = useTutorialGate(WORD_TEMP_TUTORIAL.seenKey, false);
  // 연출(수은주·방울·축하)은 앱의 연출 설정을 따른다 — 꺼져 있으면 `wt-anim` 이 없어 CSS 애니메이션이 돌지 않는다. 소리는 음소거만 따른다.
  const animate = useCardAnimStore((st) => st.enabled);

  const s = useWordTempStore();
  const remaining = useRemaining(roomFinished || s.result ? null : s.clock);

  // 첫 판이 올 때까지 다시 청한다(위 LOAD_RETRY_MS 주석). 받으면 멈춘다.
  const loading = s.phase === null && !roomFinished;
  const [loadTries, setLoadTries] = useState(0);
  useEffect(() => {
    if (!loading || loadTries >= LOAD_RETRY_MAX) return;
    const t = window.setTimeout(() => {
      requestResync();
      setLoadTries((n) => n + 1);
    }, LOAD_RETRY_MS);
    return () => window.clearTimeout(t);
  }, [loading, loadTries, requestResync]);

  const resyncNonce = s.resyncNonce;
  useEffect(() => {
    if (resyncNonce > 0) requestResync();
  }, [resyncNonce, requestResync]);

  // BUSY(방 락 경합) — 보낸 것을 한 번만 다시 보낸다(sink 가 신호를 올린다).
  const retryNonce = s.retryNonce;
  useEffect(() => {
    if (retryNonce === 0) return;
    // 자동 제출의 재전송은 간격을 흩뜨린다 — 같은 순간에 부딪친 추리자들이 같은 간격으로 다시 부딪치지 않게(D-327 덧붙임).
    const auto = useWordTempStore.getState().sending?.auto === true;
    const delay = auto ? 30 + Math.floor(Math.random() * 170) : BUSY_RETRY_DELAY_MS;
    const t = window.setTimeout(() => {
      const sent = useWordTempStore.getState().sending;
      if (sent) sendAction(sent.action);
    }, delay);
    return () => window.clearTimeout(t);
  }, [retryNonce, sendAction]);

  // 보낸 것에 소식이 없으면(반쯤 끊긴 망) 막음을 풀고 판을 다시 받는다.
  const sendingId = s.sending?.id;
  useEffect(() => {
    if (sendingId === undefined) return;
    const t = window.setTimeout(() => {
      const st = useWordTempStore.getState();
      if (st.sending?.id !== sendingId) return;
      st.clearSending(sendingId);
      requestResync();
    }, SEND_GUARD_MS);
    return () => window.clearTimeout(t);
  }, [sendingId, requestResync]);

  /** 액션 하나를 보낸다. 응답을 기다리는 동안에는 또 보내지 않는다. `auto` = 화면이 스스로 낸 답(거절되면 문구 없이 패스 — D-327). */
  const send = useCallback(
    (action: Record<string, unknown>, auto = false): boolean => {
      const st = useWordTempStore.getState();
      if (st.sending) return false;
      if (!sendAction(action)) {
        // 자동 제출이 끊김에 막혔으면 조용히 둔다 — 곧 마감이고 서버가 패스로 센다.
        if (!auto) st.setError('연결이 끊겨 보내지 못했어요. 잠시 뒤 다시 해 주세요.');
        return false;
      }
      st.noteSent(action, auto);
      playTableSfx('temp.send');
      return true;
    },
    [sendAction],
  );

  const nameOf = useCallback(
    (seat: number) => {
      const uid = playerIds[seat];
      if (botSeats.includes(seat)) return usernames[uid] ?? `봇 ${seat}`;
      return usernames[uid] ?? `#${uid ?? seat}`;
    },
    [playerIds, botSeats, usernames],
  );

  // 나가기 확인은 "지금 진행 중인 판에 살아 앉아 있는가"로 묻는다 — 결과 유무와 상관없이(D-327). 방은 게임 중인데 화면에 지난 판의 결과가
  // 남아 있으면(다음 판이 이미 시작됐다) 결과 화면의 [메인으로]가 곧 탈주였다. 정본 수정은 RoomPage 가 새 판에 게임판을 다시 붙이는 것이고,
  // 이 확인은 그 사이를 지키는 보조 장치다. 방이 끝났으면(roomFinished) 묻지 않는다.
  const seatedLive = iAmSeatedLive(s) && !roomFinished;
  const exit = () => {
    if (!onExit) return;
    if (seatedLive) {
      if (!window.confirm('판 도중에 나가면 최하위가 됩니다. 나갈까요?')) return;
    }
    onExit();
  };

  const playing = iAmPlaying(s) && !roomFinished;
  const setter = iAmSetter(s);
  const setterName = s.setterSeat >= 0 ? nameOf(s.setterSeat) : '';
  const busy = s.sending !== null;
  const inTurn = s.phase === 'HINT' || s.phase === 'GUESS' || s.phase === 'ATTEMPT_RESULT' || s.phase === 'TURN_END';
  const lastAttempt = s.attempts.length ? s.attempts[s.attempts.length - 1] : null;
  const lastSummary = s.history.length ? s.history[s.history.length - 1] : null;

  // [다음으로](D-330) — 결과 보기·정답 공개 동안, 판에 앉은 사람만. 모두 누르면 서버가 바로 넘긴다(봇은 기다리지 않는다).
  // 자동 보냄(auto)으로 보낸다 — 마감과 엇갈려 거절돼도 문구를 띄우지 않고, 여럿이 같이 눌러 BUSY 가 나도 흩뜨려 다시 보낸다.
  const waiting = s.phase === 'ATTEMPT_RESULT' || s.phase === 'TURN_END';
  const skip =
    playing && waiting
      ? {
          pressed: s.skips.includes(mySeat) || s.sending?.action['@action'] === 'SKIP_WAIT',
          count: s.skips.length,
          needed: s.seats.filter((x) => x.alive && !x.bot).length,
          onSkip: () => send({ '@action': 'SKIP_WAIT', turnNo: s.turnNo, attempt: s.attempt, phase: s.phase }, true),
        }
      : undefined;

  // 차례 끝 다음에 무슨 일이 있나 — 출제 순서에서 살아 있는 다음 좌석, 없으면 다음 라운드·판 끝.
  let next = '';
  if (s.phase === 'TURN_END') {
    const at = s.order.indexOf(s.setterSeat);
    const later = at >= 0 ? s.order.slice(at + 1).find((seat) => s.seats[seat]?.alive) : undefined;
    // D-337 — 나를 남처럼 부르지 않는다
    if (later !== undefined) next = later === mySeat ? '다음은 내 차례!' : `다음 출제자는 ${nameOf(later)} 님이에요.`;
    else if (s.round < s.rounds) next = `곧 ${s.round + 1}라운드 — 새 낱말을 골라요.`;
    else next = '곧 결과가 나와요.';
  }

  // 차수 수는 서버가 준 기준 온도의 개수다(D-320 — 5).
  const attemptTotal = s.floors.length || 5;
  const nowFloor = floorOf(s, s.attempt);
  const nowSummary = s.revealed.find((r) => r.attempt === s.attempt);
  // 이번 차수가 기준을 넘겼는가(D-323) — 넘긴 힌트가 채점됐거나 단계 요약이 그렇게 말한다. 넘겼으면 출제자는 더 못 낸다.
  const nowPassed = attemptPassed(s);
  let title = '';
  if (s.phase === 'WORD_SELECT') title = `${s.round}라운드 · 낱말 고르기`;
  else if (s.phase === 'HINT') title = `${setter ? '내' : `${setterName} 님의`} 문제 · ${s.attempt}/${attemptTotal}차 힌트`;
  else if (s.phase === 'GUESS') title = `${setter ? '내' : `${setterName} 님의`} 문제 · ${s.attempt}/${attemptTotal}차 추리`;
  else if (s.phase === 'ATTEMPT_RESULT') title = `${setter ? '내' : `${setterName} 님의`} 문제 · ${s.attempt}/${attemptTotal}차 결과`;
  else if (s.phase === 'TURN_END') title = `${setter ? '내' : `${setterName} 님의`} 문제 · 차례 끝`;

  let status: string;
  if (roomFinished && !s.result) status = '게임이 종료되었습니다.';
  else if (s.result) status = '판이 끝났어요.';
  else if (s.phase === null) status = '판을 불러오는 중…';
  else if (spectator || mySeat < 0) status = '관전 중 — 공개된 것만 보여요';
  else if (!playing) status = '이 판에서 빠졌어요 — 구경만 할 수 있어요';
  else if (s.phase === 'WORD_SELECT') status = s.chosen >= 0 ? '다른 사람이 고르기를 기다려요' : '이번 라운드에 낼 낱말을 골라 주세요';
  // D-337 — 상태 줄은 판·칸이 이미 말한 것(기준 온도·판정)을 되풀이하지 않는다. 보조기기에는 단계가 바뀐 것만 알린다.
  else if (s.phase === 'HINT') status = setter ? (scoringInProgress(s) ? '힌트를 채점하는 중…' : '힌트를 내 주세요') : `${setterName} 님이 힌트를 내고 있어요`;
  else if (s.phase === 'GUESS')
    status = setter
      ? `추리를 기다려요 (${s.guessedSeats.length}/${s.guessSeats.length})`
      : s.myGuess !== null
        ? '모두가 내면 한꺼번에 공개돼요'
        : nowSummary && !nowSummary.floorMet
          ? '기준을 못 넘긴 채 추리 — 힌트와 온도를 보고 맞혀 보세요'
          : '추리 시작 — 정답을 맞혀 보세요';
  else if (s.phase === 'ATTEMPT_RESULT') status = '모두의 추리를 공개했어요';
  // 주인 결정 D2 — 힌트 0개로 힌트 시간이 끝나 차례가 끝났다(추리 없음).
  else if (lastSummary?.turnNo === s.turnNo && lastSummary.reason === 'NO_HINTS') status = '힌트가 없어 차례가 끝났어요 — 정답이 공개됐어요';
  else status = '정답이 공개됐어요';

  const showClock = remaining !== null && s.phase !== null && s.phase !== 'FINISHED';
  const inlineClock = showClock ? clockText(remaining!) : null;
  const warn = showClock && (s.phase === 'HINT' || s.phase === 'GUESS') && remaining! <= CLOCK_WARN_SEC * 1000;

  // 지금 봐야 할 칸을 그 단계에 한 번 화면 안으로 끌어온다(D-327) — 추리할 수 있는 동안(내가 이번 차수 추리자이고 아직 안 냄)은 추리 칸,
  // 결과 보기는 차수 결과, 차례 끝은 정답 공개. 힌트가 많으면 이 칸들이 휴대폰 첫 화면 밖이었고, 결과·정답 공개는 판 위로 옮겼어도 입력하던
  // 사람의 화면은 아래로 내려가 있다. `block: 'nearest'` 라 이미 보이면 움직이지 않고, 머리 줄(붙박이)에 가리지 않게 칸에 scroll-margin 이
  // 있다(29). 포커스는 주지 않는다(자판이 갑자기 올라오지 않게).
  const canGuess = playing && !setter && s.phase === 'GUESS' && s.guessSeats.includes(mySeat) && s.myGuess === null;
  // D-332 — 다른 탭에 가 있는 동안 내가 할 일이 오면 탭 제목이 깜빡인다: 낱말 고르기에서 아직 안 고름, 힌트 단계의 출제자, 추리 단계에서
  // 아직 안 낸 추리자. `playing` 이 관전자·빠진 좌석·끝난 판을 거른다.
  const mustPick = playing && s.phase === 'WORD_SELECT' && s.chosen < 0 && s.seats[mySeat]?.chosen !== true;
  useTurnTitleAlert(mustPick || (playing && s.phase === 'HINT' && setter) || canGuess);
  const live = !s.result && !roomFinished;
  const focusKey = canGuess
    ? `guess:${s.turnNo}:${s.attempt}`
    : live && s.phase === 'ATTEMPT_RESULT'
      ? `result:${s.turnNo}:${s.attempt}`
      : live && s.phase === 'TURN_END'
        ? `end:${s.turnNo}`
        : null;
  const stageRef = useRef<HTMLDivElement>(null);
  const shownKey = useRef<string | null>(null);
  useEffect(() => {
    if (focusKey === null || shownKey.current === focusKey) return;
    shownKey.current = focusKey;
    const selector = focusKey.startsWith('guess') ? '.wt-guess' : focusKey.startsWith('result') ? '.wt-result' : '.wt-turn-end';
    stageRef.current?.querySelector<HTMLElement>(selector)?.scrollIntoView?.({ block: 'nearest' });
  }, [focusKey]);
  // D-328 — 내가 출제자가 된 순간: 다른 게임의 "내 차례"와 같은 알림음 + 진동 한 번. 이 세션이 TURN_STARTED 를 받았을 때만(`freshTurn`)
  // 이라 마운트·다시 붙기(스냅샷)에는 울리지 않는다.
  const freshTurn = s.freshTurn;
  const alertedTurn = useRef<number | null>(null);
  useEffect(() => {
    if (freshTurn === null || !setter || !playing || alertedTurn.current === freshTurn) return;
    alertedTurn.current = freshTurn;
    playChime();
    if (!muted) navigator.vibrate?.(ALERT_VIBRATE_MS);
  }, [freshTurn, setter, playing, playChime, muted]);
  // 추리 시작 — 소리는 sink 의 `temp.call`, 여기서는 진동만(내가 이번 차수 추리자일 때 한 번).
  const guessAlertKey = canGuess && s.freshGuess === s.attempt ? `${s.turnNo}:${s.attempt}` : null;
  const alertedGuess = useRef<string | null>(null);
  useEffect(() => {
    if (guessAlertKey === null || alertedGuess.current === guessAlertKey) return;
    alertedGuess.current = guessAlertKey;
    if (!muted) navigator.vibrate?.(ALERT_VIBRATE_MS);
  }, [guessAlertKey, muted]);
  // 마지막 3초 — 지금 해야 할 사람의 시계만 3·2·1 에 맞춰 커지고 "똑" 이 난다(판 위에 큰 숫자를 띄우지 않는다 — 입력란을 가린다).
  const finalCount = useFinalCount({
    active: finalCountActive(s, roomFinished),
    remainingMs: remaining,
    turnKey: finalCountKey(s),
    ended: s.result !== null,
  });
  const finalClass = finalCount === null ? '' : ` wt-clock-final${finalCount === 1 ? ' wt-clock-final-last' : ''}`;
  // 걸린 점수(D-328) — 그 차수에 아무도 못 맞히면 출제자가 얻는 점수(차수 점수 1·1·2·2·3 × 라운드, 룰 §3.4·D-334)와 맞히면 맞힌 사람이
  // 받는 점수(정답 점수 4·4·3·3·2 × 라운드, D-367). 보이기만 한다 — 실제로 얻은 점수는 서버가 준 값으로 결과 칸에 나온다.
  const stakeOf = (a: number) => setterPointsOf(a) * s.round;
  const guessStakeOf = (a: number) => guessPointsOf(a) * s.round;
  // 추리 마감 직전 자동 제출 시각(D-327) — 서버가 준 남은 시간으로 잰 마감에서 조금 앞.
  // 자동 제출 시각은 사람마다 0~400ms 흩뜨린다 — 모두가 같은 순간에 보내 방 락에서 부딪치지 않게(D-327 덧붙임). 차수마다 한 번 정한다.
  const autoJitter = useMemo(() => Math.floor(Math.random() * 400), [focusKey]);
  const autoSubmitAt = canGuess && s.clock ? s.clock.since + s.clock.remainingMs - AUTO_SUBMIT_LEAD_MS - autoJitter : null;
  // 추리 칸의 주의 — 이 출제 차례의 공개 힌트, 앞 차수에서 나온 오답(가려진 답은 비교할 수 없다)
  const hintWords = s.hints.map((h) => h.text);
  const wrongWords = s.attempts.flatMap((a) =>
    a.guesses.filter((g) => !g.correct && !g.pass && !g.masked && g.text).map((g) => g.text as string),
  );
 // 출제자 입력란 밑 "방금:" 한 줄(D-337) — 자판이 올라오면 아래 힌트 판이 가려져 방금 낸 힌트의 온도가 안 보였다.
  const latestHint = setter && s.phase === 'HINT' ? ([...s.hints].reverse().find((h) => h.attempt === s.attempt) ?? null) : null;
  // ⋮ 메뉴의 "온도가 이상해요" — 판에 앉아 있고, 이 출제 차례에 온도가 나온 힌트가 있고, 횟수가 남았을 때만.
  const canFlagAny = playing && inTurn && s.flagsLeft !== 0 && s.hints.some((h) => h.status === 'SCORED');
  const flagTurn = s.turnNo;
  useEffect(() => {
    setFlagMode(false);
  }, [flagTurn]);
  const answerGloss = setter ? (s.candidates.find((c) => c.index === s.chosen)?.gloss ?? '') : '';

  return (
    <div
      className={`wt-table ${WORD_TEMP_TOKENS_CLASS}${animate ? ' wt-anim' : ''}`}
      data-phase={s.phase ?? 'LOADING'}
      data-role={spectator || mySeat < 0 ? 'spectator' : setter ? 'setter' : 'guesser'}
    >
      <header className="wt-header gm-header">
        <div className="wt-header-info gm-header-info">
          <GameIcon gameId="WORD_TEMP" size={22} />
          <span className="wt-badge wt-badge-title">낱말 온도</span>
          {s.phase !== null && (
            <span
              className="wt-badge"
              aria-label={`${s.round}라운드, 모두 ${s.rounds}라운드${s.round > 1 ? `, 점수 ${s.round}배` : ''}`}
            >
              {s.round}/{s.rounds} 라운드
              {s.round > 1 && (
                <span className="wt-mult" aria-hidden="true">
                  ×{s.round}
                </span>
              )}
            </span>
          )}
          {spectator && <span className="wt-badge">👀 관전 중</span>}
        </div>
        {showClock && (
          <div
            className={`wt-clock${warn ? ' wt-clock-warn' : ''}${finalClass}`}
            role="timer"
            aria-live="off"
            aria-label={`${CLOCK_LABEL[s.phase!] ?? '남은 시간'} 남은 시간`}
          >
            <span className="wt-clock-label">{CLOCK_LABEL[s.phase!] ?? ''}</span>
            {/* 마지막 3초에는 숫자마다 새로 붙여(key) 한 번씩 튄다 — 연출이 꺼져 있으면 크기·색만 바뀐다 */}
            <span key={finalCount ?? 'clock'} className="wt-clock-value">
              {clockText(remaining!)}
            </span>
          </div>
        )}
        <div className="wt-header-actions gm-header-actions">
          <button type="button" className="wt-badge" onClick={() => setChatOpen((v) => !v)} aria-pressed={chatOpen}>
            채팅{chatUnread > 0 ? ` (${chatUnread})` : ''}
          </button>
          <GameMenu
            triggerClassName="wt-badge"
            info={[practice && '봇과 연습', spectatorCount > 0 && `관전 ${spectatorCount}명`]}
            sound={{ muted, onToggle: toggleMute }}
            onRules={rules.show}
            // D-337 — [이상해요]는 줄마다 두지 않고 여기서 고르는 모드를 켠다(줄을 길게 눌러도 된다)
            views={
              canFlagAny
                ? [{ key: 'flag', label: flagMode ? '온도 알리기 닫기' : '온도가 이상해요', onSelect: () => setFlagMode((v) => !v) }]
                : undefined
            }
            onAbort={onAbort}
            onExit={onExit ? exit : undefined}
          />
        </div>
      </header>

      <SeatStrip
        seats={s.seats}
        phase={s.result ? 'FINISHED' : s.phase}
        setterSeat={s.result ? -1 : s.setterSeat}
        mySeat={mySeat}
        hintCount={s.hintCount}
        maxHints={s.maxHints}
        guessSeats={s.guessSeats}
        guessedSeats={s.guessedSeats}
        freshGuessedSeat={s.freshGuessedSeat}
        freshSetter={s.freshTurn === s.turnNo}
        deltas={s.deltas}
        playerIds={playerIds}
        nameOf={nameOf}
        tiers={tiers}
        disconnected={s.disconnectedSeats}
        chatLines={chatLines}
        onKick={onKick && !roomFinished ? onKick : undefined}
      />

      <div className="wt-stage" ref={stageRef}>
        {/* D-269 — 끊김·거절 안내는 화면 위에 뜬다(흐름에 끼우지 않는다). */}
        <ReconnectBanner connected={connected} />
        {/* 첫 판을 다시 청하는 동안의 "아직 없음"은 띄우지 않는다 — 끝내 못 받았을 때만 알린다 */}
        <ErrorNotice
          message={loading && loadTries < LOAD_RETRY_MAX ? null : s.errorMessage}
          seq={s.errorSeq}
          sticky={s.errorSticky}
          onClose={() => s.setError(null)}
        />

        {!s.result && title && (
          <div className="wt-phase">
            <h2 className="wt-phase-title">{title}</h2>
            {inTurn && (
              <ol className="wt-attempts" aria-label={`차수 ${s.attempt} / ${attemptTotal}`}>
                {Array.from({ length: attemptTotal }, (_, i) => i + 1).map((a) => {
                  const floor = floorOf(s, a);
                  const state = a < s.attempt ? 'done' : a === s.attempt ? 'now' : 'todo';
                  // D-328 — 기준을 넘긴 차수는 통과색(정적), 마지막 차수는 뜨거운 색 + '마지막', 방금 넘어온 차수는 한 번 튄다.
                  const passed = a <= s.attempt && attemptPassed(s, a);
                  const last = a === attemptTotal && state === 'now';
                  const fresh = state === 'now' && s.freshAttempt === a;
                  return (
                    <li
                      key={a}
                      className={`wt-attempt wt-attempt-${state}${passed ? ' wt-attempt-passed' : ''}${last ? ' wt-attempt-last' : ''}${fresh ? ' wt-attempt-fresh' : ''}`}
                      aria-current={state === 'now' ? 'step' : undefined}
                      data-attempt={a}
                    >
                      <span className="wt-attempt-top">
                        <span className="wt-attempt-no">{last ? '마지막' : `${a}차`}</span>
                        {floor !== null && (
                          <span className="wt-attempt-floor" aria-label={`기준 ${floor}도${passed ? ', 넘김' : ''}`}>
                            {floor}°
                          </span>
                        )}
                      </span>
                      {/* D-367 — 걸린 점수 두 줄: 위는 맞힌 사람(정답), 아래는 아무도 못 맞혔을 때 출제자(출제) */}
                      <span className="wt-attempt-stake wt-attempt-stake-guess" aria-label={`맞히면 ${guessStakeOf(a)}점`}>
                        <span className="wt-attempt-stake-label">정답</span>+{guessStakeOf(a)}
                      </span>
                      <span className="wt-attempt-stake wt-attempt-stake-setter" aria-label={`아무도 못 맞히면 출제자 ${stakeOf(a)}점`}>
                        <span className="wt-attempt-stake-label">출제</span>+{stakeOf(a)}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}

        {/* D-328 — 2라운드부터: 점수 배수가 올랐다는 띠(낱말 고르는 동안). 이 세션이 라운드 시작을 봤으면 한 번 튄다 */}
        {!s.result && s.phase === 'WORD_SELECT' && s.round >= 2 && (
          <p className={`wt-round-banner${s.freshRound === s.round ? ' wt-round-banner-fresh' : ''}`}>
            <span className="wt-round-banner-no">{s.round}라운드</span>
            <span className="wt-round-banner-text">점수 {s.round}배!</span>
          </p>
        )}

        {/* 차수 결과·정답 공개는 차수 알약 바로 아래, 힌트 판보다 먼저(D-327) — 힌트가 많으면 판 아래의 결과가 휴대폰 첫 화면 밖이었다 */}
        {!s.result && s.phase === 'ATTEMPT_RESULT' && lastAttempt && (
          <AttemptResultPanel
            attempt={lastAttempt}
            setterSeat={s.setterSeat}
            mySeat={mySeat}
            revealed={s.revealed.find((r) => r.attempt === lastAttempt.attempt)}
            nameOf={nameOf}
            fresh={s.freshResult === lastAttempt.attempt}
            skip={skip}
          />
        )}
        {!s.result && s.phase === 'TURN_END' && s.turnReveal && (
          <TurnEndPanel
            reveal={s.turnReveal}
            reason={lastSummary && lastSummary.turnNo === s.turnNo ? lastSummary.reason : null}
            setterName={setterName}
            setterIsMe={setter}
            mySeat={mySeat}
            attempts={s.attempts}
            nameOf={nameOf}
            next={next}
            skip={skip}
          />
        )}

        {!s.result && s.phase === 'WORD_SELECT' && playing && s.candidates.length > 0 && (
          <WordPicker
            round={s.round}
            candidates={s.candidates}
            // 확정은 비공개 뷰가 정한다 — 내 WORD_SELECTED 뒤 다시 받기 전까지는 보낸 후보로 고른 표시만 이어 준다.
            chosen={s.chosen >= 0 ? s.chosen : (s.seats.find((x) => x.seat === s.mySeat)?.chosen ? (s.pickSent ?? -1) : -1)}
            busy={busy}
            onPick={(index) => send({ '@action': 'SELECT_WORD', round: s.round, index })}
          />
        )}
        {!s.result && s.phase === 'WORD_SELECT' && !playing && (
          <p className="wt-wait">모두가 이번 라운드에 낼 낱말을 고르고 있어요.</p>
        )}

        {/* 출제자 칸 — 내가 출제자일 때만(정답은 나만 안다. 힌트와 온도는 위 판에 모두와 같이 보인다) */}
        {!s.result && playing && setter && (s.phase === 'HINT' || s.phase === 'GUESS') && (
          <SetterPanel
            answer={s.answer}
            gloss={answerGloss}
            attempt={s.attempt}
            attemptTotal={attemptTotal}
            floor={floorOf(s, s.attempt)}
            hintCount={s.hintCount}
            maxHints={s.maxHints}
            scoring={scoringInProgress(s)}
            hinting={s.phase === 'HINT'}
            passed={nowPassed}
            busy={busy}
            clock={inlineClock}
            finalCount={finalCount}
            stake={stakeOf(s.attempt)}
            fresh={s.freshTurn === s.turnNo}
            restore={s.hintRestore}
            latest={latestHint}
            onHint={(text) => send({ '@action': 'SUBMIT_HINT', turnNo: s.turnNo, attempt: s.attempt, text })}
            onEnd={() => send({ '@action': 'END_HINTS', turnNo: s.turnNo, attempt: s.attempt })}
          />
        )}

        {/* D-337 — 힌트 단계에도 추리자에게 같은 칸이 메모로 열려 있다(보내기는 잠김). 같은 자리의 같은 칸이라 추리가 시작되면 쓴 낱말을
            그대로 이어받는다 — 힌트 단계에 화면 절반이 비어 있었다 */}
        {!s.result && playing && !setter && (s.phase === 'HINT' || (s.phase === 'GUESS' && s.guessSeats.includes(mySeat))) && (
          <GuessPanel
            memo={s.phase === 'HINT'}
            floor={nowFloor}
            attempt={s.attempt}
            myGuess={s.myGuess}
            busy={busy}
            clock={inlineClock}
            finalCount={finalCount}
            fresh={s.freshGuess === s.attempt}
            hintWords={hintWords}
            wrongWords={wrongWords}
            autoSubmitAt={autoSubmitAt}
            onGuess={(text) => send({ '@action': 'SUBMIT_GUESS', turnNo: s.turnNo, attempt: s.attempt, text })}
            onAutoGuess={(text) => send({ '@action': 'SUBMIT_GUESS', turnNo: s.turnNo, attempt: s.attempt, text }, true)}
          />
        )}

        {/* 힌트 판은 입력 칸 아래(D-330) — 최신 힌트가 판 맨 위라 내가 낸 힌트·지금 차수가 입력 칸 바로 밑에 온다. 지난 차수도 접지 않아
            판이 길어지므로, 판이 위에 있으면 휴대폰에서 입력 칸이 화면 밖으로 밀렸다. 넓은 화면은 17 의 격자가 왼쪽 칸에 둔다 */}
        {!s.result && inTurn && (
          <HintBoard
            phase={s.phase}
            attempt={s.attempt}
            floors={s.floors}
            hints={s.hints}
            revealed={s.revealed}
            attempts={s.attempts}
            maxHints={s.maxHints}
            setterName={setterName}
            mine={setter}
            freshText={s.freshScored}
            freshSeq={s.freshScoredSeq}
            freshPass={s.freshPass}
            // D-323 — "온도가 이상해요"는 판에 앉은 사람만(관전자·빠진 좌석에는 버튼이 없다)
            flag={
              playing
                ? {
                    flagged: s.hints.filter((h) => s.flagged.includes(flagKey(s.turnNo, h.text))).map((h) => h.text),
                    left: s.flagsLeft,
                    busy,
                    mode: flagMode,
                    onModeEnd: () => setFlagMode(false),
                    onFlag: (text, direction) => send({ '@action': 'FLAG_TEMP', text, direction }),
                  }
                : undefined
            }
          />
        )}
      </div>

      <p className="wt-status" aria-live="polite">
        {status}
      </p>

      {s.result && (
        <WordTempMatchEnd
          result={s.result}
          fresh={s.freshEnd}
          history={s.history}
          mySeat={mySeat}
          nameOf={nameOf}
          // 확인 창을 거치는 exit(D-327) — 방이 이미 다음 판이면 이 [메인으로]가 탈주다
          onExit={onExit ? exit : undefined}
          onBackToRoom={onBackToRoom}
        />
      )}

      {roomFinished && !s.result && (
        <section className="wt-end" aria-label="게임 종료">
          <p>게임이 종료되었습니다.</p>
          {onExit && (
            <button type="button" className="wt-primary" onClick={onExit}>
              메인으로
            </button>
          )}
        </section>
      )}

      {chatOpen && (
        <RoomChat
          myUserId={myUserId}
          sendChat={sendChat}
          panelOpenRef={chatPanelOpenRef}
          onClose={() => setChatOpen(false)}
          roomId={roomId}
        />
      )}

      <TutorialDialog tutorial={WORD_TEMP_TUTORIAL} open={rules.open} onClose={rules.close} />
    </div>
  );
}
