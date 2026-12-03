import { matchEndTitle, matchOutcomeCue, type MatchEndView, type OutcomeCue } from '@/components/game/matchEnd';
import type { MatchResult } from '@/types/starsquare';
import { clockText } from './starSquareMath';
import type { MySolve } from './starSquareStore';

/**
 * D-339 — 완성 무대: 이 세션이 퍼즐 끝(`PUZZLE_ENDED`)·판 끝을 이벤트로 받았으면 판을 이만큼 붙잡아 금테·"N등!" 도장(또는 시간 끝)을 보인 뒤
 * 결과로 넘어간다. 공용 상한(`END_HOLD_MAX_MS` 2초) 안이고, 완성 반짝임(≈0.75초) + 내 별똥별(0.7초 뒤 ≈0.46초)이 끝나는 박자.
 */
export const STAGE_HOLD_MS = 1600;

/** 이 기기 최고 기록 열쇠 앞머리 — 뒤에 퍼즐 크기 묶음(예: `3-4-5`)이 붙는다. 같은 크기 묶음끼리만 견준다. */
export const SOLO_BEST_KEY_PREFIX = 'mirboard.starsquare.best.';

/** 판 끝 제목·승패음을 고를 내 자리 모양(공용 표 `matchEndTitle`·`matchOutcomeCue` 의 입력). */
export function starSquareEndView(result: MatchResult, mySeat: number): MatchEndView {
  const me = mySeat >= 0 ? result.placements.find((p) => p.seat === mySeat) : undefined;
  const ranked = result.placements.length >= 3;
  if (!me) return { spectator: true, draw: false, ranked, won: false, rank: null };
  const rank = me.deserted ? null : me.rank;
  // 1:1 에서 둘 다 같은 순위면 비김(점수·1등 횟수가 같다)
  const draw = !ranked && !me.deserted && result.placements.every((p) => !p.deserted && p.rank === me.rank);
  return { spectator: false, draw, ranked, won: !draw && rank === 1, rank };
}

/** 혼자 판 — 모든 퍼즐을 완성했고 이 세션이 모든 시간을 안다면 그 합과 크기 묶음. 아니면 null. */
export function soloTotal(mySolves: Record<number, MySolve>, puzzleCount: number): { ms: number; sizes: string } | null {
  if (puzzleCount <= 0) return null;
  const list: MySolve[] = [];
  for (let i = 0; i < puzzleCount; i++) {
    const s = mySolves[i];
    if (!s || s.elapsedMs < 0) return null;
    list.push(s);
  }
  return { ms: list.reduce((acc, s) => acc + s.elapsedMs, 0), sizes: list.map((s) => s.size).join('-') };
}

export interface SoloBest {
  /** 이번 판 걸린 시간. */
  ms: number;
  /** 이 기기 최고 기록(이번 판 포함). */
  best: number;
  /** 이번 판이 새 최고 기록인가. */
  isNew: boolean;
}

// 이 세션에서 이미 견준 판(열쇠·시간 → 결과) — 같은 결과 카드를 다시 그려도(resync·다시 붙음) "새 기록!"이 "최고 기록과 같음"으로 바뀌지 않게.
const compared = new Map<string, SoloBest>();

/** 테스트용 — 견준 기록을 비운다. */
export function resetSoloBestMemo() {
  compared.clear();
}

/**
 * 이번 혼자 판 시간을 이 기기 최고 기록과 견주고 더 빠르면 적는다. 기록은 이 브라우저에만 있다(서버로 보내지 않는다) — 저장소를 쓸 수 없는
 * 화면(사생활 보호 창 등)에서는 이번 판이 곧 최고 기록인 것처럼 보이고 적지 않는다.
 */
export function compareSoloBest(sizes: string, ms: number): SoloBest {
  const key = SOLO_BEST_KEY_PREFIX + sizes;
  const memo = compared.get(`${key}:${ms}`);
  if (memo) return memo;
  let prev: number | null = null;
  try {
    const raw = window.localStorage.getItem(key);
    const v = raw === null ? NaN : Number(raw);
    prev = Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    prev = null;
  }
  const isNew = prev === null || ms < prev;
  if (isNew) {
    try {
      window.localStorage.setItem(key, String(ms));
    } catch {
      // 저장할 수 없어도 화면은 그대로
    }
  }
  const out: SoloBest = { ms, best: isNew ? ms : (prev as number), isNew };
  compared.set(`${key}:${ms}`, out);
  return out;
}

/** 혼자 판 제목 — "M:SS 만에 완성"(다 풀었고 시간을 알 때), 아니면 끝난 판. */
export function soloTitle(totalMs: number | null): string {
  return totalMs === null ? '판이 끝났어요' : `${clockText(totalMs)} 만에 완성`;
}

/** 판 끝 제목 — 혼자 판은 이 게임이 정하고, 여럿이면 공용 표. */
export function starSquareEndTitle(result: MatchResult, mySeat: number, solo: boolean, soloMs: number | null): string {
  if (solo && mySeat >= 0) return soloTitle(soloMs);
  return matchEndTitle(starSquareEndView(result, mySeat));
}

/** 판 끝 소리 — 혼자 판은 다 풀었으면 `match.win`, 못 풀었으면 조용한 마침음. 여럿이면 공용 표(2위 이하는 `match.draw`). */
export function starSquareEndCue(result: MatchResult, mySeat: number, solo: boolean, soloMs: number | null): OutcomeCue | null {
  if (solo && mySeat >= 0) {
    const me = result.placements.find((p) => p.seat === mySeat);
    if (!me || me.deserted) return null;
    return soloMs !== null ? 'match.win' : 'match.draw';
  }
  return matchOutcomeCue(starSquareEndView(result, mySeat));
}
