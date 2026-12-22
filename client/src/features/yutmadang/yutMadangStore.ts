import { create } from 'zustand';
import type { ApplyEventResult, ResyncEnvelope } from '@/types/stomp';
import type {
  CardDiscardedPayload,
  CardGainedPayload,
  CardOptionsPayload,
  CardUsedPayload,
  DraftPickedPayload,
  PieceMovedPayload,
  ResultDiscardedPayload,
  ThrowChosenPayload,
  ThrowsOfferedPayload,
  TurnOptionsPayload,
  TurnStartedPayload,
  YutBoardView,
  YutCard,
  YutHandover,
  YutMadangPrivateView,
  YutMadangTableView,
  YutMatchResult,
  YutMode,
  YutNakPayload,
  YutMoveOption,
  YutPhase,
  YutSeatView,
  YutShakingPayload,
  YutThrownPayload,
  YutTurnView,
  YutUseCard,
} from '@/types/yutmadang';
import { errorNoticePatch } from '@/components/notice/errorNotice';
import type { TurnClock } from '@/components/game/turnClock';
import { moveFromOf, movePlan } from './yutMadangMotion';

/** 차례 시계 기준(공용 `turnClock` — D-360). remainingMs null 이면 차례 전체(D-183). */
export type Clock = TurnClock;

/** 보낸 액션의 응답을 기다리는 상한(ms) — 담바둑·얏추와 같은 생각(소식이 없으면 풀고 다시 맞춘다). */
export const PENDING_GUARD_MS = 3000;

/** 남의 흔들기 — 유지 프레임이 끊기면 이만큼 뒤 저절로 멈춘 것으로 본다(얏추 D-268 `SHAKE_STALE_MS` 와 같다). */
export const SHAKE_STALE_MS = 4000;

export interface ShakeState {
  shaking: boolean;
  n: number;
  at: number;
}

export interface LastThrow {
  seat: number;
  sticks: number;
  /** 낙(D-382)이면 null — 결과 없이 사라진 던지기. */
  result: YutPhaseResult | null;
  forced: boolean;
  /** 그 던지기를 알린 공개 이벤트의 서버 순번(D-377 — 던지기 패턴의 시드, 모든 화면에서 같다). 순번이 없으면 0. */
  seq: number;
  /** 던진 힘 0~1(D-382 — 연출의 세기만, 이벤트 값. 없으면 0). */
  power: number;
  /** 낙(D-382 — `YUT_NAK`). */
  nak: boolean;
  /** 이 던지기의 연출 번호 — 그 뒤 다른 연출 이벤트가 오면 떨어지기를 기다리지 않는다(D-397). */
  fxSeq: number;
  /** 던지기 직전의 남은 결과·남은 던지기 — 가락이 공중에 있는 동안 화면이 보여 주는 값(D-397). */
  before: { results: YutPhaseResult[]; throwsLeft: number };
}

/** 마지막 잡기(D-397) — 잡은 자리의 "잡았다!"와 두 좌석의 표식용. 다음 연출 이벤트가 와도 남고(게임판이 시간으로 걷는다) 스냅샷은 비운다. */
export interface LastCapture {
  seat: number;
  side: number;
  node: number;
  /** 잡힌 편 → 말 수. */
  lost: Array<{ side: number; count: number }>;
  /** 말이 뛰어 도착할 때까지(ms, 이동 연출이 켜져 있을 때 — D-378 과 같은 계획). */
  arriveMs: number;
}

/** 던지기 직전 값(D-397). */
function beforeThrow(turn: YutTurnView | null): LastThrow['before'] {
  return { results: turn?.results ?? [], throwsLeft: turn?.throwsLeft ?? 0 };
}

function captureOf(p: PieceMovedPayload, prev: YutBoardView): LastCapture | null {
  if (p.captured.length === 0 || p.to < 0) return null;
  const count = new Map<number, number>();
  for (const [side] of p.captured) count.set(side, (count.get(side) ?? 0) + 1);
  return {
    seat: p.seat,
    side: p.side,
    node: p.to,
    lost: [...count].map(([side, n]) => ({ side, count: n })),
    arriveMs: movePlan(p, moveFromOf(prev, p.side, p.pieces))?.totalMs ?? 0,
  };
}

