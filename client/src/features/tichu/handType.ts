import type { Card, Hand, HandType } from '@/types/tichu';

/**
 * 선택한 카드 조합을 판별한다 — 서버 `HandDetector` 를 그대로 따라 하는 표시·버튼용 판정(Phase 12C, D-396).
 *
 * ⚠️ 룰의 정본은 서버이고 합법성은 서버 `ActionValidator` 가 강제한다. 다만 [내기]는 이 판정으로 켜지므로, 서버가 받는
 * 패를 여기서 모르면 사람은 그 패를 낼 수 없다(봉황 조합이 그랬다). 두 판정은 같은 예시 표
 * `server/src/test/resources/tichu/hand-cases.txt` 로 묶여 있다 — 한쪽을 고치면 표도 같이 고칠 것.
 *
 * 봉황은 2~A 를 하나씩 대신 넣어 보고 가장 강한 조합을 고른다. 봉황이 든 조합은 폭탄이 될 수 없다.
 */
export function detectHandType(cards: Card[]): HandType | null {
  return detectHand(cards)?.type ?? null;
}

interface DetectedHand {
  type: HandType;
  /** 서버 `Hand.rank` 와 같은 뜻 — 풀하우스는 셋인 숫자, 스트레이트·연속 페어는 가장 높은 숫자. */
  rank: number;
}

function detectHand(cards: Card[]): DetectedHand | null {
  if (cards.length === 0) return null;
  if (cards.length === 1) return { type: 'SINGLE', rank: singleRank(cards[0]) };
  // 개·용은 혼자만 낼 수 있다.
  if (cards.some((c) => c.special === 'DOG' || c.special === 'DRAGON')) return null;

  const natural = cards.filter((c) => c.special !== 'PHOENIX');
  const ranks = natural.map((c) => (c.special === 'MAHJONG' ? MAHJONG_RANK : c.rank));
  const phoenixCount = cards.length - natural.length;
  if (phoenixCount > 1) return null;
  if (phoenixCount === 1) {
    let best: DetectedHand | null = null;
    for (let rank = 2; rank <= 14; rank++) {
      const candidate = detectNonBomb([...ranks, rank]);
      if (candidate && (best === null || isStronger(candidate, best))) best = candidate;
    }
    return best;
  }
  return detectBomb(natural, ranks) ?? detectNonBomb(ranks);
}

const MAHJONG_RANK = 1;

function detectBomb(cards: Card[], ranks: number[]): DetectedHand | null {
  if (cards.some((c) => c.special !== null)) return null;
  if (cards.length === 4 && ranks.every((r) => r === ranks[0])) return { type: 'BOMB', rank: ranks[0] };
  const sorted = [...ranks].sort((a, b) => a - b);
  if (cards.length >= 5 && cards.every((c) => c.suit === cards[0].suit) && isConsecutive(sorted)) {
    return { type: 'STRAIGHT_FLUSH_BOMB', rank: sorted[sorted.length - 1] };
  }
  return null;
}

/** 숫자만으로 정해지는 조합(폭탄 제외). 마작(1)은 스트레이트에만 들어갈 수 있다. */
function detectNonBomb(ranks: number[]): DetectedHand | null {
  const n = ranks.length;
  const sorted = [...ranks].sort((a, b) => a - b);
  const top = sorted[n - 1];
  if (n >= 5 && isConsecutive(sorted)) return { type: 'STRAIGHT', rank: top };
  if (sorted[0] === MAHJONG_RANK) return null;

  const counts = new Map<number, number>();
  for (const r of sorted) counts.set(r, (counts.get(r) ?? 0) + 1);
  if (counts.size === 1) {
    if (n === 2) return { type: 'PAIR', rank: top };
    if (n === 3) return { type: 'TRIPLE', rank: top };
    return null;
  }
  if (n === 5 && counts.size === 2) {
    const triple = [...counts].find(([, count]) => count === 3);
    return triple ? { type: 'FULL_HOUSE', rank: triple[0] } : null;
  }
  // 연속 페어는 두 페어(4장)부터 (D-73).
  if (n >= 4 && [...counts.values()].every((v) => v === 2) && isConsecutive([...counts.keys()])) {
    return { type: 'CONSECUTIVE_PAIRS', rank: top };
  }
  return null;
}

