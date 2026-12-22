import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { GameEndedNote } from '@/components/game/MatchEndCard';
import { GameHeaderTitle, SpectatingBadge } from '@/components/game/GameHeaderBadges';
import type { Tier } from '@/api/users';
import { TierBadge } from '@/components/TierBadge';
import { useAuthStore } from '@/features/auth/authStore';
import { useStompRoom } from '@/ws/useStompRoom';
import { ReconnectBanner } from '@/components/ReconnectBanner';
import { ErrorNotice } from '@/components/notice/FloatingNotice';
import { GameMenu } from '@/components/GameMenu';
import { RoomChat } from '@/features/chat/RoomChat';
import { useRoomChatStore } from '@/features/chat/roomChatStore';
import { useSeatChatLines } from '@/features/chat/useSeatChatLines';
import { TutorialDialog } from '@/features/tutorial/TutorialDialog';
import { useTutorialGate } from '@/features/tutorial/useTutorialGate';
import { useSfx } from '@/features/sound/useSfx';
import { YUT_LAND_FINISH_SEC, playCues, playTableSfx } from '@/features/sound/tableSfx';
import { motionReduced, useCardAnimStore } from '@/features/theme/cardAnimStore';
import { useEndHold } from '@/components/game/useEndHold';
import { useStaleTurnRecovery } from '@/components/game/turnClock';
import { useTurnTitleAlert } from '@/features/notify/useTurnTitleAlert';
import type { YutCard, YutMoveOption, YutUseCard } from '@/types/yutmadang';
import { yutMadangRoomSink } from './yutMadangRoomSink';
import { PENDING_GUARD_MS, SHAKE_STALE_MS, useYutMadangStore } from './yutMadangStore';
import { CARD_READY_CUE, claimCardChance, outcomeCue, setYutMadangSfxSeat } from './yutMadangSfx';
import { YutBoard, type CaptureNote, type NodeMark, type StackRef } from './YutBoard';
import { YutPieceTray } from './YutPieceTray';
import { HOP_TOTAL_MAX_MS } from './yutMadangMotion';
import { YutSticks } from './YutSticks';
import { HAND_SLOTS, YutCardBacks, YutCardDetail, YutCardFace, YutCardSlot, YutHandCard, cardBlockReason, cardGuideText } from './YutCard';
import { CardEmblem, GROUP_KEY, useIdentitySeq } from './yutMadangArt';
import { YutMadangMatchEnd } from './YutMadangMatchEnd';
import { YutFinalCount, YutTurnCountdown, useDraftSecondsLeft } from './YutTurnClock';
import { CARD_INFO, RESULT_NAME, SIDE_KEY, SIDE_NAME } from './yutMadangData';
import { YUT_MADANG_TOKENS_CLASS } from './yutMadangTheme';
import { YUT_MADANG_TUTORIAL } from './tutorial/yutMadangTutorial';

/** 판 끝 붙잡기(D-336) — 마지막 이동 연출(말이 뛰어 도착하는 데 최대 {@link HOP_TOTAL_MAX_MS}, D-378)과 도착 연출이 끝날 때까지. */
export const END_HOLD_MS = HOP_TOTAL_MAX_MS + 300;
/** 던진 결과(남은 결과 칩·안내·오곡밥 고르기)를 보여 주기까지(ms, D-397) — 가락이 다 떨어지고 결과 소리가 나는 때. */
export const THROW_REVEAL_MS = Math.round(YUT_LAND_FINISH_SEC * 1000);
/**
 * 던진 사람의 차례가 넘어간 뒤에도 멍석의 가락·결과 도장을 두는 시간(ms, 던진 때부터 — D-397). 봇은 던지고 0.7초면 말을 옮겨 차례를 넘겨서,
 * 없으면 떨어지던 가락이 도장도 찍히기 전에 사라져 무엇이 나왔는지 알 수 없다. 내가 던지면 바로 물러난다.
 */
export const THROW_LINGER_MS = 1800;
/** "잡았다!"와 좌석 표식이 말이 닿은 뒤 머무는 시간(ms, D-397). */
export const CAPTURE_SHOW_MS = 1700;
/** 흔들기 유지 프레임 간격(얏추 D-268 과 같은 생각 — 받는 쪽은 {@link SHAKE_STALE_MS} 뒤 저절로 멈춘다). */
export const SHAKE_KEEPALIVE_MS = 1200;
/** 이만큼 넘게 누르면 흔들기로 본다(짧은 톡은 바로 던지기). 흔들기가 시작되면 힘 게이지가 0 에서 출발한다(D-382). */
export const SHAKE_HOLD_MS = 220;
/** 힘 게이지 한 왕복(0 → 1 → 0, D-382). */
export const GAUGE_PERIOD_MS = 1400;
/**
 * 이 값부터 "낙 위험" 띠(D-382 — 서버 규칙: 세게 던질수록 낙 위험, 0.8 부터). 화면은 띠로 알리기만 하고 낙을 판정하지 않는다.
 */
export const NAK_RISK_POWER = 0.8;
/** "카드를 쓸 수 있어요!" 띠가 크게 보이는 시간(D-385) — 그 뒤 작아져 남는다. */
export const HAND_ALERT_FRESH_MS = 3000;
/** 게이지 이징 세기 — 양 끝을 빨리, 가운데를 천천히 지난다(0 이면 순수 삼각파). */
const GAUGE_EASE = 0.35;

/**
 * 흔들기 시작 뒤 `ms` 가 지났을 때의 힘(0~1, 소수 셋째 자리, D-382) — 삼각파(한 왕복 {@link GAUGE_PERIOD_MS})에
 * `x + a·sin(2πx)/2π` 이징을 얹어 양 끝(특히 낙 위험 쪽)은 빨리 지나가고 가운데는 고르기 쉽다. 연출 설정과 무관한 기능이다.
 */
export function gaugeAt(ms: number): number {
  const phase = ((((ms % GAUGE_PERIOD_MS) + GAUGE_PERIOD_MS) % GAUGE_PERIOD_MS) / GAUGE_PERIOD_MS);
  const tri = phase < 0.5 ? phase * 2 : 2 - phase * 2;
  const eased = tri + (GAUGE_EASE * Math.sin(2 * Math.PI * tri)) / (2 * Math.PI);
  return Math.round(Math.min(1, Math.max(0, eased)) * 1000) / 1000;
}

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
  roomFinished?: boolean;
  onBackToRoom?: () => void;
  onKick?: (userId: number) => void;
  tiers?: Record<number, Tier>;
}

