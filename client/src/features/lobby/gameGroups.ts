/**
 * D-361 — 메인 게임 소개 카드의 묶음. 게임 id → 묶음은 **이 표 한 곳**이다(카탈로그 API 는 그대로 — 묶음은 화면의 배치일 뿐).
 *
 * - 묶음 순서·묶음 안 순서는 표 순서다(카탈로그는 이름순이라 그대로 두면 가벼운 게임과 긴 게임이 섞인다).
 * - 표에 없는 게임(새로 공개한 게임 등)은 맨 끝 {@link NEW_GAMES} 묶음에 카탈로그 순서로 떨어진다 — 표를 고치지 않아도 메인에 뜬다.
 * - 빈 묶음은 그리지 않는다.
 *
 * 표의 id 가 서버에 있는지는 `games/registryCompleteness.test` 가 본다.
 */
export interface GameGroupDef {
  /** 화면에 쓰지 않는 키(React key·data 속성). */
  key: string;
  title: string;
  gameIds: readonly string[];
}

export const GAME_GROUPS: readonly GameGroupDef[] = [
  { key: 'light', title: '가볍게 한 판', gameIds: ['YACHT', 'ONE_CARD', 'CLOUD_ROUTE', 'ARTILLERY'] },
  { key: 'brain', title: '머리 쓰는 판', gameIds: ['OMOK', 'DAMBADUK', 'STAR_SQUARE', 'WORD_TEMP'] },
  { key: 'team', title: '눈치와 팀전', gameIds: ['TICHU', 'SKULL_KING'] },
];

/** 표에 없는 게임이 떨어지는 기본 묶음(맨 끝). */
export const NEW_GAMES: GameGroupDef = { key: 'new', title: '새로 나온 게임', gameIds: [] };

export interface GameGroup<T> {
  def: GameGroupDef;
  games: T[];
}

/** 카탈로그(`games`)를 묶음으로 나눈다. 표에 없는 게임은 {@link NEW_GAMES} 로, 빈 묶음은 뺀다. */
export function groupGames<T extends { id: string }>(games: readonly T[]): GameGroup<T>[] {
  const byId = new Map(games.map((g) => [g.id, g]));
  const placed = new Set<string>();
  const groups: GameGroup<T>[] = GAME_GROUPS.map((def) => {
    const inGroup = def.gameIds.flatMap((id) => {
      const g = byId.get(id);
      if (!g || placed.has(id)) return [];
      placed.add(id);
      return [g];
    });
    return { def, games: inGroup };
  });
  groups.push({ def: NEW_GAMES, games: games.filter((g) => !placed.has(g.id)) });
  return groups.filter((g) => g.games.length > 0);
}

/** 표에 적힌 모든 게임 id(검사용). */
export const GROUPED_GAME_IDS: readonly string[] = GAME_GROUPS.flatMap((g) => g.gameIds);
