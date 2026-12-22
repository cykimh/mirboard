import { create } from 'zustand';
import type { Card, Hand, PrivateHand, TableView, TichuDeclaration } from '@/types/tichu';
import { cardKey } from '@/types/tichu';
import type { ApplyEventResult } from '@/types/stomp';
import { effectForHandType, useEffectStore } from './effectStore';
import { roundIsOver, roundTailOf, type ClosedTrick, type RoundTail } from './tichuRoundTail';
import { errorNoticePatch } from '@/components/notice/errorNotice';
import {
  EMPTY_TRICK_LOG,
  reconcileTrickLog,
  trickAfterPassed,
  trickAfterPlayed,
  trickAfterTaken,
  type LastTrick,
  type TrickPlay,
} from './trickLog';

/**
 * 패스 단계에서 좌석별 슬롯. UI 가 카드를 클릭할 때 활성 슬롯에 카드 키를 저장.
 */
export type PassSlot = 'left' | 'partner' | 'right';

export interface TichuRoomState {
  roomId: string | null;
  tableView: TableView | null;
  privateHand: PrivateHand | null;
  selectedCardKeys: Set<string>;
  /** 패스 단계 전용: 슬롯별 카드 키. */
  passSelection: Record<PassSlot, string | null>;
  /**
   * Phase 13B(#1): 슬롯 미배정 상태로 선택된 카드 키 (카드 먼저 → 슬롯 나중).
   * null 이면 선택 대기 없음.
   */
  pendingPassCardKey: string | null;
  /** Phase 5e: 손패의 클라이언트 정렬 순서. 빈 배열이면 서버 분배 순서 사용. */
  sortOrder: string[];
  errorMessage: string | null;
  /** D-269 — `components/notice/errorNotice` 참고(같은 문구 재발생·지속 오류). */
  errorSeq: number;
  errorSticky: boolean;
  roundEnded: { teamAScore: number; teamBScore: number; firstFinisherSeat: number } | null;
  matchEnded: {
    winningTeam: 'A' | 'B';
    finalScores: { A?: number; B?: number };
    roundsPlayed: number;
    /** P5 — 승리팀 MVP userId/문구. 탈주 종료 등 미산정 시 null. */
    mvpUserId?: number | null;
    mvpStat?: string | null;
  } | null;
  /** Phase 15(#1): 매치 전체 라운드별 점수 누적 (ROUND_ENDED 누적; reset 시 비움). */
  roundHistory: {
    teamAScore: number;
    teamBScore: number;
    firstFinisherSeat: number;
    doubleVictory: boolean;
  }[];
  /** Phase 15(#6): 현재 차례 시작 시각(클라 epoch ms). 턴 카운트다운 표시용. */
  turnStartedAt: number | null;
  /** 현재 연결이 끊긴 플레이어 좌석 — PLAYER_DISCONNECTED/RECONNECTED + resync 로 동기화. */
  disconnectedSeats: Set<number>;
  /** P4(5) — 패스로 받은 3장 + 출처(본인 큐 CARDS_RECEIVED). 모달 표시용, reset/닫기 시 정리. */
  lastReceived: { card: Card; fromSeat: number }[] | null;
  /** D-387 — 이번 트릭에서 나온 조합·패스(나온 순서). 공개 이벤트로만 모은다(`trickLog`). */
  trickPlays: TrickPlay[];
  /** D-387 — 직전 트릭을 누가 몇 점 가져갔는지. */
  lastTrick: LastTrick | null;
  /** D-394 — 방금 걷힌 트릭(다음 카드가 나오면 비운다). `roundTail` 의 재료. */
  closedTrick: ClosedTrick | null;
  /** D-394 — 방금 끝난 라운드의 마지막 모습. 게임판이 `useLinger` 로 잠깐 더 그린다. */
  roundTail: RoundTail | null;
}