/** 봉황 자리 후보끼리의 우열 — 서버 `HandDetector.strongerThan` 과 같다(장수는 늘 같으므로 뺐다). */
const PHOENIX_PRIORITY: Partial<Record<HandType, number>> = {
  FULL_HOUSE: 5,
  CONSECUTIVE_PAIRS: 4,
  STRAIGHT: 3,
  TRIPLE: 2,
  PAIR: 1,
};

function isStronger(a: DetectedHand, b: DetectedHand): boolean {
  const pa = PHOENIX_PRIORITY[a.type] ?? 0;
  const pb = PHOENIX_PRIORITY[b.type] ?? 0;
  return pa !== pb ? pa > pb : a.rank > b.rank;
}

function isConsecutive(sortedDistinct: number[]): boolean {
  for (let i = 1; i < sortedDistinct.length; i++) {
    if (sortedDistinct[i] !== sortedDistinct[i - 1] + 1) return false;
  }
  return true;
}

const SPECIAL_LABEL: Record<string, string> = {
  DRAGON: '드래곤',
  PHOENIX: '피닉스',
  DOG: '개',
  MAHJONG: '마작',
};

/** 일반 rank → 표시 글자 (2~10, 11=J, 12=Q, 13=K, 14=A, 1=Mahjong). */
export function rankGlyph(rank: number): string {
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  if (rank === 14) return 'A';
  return String(rank);
}

/** 조합의 대표 숫자 글자 (없으면 ''). */
function representativeRank(cards: Card[]): string {
  if (cards.length === 1 && cards[0].special) return SPECIAL_LABEL[cards[0].special] ?? '';
  const hand = detectHand(cards);
  return hand ? rankGlyph(hand.rank) : '';
}

/**
 * Phase 12 (#2) — 선택 카드 조합을 "페어2", "풀하우스5" 형식으로 표시.
 * 조합 불명 시 "?".
 */
export function comboLabel(cards: Card[]): string {
  const type = detectHandType(cards);
  if (type === null) return '?';
  const base = handTypeLabel(type);
  const rank = representativeRank(cards);
  return rank ? `${base}${rank}` : base;
}

/**
 * D-387 — 좁은 자리(좌석 앞 표·앞서 나온 조합 줄)에 쓰는 짧은 이름. 조합 종류는 서버가 준 값을 그대로 믿는다.
 * 싱글은 숫자만("7"·"드래곤"), 긴 조합은 장수로("스트 5장" — 좌석 앞 표 폭이 일곱 글자쯤이다), 나머지는 "페어 7" 꼴.
 */
export function shortComboLabel(type: HandType, cards: Card[]): string {
  const rank = representativeRank(cards);
  switch (type) {
    case 'SINGLE':
      return rank || '싱글';
    case 'STRAIGHT':
      return `스트 ${cards.length}장`;
    case 'CONSECUTIVE_PAIRS':
      return `연속페어 ${cards.length}장`;
    case 'STRAIGHT_FLUSH_BOMB':
      return `폭탄 ${cards.length}장`;
    default:
      return rank ? `${handTypeLabel(type)} ${rank}` : handTypeLabel(type);
  }
}

/** 조합 타입 → 한국어 표시 라벨. */
export function handTypeLabel(type: HandType | null): string {
  switch (type) {
    case 'SINGLE':
      return '싱글';
    case 'PAIR':
      return '페어';
    case 'TRIPLE':
      return '트리플';
    case 'FULL_HOUSE':
      return '풀하우스';
    case 'STRAIGHT':
      return '스트레이트';
    case 'CONSECUTIVE_PAIRS':
      return '연속 페어';
    case 'BOMB':
      return '폭탄';
    case 'STRAIGHT_FLUSH_BOMB':
      return '스트레이트 플러시 폭탄';
    default:
      return '?';
  }
}

