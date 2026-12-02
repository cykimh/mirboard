/**
 * D-336 — 판 끝 결과 카드의 제목·승패음·버튼 이름 표 하나(설계 `docs/plans/game-feel.md` §5.3). 카드의 모양(테마)은 게임마다
 * 그대로 두고, 같은 일을 같은 말과 같은 소리로 알리는 것만 여기서 맞춘다. 혼자 판 제목은 게임이 정한다(얏추 "총점 N점" 등).
 */
export interface MatchEndView {
  /** 이 판에 앉지 않은 사람. */
  spectator: boolean;
  draw: boolean;
  /** 3인 이상 순위전 — 1:1·팀전은 false. */
  ranked: boolean;
  /** 1:1·팀전에서 내(우리 팀)가 이겼는지. */
  won: boolean;
  /** 순위전의 내 순위(1부터). 순위가 없으면(빠짐·탈주로 순위 밖) null. */
  rank: number | null;
}

export type OutcomeCue = 'match.win' | 'match.lose' | 'match.draw';

export const MATCH_END_BACK = '대기실로';
export const MATCH_END_EXIT = '나가기';

/** 판정 순서: 관전자 → 비김 → 순위전(1위 / N위 / 순위 없음) → 1:1·팀전 승패. */
export function matchEndTitle(v: MatchEndView): string {
  if (v.spectator) return '판이 끝났어요';
  if (v.draw) return '비겼어요';
  if (v.ranked) {
    if (v.rank === null) return '판이 끝났어요';
    return v.rank === 1 ? '1위!' : `${v.rank}위`;
  }
  return v.won ? '이겼어요!' : '졌어요';
}

/**
 * 판 끝 소리 하나 — 순위전 2위 이하는 패배음 대신 조용한 마침음(`match.draw`), 1위만 `match.win`. 관전자는 null(게임이 정한다).
 */
export function matchOutcomeCue(v: MatchEndView): OutcomeCue | null {
  if (v.spectator) return null;
  if (v.draw) return 'match.draw';
  if (v.ranked) {
    if (v.rank === null) return null;
    return v.rank === 1 ? 'match.win' : 'match.draw';
  }
  return v.won ? 'match.win' : 'match.lose';
}