/** 같은 도착 칸끼리 묶은 이동 표시. */
function groupMarks(options: YutMoveOption[], send: (o: YutMoveOption) => void): NodeMark[] {
  const byKey = new Map<string, { node: number; labels: string[]; first: YutMoveOption; card: YutCard | null }>();
  for (const o of options) {
    const key = `${o.to}/${o.card ?? ''}`;
    const label = o.card ? CARD_INFO[o.card].name : RESULT_NAME[o.value];
    const g = byKey.get(key);
    if (g) {
      if (!g.labels.includes(label)) g.labels.push(label);
    } else byKey.set(key, { node: o.to, labels: [label], first: o, card: o.card });
  }
  return [...byKey.values()].map((g) => ({
    node: g.node,
    label: g.node < 0 ? `나기 ${g.labels.join('·')}` : g.labels.join('·'),
    kind: g.card ? 'card' : g.node < 0 ? 'finish' : 'move',
    onPick: () => send(g.first),
  }));
}

/**
 * 윷마당 게임판 조립 루트 (D-350). 자기 소켓을 소유하고 자기 sink 를 주입한다(D-103).
 *
 * <p>조작: [던지기](꾹 누르면 흔들기 — 남에게도 보인다) → 결과가 다 나오면 내 말(판 위, 또는 멍석 구석의 대기 말 — D-378)을 누르고 판에 뜬 도착 표시를 누른다.
 * 카드는 판 위쪽 내 카드 줄의 [쓰기](또는 카드를 눌러 뜬 설명 창의 [쓰기])로 쓴다 — 대상이 필요하면 판·좌석에 뜬 대상을 누르고,
 * 옮길 때 카드는 들고 말을 고른다(D-385). 갈 곳·쓸 수 있는 카드는 서버가 보낸 값만 쓴다.
 */
