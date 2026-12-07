/**
 * 윷마당 와이어 타입 (D-344~D-350, `docs/stomp-protocol.md` "윷마당", 룰 정본 `docs/rules-yutmadang.md`). 손·제시 카드는 비공개 뷰
 * (`privateHand`)·비공개 이벤트로만 온다 — 공개 뷰에는 장수와 장마다 갈래만(D-379, 이름 없음). 갈 수 있는 곳·쓸 수 있는 카드는 서버가 계산해 보낸다(클라는 판정하지 않는다).
 */
export type YutResult = 'BACK_DO' | 'DO' | 'GAE' | 'GEOL' | 'YUT' | 'MO';
export type YutRoute = 'OUTER' | 'MO' | 'DWIMO' | 'BANG';
export type YutPhase = 'DRAFT' | 'PLAYING' | 'ENDED';
export type YutMode = 'SOLO' | 'TEAMS_2V2';
export type YutWhere = 'HOME' | 'BOARD' | 'DONE';
export type YutEndReason = 'FINISHED' | 'DESERTED' | 'LAST_STANDING';
export type YutCard =
  | 'OGOKBAP'
  | 'JWIBULNORI'
  | 'DEOWIPALGI'
  | 'YEONNALLIGI'
  | 'NEOLTTWIGI'
  | 'GANGGANGSULLAE'
  | 'JIREUMGIL'
  | 'JULDARIGI'
  | 'JANGSEUNG'
  | 'KKACHI'
  | 'BUJEOK'
  | 'SUMBAKKOKJIL'
  | 'AENGMAGI'
  | 'BOKJUMEONI'
  | 'CHAMMEOGI'
  | 'GOSSAUM';

/** 카드 갈래(D-379 — 서버 `Card.Group`, 남의 손에서도 공개). 화면 이름은 `yutMadangData.GROUP_LABEL`. */
export type YutCardGroup = 'THROW' | 'MOVE' | 'BLOCK' | 'GUARD' | 'COMEBACK';

export interface YutPieceView {
  piece: number;
  where: YutWhere;
  /** 판 위면 칸 번호(0~28), 아니면 −1. */
  node: number;
  route: YutRoute | null;
  index: number;
  charmed: boolean;
  hidden: boolean;
}

export interface YutTotem {
  node: number;
  seat: number;
  turnsLeft: number;
}

export interface YutBoardView {
  sides: YutPieceView[][];
  totems: YutTotem[];
}

export interface YutHandover {
  toSeat: number;
  result: YutResult;
}

export interface YutMoveOption {
  piece: number;
  result: number;
  value: YutResult;
  /** 도착 칸, 나면 −1. */
  to: number;
  card: YutCard | null;
}

export interface YutUseCard {
  card: YutCard;
  piece: number | null;
  piece2: number | null;
  targetSide: number | null;
  targetPiece: number | null;
  node: number | null;
  targetSeat: number | null;
}

export interface YutSeatView {
  seat: number;
  side: number;
  bot: boolean;
  out: boolean;
  handCount: number;
  choosing: boolean;
  /** 손의 갈래(D-379 — 장마다 하나, 갈래 순서로 정렬). 구 서버는 없음 → 장수만. */
  handGroups?: YutCardGroup[];
}

export interface YutTurnView {
  seat: number;
  no: number;
  throwsLeft: number;
  results: YutResult[];
  thrown: number;
  cardUsed: boolean;
  bokTaken: boolean;
  jwibul: boolean;
  ogokbap: boolean;
  throwChoice: YutResult[];
  choiceSticks: number[];
  bokPending: boolean;
  afterThrowWindow: boolean;
}

export interface YutStanding {
  seat: number;
  side: number;
  rank: number;
  finished: number;
  remaining: number;
  out: boolean;
}

export interface YutMatchResult {
  reason: YutEndReason;
  winnerSide: number;
  standings: YutStanding[];
}