export interface TichuActions {
  reset: (roomId: string) => void;
  applySnapshot: (
    snapshot: {
      tableView: TableView;
      privateHand: PrivateHand;
      disconnectedSeats?: number[];
    },
  ) => void;
  applyPrivateHand: (hand: PrivateHand) => void;
  /**
   * Phase 5d: 공개 이벤트를 부분 패치로 store 에 반영한다. 순번 판정(중복·구멍)은 훅이
   * 이미 끝냈다(D-124) — 여기 오는 것은 바로 다음 순번이거나 순번 없는 메타 이벤트뿐이다.
   * 반환값:
   *   'applied'    — 패치 성공.
   *   'unhandled'  — 본 이벤트 타입은 reducer 가 없음, 훅이 /resync 한다.
   */
  applyEvent: (envelope: { type: string; seq?: number; payload: unknown }) => ApplyEventResult;
  setError: (message: string | null, sticky?: boolean) => void;
  setRoundEnded: (info: TichuRoomState['roundEnded']) => void;
  setMatchEnded: (info: TichuRoomState['matchEnded']) => void;
  setReceived: (items: { card: Card; fromSeat: number }[]) => void;
  clearReceived: () => void;
  toggleCardSelection: (card: Card) => void;
  clearSelection: () => void;
  /** Phase 13B(#1): 카드 클릭 → 슬롯 미배정 pending 선택 (같은 카드 재클릭 시 해제). */
  selectPassCard: (card: Card) => void;
  /** Phase 13B(#1): pending 카드를 슬롯에 배정. pending 없이 채워진 슬롯 클릭 시 해제. */
  assignPassSlot: (slot: PassSlot) => void;
  clearPassSelection: () => void;
  /** Phase 5e: 드래그 종료 시 호출. fromKey 위치의 카드를 toKey 직전으로 이동. */
  reorderHand: (fromKey: string, toKey: string) => void;
}

const EMPTY_PASS: Record<PassSlot, string | null> = {
  left: null,
  partner: null,
  right: null,
};

interface PlayedPayload {
  seat: number;
  hand: Hand;
}
interface PassedPayload { seat: number }
interface TurnChangedPayload { currentTurnSeat: number }
interface TrickTakenPayload { takerSeat: number; trickPoints: number }
interface PlayerFinishedPayload { seat: number; order: number }
interface TichuDeclaredPayload { seat: number; kind: TichuDeclaration }
interface WishMadePayload { rank: number }
interface WishClearedPayload { rank: number }
interface DragonGivenPayload { fromSeat: number; toSeat: number }
interface PlayerReadyPayload { seat: number }
interface PassingSubmittedPayload { seat: number }
interface RoundEndedPayload {
  score: {
    teamAScore: number;
    teamBScore: number;
    firstFinisherSeat: number;
    doubleVictory?: boolean;
  };
}
interface MatchEndedPayload {
  winningTeam: 'A' | 'B';
  finalScores: { A?: number; B?: number };
  roundsPlayed: number;
  mvpUserId?: number | null;
  mvpStat?: string | null;
}

function teamOf(seat: number): 'A' | 'B' {
  return seat % 2 === 0 ? 'A' : 'B';
}

function withHandCountDelta(
  table: TableView,
  seat: number,
  delta: number,
): TableView {
  const next = { ...table.handCounts };
  next[seat] = Math.max(0, (next[seat] ?? 0) + delta);
  return { ...table, handCounts: next };
}

/** Phase 5e: 정렬용 카드 순위. Mahjong=1, 일반=rank, Dragon=15, Phoenix=16, Dog=17. */
function sortRank(c: Card): number {
  if (c.special) {
    switch (c.special) {
      case 'MAHJONG':
        return 1;
      case 'DRAGON':
        return 15;
      case 'PHOENIX':
        return 16;
      case 'DOG':
        return 17;
    }
  }
  return c.rank;
}

/** Phase 5e: 같은 rank 안에서 suit 안정 정렬 (JADE<SWORD<PAGODA<STAR). */
const SUIT_ORDER: Record<string, number> = {
  JADE: 0,
  SWORD: 1,
  PAGODA: 2,
  STAR: 3,
};

/** Phase 13A(#5): 랭크순 비교자 (sortRank → suit 안정). */
function byRank(a: Card, b: Card): number {
  const r = sortRank(a) - sortRank(b);
  if (r !== 0) return r;
  const sa = a.suit ? SUIT_ORDER[a.suit] : 999;
  const sb = b.suit ? SUIT_ORDER[b.suit] : 999;
  return sa - sb;
}