export function YutMadangTable({
  roomId,
  playerIds,
  myUserId,
  spectator = false,
  botSeats = [],
  usernames = {},
  turnSeconds = 0,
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
  const { connected, sendAction, sendPreview, sendChat, chatPanelOpenRef, requestResync } = useStompRoom(
    roomId,
    token,
    yutMadangRoomSink,
  );
  const [chatOpen, setChatOpen] = useState(false);
  const { muted, toggleMute, playChime } = useSfx();
  const chatLines = useSeatChatLines(playerIds);
  const chatUnread = useRoomChatStore((st) => st.unreadCount);
  const rules = useTutorialGate(YUT_MADANG_TUTORIAL.seenKey, false);
  const animate = useCardAnimStore((st) => st.enabled);
  const draftLeft = useDraftSecondsLeft();

  const s = useYutMadangStore();
  const seatCount = s.seats.length || playerIds.length;
  const mySeat = spectator ? -1 : playerIds.indexOf(myUserId);
  const mySide = s.seats.find((x) => x.seat === mySeat)?.side ?? -1;
  const turn = roomFinished ? null : s.turn;
  const myTurn = !spectator && mySeat >= 0 && s.result === null && turn !== null && turn.seat === mySeat;
  const canAct = myTurn && connected && s.pendingAt === null;
  const choosingThrow = canAct && turn!.throwChoice.length === 2;
  const choosingBok = canAct && turn!.bokPending && s.offer.length > 0;
  const canThrow = canAct && !choosingThrow && !turn!.bokPending && turn!.throwsLeft > 0;
  const moving = canAct && !turn!.bokPending && turn!.throwChoice.length === 0 && turn!.throwsLeft === 0 && turn!.results.length > 0;
  const drafting = !spectator && mySeat >= 0 && s.phase === 'DRAFT' && s.offer.length > 0 && !roomFinished;

  useEffect(() => {
    setYutMadangSfxSeat(mySeat);
    return () => setYutMadangSfxSeat(-1);
  }, [mySeat]);

  // D-332 — 다른 탭을 보는 동안 내 차례면 탭 제목이 알린다.
  useTurnTitleAlert(myTurn || drafting);

  // 내 차례가 되면 알림음 + 진동 한 번.
  const wasMyTurn = useRef(myTurn);
  useEffect(() => {
    if (myTurn && !wasMyTurn.current) {
      playChime();
      if (!muted) navigator.vibrate?.(120);
    }
    wasMyTurn.current = myTurn;
  }, [myTurn, playChime, muted]);

  const resyncNonce = s.resyncNonce;
  useEffect(() => {
    if (resyncNonce > 0) requestResync();
  }, [resyncNonce, requestResync]);

  // 응답이 PENDING_GUARD_MS 동안 없으면 풀고 다시 맞춘다(담바둑·얏추와 같다).
  const pendingAt = s.pendingAt;
  useEffect(() => {
    if (pendingAt === null) return;
    const t = window.setTimeout(
      () => {
        const st = useYutMadangStore.getState();
        if (st.pendingAt !== pendingAt) return;
        st.clearPending();
        requestResync();
      },
      Math.max(0, pendingAt + PENDING_GUARD_MS - Date.now()),
    );
    return () => window.clearTimeout(t);
  }, [pendingAt, requestResync]);

  // D-140·D-360 — 멈춘 차례 복구: 차례 시계가 0 + 유예 뒤에도 같은 차례면 그 차례에 한 번 권위 스냅샷.
  useStaleTurnRecovery({
    active: !roomFinished && s.result === null && s.phase === 'PLAYING' && turnSeconds > 0,
    clock: s.turnClock,
    turnSeconds,
    turnKey: s.turnEpoch,
    isStillSame: (key) => {
      const st = useYutMadangStore.getState();
      return st.turnEpoch === key && st.result === null;
    },
    onStale: () => requestResync(),
  });

  const showEnd = useEndHold(s.result !== null, END_HOLD_MS, s.resultFromEvent);
  // D-397 — 승패음은 결과 카드가 뜰 때 한 번(스냅샷으로 받은 결과는 조용).
  const cuedResult = useRef<object | null>(null);
  useEffect(() => {
    const r = s.result;
    if (!r || !showEnd || !s.resultFromEvent || cuedResult.current === r) return;
    cuedResult.current = r;
    playCues(outcomeCue(r, mySeat, s.mode));
  }, [s.result, s.resultFromEvent, s.mode, showEnd, mySeat]);

  // D-397 — 가락이 공중에 있는 동안: 결과를 말하는 곳(칩·안내·오곡밥 창)만 던지기 직전 값으로 둔다. 할 수 있는 일은 서버 상태를 따르고,
  // 다른 연출 이벤트가 오거나(fxSeq) 연출이 꺼져 있거나 스냅샷이면(lastThrow 없음) 붙잡지 않는다.
  const throwId = useIdentitySeq(s.lastThrow);
  const [landedThrow, setLandedThrow] = useState(throwId);
  const [clearedThrow, setClearedThrow] = useState(throwId);
  useEffect(() => {
    const land = window.setTimeout(() => setLandedThrow(throwId), THROW_REVEAL_MS);
    const clear = window.setTimeout(() => setClearedThrow(throwId), THROW_LINGER_MS);
    return () => {
      window.clearTimeout(land);
      window.clearTimeout(clear);
    };
  }, [throwId]);
  const still = !animate || motionReduced();
  const landing =
    !still && s.lastThrow !== null && landedThrow !== throwId && s.lastThrow.fxSeq === s.fxSeq && turn?.seat === s.lastThrow.seat;
  const shownResults = landing ? s.lastThrow!.before.results : (turn?.results ?? []);
  const shownThrowsLeft = landing ? Math.max(0, s.lastThrow!.before.throwsLeft - 1) : (turn?.throwsLeft ?? 0);

  // D-397 — 잡기: 말이 닿을 때 잡은 자리에 "잡았다!"(내 편이 잡혔으면 "잡혔다!"), 잡은·잡힌 좌석에 표식. 다음 일이 일어나도 잠시 남는다.
  const captureId = useIdentitySeq(s.lastCapture);
  const [doneCapture, setDoneCapture] = useState(captureId);
  const captureArriveMs = still ? 0 : (s.lastCapture?.arriveMs ?? 0);
  useEffect(() => {
    const t = window.setTimeout(() => setDoneCapture(captureId), captureArriveMs + CAPTURE_SHOW_MS);
    return () => window.clearTimeout(t);
  }, [captureId]); // eslint-disable-line react-hooks/exhaustive-deps -- 그 잡기의 시간만
  const capture = s.lastCapture !== null && doneCapture !== captureId ? s.lastCapture : null;

  const nameOf = (seat: number) => {
    const uid = playerIds[seat];
    if (botSeats.includes(seat)) return usernames[uid] ?? `봇 ${seat}`;
    return usernames[uid] ?? `#${uid ?? seat}`;
  };
  const sideName = (side: number) => (s.mode === 'TEAMS_2V2' ? SIDE_NAME[side] : '');
  const captureNote: CaptureNote | null = useMemo(() => {
    if (!capture) return null;
    const lost = capture.lost.some((l) => l.side === mySide);
    const total = capture.lost.reduce((n, l) => n + l.count, 0);
    const whoOf = (side: number) =>
      s.mode === 'TEAMS_2V2' ? SIDE_NAME[side] : nameOf(s.seats.find((x) => x.side === side)?.seat ?? side);
    const text = lost
      ? `${nameOf(capture.seat)}에게 말 ${total}개`
      : `${capture.lost.length === 1 ? `${whoOf(capture.lost[0].side)} ` : ''}말 ${total}개`;
    return { id: captureId, node: capture.node, lost, title: lost ? '잡혔다!' : '잡았다!', text };
  }, [capture, captureId, mySide]); // eslint-disable-line react-hooks/exhaustive-deps -- 이름·편은 판 도중 바뀌지 않는다
  const captureVars = { '--ym-arrive': `${captureArriveMs}ms`, '--ym-show': `${CAPTURE_SHOW_MS}ms` } as CSSProperties;

  // 던지기를 보내고 답을 기다리는 동안(가락이 들린 채 흔들린다 — D-370). 보낸 때의 pendingAt 으로 가린다(다른 액션의 기다림과 섞지 않게).
  const throwPendingAt = useRef<number | null>(null);
  const send = (action: Record<string, unknown>) => {
    if (sendAction(action) === false) {
      s.setError('연결이 끊겨 보내지 못했어요. 다시 연결되면 한 번 더 눌러 주세요.');
      return;
    }
    s.markPending();
    throwPendingAt.current = action['@action'] === 'THROW' ? useYutMadangStore.getState().pendingAt : null;
  };

  // ── 던지기·흔들기·힘 게이지(D-382) ──
  // 꾹 누르면 SHAKE_HOLD_MS 뒤 흔들기가 되고 게이지가 0 에서 출발한다 — 떼는 순간의 값({@link gaugeAt})이 THROW 의 power. 톡은 power 없이.
  const press = useRef<{ start: number; n: number; timer: number; shaking: boolean } | null>(null);
  const shakeN = useRef(0);
  const swallowClick = useRef(false);
  const gaugeRef = useRef<HTMLSpanElement>(null);
  const gaugeFillRef = useRef<HTMLSpanElement>(null);
  /** 지금 누름의 힘 — 흔들기 전이면 0. 시각만으로 정해진다(그리기 주기와 무관 — 떼는 순간의 값이 보낸 값). */
  const pressPower = (now = Date.now()) => {
    const p = press.current;
    return p && p.shaking ? gaugeAt(now - p.start - SHAKE_HOLD_MS) : 0;
  };
  /** 게이지를 지금 값으로 그린다(인라인 값 — 연출 끄기·동작 줄이기에도 움직이는 기능, D-382). */
  const paintGauge = () => {
    const v = pressPower();
    if (gaugeFillRef.current) gaugeFillRef.current.style.transform = `scaleX(${v})`;
    if (gaugeRef.current) {
      gaugeRef.current.style.setProperty('--ym-power', String(v));
      gaugeRef.current.dataset.risk = v >= NAK_RISK_POWER ? 'true' : 'false';
    }
  };
  // 내 흔들기는 ref 에 있다 — 시작·끝에 한 번씩 다시 그려 떨림 연출·게이지가 바로 보이게 한다(표시만).
  const [, redrawShake] = useState(0);
  const stopShake = (throwNow: boolean) => {
    const p = press.current;
    const power = pressPower();
    press.current = null;
    if (!p) return;
    window.clearInterval(p.timer);
    if (p.shaking) redrawShake((n) => n + 1);
    if (p.shaking) sendPreview({ '@action': 'SHAKE', shaking: false, n: ++shakeN.current });
    if (throwNow && canThrow) send(p.shaking ? { '@action': 'THROW', power } : { '@action': 'THROW' });
  };
  useEffect(() => () => stopShake(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  const onThrowDown = () => {
    if (!canThrow || press.current) return;
    const start = Date.now();
    const timer = window.setInterval(() => {
      const p = press.current;
      if (!p) return;
      if (!p.shaking && Date.now() - p.start >= SHAKE_HOLD_MS) {
        p.shaking = true;
        redrawShake((n) => n + 1);
      }
      if (p.shaking) {
        sendPreview({ '@action': 'SHAKE', shaking: true, n: ++shakeN.current });
        // 내 화면에서만(남의 흔들기는 소리 없음) — 세게 모을수록 달그락이 조금 크다.
        playTableSfx('yut.shake', { gain: 0.75 + 0.5 * pressPower() });
        paintGauge(); // 프레임 루프가 없어도(배경 탭·테스트) 값이 따라온다
      }
    }, Math.min(SHAKE_KEEPALIVE_MS, SHAKE_HOLD_MS));
    press.current = { start, n: 0, timer, shaking: false };
  };
  const onThrowUp = () => {
    if (!press.current) return;
    swallowClick.current = true;
    stopShake(true);
  };
  const onThrowClick = () => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    if (canThrow) send({ '@action': 'THROW' });
  };

  // ── 옮기기 ──
  const homePiece = useMemo(() => {
    const mine = s.board.sides[mySide] ?? [];
    return mine.find((p) => p.where === 'HOME')?.piece ?? -1;
  }, [s.board, mySide]);
  const moveOptions = moving ? s.moves : [];
  const cardMoveOptions = moving && !turn!.cardUsed ? s.cardMoves : [];
  // D-385 — 들고 있는 옮길 때 카드. 서버 목록에 그 카드의 이동이 남아 있을 때만 유효하다(화면이 판정하지 않는다).
  const holding = s.holding !== null && cardMoveOptions.some((o) => o.card === s.holding) ? s.holding : null;
  const heldMoves = holding ? cardMoveOptions.filter((o) => o.card === holding) : [];
  const allMovers = new Set((holding ? heldMoves : [...moveOptions, ...cardMoveOptions]).map((o) => o.piece));

  // ── 카드 대상 ──
  const targeting = s.targeting;
  const usableCards = new Set<YutCard>([
    ...(canAct && !turn?.cardUsed ? s.cardUses.map((u) => u.card) : []),
    ...cardMoveOptions.map((o) => o.card!).filter(Boolean),
  ]);
  // D-383 — "지금!" 알림: 쓸 수 있는 목록과 같되 보내고 기다리는 동안(pending)에도 유지한다(액션마다 표가 꺼졌다 켜지며 다시 흔들리지 않게).
  // 남의 차례·관전에는 없다(내 차례 + 연결만).
  const readyBase = myTurn && connected && !turn!.bokPending && turn!.throwChoice.length === 0;
  const readyMoving = readyBase && turn!.throwsLeft === 0 && turn!.results.length > 0 && !turn!.cardUsed;
  const readyCards = new Set<YutCard>([
    ...(readyBase && !turn!.cardUsed ? s.cardUses.map((u) => u.card) : []),
    ...(readyMoving ? s.cardMoves.map((o) => o.card!).filter(Boolean) : []),
  ]);
  // D-385 — 쓸 수 있게 된 "기회" 하나(같은 좌석·차례·던진 수·창). 바뀌는 순간 "카드를 쓸 수 있어요!" 띠를 크게 띄우고(잠시 뒤 작아짐)
  // 알림음 한 번 + (되면) 진동 — 같은 기회엔 다시 울리지 않는다(claimCardChance). 내 차례·쓸 수 있을 때만이라 남의 차례·관전엔 없다.
  const cardChance =
    readyCards.size > 0 && turn ? `${roomId}:${turn.seat}:${turn.no}:${turn.thrown}:${readyMoving ? 'move' : 'use'}` : null;
  const [alertFresh, setAlertFresh] = useState(false);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  useEffect(() => {
    if (cardChance === null) {
      setAlertFresh(false);
      return;
    }
    setAlertFresh(true);
    if (claimCardChance(cardChance)) {
      playTableSfx(CARD_READY_CUE.cue, CARD_READY_CUE);
      if (!mutedRef.current) navigator.vibrate?.([40, 50, 40]);
    }
    const t = window.setTimeout(() => setAlertFresh(false), HAND_ALERT_FRESH_MS);
    return () => window.clearTimeout(t);
  }, [cardChance]);
  // D-379 — 내 손의 카드 몸통을 누르면 설명 창이 뜬다(누르기만으로는 아무것도 보내지 않는다). 쓰는 길은 창의 [쓰기]와 D-385 의
  // 카드 위 [쓰기] 둘이고, 둘 다 아래 pickCard 하나로 간다.
  const [detailCard, setDetailCard] = useState<YutCard | null>(null);
  const openCard = (card: YutCard) => {
    if (targeting?.card === card || holding === card) {
      s.hold(null); // 대상 고르는 중·들고 있는 카드를 다시 누르면 그만둔다
      return;
    }
    setDetailCard(card);
  };
  const pickCard = (card: YutCard) => {
    if (!usableCards.has(card)) return;
    if (CARD_INFO[card].timing === 'MOVE') {
      // D-385 — 옮길 때 카드는 "들기": 그 카드로 움직일 수 있는 말만 빛나고, 말을 고르면 그 카드의 갈 곳만 뜬다(다시 누르면 내려놓기).
      s.hold(holding === card ? null : card);
      return;
    }
    const uses = s.cardUses.filter((u) => u.card === card);
    if (uses.length === 1 && isPlain(uses[0])) {
      send(cardAction(uses[0]));
      return;
    }
    s.startTargeting(targeting?.card === card ? null : { card, uses, first: null });
  };

  // 판에서 누를 수 있는 말뭉치·칸 표시.
  let pickable: StackRef[] = [];
  let marks: NodeMark[] = [];
  let seatTargets: number[] = [];
  if (targeting) {
    const t = targeting;
    if (t.card === 'NEOLTTWIGI') {
      // D-373 — 내 말뭉치 하나를 고르고, 자리를 바꿀 상대 말뭉치 하나를 고른다(대상은 서버가 거른 것만).
      pickable = t.first === null
        ? [...new Set(t.uses.map((u) => u.piece!))].map((piece) => ({ side: mySide, piece }))
        : t.uses.filter((u) => u.piece === t.first).map((u) => ({ side: u.targetSide!, piece: u.targetPiece! }));
    } else if (t.card === 'JULDARIGI') {
      pickable = t.uses.map((u) => ({ side: u.targetSide!, piece: u.targetPiece! }));
    } else if (t.card === 'JANGSEUNG') {
      marks = t.uses.map((u) => ({ node: u.node!, label: '장승', kind: 'target', onPick: () => send(cardAction(u)) }));
    } else if (t.card === 'KKACHI') {
      seatTargets = t.uses.map((u) => u.targetSeat!);
    } else {
      pickable = t.uses.filter((u) => u.piece !== null).map((u) => ({ side: mySide, piece: u.piece! }));
    }
  } else if (moving) {
    // 대기 말은 판에 없다 — 같은 목록을 멍석의 대기 말 트레이가 본다(D-378).
    pickable = [...allMovers].map((piece) => ({ side: mySide, piece }));
    if (s.selected !== null) {
      const sendMove = (o: YutMoveOption) => send({ '@action': 'MOVE', piece: o.piece, result: o.result, card: o.card });
      marks = groupMarks(
        (holding ? heldMoves : [...moveOptions, ...cardMoveOptions]).filter((o) => o.piece === s.selected),
        sendMove,
      );
    }
  }

  const onStack = (ref: StackRef) => {
    if (targeting) {
      const t = targeting;
      if (t.card === 'NEOLTTWIGI') {
        if (t.first === null) {
          if (ref.side === mySide) s.startTargeting({ ...t, first: ref.piece });
          return;
        }
        const u = t.uses.find(
          (x) => x.piece === t.first && x.targetSide === ref.side && x.targetPiece === ref.piece,
        );
        if (u) send(cardAction(u));
        return;
      }
      const u =
        t.card === 'JULDARIGI'
          ? t.uses.find((x) => x.targetSide === ref.side && x.targetPiece === ref.piece)
          : t.uses.find((x) => x.piece === ref.piece);
      if (u) send(cardAction(u));
      return;
    }
    s.select(s.selected === ref.piece ? null : ref.piece);
  };

  // 멍석 구석의 대기 말(D-378) — 내 편(관전자는 차례인 편). 판 위 말과 같은 길(onStack)로 고른다: 옮기기면 선택, 카드 대상이면 그 카드.
  const turnSide = turn ? (s.seats.find((x) => x.seat === turn.seat)?.side ?? turn.seat) : -1;
  const traySide = mySide >= 0 ? mySide : turnSide;
  const trayCount = (s.board.sides[traySide] ?? []).filter((p) => p.where === 'HOME').length;
  const trayPickable = mySide >= 0 && homePiece >= 0 && pickable.some((r) => r.side === mySide && r.piece === homePiece);

  const exit = () => {
    if (!onExit) return;
    const mySeatView = s.seats.find((x) => x.seat === mySeat);
    if (s.result === null && !roomFinished && !spectator && mySeat >= 0 && mySeatView && !mySeatView.out) {
      const text =
        s.mode === 'TEAMS_2V2' || seatCount === 2
          ? '판 도중에 나가면 집니다. 나갈까요?'
          : '판 도중에 나가면 내 말이 치워지고 꼴찌가 됩니다. 나갈까요?';
      if (!window.confirm(text)) return;
    }
    onExit();
  };

  // ── 안내 줄 ──
  // D-382 — 방금(그 뒤 다른 연출 이벤트가 없고 같은 차례) 낙이 났나. 말을 고르기 시작하면 고르기 안내가 앞선다.
  const nak = s.lastNak;
  const nakFresh = !!nak && !!turn && nak.fxSeq === s.fxSeq && nak.seat === turn.seat && nak.turnNo === turn.no && s.selected === null;
  let status: string;
  if (s.result) status = '판이 끝났어요';
  else if (roomFinished) status = '게임이 종료되었습니다.';
  else if (s.phase === 'DRAFT') status = drafting ? '시작 카드를 한 장 고르세요' : '모두 시작 카드를 고르는 중…';
  else if (!turn) status = '다음 차례를 기다리는 중…';
  else if (myTurn && s.pendingAt !== null) status = '보내는 중…';
  else if (targeting?.card === 'NEOLTTWIGI')
    status = targeting.first === null ? '널뛰기 — 내 말뭉치를 고르세요' : '널뛰기 — 자리를 바꿀 상대 말뭉치를 고르세요';
  else if (targeting) status = `${CARD_INFO[targeting.card].name} — 대상을 고르세요`;
  else if (landing && s.selected === null && !holding) status = '윷이 떨어지는 중…';
  else if (choosingThrow) status = '오곡밥 — 두 결과 중 하나를 고르세요';
  else if (choosingBok) status = '복 칸! 카드 한 장을 고르세요';
  else if (nakFresh && myTurn)
    status = canThrow ? '낙! 던지기 하나를 잃었어요 — 다시 던지세요' : moving ? '낙! 던지기 하나를 잃었어요 — 말을 고르세요' : '낙! 던지기 하나를 잃었어요';
  else if (nakFresh) status = `${nameOf(turn.seat)} — 낙! 던지기 하나를 잃었어요`;
  else if (canThrow) status = turn.thrown === 0 ? '내 차례 — 윷을 던지세요' : '한 번 더! 다시 던지세요';
  else if (holding && s.selected === null) status = `${CARD_INFO[holding].name} — 함께 옮길 말을 고르세요`;
  else if (moving && s.selected !== null) status = '갈 곳을 누르세요';
  else if (moving) status = '옮길 말을 누르세요';
  else if (turn.bokPending) status = `${nameOf(turn.seat)} — 복 칸 카드를 고르는 중`;
  else status = `${nameOf(turn.seat)} 차례`;

  const watchedSeat = turn?.seat ?? -1;
  const remoteShake = watchedSeat >= 0 && watchedSeat !== mySeat ? s.shaking[watchedSeat] : undefined;
  const shakingNow =
    (press.current?.shaking ?? false) ||
    (remoteShake !== undefined && remoteShake.shaking && Date.now() - remoteShake.at < SHAKE_STALE_MS);
  const throwWaiting = myTurn && s.pendingAt !== null && s.pendingAt === throwPendingAt.current;
  const lingering = clearedThrow !== throwId && !shakingNow;
  const lastThrow = !throwWaiting && s.lastThrow && turn && (s.lastThrow.seat === turn.seat || lingering) ? s.lastThrow : null;
  // 떨어지는 연출은 새 던지기에만 다시 돈다(`throwId` — `fxSeq` 는 이동·카드에도 오른다).
  // D-377 — 던지기 패턴의 시드는 서버 순번 + 좌석(모든 화면에서 같은 장면). 순번이 없으면 YutSticks 가 fxKey 로.
  const throwSeed = lastThrow && lastThrow.seq > 0 ? lastThrow.seq * 8 + lastThrow.seat : undefined;
  // D-377 — 던지기 버튼: 앉은 사람에게 늘(관전자 없음). 숫자는 내 차례의 남은 던지기 수(남의 차례엔 0).
  const showThrow = !spectator && mySeat >= 0;
  const throwsLeftMine = myTurn && turn ? turn.throwsLeft : 0;
  const throwState: 'idle' | 'shaking' | 'pending' = press.current?.shaking ? 'shaking' : throwWaiting ? 'pending' : 'idle';
  const charging = throwState === 'shaking';
  // 힘 게이지는 프레임마다 그린다(인라인 값 — 연출 설정과 무관한 기능). 다시 그리기(React)는 시작·끝에만.
  useEffect(() => {
    if (!charging) return;
    paintGauge();
    const raf = window.requestAnimationFrame;
    if (!raf) return;
    let id = 0;
    const step = () => {
      paintGauge();
      id = raf(step);
    };
    id = raf(step);
    return () => window.cancelAnimationFrame?.(id);
  }, [charging]); // eslint-disable-line react-hooks/exhaustive-deps
  const seats = Array.from({ length: seatCount }, (_, i) => i);
  const guideCard: YutCard | null = targeting?.card ?? holding;
  const trail = s.lastMove?.path ?? [];

  return (
    <div className={`ym-table ${YUT_MADANG_TOKENS_CLASS}${animate ? '' : ' ym-still'}${spectator || mySeat < 0 ? ' ym-watching' : ''}`}>
      <header className="ym-header gm-header">
        <div className="ym-header-badges gm-header-info">
          <GameHeaderTitle gameId="YUT_MADANG" name="윷마당" />
          <span className="gm-badge">{s.phase === 'DRAFT' ? '카드 고르기' : turn ? `${turn.no}번째 차례` : '끝'}</span>
          {spectator && <SpectatingBadge />}
        </div>
        <div className="ym-header-actions gm-header-actions">
          <button type="button" className="gm-badge" onClick={() => setChatOpen((v) => !v)} aria-pressed={chatOpen}>
            채팅{chatUnread > 0 ? ` (${chatUnread})` : ''}
          </button>
          <GameMenu
            triggerClassName="gm-badge"
            info={[
              s.mode === 'TEAMS_2V2' ? '2:2 팀전' : `${seatCount}인`,
              practice && '봇과 연습',
              spectatorCount > 0 && `관전 ${spectatorCount}명`,
            ]}
            sound={{ muted, onToggle: toggleMute }}
            onRules={rules.show}
            onAbort={onAbort}
            onExit={onExit ? exit : undefined}
          />
        </div>
      </header>

      <ol className="ym-strip" aria-label="차례 순서">
        {seats.map((seat) => {
          const view = s.seats.find((x) => x.seat === seat);
          const side = view?.side ?? seat;
          const pieces = s.board.sides[side] ?? [];
          const done = pieces.filter((p) => p.where === 'DONE').length;
          const home = pieces.filter((p) => p.where === 'HOME').length;
          const isTurn = turn?.seat === seat;
          const uid = playerIds[seat];
          const targetable = seatTargets.includes(seat);
          const dc = s.disconnectedSeats.has(seat) && !view?.out;
          // 이름 줄 오른쪽 고정 자리(D-370) — 차례 시계가 먼저, 그다음 나감·끊김·고르는 중. 차례인 끊긴 좌석의 끊김은 말 줄에.
          const slot = isTurn ? (
            <YutTurnCountdown turnSeconds={turnSeconds} />
          ) : view?.out ? (
            <span className="ym-badge ym-badge-warn">나감</span>
          ) : dc ? (
            <span className="ym-badge ym-badge-warn">끊김</span>
          ) : view?.choosing ? (
            <span className="ym-badge ym-badge-soft">고르는 중</span>
          ) : null;
          return (
            <li
              key={seat}
              className={`ym-seat ym-side-${SIDE_KEY[side]}${isTurn ? ' ym-seat-turn' : ''}${seat === mySeat ? ' ym-seat-me' : ''}${
                view?.out ? ' ym-seat-out' : ''
              }`}
              aria-current={isTurn ? 'step' : undefined}
            >
              <span className="ym-seat-top">
                <span className={`ym-dot ym-side-${SIDE_KEY[side]}`} aria-hidden="true" />
                {tiers[uid] && <TierBadge tier={tiers[uid]} size={16} />}
                <span className="ym-seat-name" title={nameOf(seat)}>
                  {nameOf(seat)}
                </span>
                {seat === mySeat && <span className="ym-seat-me-tag">(나)</span>}
                <span className="ym-seat-slot">{slot}</span>
              </span>
              <span className="ym-seat-info">
                {isTurn && dc && <span className="ym-badge ym-badge-warn">끊김</span>}
                {s.mode === 'TEAMS_2V2' && (
                  <span className="ym-seat-team">
                    {sideName(side).replace(' 편', '')}
                    <span className="ym-seat-word"> 편 · </span>
                  </span>
                )}
                <span>
                  난 <span className="ym-seat-word">말 </span>
                  <b>{done}</b>/{pieces.length}
                </span>
                <span className="ym-seat-sep"> · </span>
                <span>대기 {home}</span>
                <YutCardBacks count={view?.handCount ?? 0} groups={view?.handGroups} />
              </span>
              {onKick && !roomFinished && seat !== mySeat && dc && (
                <button type="button" className="ym-badge ym-seat-kick" onClick={() => onKick(uid)}>
                  내보내기
                </button>
              )}
              {targetable && targeting && (
                <button
                  type="button"
                  className="ym-target-seat"
                  onClick={() => {
                    const u = targeting.uses.find((x) => x.targetSeat === seat);
                    if (u) send(cardAction(u));
                  }}
                >
                  {CARD_INFO[targeting.card].name} 보내기
                </button>
              )}
              {/* D-397 — 잡은 사람·잡힌 사람 표식(카드 위 겹침 층, 자리 안 밀림) */}
              {capture && (capture.seat === seat || capture.lost.some((l) => l.side === side)) && (
                <span
                  key={`cap-${captureId}`}
                  className={`ym-seat-capture${capture.seat === seat ? '' : ' ym-seat-capture-lost'}`}
                  style={captureVars}
                  aria-hidden="true"
                >
                  {capture.seat === seat
                    ? `${capture.lost.reduce((n, l) => n + l.count, 0)}개 잡음`
                    : `${capture.lost.find((l) => l.side === side)!.count}개 잡힘`}
                </span>
              )}
              {chatLines[seat] && (
                <span key={chatLines[seat].id} className="ym-seat-chat" title={chatLines[seat].text}>
                  {chatLines[seat].text}
                </span>
              )}
            </li>
          );
        })}
      </ol>

      {/* D-385 — 내 카드 줄은 좌석 띠 바로 아래·윷판 위(한 줄 두 칸, 칸 높이 고정 D-370). 겹침 층 둘(흐름 밖): 쓸 수 있게 된 순간의
          "카드를 쓸 수 있어요!" 띠, 대상 고르기·카드 들기 동안 카드 줄을 덮는 안내 띠 + [그만](판을 가리지 않게 판이 아니라 이 줄에). */}
      {!spectator && mySeat >= 0 && s.phase !== 'DRAFT' && (
        <section className="ym-hand" aria-label="내 카드">
          {s.hand.slice(0, HAND_SLOTS).map((card, i) => (
            <YutHandCard
              key={`${card}-${i}`}
              card={card}
              usable={usableCards.has(card)}
              ready={readyCards.has(card)}
              active={targeting?.card === card || holding === card}
              onOpen={() => openCard(card)}
              onUse={() => pickCard(card)}
            />
          ))}
          {Array.from({ length: Math.max(0, HAND_SLOTS - s.hand.length) }, (_, i) => (
            <div key={`slot-${i}`} className="ym-hand-cell">
              <YutCardSlot hint={s.hand.length === 0 && i === 0 ? '카드가 없어요 — 복 칸(모·뒷모·찌모·방)에 멈추면 받아요' : undefined} />
            </div>
          ))}
          {/* 보내고 기다리는 동안·카드를 든 동안엔 띠를 내린다(카드를 써서 보낸 뒤 답이 오기 전에 다시 뜨지 않게) */}
          {guideCard === null && s.holding === null && s.pendingAt === null && readyCards.size > 0 && (
            <p className={`ym-hand-alert${alertFresh ? ' ym-hand-alert-fresh' : ''}`} role="status">
              카드를 쓸 수 있어요!
            </p>
          )}
          {guideCard !== null && (
            <div className={`ym-hand-guide ym-card-g-${GROUP_KEY[CARD_INFO[guideCard].group]}`} role="group" aria-label="카드 쓰는 중">
              <span className="ym-card-art" aria-hidden="true">
                <CardEmblem card={guideCard} />
              </span>
              <span className="ym-hand-guide-text">
                {cardGuideText(guideCard, { first: targeting?.first ?? null, picked: holding !== null && s.selected !== null })}
              </span>
              <button type="button" className="ym-secondary ym-hand-guide-stop" onClick={() => s.hold(null)}>
                그만
              </button>
            </div>
          )}
        </section>
      )}

      <div className="ym-stage">
        <ReconnectBanner connected={connected} />
        <ErrorNotice message={s.errorMessage} seq={s.errorSeq} sticky={s.errorSticky} onClose={() => s.setError(null)} />
        <div className={`ym-board-wrap${myTurn ? ' ym-board-myturn' : ''}`}>
          <YutBoard
            board={s.board}
            mySide={mySide}
            pickable={pickable}
            selected={s.selected !== null ? { side: mySide, piece: s.selected } : null}
            marks={marks}
            trail={trail}
            fxSeq={s.fxSeq}
            lastMove={animate ? s.lastMove : null}
            lastCard={animate ? s.lastCard : null}
            capture={captureNote}
            captureStyle={captureVars}
            onStack={onStack}
          />
          <YutFinalCount
            turnSeconds={turnSeconds}
            active={myTurn && !roomFinished}
            turnKey={`${roomId}:${turn?.seat ?? -1}:${turn?.no ?? 0}`}
            ended={s.result !== null}
            animate={animate}
          />
        </div>

        <div className={`ym-mat${showThrow ? ' ym-mat-throw' : ''}`}>
          <YutSticks
            sticks={lastThrow?.sticks ?? null}
            result={lastThrow?.result ?? null}
            shaking={shakingNow}
            waiting={throwWaiting}
            fxKey={throwId}
            seed={throwSeed}
            power={lastThrow?.power ?? 0}
            nak={lastThrow?.nak ?? false}
            shakePower={press.current?.shaking ? pressPower : undefined}
          />
          <div className="ym-results" role="group" aria-label="남은 결과">
            {shownResults.map((r, i) => (
              <span key={`${r}-${i}`} className={`ym-result ym-result-${r.toLowerCase()}`}>
                {RESULT_NAME[r]}
              </span>
            ))}
            {shownThrowsLeft > 0 && <span className="ym-result ym-result-more">던지기 {shownThrowsLeft}</span>}
            {s.handover && <span className="ym-result ym-result-handover">떠넘김 {RESULT_NAME[s.handover.result]} → {nameOf(s.handover.toSeat)}</span>}
          </div>
          {/* 버튼 자리 — 높이 고정(D-370). 버튼이 없어도 자리는 남는다. */}
          <div className="ym-actions">
            {(targeting || s.selected !== null) && (
              <button type="button" className="ym-secondary" onClick={() => s.select(null)}>
                다시 고르기
              </button>
            )}
          </div>
          {/* D-377 — [던지기]는 멍석 맨 아래 늘 같은 자리·크기(앉은 사람만). 던질 수 없으면 흐리게 + aria-disabled(누름은 핸들러가 무시). */}
          {showThrow && (
            <button
              type="button"
              className={`ym-throw ym-throw-main${throwState === 'shaking' ? ' ym-throw-shaking' : ''}${throwState === 'pending' ? ' ym-throw-pending' : ''}`}
              aria-disabled={!canThrow || undefined}
              aria-busy={throwState === 'pending' || undefined}
              aria-label={`던지기, ${throwsLeftMine}번 남음`}
              onPointerDown={onThrowDown}
              onPointerUp={onThrowUp}
              onPointerCancel={() => stopShake(false)}
              onPointerLeave={() => press.current && stopShake(false)}
              onContextMenu={(e) => e.preventDefault()}
              onClick={onThrowClick}
              title="누르면 던져요 · 꾹 누르면 흔들며 힘을 모으고, 떼는 순간의 힘으로 던져요(너무 세면 낙)"
            >
              {/* D-382 — 힘 게이지: 흔드는 동안만 버튼 위에 뜬다(누르는 손가락에 가리지 않게 위쪽). 0.8 이상은 "낙 위험" 빨간 띠. */}
              {charging && (
                <span
                  ref={gaugeRef}
                  className="ym-gauge"
                  data-risk="false"
                  aria-hidden="true"
                  style={{ ['--ym-nak-from' as string]: NAK_RISK_POWER } as CSSProperties}
                >
                  <span className="ym-gauge-track">
                    <span className="ym-gauge-risk" />
                    <span ref={gaugeFillRef} className="ym-gauge-fill" />
                  </span>
                  <span className="ym-gauge-risk-label">낙 위험</span>
                </span>
              )}
              <span className="ym-throw-label">
                {throwState === 'shaking' ? '흔드는 중…' : throwState === 'pending' ? '던지는 중…' : '던지기'}
                <span className="ym-throw-hint" aria-hidden="true">
                  {throwState === 'shaking' ? '떼는 힘으로 던져요' : throwState === 'pending' ? ' ' : '꾹 누르면 힘 모으기'}
                </span>
              </span>
              <span className="ym-throw-left" aria-hidden="true">
                {throwsLeftMine}
              </span>
            </button>
          )}
          <YutPieceTray
            side={traySide}
            count={trayCount}
            mine={traySide === mySide}
            pickable={trayPickable}
            selected={trayPickable && !targeting && s.selected === homePiece}
            onPick={() => onStack({ side: mySide, piece: homePiece })}
            action={targeting ? `${CARD_INFO[targeting.card].name} 대상` : undefined}
          />
        </div>
      </div>

      <p className={`ym-status${myTurn ? ' ym-status-mine' : ''}`} aria-live="polite" title={status}>
        {status}
      </p>

      {drafting && (
        <div className="ym-dialog" role="dialog" aria-label="시작 카드 고르기">
          <h2 className="ym-dialog-title">시작 카드 한 장</h2>
          <p className="ym-dialog-sub">모두 동시에 골라요{draftLeft !== null ? ` · ${draftLeft}초` : ''}</p>
          <div className="ym-offer">
            {s.offer.map((card) => (
              <YutCardFace key={card} card={card} usable detail onPick={() => send({ '@action': 'PICK_CARD', card })} />
            ))}
          </div>
        </div>
      )}

      {choosingThrow && !landing && (
        <div className="ym-dialog" role="dialog" aria-label="오곡밥 — 결과 고르기">
          <h2 className="ym-dialog-title">오곡밥 — 하나를 골라요</h2>
          <div className="ym-offer">
            {turn!.throwChoice.map((r, i) => (
              <button key={i} type="button" className="ym-choice" onClick={() => send({ '@action': 'PICK_THROW', index: i })}>
                <YutSticks sticks={turn!.choiceSticks[i] ?? null} result={r} shaking={false} fxKey={i} compact />
              </button>
            ))}
          </div>
        </div>
      )}

      {detailCard !== null && s.hand.includes(detailCard) && s.phase !== 'DRAFT' && !spectator && (
        <YutCardDetail
          card={detailCard}
          blockReason={cardBlockReason(detailCard, { usable: usableCards.has(detailCard), myTurn, canAct, turn })}
          onUse={() => {
            setDetailCard(null);
            pickCard(detailCard);
          }}
          onClose={() => setDetailCard(null)}
        />
      )}

      {choosingBok && <BokDialog offer={s.offer} hand={s.hand} onPick={(card, discard) => send({ '@action': 'PICK_CARD', card, discard })} />}

      {s.result && showEnd && (
        <YutMadangMatchEnd
          result={s.result}
          mode={s.mode}
          mySeat={mySeat}
          nameOf={nameOf}
          onExit={onExit}
          onBackToRoom={onBackToRoom}
        />
      )}

      {roomFinished && !s.result && (
        <GameEndedNote className="ym-end" onExit={onExit} />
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

      <TutorialDialog tutorial={YUT_MADANG_TUTORIAL} open={rules.open} onClose={rules.close} />
    </div>
  );
}

function isPlain(u: YutUseCard): boolean {
  return u.piece === null && u.piece2 === null && u.targetSide === null && u.targetPiece === null && u.node === null && u.targetSeat === null;
}

function cardAction(u: YutUseCard): Record<string, unknown> {
  return { '@action': 'USE_CARD', ...u };
}

/** 복 칸 고르기 — 2장 중 하나 또는 안 받기. 손이 찼으면 버릴 카드를 먼저 고른다. */
function BokDialog({
  offer,
  hand,
  onPick,
}: {
  offer: YutCard[];
  hand: YutCard[];
  onPick: (card: YutCard | null, discard: YutCard | null) => void;
}) {
  const full = hand.length >= 2;
  const [taking, setTaking] = useState<YutCard | null>(null);
  return (
    <div className="ym-dialog" role="dialog" aria-label="복 칸 카드 고르기">
      <h2 className="ym-dialog-title">복 칸! 한 장 골라요</h2>
      {taking === null ? (
        <>
          <div className="ym-offer">
            {offer.map((card) => (
              <YutCardFace key={card} card={card} usable detail onPick={() => (full ? setTaking(card) : onPick(card, null))} />
            ))}
          </div>
          <button type="button" className="ym-secondary" onClick={() => onPick(null, null)}>
            안 받기
          </button>
        </>
      ) : (
        <>
          <p className="ym-dialog-sub">손이 찼어요 — {CARD_INFO[taking].name} 대신 버릴 카드를 고르세요(버린 카드는 모두에게 보여요)</p>
          <div className="ym-offer">
            {hand.map((card, i) => (
              <YutCardFace key={`${card}-${i}`} card={card} usable detail onPick={() => onPick(taking, card)} />
            ))}
          </div>
          <button type="button" className="ym-secondary" onClick={() => setTaking(null)}>
            다시 고르기
          </button>
        </>
      )}
    </div>
  );
}