export interface YutMadangTableView {
  phase: YutPhase;
  mode: YutMode;
  piecesPerSide: number;
  firstSeat: number;
  seats: YutSeatView[];
  board: YutBoardView;
  turn: YutTurnView | null;
  handover: YutHandover | null;
  turnSeconds: number;
  turnRemainingMs: number | null;
  draftRemainingMs: number | null;
  moves: YutMoveOption[];
  result: YutMatchResult | null;
}

export interface YutMadangPrivateView {
  seat: number;
  hand: YutCard[];
  offer: YutCard[];
  cardMoves: YutMoveOption[];
  cardUses: YutUseCard[];
}

// ── 이벤트 payload ──

export interface TurnStartedPayload {
  seat: number;
  turnNo: number;
  turnSeconds: number;
  board: YutBoardView;
  handover: YutHandover | null;
}

export interface YutThrownPayload {
  seat: number;
  sticks: number;
  result: YutResult;
  forced: boolean;
  throwsLeft: number;
  results: YutResult[];
  /** 던진 힘 0~1(D-382 — 연출용, 구 서버는 없음 → 0). */
  power?: number;
}

export interface ThrowsOfferedPayload {
  seat: number;
  sticks: number[];
  results: YutResult[];
  /** 던진 힘 0~1(D-382 — 연출용). */
  power?: number;
}

/**
 * 낙(D-382) — 그 던지기는 결과 없이 사라진다(던지기 하나를 잃음). 순번 있는 공개 이벤트. 남은 던지기·결과는 결과값이다.
 * 낙이 날지는 서버만 정한다(세게 던질수록 위험 — 화면은 판정하지 않는다).
 */
export interface YutNakPayload {
  seat: number;
  power: number;
  throwsLeft: number;
  results: YutResult[];
}

export interface ThrowChosenPayload {
  seat: number;
  index: number;
  result: YutResult;
  throwsLeft: number;
  results: YutResult[];
}

export interface PieceMovedPayload {
  seat: number;
  side: number;
  pieces: number[];
  result: YutResult;
  card: YutCard | null;
  path: number[];
  to: number;
  captured: number[][];
  warded: number[];
  bok: boolean;
  throwsLeft: number;
  results: YutResult[];
  board: YutBoardView;
  /** 옮긴 좌석의 손 장수·갈래(붙인 카드가 빠진 뒤, D-379). */
  handCount?: number;
  handGroups?: YutCardGroup[];
}

export interface ResultDiscardedPayload {
  seat: number;
  result: YutResult;
  results: YutResult[];
}

export interface CardUsedPayload {
  seat: number;
  card: YutCard;
  targetSeat: number | null;
  node: number | null;
  handover: YutHandover | null;
  rethrow: YutResult | null;
  rethrowSticks: number | null;
  sentHome: number[][];
  warded: number[];
  throwsLeft: number;
  results: YutResult[];
  board: YutBoardView;
  handCounts: number[];
  /** 좌석마다 손의 갈래(`handCounts` 와 같은 자리, D-379). */
  seatHandGroups?: YutCardGroup[][];
}

export interface CardDiscardedPayload {
  seat: number;
  card: YutCard;
  reason: 'FULL_HAND' | 'MAGPIE' | 'WARD';
  handCount: number;
  handGroups?: YutCardGroup[];
}

export interface DraftPickedPayload {
  seat: number;
  handGroups?: YutCardGroup[];
}

export interface CardGainedPayload {
  seat: number;
  handCount: number;
  took: boolean;
  handGroups?: YutCardGroup[];
}

export interface TurnOptionsPayload {
  seat: number;
  turnNo: number;
  moves: YutMoveOption[];
}

export interface CardOptionsPayload {
  seat: number;
  cardMoves: YutMoveOption[];
  cardUses: YutUseCard[];
}

export interface YutShakingPayload {
  seat: number;
  shaking: boolean;
  n: number;
}
