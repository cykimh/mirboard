import type { PublicAttempt } from '@/types/wordtemp';

/** 온도의 띠(`docs/rules-wordtemp.md` §1) — 화면 색·소리·문구가 같이 쓴다. */
export type TempBand = 'cold' | 'warm' | 'hot' | 'boil';

/** 96 이상 "거의 정답" — 힌트 단계가 그 자리에서 끝난다(§3.2). */
export const BOIL_FROM = 96;
export const HOT_FROM = 75;
export const WARM_FROM = 40;

export function tempBand(temp: number): TempBand {
  if (temp >= BOIL_FROM) return 'boil';
  if (temp >= HOT_FROM) return 'hot';
  if (temp >= WARM_FROM) return 'warm';
  return 'cold';
}

/** 기준에 이만큼 못 미친 힌트는 '근접'(D-328 '거의!' — 기준 −5° 이상, 기준 미만). */
export const NEAR_BELOW_FLOOR = 5;

/** 그 차수 기준과 견준 온도(D-337) — 힌트 줄의 색·딱지가 쓴다. 못 미침 `below`·근접 `near`·통과 `pass`. */
export type FloorStanding = 'below' | 'near' | 'pass';

export function floorStanding(temp: number, floor: number): FloorStanding {
  if (temp >= floor) return 'pass';
  return temp >= floor - NEAR_BELOW_FLOOR ? 'near' : 'below';
}

export const STANDING_LABEL: Record<FloorStanding, string> = {
  below: '기준에 못 미침',
  near: '기준에 근접',
  pass: '기준 넘김',
};

export const BAND_LABEL: Record<TempBand, string> = {
  cold: '차가움',
  warm: '미지근',
  hot: '뜨거움',
  boil: '거의 정답',
};

/**
 * 출제자 차수 점수(§3.4, D-334 — 서버 `SetterPoints` 와 같은 값, 서버가 정본): 그 차수에 기준을 넘기고 아무도 못 맞히면 출제자가 받는다(라운드
 * 배수 전). 예전 D-320 은 차수 번호 그대로(1~5). 차수가 적은 판은 앞에서부터 쓴다.
 */
export const SETTER_POINTS = [1, 1, 2, 2, 3] as const;

/** 차수(1 부터)의 출제자 점수 — 라운드 배수 전. */
export function setterPointsOf(attempt: number): number {
  return SETTER_POINTS[Math.min(Math.max(attempt, 1), SETTER_POINTS.length) - 1];
}

/**
 * 정답 점수(§3.4, D-367 — 서버 `GuessPoints` 와 같은 값, 서버가 정본): 그 차수에 맞힌 사람이 각자 받는다(라운드 배수 전). 일찍 맞힐수록
 * 더. 예전 D-320~D-334 는 몇 차든 1. 차수가 적은 판은 출제자 점수와 같은 방식으로 앞에서부터 쓴다(3차 판이면 4·4·3). 화면은 차수 알약의
 * "맞히면 받는 점수"와 튜토리얼에만 쓴다 — 실제로 얻은 점수는 서버가 준 `guessGain`·점수 증감을 그대로 보인다.
 */
export const GUESS_POINTS = [4, 4, 3, 3, 2] as const;

/** 차수(1 부터)의 정답 점수 — 라운드 배수 전. */
export function guessPointsOf(attempt: number): number {
  return GUESS_POINTS[Math.min(Math.max(attempt, 1), GUESS_POINTS.length) - 1];
}

/** 낱말 최대 길이(§5.1) — 서버 `WordNormalizer.MAX_LENGTH` 와 같다. */
export const WORD_MAX = 10;

/**
 * 보내기 전 다듬기(§5.1 — 서버 `WordNormalizer` 와 <b>같은 규칙</b>, 서버가 정본이다): 유니코드 NFC(iOS 의 풀어 쓴 자모를 합친다) →
 * 공백·구분 문자·문장부호·물결표를 뺀다. 이모지·기호는 빼지 않는다(서버도 거절한다).
 */
export function normalizeWord(raw: string): string {
  return raw.normalize('NFC').replace(/[\s\p{Z}\p{P}~～]+/gu, '');
}

export interface WordCheck {
  /** 다듬은 낱말(보낼 값). */
  text: string;
  /** 지금 보낼 수 있는 꼴인가 — 서버가 받는 꼴(완성형 한글 1~10자)과 <b>정확히 같다</b>. 품사·고유 명사는 여기서 가리지 않는다(D-323). */
  ok: boolean;
  /** 못 보내는 까닭: 빈 값 `empty`, 자음·모음만 섞임 `jamo`(쓰는 중일 수 있다), 한글 아닌 글자 `chars`, 11자 이상 `long`. */
  problem: 'empty' | 'jamo' | 'chars' | 'long' | null;
}

/** 낱말이 지금 보낼 수 있는 꼴인지 — 버튼이 켜지는 조건 그 자체다(D-323). */
export function checkWord(raw: string): WordCheck {
  const text = normalizeWord(raw);
  if (!text) return { text, ok: false, problem: 'empty' };
  if (/^[가-힣]+$/.test(text)) {
    return text.length <= WORD_MAX ? { text, ok: true, problem: null } : { text, ok: false, problem: 'long' };
  }
  return { text, ok: false, problem: /^[가-힣ㄱ-ㅎㅏ-ㅣ]+$/.test(text) ? 'jamo' : 'chars' };
}

/** 남은 시간 글자 — 1분 넘으면 `1:05`, 아니면 초. */
export function clockText(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec >= 60) return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  return `${sec}`;
}

/**
 * 그 차수에 좌석마다 얻은 점수(§3.4) — 맞힌 사람은 서버가 준 `guessGain`(정답 점수 × 라운드, D-367), 출제자는 `setterGain`. 스냅샷으로
 * 받은 결과 화면이 쓴다(이벤트로 받으면 `GUESSES_REVEALED` 의 `scores` 를 그대로 쓴다).
 */
export function attemptDeltas(attempt: PublicAttempt, setterSeat: number): Record<number, number> {
  const out: Record<number, number> = {};
  if (attempt.guessGain > 0) for (const g of attempt.guesses) if (g.correct) out[g.seat] = attempt.guessGain;
  if (attempt.setterGain > 0) out[setterSeat] = attempt.setterGain;
  return out;
}