/** 선택 카드 분석 결과(서버 Hand 비교에 필요한 최소 정보). */
export interface AnalyzedHand {
  type: HandType;
  rank: number;
  length: number;
  phoenixSingle: boolean;
}

/** 특수 싱글의 비교 rank — 서버 Card 센티넬과 일치(개 0·마작 1·드래곤 100). */
function singleRank(c: Card): number {
  switch (c.special) {
    case 'DOG':
      return 0;
    case 'MAHJONG':
      return 1;
    case 'DRAGON':
      return 100;
    case 'PHOENIX':
      return 0; // phoenixSingle 로 별도 처리
    default:
      return c.rank;
  }
}

/** 선택 카드를 {type, rank, length, phoenixSingle} 로 분석(서버 미러). 낼 수 없는 묶음이면 null. */
export function analyzeHand(cards: Card[]): AnalyzedHand | null {
  const hand = detectHand(cards);
  if (hand === null) return null;
  const phoenixSingle = cards.length === 1 && cards[0].special === 'PHOENIX';
  return { ...hand, length: cards.length, phoenixSingle };
}

function isBombType(t: HandType): boolean {
  return t === 'BOMB' || t === 'STRAIGHT_FLUSH_BOMB';
}

/**
 * 서버 `HandComparator.canBeat` 의 클라 미러 — challenger 가 current 를 이기는가.
 * (피닉스 싱글, 폭탄/스트레이트플러시폭탄, 동일 타입·길이·고랭크 규칙)
 */
export function canBeat(challenger: AnalyzedHand, current: Hand): boolean {
  if (challenger.phoenixSingle) {
    if (current.type !== 'SINGLE') return false;
    if (isBombType(current.type)) return false;
    const top = current.cards[0];
    return top?.special !== 'DRAGON';
  }
  const c = challenger.type;
  const o = current.type;
  if (c === 'STRAIGHT_FLUSH_BOMB') {
    if (o === 'STRAIGHT_FLUSH_BOMB') {
      if (challenger.length !== current.length) return challenger.length > current.length;
      return challenger.rank > current.rank;
    }
    return true;
  }
  if (o === 'STRAIGHT_FLUSH_BOMB') return false;
  if (c === 'BOMB') {
    if (o === 'BOMB') return challenger.rank > current.rank;
    return true;
  }
  if (o === 'BOMB') return false;
  if (c !== o) return false;
  if (challenger.length !== current.length) return false;
  return challenger.rank > current.rank;
}

/**
 * UI 게이트: 선택한 카드를 "지금" 합법적으로 낼 수 있는지(서버 미러, 좁게 판정).
 * - 낼 수 없는 묶음 → false(어차피 selectedCombo '?' 로 비활성)
 * - 리드(currentTop 없음) → 인식된 조합은 모두 가능(개 단독 포함). 위시 제약은 서버.
 * - currentTop 이 피닉스 싱글 → 비교값(소수) 의미 불확실 → 허용(서버 판정에 위임)
 * - follow → 개 단독은 불가, 그 외 canBeat 판정.
 * 확실히 불가일 때만 false 라서, 서버가 허용할 수를 잘못 막지 않는다(거짓 비활성 회피).
 */
export function isSelectionPlayable(cards: Card[], currentTop: Hand | null): boolean {
  const analyzed = analyzeHand(cards);
  if (!analyzed) return false;
  if (currentTop === null) return true;
  const isDogSingle = cards.length === 1 && cards[0].special === 'DOG';
  if (isDogSingle) return false; // 개는 단독 리드만 — follow 불가
  if (currentTop.phoenixSingle) {
    // 피닉스 싱글 위 비교값(소수)은 불확실 → 싱글/폭탄만 이길 가능성(서버가 최종 판정).
    // 다른 타입은 싱글을 못 이기므로 확실히 불가.
    return analyzed.type === 'SINGLE' || isBombType(analyzed.type);
  }
  return canBeat(analyzed, currentTop);
}
