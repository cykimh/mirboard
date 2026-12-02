import { describe, expect, it } from 'vitest';
import { GAME_GROUPS, GROUPED_GAME_IDS, NEW_GAMES, groupGames } from './gameGroups';

const g = (id: string) => ({ id });

describe('메인 게임 묶음 (D-361)', () => {
  it('묶음 순서·묶음 안 순서는 표 순서다 — 카탈로그(이름순) 순서가 아니다', () => {
    const catalog = ['CLOUD_ROUTE', 'TICHU', 'ONE_CARD', 'OMOK', 'YACHT', 'SKULL_KING'].map(g);
    const groups = groupGames(catalog);
    expect(groups.map((x) => x.def.title)).toEqual(['가볍게 한 판', '머리 쓰는 판', '눈치와 팀전']);
    expect(groups[0].games.map((x) => x.id)).toEqual(['YACHT', 'ONE_CARD', 'CLOUD_ROUTE']);
    expect(groups[1].games.map((x) => x.id)).toEqual(['OMOK']);
    expect(groups[2].games.map((x) => x.id)).toEqual(['TICHU', 'SKULL_KING']);
  });

  it('표에 없는 새 게임은 맨 끝 "새로 나온 게임" 묶음에 카탈로그 순서로 떨어진다', () => {
    const groups = groupGames([g('ZEBRA'), g('TICHU'), g('APPLE')]);
    expect(groups.map((x) => x.def.key)).toEqual(['team', NEW_GAMES.key]);
    const last = groups[groups.length - 1];
    expect(last.def.title).toBe('새로 나온 게임');
    expect(last.games.map((x) => x.id)).toEqual(['ZEBRA', 'APPLE']);
  });

  it('카탈로그가 비면 묶음도 없다 — 빈 묶음은 그리지 않는다', () => {
    expect(groupGames([])).toEqual([]);
  });

  it('카탈로그의 게임은 하나도 빠지거나 두 번 나오지 않는다', () => {
    const catalog = [...GROUPED_GAME_IDS, 'NEW_ONE'].map(g);
    const placed = groupGames(catalog).flatMap((x) => x.games.map((y) => y.id));
    expect([...placed].sort()).toEqual(catalog.map((x) => x.id).sort());
  });

  it('표 안에서 한 게임은 한 묶음에만 있다', () => {
    expect(new Set(GROUPED_GAME_IDS).size).toBe(GROUPED_GAME_IDS.length);
    expect(GAME_GROUPS.every((x) => x.gameIds.length > 0)).toBe(true);
  });
});
