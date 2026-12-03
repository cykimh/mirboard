import { describe, expect, it } from "vitest";
import {
  GAME_GROUPS,
  GROUPED_GAME_IDS,
  NEW_GAMES,
  UNRELEASED,
  groupGames,
} from "./gameGroups";

const g = (id: string) => ({ id });

describe("메인 게임 묶음 (D-361)", () => {
  it("묶음 순서·묶음 안 순서는 표 순서다 — 카탈로그(이름순) 순서가 아니다", () => {
    const catalog = ["TICHU", "ONE_CARD", "OMOK", "YACHT", "WORD_TEMP"].map(g);
    const groups = groupGames(catalog);
    expect(groups.map((x) => x.def.title)).toEqual([
      "가볍게 한 판",
      "머리 쓰는 판",
      "눈치와 팀전",
    ]);
    expect(groups[0].games.map((x) => x.id)).toEqual(["YACHT", "ONE_CARD"]);
    expect(groups[1].games.map((x) => x.id)).toEqual(["OMOK", "WORD_TEMP"]);
    expect(groups[2].games.map((x) => x.id)).toEqual(["TICHU"]);
  });

  it('표에 없는 새 게임은 맨 끝 "새로 나온 게임" 묶음에 카탈로그 순서로 떨어진다', () => {
    const groups = groupGames([g("ZEBRA"), g("TICHU"), g("APPLE")]);
    expect(groups.map((x) => x.def.key)).toEqual(["team", NEW_GAMES.key]);
    const last = groups[groups.length - 1];
    expect(last.def.title).toBe("새로 나온 게임");
    expect(last.games.map((x) => x.id)).toEqual(["ZEBRA", "APPLE"]);
  });

  it("카탈로그가 비면 묶음도 없다 — 빈 묶음은 그리지 않는다", () => {
    expect(groupGames([])).toEqual([]);
  });

  it("카탈로그의 게임은 하나도 빠지거나 두 번 나오지 않는다", () => {
    const catalog = [...GROUPED_GAME_IDS, "NEW_ONE"].map(g);
    const placed = groupGames(catalog).flatMap((x) => x.games.map((y) => y.id));
    expect([...placed].sort()).toEqual(catalog.map((x) => x.id).sort());
  });

  it("표 안에서 한 게임은 한 묶음에만 있다", () => {
    expect(new Set(GROUPED_GAME_IDS).size).toBe(GROUPED_GAME_IDS.length);
    expect(GAME_GROUPS.every((x) => x.gameIds.length > 0)).toBe(true);
  });

  it('D-366 — 씨앗포·구름항로·스컬킹은 맨 끝 "미출시" 묶음이다(새로 나온 게임보다도 뒤, 표 순서)', () => {
    const catalog = [
      "ARTILLERY",
      "CLOUD_ROUTE",
      "SKULL_KING",
      "TICHU",
      "YACHT",
      "ZEBRA",
    ].map(g);
    const groups = groupGames(catalog);
    expect(groups.map((x) => x.def.key)).toEqual([
      "light",
      "team",
      NEW_GAMES.key,
      UNRELEASED.key,
    ]);
    const last = groups[groups.length - 1];
    expect(last.def.title).toBe("미출시");
    expect(last.games.map((x) => x.id)).toEqual([
      "SKULL_KING",
      "CLOUD_ROUTE",
      "ARTILLERY",
    ]);
  });

  it("D-366 — 서버가 공개하지 않은 게임(AVAILABLE 아님)은 표의 묶음 대신 미출시 묶음 끝에 카탈로그 순서로 붙는다", () => {
    const catalog = [
      { id: "OMOK", status: "COMING_SOON" },
      { id: "SKULL_KING", status: "AVAILABLE" },
      { id: "YACHT", status: "AVAILABLE" },
      { id: "ZEBRA", status: "COMING_SOON" },
    ];
    const groups = groupGames(catalog);
    expect(groups.map((x) => x.def.key)).toEqual(["light", UNRELEASED.key]);
    expect(groups[1].games.map((x) => x.id)).toEqual([
      "SKULL_KING",
      "OMOK",
      "ZEBRA",
    ]);
  });
});
