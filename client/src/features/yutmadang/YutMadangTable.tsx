import { useEffect, useMemo, useRef, useState } from 'react';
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
import { playTableSfx } from '@/features/sound/tableSfx';
import { useCardAnimStore } from '@/features/theme/cardAnimStore';
import { useEndHold } from '@/components/game/useEndHold';
import { useStaleTurnRecovery } from '@/components/game/turnClock';
import { useTurnTitleAlert } from '@/features/notify/useTurnTitleAlert';
import type { YutCard, YutMoveOption, YutUseCard } from '@/types/yutmadang';
import { yutMadangRoomSink } from './yutMadangRoomSink';
import { PENDING_GUARD_MS, SHAKE_STALE_MS, useYutMadangStore } from './yutMadangStore';
import { setYutMadangSfxSeat } from './yutMadangSfx';
import { YutBoard, type NodeMark, type StackRef } from './YutBoard';
import { YutPieceTray } from './YutPieceTray';
import { HOP_TOTAL_MAX_MS } from './yutMadangMotion';
import { YutSticks } from './YutSticks';
import { useIdentitySeq } from './yutMadangArt';
import { HAND_SLOTS, YutCardBacks, YutCardDetail, YutCardFace, YutCardSlot, cardBlockReason } from './YutCard';
import { YutMadangMatchEnd } from './YutMadangMatchEnd';
import { YutFinalCount, YutTurnCountdown, useDraftSecondsLeft } from './YutTurnClock';
import { CARD_INFO, RESULT_NAME, SIDE_KEY, SIDE_NAME } from './yutMadangData';
import { YUT_MADANG_TOKENS_CLASS } from './yutMadangTheme';
import { YUT_MADANG_TUTORIAL } from './tutorial/yutMadangTutorial';

