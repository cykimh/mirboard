import { create } from 'zustand';
import type { ApplyEventResult, ResyncEnvelope } from '@/types/stomp';
import type {
  BidsRevealedPayload,
  BiddingStartedPayload,
  CardPlayedPayload,
  CompletedRoundView,
  HandDealtPayload,
  MatchEndedPayload,
  PlayedCardView,
  PlayingStartedPayload,
  RoundEndedPayload,
  RoundScorePayload,
  RoundScoreView,
  SeatDesertedPayload,
  SeatView,
  SkullCard,
  SkullKingPhase,
  SkullKingPrivateView,
  SkullKingTableView,
  TigressMode,
  TrickTakenPayload,
  TurnChangedPayload,
} from '@/types/skullking';
import { errorNoticePatch } from '@/components/notice/errorNotice';

/** 방금 정산된 트릭 — 승자 왕관을 잠시 유지하기 위한 스냅샷. */
export interface SettledTrick {
  cards: PlayedCardView[];
  winnerSeat: number;
  winningCard: SkullCard;
}

/**
 * D-394 — 방금 끝난 라운드의 마지막 모습. 서버는 마지막 카드부터 다음 라운드 예측까지 1~2ms 안에 보내므로, 상태를 바로 넘기되 이 값만
 * 남겨 게임판이 마지막 트릭을 잠깐 더 그린다(`useLinger`). 이벤트로만 생긴다 — 재접속한 화면에는 없다.
 */
export interface RoundTail {
  roundNumber: number;
  handSize: number;
  settled: SettledTrick;
  /** 라운드가 끝난 순간의 좌석(예측·획득 — 다음 라운드가 비우기 전). */
  seats: SeatView[];
  /** 이 라운드 점수가 더해지기 전. */
  cumulativeScores: Record<number, number>;
}

export interface SkullKingRoomState {
  roomId: string | null;

  // ── 공개 상태 (tableView 미러) ──
  phase: SkullKingPhase | null;
  roundNumber: number;
  /** 이 라운드의 트릭 수이자 예측 상한. 손패가 줄어도 불변 (§4). */
  handSize: number;
  startSeat: number;
  currentTurnSeat: number;
  seats: SeatView[];
  trick: PlayedCardView[];
  settledTrick: SettledTrick | null;
  roundTail: RoundTail | null;
  cumulativeScores: Record<number, number>;
  desertedSeats: number[];
  roundScores: Record<number, RoundScoreView>;
  /**
   * 끝난 라운드 기록, 라운드 번호 순 (D-120). resync 의 `completedRounds` 가 권위값이라
   * 통째로 교체하고, 라이브 `ROUND_ENDED` 는 같은 번호 기준 upsert 로만 덧댄다 — 그래서
   * 재접속을 몇 번 하든 중복 누적이 구조적으로 불가능하다.
   */
  completedRounds: CompletedRoundView[];

  // ── 본인 전용 ──
  mySeat: number;
  hand: SkullCard[];
  /** 전원 제출 전 구간의 내 예측값 (공개 후에는 seats[].bid 로 읽는다). */
  myBid: number | null;

  // ── UI 로컬 ──
  /** 손패 인덱스. 중복 특수 카드(해적 5장) 때문에 값이 아니라 인덱스로 고른다. */
  selectedIndex: number | null;
  tigressDeclaration: TigressMode | null;

  // ── 메타 ──
  disconnectedSeats: Set<number>;
  errorMessage: string | null;
  /** D-269 — `components/notice/errorNotice` 참고(같은 문구 재발생·지속 오류). */
  errorSeq: number;
  errorSticky: boolean;
  matchEnded: MatchEndedPayload | null;
  /** D-394 — 판 결과를 이 세션이 이벤트로 받았다(스냅샷으로 받은 결과면 false — 붙잡기·승패음이 없다). */
  matchEndedFresh: boolean;
  turnStartedAt: number;
}