/**
 * Phase 5e/13A: 손패 표시 순서. sortOrder 가 있으면 (사용자가 드래그로 수동
 * 재배열) 그 순서, 없으면 **기본 랭크순** (#5 — 별도 정렬 버튼 없이 항상 정렬).
 * 새 손패마다 sortOrder 가 [] 로 리셋되므로 라운드마다 자동 랭크순.
 */
export function sortedHand(state: TichuRoomState): Card[] {
  const hand = state.privateHand?.cards ?? [];
  if (state.sortOrder.length === 0) return [...hand].sort(byRank);
  const byKey = new Map<string, Card>();
  for (const c of hand) byKey.set(cardKey(c), c);
  const result: Card[] = [];
  for (const key of state.sortOrder) {
    const c = byKey.get(key);
    if (c) {
      result.push(c);
      byKey.delete(key);
    }
  }
  // sortOrder 에 없던 새 카드: 원래 서버 순서대로 뒤에.
  for (const c of hand) {
    if (byKey.has(cardKey(c))) result.push(c);
  }
  return result;
}

export const useTichuStore = create<TichuRoomState & TichuActions>((set, get) => ({
  roomId: null,
  tableView: null,
  privateHand: null,
  selectedCardKeys: new Set(),
  passSelection: { ...EMPTY_PASS },
  pendingPassCardKey: null,
  sortOrder: [],
  errorMessage: null,
  errorSeq: 0,
  errorSticky: false,
  roundEnded: null,
  matchEnded: null,
  roundHistory: [],
  turnStartedAt: null,
  disconnectedSeats: new Set(),
  lastReceived: null,
  trickPlays: [],
  lastTrick: null,
  closedTrick: null,
  roundTail: null,

  reset(roomId) {
    set({
      roomId,
      tableView: null,
      privateHand: null,
      selectedCardKeys: new Set(),
      passSelection: { ...EMPTY_PASS },
      pendingPassCardKey: null,
      sortOrder: [],
      errorMessage: null,
      roundEnded: null,
      matchEnded: null,
      roundHistory: [],
      turnStartedAt: null,
      disconnectedSeats: new Set(),
      lastReceived: null,
      ...EMPTY_TRICK_LOG,
      closedTrick: null,
      roundTail: null,
    });
  },

  applySnapshot({ tableView, privateHand, disconnectedSeats }) {
    // D-126 — 끝난 라운드가 하나도 없으면 새 매치(리매치)다. 같은 매치 안의 resync(다음 라운드
    // 시작·화면 복귀)는 종료 표시를 지우지 않는다 — 예전엔 ROUND_ENDED 리듀서가 늘 구멍에 막혀
    // 돌지 않아 지울 것도 없었지만, 이제는 지우면 라운드 결과가 다음 라운드 resync 에 바로 사라진다.
    const newMatch = (tableView.completedRounds ?? []).length === 0;
    set({
      tableView,
      privateHand,
      // D-387 — 스냅샷에는 트릭 이력이 없다: 맨 위 조합이 기록과 맞으면 유지, 아니면 다시 시작.
      ...reconcileTrickLog(get(), tableView),
      errorMessage: null,
      // 재동기화 시 카운트다운은 정확한 잔여시간을 알 수 없으므로 현재시각 기준 근사.
      turnStartedAt: Date.now(),
      disconnectedSeats: new Set(disconnectedSeats ?? []),
      // D-108 — 라운드 내역은 서버 권위값으로 **교체**한다. append 였다면 재접속마다
      // 같은 라운드가 중복으로 쌓인다. 라이브 ROUND_ENDED append 는 즉시 반응성 때문에
      // 그대로 두고, 어긋나면 다음 resync 가 교정하는 구조.
      roundHistory: tableView.completedRounds ?? [],
      // D-82 — 리매치로 새 매치가 시작되면 resync 가 들어오므로 종료 배너를 정리.
      // (매치 중 재접속 시엔 어차피 null 이라 무해.)
      ...(newMatch ? { matchEnded: null, roundEnded: null } : {}),
      // D-394 — 라운드가 끝나자마자 다음 라운드 분배가 resync 로 온다. 마지막 패를 보여 주는 도중이라 같은 값을 지키고, 그 뒤로는 비운다.
      ...(tableView.phase === 'DEALING' || tableView.phase === 'ROUND_END' ? {} : { roundTail: null }),
    });
  },

  applyPrivateHand(hand) {
    set({ privateHand: hand });
  },

  applyEvent(envelope) {
    const table = get().tableView;
    const advance = (next: TableView) => set({ tableView: next });

    switch (envelope.type) {
      case 'PLAYED': {
        if (!table) return 'unhandled';
        const p = envelope.payload as PlayedPayload;
        let next = withHandCountDelta(table, p.seat, -p.hand.cards.length);
        next = { ...next, currentTop: p.hand, currentTopSeat: p.seat };
        set({
          tableView: next,
          ...trickAfterPlayed(get(), p.seat, p.hand, table.currentTop === null),
          closedTrick: null,
          roundTail: null,
        });
        // Phase 8G — 하이핸드 (BOMB / STRAIGHT_FLUSH_BOMB) 시 화면 이펙트 trigger.
        const fx = effectForHandType(p.hand.type);
        if (fx) useEffectStore.getState().trigger(fx);
        return 'applied';
      }
      case 'PASSED': {
        // TableView 에 passedSeats 는 노출되지 않으므로 반영할 것이 없다 (다음 TURN_CHANGED 가 차례 갱신).
        if (!table) return 'unhandled';
        // D-387 — 공개 뷰는 그대로지만 이번 트릭 이력에는 남긴다(좌석 앞 "패스" 표).
        const p = envelope.payload as PassedPayload;
        set(trickAfterPassed(get(), p.seat));
        return 'applied';
      }
      case 'TURN_CHANGED': {
        if (!table) return 'unhandled';
        const p = envelope.payload as TurnChangedPayload;
        // Phase 15(#6) — 차례 전환 시각 기록 (클라 로컬 카운트다운 기준).
        // D-126 — 지난 차례의 에러 문구도 지운다(예전엔 매 플레이 resync 가 지웠다).
        set({
          tableView: { ...table, currentTurnSeat: p.currentTurnSeat },
          turnStartedAt: Date.now(),
          errorMessage: null,
        });
        return 'applied';
      }
      case 'TRICK_TAKEN': {
        if (!table) return 'unhandled';
        const p = envelope.payload as TrickTakenPayload;
        // D-241 — 가운데 카드 더미가 가져간 좌석으로 쓸려 가는 연출(화면만 — 상태 갱신은 아래 그대로).
        // D-394 — 라운드의 마지막 트릭은 게임판이 마지막 패를 보여 준 뒤에 쓸어 간다.
        if (table.currentTop && !roundIsOver(table.finishingOrder)) {
          useEffectStore.getState().pushArenaFx({
            kind: 'TRICK_SWEEP',
            seat: p.takerSeat,
            cards: table.currentTop.cards.slice(0, 6),
            points: p.trickPoints,
          });
        }
        const team = teamOf(p.takerSeat);
        const nextScores = {
          ...table.roundScores,
          [team]: (table.roundScores[team] ?? 0) + p.trickPoints,
        };
        set({
          tableView: { ...table, currentTop: null, currentTopSeat: -1, roundScores: nextScores },
          ...trickAfterTaken(get(), p.takerSeat, p.trickPoints),
          closedTrick: table.currentTop && {
            top: table.currentTop,
            topSeat: table.currentTopSeat,
            plays: get().trickPlays,
            takerSeat: p.takerSeat,
            points: p.trickPoints,
          },
        });
        return 'applied';
      }
      case 'PLAYER_FINISHED': {
        if (!table) return 'unhandled';
        const p = envelope.payload as PlayerFinishedPayload;
        const handCounts = { ...table.handCounts, [p.seat]: 0 };
        const finishingOrder = table.finishingOrder.includes(p.seat)
          ? table.finishingOrder
          : [...table.finishingOrder, p.seat];
        advance({ ...table, handCounts, finishingOrder });
        return 'applied';
      }
      case 'TICHU_DECLARED': {
        if (!table) return 'unhandled';
        const p = envelope.payload as TichuDeclaredPayload;
        const declarations = { ...table.declarations, [p.seat]: p.kind };
        advance({ ...table, declarations });
        // Phase 15(#4) — 모두가 인지하도록 중앙 대형 배너 이펙트.
        useEffectStore.getState().trigger(
          'TICHU_DECLARED',
          `${p.kind === 'GRAND_TICHU' ? '👑 그랜드 티츄!' : '🔔 티츄!'} · 시트 ${p.seat}`,
          p.kind === 'GRAND_TICHU',
        );
        // D-241 — 선언한 좌석에 인장이 찍힌다.
        useEffectStore.getState().pushArenaFx({
          kind: 'DECLARE_STAMP',
          seat: p.seat,
          grand: p.kind === 'GRAND_TICHU',
        });
        return 'applied';
      }
      case 'WISH_MADE': {
        if (!table) return 'unhandled';
        const p = envelope.payload as WishMadePayload;
        advance({ ...table, activeWishRank: p.rank });
        // D-241 — 가운데에 소원 패가 뜬다.
        useEffectStore.getState().pushArenaFx({ kind: 'WISH', rank: p.rank });
        return 'applied';
      }
      case 'WISH_CLEARED': {
        // D-126 — 소원 숫자가 나왔거나 용 트릭을 양도했다. 예전엔 이벤트가 없어 매 플레이
        // resync 가 우연히 지워 주던 표시다.
        if (!table) return 'unhandled';
        envelope.payload as WishClearedPayload;
        advance({ ...table, activeWishRank: null });
        return 'applied';
      }
      case 'DRAGON_GIVEN': {
        // 발행 시점에 TRICK_TAKEN 도 같이 들어오므로 별도 패치 없음.
        if (!table) return 'unhandled';
        const p = envelope.payload as DragonGivenPayload;
        // D-241 — 용 패가 준 사람에게서 받는 사람에게 건너간다(뒤따르는 TRICK_TAKEN 이 더미를 쓸어 간다).
        useEffectStore.getState().pushArenaFx({ kind: 'DRAGON_GIVEN', fromSeat: p.fromSeat, seat: p.toSeat });
        return 'applied';
      }
      case 'PLAYER_READY': {
        if (!table) return 'unhandled';
        const p = envelope.payload as PlayerReadyPayload;
        if (table.readySeats.includes(p.seat)) return 'applied';
        advance({ ...table, readySeats: [...table.readySeats, p.seat].sort() });
        return 'applied';
      }
      case 'PASSING_SUBMITTED': {
        if (!table) return 'unhandled';
        const p = envelope.payload as PassingSubmittedPayload;
        if (table.passingSubmittedSeats.includes(p.seat)) return 'applied';
        advance({
          ...table,
          passingSubmittedSeats: [...table.passingSubmittedSeats, p.seat].sort(),
        });
        return 'applied';
      }
      case 'ROUND_ENDED': {
        const p = envelope.payload as RoundEndedPayload;
        set((s) => ({
          roundTail: roundTailOf(s.tableView, s.closedTrick, s.privateHand, s.trickPlays),
          closedTrick: null,
          // D-126 — 서버 ROUND_END 뷰와 같게. 비최종 라운드는 같은 배치의 ROUND_STARTED resync 가
          // 곧 덮지만, 최종 라운드는 resync 가 없어 마지막에 낸 좌석이 차례로 남았다.
          tableView: s.tableView && {
            ...s.tableView,
            phase: 'ROUND_END',
            currentTurnSeat: -1,
            currentTop: null,
            currentTopSeat: -1,
            activeWishRank: null,
            roundScores: { A: p.score.teamAScore, B: p.score.teamBScore },
          },
          ...EMPTY_TRICK_LOG,
          roundEnded: p.score,
          roundHistory: [
            ...s.roundHistory,
            {
              teamAScore: p.score.teamAScore,
              teamBScore: p.score.teamBScore,
              firstFinisherSeat: p.score.firstFinisherSeat,
              doubleVictory: p.score.doubleVictory ?? false,
            },
          ],
        }));
        return 'applied';
      }
      case 'PLAYER_DISCONNECTED': {
        const p = envelope.payload as { seat: number };
        const next = new Set(get().disconnectedSeats);
        next.add(p.seat);
        set({ disconnectedSeats: next });
        return 'applied';
      }
      case 'PLAYER_RECONNECTED': {
        const p = envelope.payload as { seat: number };
        const next = new Set(get().disconnectedSeats);
        next.delete(p.seat);
        set({ disconnectedSeats: next });
        return 'applied';
      }
      case 'MATCH_ENDED': {
        const p = envelope.payload as MatchEndedPayload;
        set({
          // D-126 — 누적 점수도 최종값으로(라운드 종료 뒤 resync 가 없다).
          ...(table ? { tableView: { ...table, matchScores: p.finalScores } } : {}),
          matchEnded: {
            winningTeam: p.winningTeam,
            finalScores: p.finalScores,
            roundsPlayed: p.roundsPlayed,
            mvpUserId: p.mvpUserId ?? null,
            mvpStat: p.mvpStat ?? null,
          },
        });
        return 'applied';
      }
      default:
        // 라이프사이클 이벤트 (DEALING_PHASE_STARTED, PASSING_STARTED, CARDS_PASSED,
        // PLAYING_STARTED, ROUND_STARTED) 와 미지 타입은 /resync 위임.
        return 'unhandled';
    }
  },

  setError(message, sticky) {
    set((s) => errorNoticePatch(s, message, sticky));
  },

  setRoundEnded(info) {
    set({ roundEnded: info });
  },

  setMatchEnded(info) {
    set({ matchEnded: info });
  },

  setReceived(items) {
    set({ lastReceived: items });
  },

  clearReceived() {
    set({ lastReceived: null });
  },

  toggleCardSelection(card) {
    const key = cardKey(card);
    const next = new Set(get().selectedCardKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    set({ selectedCardKeys: next });
  },

  clearSelection() {
    set({ selectedCardKeys: new Set() });
  },

  selectPassCard(card) {
    const key = cardKey(card);
    const { pendingPassCardKey, passSelection } = get();
    // 같은 카드 재클릭 → pending 해제.
    if (pendingPassCardKey === key) {
      set({ pendingPassCardKey: null });
      return;
    }
    // 이미 슬롯에 배정된 카드를 다시 클릭 → 슬롯에서 빼서 pending 으로.
    const next: Record<PassSlot, string | null> = { ...passSelection };
    let wasAssigned = false;
    (Object.keys(next) as PassSlot[]).forEach((s) => {
      if (next[s] === key) {
        next[s] = null;
        wasAssigned = true;
      }
    });
    set({
      pendingPassCardKey: key,
      passSelection: wasAssigned ? next : passSelection,
    });
  },

  assignPassSlot(slot) {
    const { pendingPassCardKey, passSelection } = get();
    const next: Record<PassSlot, string | null> = { ...passSelection };
    if (pendingPassCardKey === null) {
      // pending 없음 + 채워진 슬롯 클릭 → 해당 슬롯 해제 (되돌리기).
      if (next[slot] !== null) {
        next[slot] = null;
        set({ passSelection: next });
      }
      return;
    }
    // pending 카드를 slot 에 배정. 같은 카드가 다른 슬롯에 있으면 비움.
    (Object.keys(next) as PassSlot[]).forEach((s) => {
      if (next[s] === pendingPassCardKey) next[s] = null;
    });
    next[slot] = pendingPassCardKey;
    set({ passSelection: next, pendingPassCardKey: null });
  },

  clearPassSelection() {
    set({ passSelection: { ...EMPTY_PASS }, pendingPassCardKey: null });
  },

  reorderHand(fromKey, toKey) {
    const hand = get().privateHand?.cards ?? [];
    if (hand.length === 0) return;
    // 현재 표시 순서를 기준으로 재배열.
    const current = sortedHand(get()).map(cardKey);
    const fromIdx = current.indexOf(fromKey);
    const toIdx = current.indexOf(toKey);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
    const next = [...current];
    next.splice(fromIdx, 1);
    next.splice(toIdx, 0, fromKey);
    set({ sortOrder: next });
  },

}));