/** 마지막 낙(D-382) — 상태 줄 문구용. `fxSeq` 가 그대로이고 같은 차례인 동안만 "방금" 낙이다. */
export interface LastNak {
  seat: number;
  turnNo: number;
  fxSeq: number;
}

/** 0~1 로 자른 힘(구 서버·이상한 값은 0). */
function powerOf(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/**
 * 낙 던지기의 가락 모양(D-382) — 이벤트에 가락 모양이 없어 서버 순번·좌석으로 정한다(모든 화면에서 같다). 결과는 없으니 무엇이든 괜찮다 —
 * 나머지 세 가락이 그럴듯하게 흩어져 보이기만 하면 된다.
 */
export function nakSticks(seq: number, seat: number): number {
  return (Math.imul((seq | 0) * 8 + seat + 1, 0x9e3779b1) >>> 28) & 0xf;
}

type YutPhaseResult = YutTurnView['results'][number];

/** 카드 대상 고르기 — 고른 카드와 그 카드로 할 수 있는 쓰기(서버가 거른 것). */
export interface Targeting {
  card: YutCard;
  uses: YutUseCard[];
  /** 널뛰기에서 먼저 고른 내 말(다음은 자리를 바꿀 상대 말뭉치, D-373). */
  first: number | null;
}

const EMPTY_BOARD: YutBoardView = { sides: [], totems: [] };

export interface YutMadangRoomState {
  roomId: string | null;

  // ── 공개(tableView 미러) ──
  phase: YutPhase | null;
  mode: YutMode;
  piecesPerSide: number;
  firstSeat: number;
  seats: YutSeatView[];
  board: YutBoardView;
  turn: YutTurnView | null;
  handover: YutHandover | null;
  moves: YutMoveOption[];
  result: YutMatchResult | null;
  /** 결과를 이 세션이 이벤트로 받았나(판 끝 붙잡기 D-336 — 스냅샷이면 바로 결과 카드). */
  resultFromEvent: boolean;
  turnClock: Clock | null;
  draftClock: Clock | null;
  turnEpoch: number;

  // ── 비공개(내 것) ──
  hand: YutCard[];
  offer: YutCard[];
  cardMoves: YutMoveOption[];
  cardUses: YutUseCard[];

  // ── 연출(이 세션이 받은 이벤트만 — 스냅샷은 비운다) ──
  lastThrow: LastThrow | null;
  lastNak: LastNak | null;
  lastMove: PieceMovedPayload | null;
  lastCapture: LastCapture | null;
  lastCard: CardUsedPayload | null;
  lastDiscard: CardDiscardedPayload | null;
  fxSeq: number;
  shaking: Record<number, ShakeState>;

  // ── 화면 ──
  /** 고른 말(판 위면 말 번호, 대기 말이면 −1 = "새 말"). */
  selected: number | null;
  targeting: Targeting | null;
  /**
   * D-385 — [쓰기]로 "들고" 있는 옮길 때 카드(연날리기·지름길 열쇠·참먹이). 들고 있으면 그 카드로 움직일 수 있는 말만 빛나고
   * 말을 고르면 그 카드의 갈 곳(서버 `cardMoves`)만 뜬다. 말 고르기(`select`)는 들고 있음을 유지하고, 대상 고르기·이벤트는 비운다.
   */
  holding: YutCard | null;
  pendingAt: number | null;
  resyncNonce: number;

  disconnectedSeats: Set<number>;
  errorMessage: string | null;
  errorSeq: number;
  errorSticky: boolean;
}

export interface YutMadangActions {
  reset: (roomId: string) => void;
  applySnapshot: (snap: ResyncEnvelope<YutMadangTableView, YutMadangPrivateView>) => void;
  applyEvent: (envelope: { type: string; seq?: number; payload: unknown }) => ApplyEventResult;
  applyPrivate: (type: string, payload: unknown) => void;
  setError: (message: string | null, sticky?: boolean) => void;
  select: (piece: number | null) => void;
  startTargeting: (t: Targeting | null) => void;
  /** D-385 — 옮길 때 카드를 들거나(null 이면) 내려놓는다. 고른 말·대상 고르기는 비운다. */
  hold: (card: YutCard | null) => void;
  markPending: () => void;
  clearPending: () => void;
  requestResync: () => void;
}

const UI_CLEAR = { selected: null, targeting: null, holding: null } as const;

const INITIAL: YutMadangRoomState = {
  roomId: null,
  phase: null,
  mode: 'SOLO',
  piecesPerSide: 0,
  firstSeat: 0,
  seats: [],
  board: EMPTY_BOARD,
  turn: null,
  handover: null,
  moves: [],
  result: null,
  resultFromEvent: false,
  turnClock: null,
  draftClock: null,
  turnEpoch: 0,
  hand: [],
  offer: [],
  cardMoves: [],
  cardUses: [],
  lastThrow: null,
  lastNak: null,
  lastMove: null,
  lastCapture: null,
  lastCard: null,
  lastDiscard: null,
  fxSeq: 0,
  shaking: {},
  ...UI_CLEAR,
  pendingAt: null,
  resyncNonce: 0,
  disconnectedSeats: new Set(),
  errorMessage: null,
  errorSeq: 0,
  errorSticky: false,
};

function withSeat(seats: YutSeatView[], seat: number, patch: Partial<YutSeatView>): YutSeatView[] {
  return seats.map((s) => (s.seat === seat ? { ...s, ...patch } : s));
}

/** 손 장수 + 갈래(D-379) 패치 — 이벤트가 갈래를 실어 왔으면 그 값, 아니면(구 서버) 장수만 바꾸고 갈래는 지운다(어긋난 갈래를 보이지 않게). */
function handPatch(count: number, groups: YutSeatView['handGroups']): Partial<YutSeatView> {
  return { handCount: count, handGroups: groups ?? undefined };
}

function patchTurn(turn: YutTurnView | null, patch: Partial<YutTurnView>): YutTurnView | null {
  return turn ? { ...turn, ...patch } : turn;
}

/**
 * 윷마당 방 상태 — 순수 리듀서(D-124: 순번 판정은 `useStompRoom` 이 끝낸다). 판을 바꾸는 공개 이벤트는 판 스냅샷·남은 결과를 결과값으로
 * 싣고 와서 그대로 바꿔 끼운다(같은 이벤트 두 번이어도 같다). 갈 수 있는 곳은 `TURN_OPTIONS`, 쓸 수 있는 카드는 비공개 `CARD_OPTIONS` 가
 * 실어 온 값만 쓴다 — 클라는 길을 계산하지 않는다.
 */
export const useYutMadangStore = create<YutMadangRoomState & YutMadangActions>((set, get) => ({
  ...INITIAL,

  reset(roomId) {
    set({ ...INITIAL, roomId, disconnectedSeats: new Set(), shaking: {} });
  },

  applySnapshot(snap) {
    const t = snap.tableView;
    const p = snap.privateHand;
    const now = Date.now();
    set({
      phase: t.phase,
      mode: t.mode,
      piecesPerSide: t.piecesPerSide,
      firstSeat: t.firstSeat,
      seats: t.seats.map((x) => ({ ...x, handGroups: x.handGroups ?? undefined })),
      board: t.board ?? EMPTY_BOARD,
      turn: t.turn,
      handover: t.handover,
      moves: t.moves ?? [],
      result: t.result,
      resultFromEvent: false,
      turnClock: typeof t.turnRemainingMs === 'number' ? { since: now, remainingMs: t.turnRemainingMs } : null,
      draftClock: typeof t.draftRemainingMs === 'number' ? { since: now, remainingMs: t.draftRemainingMs } : null,
      hand: p?.hand ?? [],
      offer: p?.offer ?? [],
      cardMoves: p?.cardMoves ?? [],
      cardUses: p?.cardUses ?? [],
      lastThrow: null,
      lastNak: null,
      lastMove: null,
      lastCapture: null,
      lastCard: null,
      lastDiscard: null,
      ...UI_CLEAR,
      pendingAt: null,
      disconnectedSeats: new Set(snap.disconnectedSeats ?? []),
      errorMessage: null,
    });
  },

  applyEvent(envelope) {
    const { type, payload } = envelope;
    const seq = envelope.seq ?? 0;
    const st = get();
    if (st.result && type !== 'PLAYER_DISCONNECTED' && type !== 'PLAYER_RECONNECTED') return 'ignored';
    const now = Date.now();
    switch (type) {
      case 'PLAYER_DISCONNECTED':
      case 'PLAYER_RECONNECTED': {
        const { seat } = payload as { seat: number };
        const next = new Set(st.disconnectedSeats);
        if (type === 'PLAYER_DISCONNECTED') next.add(seat);
        else next.delete(seat);
        set({ disconnectedSeats: next });
        return 'applied';
      }
      case 'YUT_SHAKING': {
        const p = payload as YutShakingPayload;
        const prev = st.shaking[p.seat];
        if (prev && prev.n >= p.n) return 'applied'; // 낡은 프레임
        set({ shaking: { ...st.shaking, [p.seat]: { shaking: p.shaking, n: p.n, at: now } } });
        return 'applied';
      }
      case 'DRAFT_PICKED': {
        const p = payload as DraftPickedPayload;
        set({ seats: withSeat(st.seats, p.seat, { choosing: false, ...handPatch(p.handGroups?.length ?? 1, p.handGroups) }) });
        return 'applied';
      }
      case 'TURN_STARTED': {
        const p = payload as TurnStartedPayload;
        set({
          phase: 'PLAYING',
          board: p.board,
          handover: p.handover,
          seats: st.seats.map((s) => ({ ...s, choosing: false })),
          turn: {
            seat: p.seat,
            no: p.turnNo,
            throwsLeft: 1,
            results: [],
            thrown: 0,
            cardUsed: false,
            bokTaken: false,
            jwibul: false,
            ogokbap: false,
            throwChoice: [],
            choiceSticks: [],
            bokPending: false,
            afterThrowWindow: false,
          },
          moves: [],
          offer: [],
          draftClock: null,
          turnClock: { since: now, remainingMs: null },
          turnEpoch: st.turnEpoch + 1,
          shaking: {},
          ...UI_CLEAR,
          pendingAt: null,
        });
        return 'applied';
      }
      case 'YUT_THROWN': {
        const p = payload as YutThrownPayload;
        if (!st.turn || st.turn.seat !== p.seat) return 'unhandled';
        set({
          turn: patchTurn(st.turn, {
            throwsLeft: p.throwsLeft,
            results: p.results,
            thrown: st.turn.thrown + 1,
            afterThrowWindow: p.throwsLeft === 0 && p.results.length > 0,
          }),
          handover: p.forced ? null : st.handover,
          lastThrow: { seat: p.seat, sticks: p.sticks, result: p.result, forced: p.forced, seq, power: powerOf(p.power), nak: false, fxSeq: st.fxSeq + 1, before: beforeThrow(st.turn) },
          shaking: { ...st.shaking, [p.seat]: { shaking: false, n: st.shaking[p.seat]?.n ?? 0, at: now } },
          fxSeq: st.fxSeq + 1,
          ...UI_CLEAR,
          pendingAt: null,
        });
        return 'applied';
      }
      case 'YUT_NAK': {
        // D-382 — 낙: 던지기 하나가 결과 없이 사라진다. 남은 던지기·결과는 이벤트 값 그대로(결과값).
        const p = payload as YutNakPayload;
        if (!st.turn || st.turn.seat !== p.seat) return 'unhandled';
        const fxSeq = st.fxSeq + 1;
        set({
          turn: patchTurn(st.turn, {
            throwsLeft: p.throwsLeft,
            results: p.results,
            thrown: st.turn.thrown + 1,
            afterThrowWindow: p.throwsLeft === 0 && p.results.length > 0,
          }),
          lastThrow: { seat: p.seat, sticks: nakSticks(seq, p.seat), result: null, forced: false, seq, power: powerOf(p.power), nak: true, fxSeq, before: beforeThrow(st.turn) },
          lastNak: { seat: p.seat, turnNo: st.turn.no, fxSeq },
          shaking: { ...st.shaking, [p.seat]: { shaking: false, n: st.shaking[p.seat]?.n ?? 0, at: now } },
          fxSeq,
          ...UI_CLEAR,
          pendingAt: null,
        });
        return 'applied';
      }
      case 'THROWS_OFFERED': {
        const p = payload as ThrowsOfferedPayload;
        if (!st.turn || st.turn.seat !== p.seat) return 'unhandled';
        set({
          turn: patchTurn(st.turn, {
            throwChoice: p.results,
            choiceSticks: p.sticks,
            thrown: st.turn.thrown + 1,
            throwsLeft: Math.max(0, st.turn.throwsLeft - 1),
          }),
          handover: null,
          lastThrow: { seat: p.seat, sticks: p.sticks[1], result: p.results[1], forced: false, seq, power: powerOf(p.power), nak: false, fxSeq: st.fxSeq + 1, before: beforeThrow(st.turn) },
          shaking: { ...st.shaking, [p.seat]: { shaking: false, n: st.shaking[p.seat]?.n ?? 0, at: now } },
          fxSeq: st.fxSeq + 1,
          pendingAt: null,
        });
        return 'applied';
      }
      case 'THROW_CHOSEN': {
        const p = payload as ThrowChosenPayload;
        set({
          turn: patchTurn(st.turn, {
            throwChoice: [],
            choiceSticks: [],
            throwsLeft: p.throwsLeft,
            results: p.results,
            afterThrowWindow: p.throwsLeft === 0 && p.results.length > 0,
          }),
          pendingAt: null,
        });
        return 'applied';
      }
      case 'PIECE_MOVED': {
        const p = payload as PieceMovedPayload;
        set({
          board: p.board,
          turn: patchTurn(st.turn, {
            throwsLeft: p.throwsLeft,
            results: p.results,
            bokPending: p.bok,
            bokTaken: st.turn?.bokTaken || p.bok,
            cardUsed: st.turn?.cardUsed || p.card !== null,
            afterThrowWindow: false,
          }),
          seats:
            typeof p.handCount === 'number'
              ? withSeat(st.seats, p.seat, handPatch(p.handCount, p.handGroups))
              : p.card
                ? withSeat(st.seats, p.seat, handPatch(Math.max(0, (st.seats.find((s) => s.seat === p.seat)?.handCount ?? 1) - 1), undefined))
                : st.seats,
          moves: [],
          lastMove: p,
          lastCapture: captureOf(p, st.board) ?? st.lastCapture,
          fxSeq: st.fxSeq + 1,
          ...UI_CLEAR,
          pendingAt: null,
        });
        return 'applied';
      }
      case 'RESULT_DISCARDED': {
        const p = payload as ResultDiscardedPayload;
        set({ turn: patchTurn(st.turn, { results: p.results }) });
        return 'applied';
      }
      case 'CARD_USED': {
        const p = payload as CardUsedPayload;
        set({
          board: p.board,
          handover: p.handover ?? st.handover,
          turn: patchTurn(st.turn, {
            throwsLeft: p.throwsLeft,
            results: p.results,
            cardUsed: true,
            ogokbap: st.turn?.ogokbap || p.card === 'OGOKBAP',
            jwibul: st.turn?.jwibul || p.card === 'JWIBULNORI',
            afterThrowWindow: p.throwsLeft === 0 && p.results.length > 0 && p.card === 'DEOWIPALGI',
          }),
          seats: st.seats.map((s) => ({
            ...s,
            ...handPatch(p.handCounts[s.seat] ?? s.handCount, p.seatHandGroups ? p.seatHandGroups[s.seat] : undefined),
          })),
          lastCard: p,
          lastThrow:
            p.rethrow && p.rethrowSticks !== null
              ? { seat: p.seat, sticks: p.rethrowSticks, result: p.rethrow, forced: false, seq, power: 0, nak: false, fxSeq: st.fxSeq + 1, before: beforeThrow(st.turn) }
              : st.lastThrow,
          fxSeq: st.fxSeq + 1,
          ...UI_CLEAR,
          pendingAt: null,
        });
        return 'applied';
      }
      case 'CARD_GAINED': {
        const p = payload as CardGainedPayload;
        // 복 칸 제시는 차례인 사람에게만 있다 — 그 사람의 고르기가 끝났으면(내가 아니면 내 제시는 이미 비어 있다) 비운다.
        set({
          seats: withSeat(st.seats, p.seat, handPatch(p.handCount, p.handGroups)),
          turn: patchTurn(st.turn, { bokPending: false }),
          offer: st.turn?.seat === p.seat ? [] : st.offer,
          pendingAt: null,
        });
        return 'applied';
      }
      case 'CARD_DISCARDED': {
        const p = payload as CardDiscardedPayload;
        set({ seats: withSeat(st.seats, p.seat, handPatch(p.handCount, p.handGroups)), lastDiscard: p, fxSeq: st.fxSeq + 1 });
        return 'applied';
      }
      case 'SEAT_OUT': {
        const p = payload as { seat: number; board: YutBoardView };
        set({ seats: withSeat(st.seats, p.seat, { out: true, choosing: false, handCount: 0, handGroups: [] }), board: p.board });
        return 'applied';
      }
      case 'TURN_OPTIONS': {
        const p = payload as TurnOptionsPayload;
        if (st.turn && st.turn.no !== p.turnNo) return 'applied';
        set({ moves: p.moves });
        return 'applied';
      }
      case 'MATCH_ENDED': {
        const { result } = payload as { result: YutMatchResult };
        set({
          result,
          resultFromEvent: true,
          phase: 'ENDED',
          turn: null,
          moves: [],
          offer: [],
          turnClock: null,
          draftClock: null,
          shaking: {},
          ...UI_CLEAR,
          pendingAt: null,
        });
        return 'applied';
      }
      default:
        return 'ignored';
    }
  },

  applyPrivate(type, payload) {
    switch (type) {
      case 'CARD_OFFER': {
        const p = payload as { options: YutCard[] };
        set({ offer: p.options, pendingAt: null });
        return;
      }
      case 'HAND_UPDATED': {
        const p = payload as { hand: YutCard[] };
        // 시작 고르기가 끝나면 손이 바뀐다 — 제시는 비운다(복 칸 제시는 CARD_GAINED 가 비운다).
        set({ hand: p.hand, offer: get().phase === 'DRAFT' ? [] : get().offer });
        return;
      }
      case 'CARD_OPTIONS': {
        const p = payload as CardOptionsPayload;
        set({ cardMoves: p.cardMoves, cardUses: p.cardUses });
        return;
      }
      default:
    }
  },

  setError(message, sticky) {
    set((s) => errorNoticePatch(s, message, sticky));
  },

  select(piece) {
    set({ selected: piece, targeting: null });
  },

  startTargeting(t) {
    set({ targeting: t, selected: null, holding: null });
  },

  hold(card) {
    set({ holding: card, selected: null, targeting: null });
  },

  markPending() {
    set({ pendingAt: Date.now() });
  },

  clearPending() {
    set({ pendingAt: null });
  },

  requestResync() {
    set((s) => ({ resyncNonce: s.resyncNonce + 1 }));
  },
}));