export interface SkullKingActions {
  reset: (roomId: string) => void;
  applySnapshot: (
    snapshot: ResyncEnvelope<SkullKingTableView, SkullKingPrivateView>,
  ) => void;
  applyPrivateHand: (payload: HandDealtPayload) => void;
  applyEvent: (envelope: {
    type: string;
    seq?: number;
    payload: unknown;
  }) => ApplyEventResult;
  setError: (message: string | null, sticky?: boolean) => void;
  selectCard: (index: number | null) => void;
  setTigressDeclaration: (mode: TigressMode | null) => void;
}

const INITIAL: SkullKingRoomState = {
  roomId: null,
  phase: null,
  roundNumber: 0,
  handSize: 0,
  startSeat: 0,
  currentTurnSeat: -1,
  seats: [],
  trick: [],
  settledTrick: null,
  roundTail: null,
  cumulativeScores: {},
  desertedSeats: [],
  roundScores: {},
  completedRounds: [],
  mySeat: -1,
  hand: [],
  myBid: null,
  selectedIndex: null,
  tigressDeclaration: null,
  disconnectedSeats: new Set(),
  errorMessage: null,
  errorSeq: 0,
  errorSticky: false,
  matchEnded: null,
  matchEndedFresh: false,
  turnStartedAt: 0,
};

/** 예측값이 공개된 구간인가 (§5) — BIDDING 이면 아직 비공개. */
export function bidsRevealed(state: SkullKingRoomState): boolean {
  return state.phase !== null && state.phase !== 'BIDDING';
}

/**
 * 직전 라운드 결과 — 결과 패널·내 정보줄 '직전' 값이 읽는 순수 셀렉터 (D-120).
 *
 * 서버는 라운드 사이에 멈추지 않는다(`ROUND_ENDED` 와 다음 라운드 `BIDDING_STARTED` 가 한
 * 배치). 그래서 결과는 **다음 라운드 예측 중**에 보여 준다. 번호를 대칭으로 확인하는 것이
 * 요점이다 — 기록이 한 라운드 늦거나 빠진 과도 상태에서 엉뚱한 라운드를 "직전"이라 부르지
 * 않는다.
 *
 * - 매치 종료면 null (종료 패널이 대신한다)
 * - ROUND_END: 마지막 기록이 이 라운드면 그것, 아니면 `roundScores` 로 합성한다. 잠금 없는
 *   resync 가 RoundEnd 저장과 매치 저장 사이에 끼면 기록이 아직 없기 때문이다
 * - BIDDING: 마지막 기록이 바로 앞 라운드일 때만
 * - 그 외(PLAYING) null
 */
export function lastRoundResult(
  s: Pick<
    SkullKingRoomState,
    'matchEnded' | 'phase' | 'roundNumber' | 'completedRounds' | 'roundScores'
  >,
): CompletedRoundView | null {
  if (s.matchEnded) return null;
  const last = s.completedRounds[s.completedRounds.length - 1] ?? null;
  if (s.phase === 'ROUND_END') {
    if (last && last.roundNumber === s.roundNumber) return last;
    if (Object.keys(s.roundScores).length === 0) return null;
    return { roundNumber: s.roundNumber, scores: s.roundScores };
  }
  if (s.phase === 'BIDDING') {
    return last && last.roundNumber === s.roundNumber - 1 ? last : null;
  }
  return null;
}

/**
 * 이벤트 payload 의 좌석 점수 → 뷰. 서버 `RoundScore` 는 컴포넌트가 4개라 `total` 이 오지
 * 않는다 — 파생한다(resync 경로에는 명시로 온다).
 */
function toScoreViews(
  scores: Record<number, RoundScorePayload>,
): Record<number, RoundScoreView> {
  const views: Record<number, RoundScoreView> = {};
  Object.entries(scores).forEach(([seat, s]) => {
    views[Number(seat)] = {
      bid: s.bid,
      won: s.won,
      base: s.base,
      bonus: s.bonus,
      total: s.total ?? s.base + s.bonus,
    };
  });
  return views;
}