/** 판 끝 붙잡기(D-336) — 마지막 이동 연출(말이 뛰어 도착하는 데 최대 {@link HOP_TOTAL_MAX_MS}, D-378)과 도착 연출이 끝날 때까지. */
export const END_HOLD_MS = HOP_TOTAL_MAX_MS + 300;
/** 흔들기 유지 프레임 간격(얏추 D-268 과 같은 생각 — 받는 쪽은 {@link SHAKE_STALE_MS} 뒤 저절로 멈춘다). */
export const SHAKE_KEEPALIVE_MS = 1200;
/** 이만큼 넘게 누르면 흔들기로 본다(짧은 톡은 바로 던지기). */
export const SHAKE_HOLD_MS = 220;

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
 * 카드는 손에서 눌러 쓴다 — 대상이 필요하면 판·좌석에 뜬 대상을 누른다. 갈 곳·쓸 수 있는 카드는 서버가 보낸 값만 쓴다.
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

  const nameOf = (seat: number) => {
    const uid = playerIds[seat];
    if (botSeats.includes(seat)) return usernames[uid] ?? `봇 ${seat}`;
    return usernames[uid] ?? `#${uid ?? seat}`;
  };
  const sideName = (side: number) => (s.mode === 'TEAMS_2V2' ? SIDE_NAME[side] : '');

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

  // ── 던지기·흔들기 ──
  const press = useRef<{ start: number; n: number; timer: number; shaking: boolean } | null>(null);
  const shakeN = useRef(0);
  const swallowClick = useRef(false);
  // 내 흔들기는 ref 에 있다 — 시작·끝에 한 번씩 다시 그려 떨림 연출이 바로 보이게 한다(표시만).
  const [, redrawShake] = useState(0);
  const stopShake = (throwNow: boolean) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    window.clearInterval(p.timer);
    if (p.shaking) redrawShake((n) => n + 1);
    if (p.shaking) sendPreview({ '@action': 'SHAKE', shaking: false, n: ++shakeN.current });
    if (throwNow && canThrow) send({ '@action': 'THROW' });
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
        playTableSfx('yut.shake'); // 내 화면에서만(남의 흔들기는 소리 없음)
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
  const allMovers = new Set([...moveOptions, ...cardMoveOptions].map((o) => o.piece));

  // ── 카드 대상 ──
  const targeting = s.targeting;
  const usableCards = new Set<YutCard>([
    ...(canAct && !turn?.cardUsed ? s.cardUses.map((u) => u.card) : []),
    ...cardMoveOptions.map((o) => o.card!).filter(Boolean),
  ]);
  // D-379 — 내 손의 카드를 누르면 설명 창이 뜨고, 창의 [쓰기]만 아래 pickCard 로 간다(누르기만으로는 아무것도 보내지 않는다).
  const [detailCard, setDetailCard] = useState<YutCard | null>(null);
  const openCard = (card: YutCard) => {
    if (targeting?.card === card) {
      s.startTargeting(null); // 대상 고르는 중인 카드를 다시 누르면 고르기를 그만둔다
      return;
    }
    setDetailCard(card);
  };
  const pickCard = (card: YutCard) => {
    if (!usableCards.has(card)) return;
    if (CARD_INFO[card].timing === 'MOVE') {
      s.setError(`말을 고르면 ${CARD_INFO[card].name}(으)로 갈 곳이 함께 보여요.`);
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
        [...moveOptions, ...cardMoveOptions].filter((o) => o.piece === s.selected),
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
  let status: string;
  if (s.result) status = '판이 끝났어요';
  else if (roomFinished) status = '게임이 종료되었습니다.';
  else if (s.phase === 'DRAFT') status = drafting ? '시작 카드를 한 장 고르세요' : '모두 시작 카드를 고르는 중…';
  else if (!turn) status = '다음 차례를 기다리는 중…';
  else if (myTurn && s.pendingAt !== null) status = '보내는 중…';
  else if (targeting?.card === 'NEOLTTWIGI')
    status = targeting.first === null ? '널뛰기 — 내 말뭉치를 고르세요' : '널뛰기 — 자리를 바꿀 상대 말뭉치를 고르세요';
  else if (targeting) status = `${CARD_INFO[targeting.card].name} — 대상을 고르세요`;
  else if (choosingThrow) status = '오곡밥 — 두 결과 중 하나를 고르세요';
  else if (choosingBok) status = '복 칸! 카드 한 장을 고르세요';
  else if (canThrow) status = turn.thrown === 0 ? '내 차례 — 윷을 던지세요' : '한 번 더! 다시 던지세요';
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
  const lastThrow = !throwWaiting && s.lastThrow && turn && s.lastThrow.seat === turn.seat ? s.lastThrow : null;
  // 떨어지는 연출은 새 던지기에만 다시 돈다(`fxSeq` 는 이동·카드에도 오른다).
  const throwId = useIdentitySeq(s.lastThrow);
  // D-377 — 던지기 패턴의 시드는 서버 순번 + 좌석(모든 화면에서 같은 장면). 순번이 없으면 YutSticks 가 fxKey 로.
  const throwSeed = lastThrow && lastThrow.seq > 0 ? lastThrow.seq * 8 + lastThrow.seat : undefined;
  // D-377 — 던지기 버튼: 앉은 사람에게 늘(관전자 없음). 숫자는 내 차례의 남은 던지기 수(남의 차례엔 0).
  const showThrow = !spectator && mySeat >= 0;
  const throwsLeftMine = myTurn && turn ? turn.throwsLeft : 0;
  const throwState: 'idle' | 'shaking' | 'pending' = press.current?.shaking ? 'shaking' : throwWaiting ? 'pending' : 'idle';
  const seats = Array.from({ length: seatCount }, (_, i) => i);
  const trail = s.lastMove?.path ?? [];

  return (
    <div className={`ym-table ${YUT_MADANG_TOKENS_CLASS}${animate ? '' : ' ym-still'}`}>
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
                {s.mode === 'TEAMS_2V2' && <span className="ym-seat-team">{sideName(side)} · </span>}
                <span>
                  난 말 <b>{done}</b>/{pieces.length}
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
              {chatLines[seat] && (
                <span key={chatLines[seat].id} className="ym-seat-chat" title={chatLines[seat].text}>
                  {chatLines[seat].text}
                </span>
              )}
            </li>
          );
        })}
      </ol>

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
          />
          <div className="ym-results" aria-label="남은 결과">
            {(turn?.results ?? []).map((r, i) => (
              <span key={`${r}-${i}`} className={`ym-result ym-result-${r.toLowerCase()}`}>
                {RESULT_NAME[r]}
              </span>
            ))}
            {turn && turn.throwsLeft > 0 && <span className="ym-result ym-result-more">던지기 {turn.throwsLeft}</span>}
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
              title="누르면 던져요 · 꾹 누르면 흔들다가 떼는 순간 던져요"
            >
              <span className="ym-throw-label">
                {throwState === 'shaking' ? '흔드는 중…' : throwState === 'pending' ? '던지는 중…' : '던지기'}
                <span className="ym-throw-hint" aria-hidden="true">
                  {throwState === 'shaking' ? '떼면 던져요' : throwState === 'pending' ? ' ' : '꾹 누르면 흔들기'}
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

      {!spectator && mySeat >= 0 && s.phase !== 'DRAFT' && (
        <section className="ym-hand" aria-label="내 카드">
          {s.hand.slice(0, HAND_SLOTS).map((card, i) => (
            <YutCardFace
              key={`${card}-${i}`}
              card={card}
              usable={usableCards.has(card)}
              active={targeting?.card === card}
              onPick={() => openCard(card)}
            />
          ))}
          {Array.from({ length: Math.max(0, HAND_SLOTS - s.hand.length) }, (_, i) => (
            <YutCardSlot key={`slot-${i}`} hint={s.hand.length === 0 && i === 0 ? '카드가 없어요 — 복 칸(모·뒷모·찌모·방)에 멈추면 받아요' : undefined} />
          ))}
        </section>
      )}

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

      {choosingThrow && (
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

      {targeting && targeting.card === 'KKACHI' && (
        <p className="ym-target-hint">카드를 버리게 할 사람의 이름표에서 [까치 소식 보내기]를 누르세요.</p>
      )}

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