/** 같은 라운드 번호는 덮어쓰고 번호 순으로 정렬한 새 배열. */
function upsertRound(
  rounds: CompletedRoundView[],
  round: CompletedRoundView,
): CompletedRoundView[] {
  return [...rounds.filter((r) => r.roundNumber !== round.roundNumber), round].sort(
    (a, b) => a.roundNumber - b.roundNumber,
  );
}

/** 좌석 하나만 갱신한 새 배열. */
function patchSeat(
  seats: SeatView[],
  seat: number,
  patch: Partial<SeatView>,
): SeatView[] {
  return seats.map((s) => (s.seat === seat ? { ...s, ...patch } : s));
}

/** 같은 카드(무늬·숫자·특수 종류) 한 장만 뺀다 — 같은 종류 특수 카드가 여러 장이어도 하나만. */
function withoutCard(hand: SkullCard[], card: SkullCard): SkullCard[] {
  const i = hand.findIndex(
    (c) => c.suit === card.suit && c.rank === card.rank && c.special === card.special,
  );
  return i < 0 ? hand : [...hand.slice(0, i), ...hand.slice(i + 1)];
}

export const useSkullKingStore = create<SkullKingRoomState & SkullKingActions>(
  (set, get) => ({
    ...INITIAL,

    reset(roomId) {
      set({ ...INITIAL, roomId, disconnectedSeats: new Set() });
    },

    applySnapshot(snap) {
      const t = snap.tableView;
      const { roundTail, matchEnded, matchEndedFresh } = get();
      set({
        phase: t.phase,
        roundNumber: t.roundNumber,
        handSize: t.handSize,
        startSeat: t.startSeat,
        currentTurnSeat: t.currentTurnSeat,
        seats: t.seats,
        trick: t.trick,
        cumulativeScores: t.cumulativeScores ?? {},
        desertedSeats: t.desertedSeats ?? [],
        roundScores: t.roundScores ?? {},
        // D-120 — 권위값으로 통째 교체(append 아님). 필드가 없는 구 응답이면 빈 목록.
        completedRounds: t.completedRounds ?? [],
        // 관전자는 privateHand 가 null 이다 (서버 계약).
        mySeat: snap.privateHand?.seat ?? -1,
        hand: snap.privateHand?.hand ?? [],
        myBid: snap.privateHand?.myBid ?? null,
        disconnectedSeats: new Set(snap.disconnectedSeats ?? []),
        errorMessage: null,
        turnStartedAt: Date.now(),
        // settledTrick 은 보존한다 — resync 가 승자 왕관을 지우면 방금 트릭을 누가
        // 가져갔는지 화면에서 사라진다.
        // D-120 — 매치 결과도 서버 권위값이다. 예전엔 null 로 덮어 재접속·탭 전환 뒤
        // 종료 패널이 사라졌다.
        matchEnded: t.matchResult ?? null,
        matchEndedFresh: t.matchResult != null && matchEnded !== null && matchEndedFresh,
        // D-394 — 라운드가 바뀔 때마다 resync 가 한 번 온다(비공개 손패가 태운 순번). 마지막 트릭을 보여 주는 도중이라 같은 값을 지킨다.
        roundTail:
          roundTail &&
          ((t.phase === 'BIDDING' && t.roundNumber === roundTail.roundNumber + 1) ||
            (t.phase === 'ROUND_END' && t.roundNumber === roundTail.roundNumber))
            ? roundTail
            : null,
      });
    },

    applyPrivateHand(payload) {
      // D-122 — 끝난 매치의 손패는 갈지 않는다 (applyEvent 의 잔여 이벤트 가드와 같은 이유).
      if (get().matchEnded) return;
      set({
        mySeat: payload.seat,
        hand: payload.cards,
        // 새 손패가 왔으면 이전 선택은 무의미하다 (인덱스가 다른 카드를 가리킨다).
        selectedIndex: null,
        tigressDeclaration: null,
      });
    },

    applyEvent(envelope) {
      const { type, payload } = envelope;
      const state = get();

      // D-122 — 매치가 끝났으면 이후 게임 이벤트는 반영하지 않는다. 탈주 조기 종료·강제
      // 종료 뒤에도 서버 턴 타이머·봇이 버려진 라운드를 이어 가던 결함이 있었는데, D-120 이
      // 종료 뒤에도 게임판을 유지하므로 그 이벤트가 종료 패널 위에서 '내 차례'를 다시 세우고
      // 트릭 레일을 움직였다. 서버가 원인을 막고, 여기는 심층 방어다 — 단 MATCH_ENDED 를 받은
      // 경우(탈주 조기 종료·정상 종료)만 덮는다. 강제 종료는 MATCH_ENDED 를 내지 않으므로 서버
      // 쪽 정지(D-122 c)가 유일한 방어다. resync 도 부르지 않는다
      // ('ignored') — 권위값은 applySnapshot 으로만 들어오고, 그쪽은 이 가드 밖이다.
      // 구멍 난 잔여 이벤트는 sink 앞에서 훅이 resync 로 돌린다(D-124) — 스냅샷이 종료 상태를
      // 그대로 주므로 무해하다. 연결 상태 배지는 게임 진행이 아니라 그대로 반영한다.
      if (
        state.matchEnded &&
        type !== 'PLAYER_DISCONNECTED' &&
        type !== 'PLAYER_RECONNECTED'
      ) {
        return 'ignored';
      }

      // 새 라운드 — 지난 라운드의 예측값·트릭·손패를 비운다 (D-103). 순번 판정은 훅이 이미
      // 끝냈다(D-124): 중복은 여기까지 오지 않고(진행 중인 라운드를 지우지 않는다), 구멍이면
      // resync 가 권위 상태를 준다. 서버는 BIDDING_STARTED 를 HAND_DEALT 보다 먼저 보내므로
      // 라운드 경계에서 이 이벤트 자체는 구멍이 아니다 — 비공개 HAND_DEALT 가 태운 순번은 다음
      // 공개 이벤트(BID_SUBMITTED)에서 구멍이 되어 라운드마다 resync 한 번을 부른다.
      if (type === 'BIDDING_STARTED') {
        const p = payload as BiddingStartedPayload;
        set({
          phase: 'BIDDING',
          roundNumber: p.roundNumber,
          handSize: p.handSize,
          trick: [],
          settledTrick: null,
          roundScores: {},
          // completedRounds 는 건드리지 않는다 — 직전 라운드 결과를 이 예측 단계 동안
          // 보여 주는 것이 D-120 의 요점이다.
          myBid: null,
          selectedIndex: null,
          tigressDeclaration: null,
          // 손패도 비운다 — 이전 라운드 카드를 남기면 그 사이 클릭해서 CARD_NOT_OWNED 를
          // 받는다. HAND_DEALT(또는 resync)가 곧 새 손패를 채운다.
          hand: [],
          seats: state.seats.map((s) => ({
            ...s,
            hasBid: false,
            bid: null,
            tricksWon: 0,
            // handSize 는 payload 로 이미 알고 있으므로 과도기에도 정확한 값을 보여준다
            // (남겨두면 지난 라운드 끝의 0 이 그대로 보인다 — C5 실측).
            handCount: p.handSize,
          })),
        });
        return 'applied';
      }

      // 순번 없는 메타 이벤트 (연결 상태 배지).
      if (type === 'PLAYER_DISCONNECTED' || type === 'PLAYER_RECONNECTED') {
        const { seat } = payload as { seat: number };
        const next = new Set(state.disconnectedSeats);
        if (type === 'PLAYER_DISCONNECTED') next.add(seat);
        else next.delete(seat);
        set({ disconnectedSeats: next });
        return 'applied';
      }

      switch (type) {
        case 'BID_SUBMITTED': {
          // 값은 담지 않는다 — 전원 제출 전까지 남의 예측은 비공개다 (§5).
          const { seat } = payload as { seat: number };
          set({ seats: patchSeat(state.seats, seat, { hasBid: true }) });
          return 'applied';
        }

        case 'BIDS_REVEALED': {
          const { bids } = payload as BidsRevealedPayload;
          set({
            seats: state.seats.map((s) => ({
              ...s,
              hasBid: true,
              bid: bids[s.seat] ?? s.bid,
            })),
          });
          return 'applied';
        }

        case 'PLAYING_STARTED': {
          const { leadSeat } = payload as PlayingStartedPayload;
          set({
            phase: 'PLAYING',
            roundTail: null,
            currentTurnSeat: leadSeat,
            turnStartedAt: Date.now(),
          });
          return 'applied';
        }

        case 'CARD_PLAYED': {
          const p = payload as CardPlayedPayload;
          set({
            trick: [
              ...state.trick,
              { seat: p.seat, card: p.card, declaredAs: p.declaredAs },
            ],
            settledTrick: null,
            seats: patchSeat(state.seats, p.seat, {
              handCount: Math.max(
                0,
                (state.seats.find((s) => s.seat === p.seat)?.handCount ?? 0) - 1,
              ),
            }),
            // 내가 낸 카드는 손패에서 바로 뺀다 — 서버는 라운드 시작 HAND_DEALT 말고 손패를 다시 보내지 않아,
            // 빼지 않으면 다음 resync 까지 낸 카드가 손패에 남는다(다시 누르면 CARD_NOT_OWNED).
            ...(p.seat === state.mySeat
              ? { selectedIndex: null, tigressDeclaration: null, hand: withoutCard(state.hand, p.card) }
              : {}),
          });
          return 'applied';
        }

        case 'TURN_CHANGED': {
          const { currentTurnSeat } = payload as TurnChangedPayload;
          set({ currentTurnSeat, turnStartedAt: Date.now() });
          return 'applied';
        }

        case 'TRICK_TAKEN': {
          const p = payload as TrickTakenPayload;
          const won =
            (state.seats.find((s) => s.seat === p.winnerSeat)?.tricksWon ?? 0) + 1;
          set({
            settledTrick: {
              cards: state.trick,
              winnerSeat: p.winnerSeat,
              winningCard: p.winningCard,
            },
            trick: [],
            seats: patchSeat(state.seats, p.winnerSeat, { tricksWon: won }),
          });
          return 'applied';
        }

        case 'ROUND_ENDED': {
          const p = payload as RoundEndedPayload;
          const scores = toScoreViews(p.scores);
          set({
            phase: 'ROUND_END',
            roundTail: state.settledTrick && {
              roundNumber: p.roundNumber,
              handSize: state.handSize,
              settled: state.settledTrick,
              seats: state.seats,
              cumulativeScores: state.cumulativeScores,
            },
            roundScores: scores,
            cumulativeScores: p.cumulativeScores,
            // 라이브 패치 — 권위값은 resync 의 completedRounds 다. 같은 라운드를 다시
            // 받아도(resync 로 순번 기준점이 되감긴 경우) 한 건만 남도록 upsert 한다.
            completedRounds: upsertRound(state.completedRounds, {
              roundNumber: p.roundNumber,
              scores,
            }),
            currentTurnSeat: -1,
          });
          return 'applied';
        }

        case 'SEAT_DESERTED': {
          const { seat } = payload as SeatDesertedPayload;
          set({
            desertedSeats: state.desertedSeats.includes(seat)
              ? state.desertedSeats
              : [...state.desertedSeats, seat].sort((a, b) => a - b),
          });
          return 'applied';
        }

        case 'MATCH_ENDED': {
          const p = payload as MatchEndedPayload;
          set({
            matchEnded: p,
            matchEndedFresh: true,
            cumulativeScores: p.finalScores,
            currentTurnSeat: -1,
          });
          return 'applied';
        }

        default:
          // 스컬킹에 없는 이벤트 — 훅이 resync 로 자기치유한다.
          return 'unhandled';
      }
    },

    setError(message, sticky) {
      set((s) => errorNoticePatch(s, message, sticky));
    },

    selectCard(index) {
      set({ selectedIndex: index, tigressDeclaration: null });
    },

    setTigressDeclaration(mode) {
      set({ tigressDeclaration: mode });
    },
  }),
);
