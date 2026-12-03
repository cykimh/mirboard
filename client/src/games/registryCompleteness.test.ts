/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-ignore — 클라 tsconfig 에 @types/node 가 없다. vitest 는 Node 에서 돌아 런타임은 안전하다(errorText.test 와 같은 패턴).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GAME_ICON_IDS } from '@/components/GameIcon';
import { GAME_TUTORIAL_LOADERS } from '@/features/tutorial/gameTutorials';
import { GAME_TABLE_IDS } from '@/pages/gameTables';
import { GROUPED_GAME_IDS } from '@/features/lobby/gameGroups';

/**
 * D-360 — 서버 게임 목록과 클라 게임 표(게임판 `pages/gameTables`·튜토리얼 `gameTutorials`·아이콘 `GameIcon`)가 맞는지 본다. 손 목록이
 * 아니라 서버 원문(`domain/game/<게임>/*GameDefinition.java` 의 `ID = "…"` 와 `@Value("${mirboard.<게임>.status:<기본값>}")`)을 읽는다.
 *
 * - 기본 상태가 DISABLED 가 **아닌**(AVAILABLE·COMING_SOON — 카탈로그에 뜨는) 서버 게임은 세 표에 모두 있어야 한다.
 * - 반대로 클라 표에 서버에 없는 id 가 있으면 실패한다(오타·지운 게임).
 * - 서버에 정의만 있고 기본값이 DISABLED 인 게임(클라 게임판을 만드는 중 — 예: 윷마당 S2~S3)은 클라 표에 없어도, 있어도 된다.
 *
 * 저장소 안에서만(클라 단독 체크아웃이면 건너뜀).
 */
type ServerGame = { file: string; id?: string; status?: string };

// 리터럴 `new URL('…', import.meta.url)` 은 Vite 가 자산 주소로 바꾼다 — 인자로 받아 넘긴다.
const here = (relative: string) => new URL(relative, import.meta.url);
const gameDir = here('../../../server/src/main/java/com/mirboard/domain/game/');
const exists = (existsSync as unknown as (p: URL) => boolean)(gameDir);
const listDir = readdirSync as unknown as (p: URL, o: { withFileTypes: true }) => { name: string; isDirectory(): boolean }[];
const read = (url: URL) => (readFileSync as unknown as (p: URL, enc: string) => string)(url, 'utf-8');

/** `domain/game/*` 의 `…GameDefinition.java`(포트 인터페이스 `core/GameDefinition.java` 는 뺀다). */
function serverGames(): ServerGame[] {
  return listDir(gameDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => {
      const dir = new URL(`${d.name}/`, gameDir);
      return listDir(dir, { withFileTypes: true })
        .filter((f) => !f.isDirectory() && /.GameDefinition\.java$/.test(f.name))
        .map((f) => {
          const source = read(new URL(f.name, dir));
          return {
            file: `${d.name}/${f.name}`,
            id: /public static final String ID = "([A-Z_]+)";/.exec(source)?.[1],
            status: /@Value\("\$\{mirboard\.[\w.-]+\.status:([A-Z_]+)\}"\)/.exec(source)?.[1],
          };
        });
    });
}

const clientTables: Record<string, readonly string[]> = {
  'pages/gameTables (게임판)': GAME_TABLE_IDS,
  'features/tutorial/gameTutorials (튜토리얼)': Object.keys(GAME_TUTORIAL_LOADERS),
  'components/GameIcon (아이콘)': GAME_ICON_IDS,
};

describe.skipIf(!exists)('서버 게임 목록 ↔ 클라 게임 표 (D-360)', () => {
  const games = exists ? serverGames() : [];

  it('서버 GameDefinition 마다 ID 와 공개 상태 기본값을 읽는다', () => {
    expect(games.length).toBeGreaterThanOrEqual(10);
    for (const g of games) {
      expect(g.id, `${g.file} 의 ID`).toBeDefined();
      expect(['AVAILABLE', 'COMING_SOON', 'DISABLED'], `${g.file} 의 status 기본값`).toContain(g.status);
    }
  });

  it('카탈로그에 뜨는(DISABLED 아닌) 서버 게임은 게임판·튜토리얼·아이콘이 모두 있다', () => {
    const listed = games.filter((g) => g.status !== 'DISABLED').map((g) => g.id!);
    expect(listed.length).toBeGreaterThanOrEqual(10);
    const missing = Object.entries(clientTables).flatMap(([table, ids]) =>
      listed.filter((id) => !ids.includes(id)).map((id) => `${table} 에 ${id} 가 없다`),
    );
    expect(missing).toEqual([]);
  });

  it('클라 게임 표에 서버에 없는 id 가 없다(DISABLED 게임은 있어도 된다)', () => {
    const known = new Set(games.map((g) => g.id));
    // D-361 — 메인 게임 묶음 표는 빠져도 되는 표(없으면 "새로 나온 게임" 묶음)라 이 방향만 본다.
    const tables = { ...clientTables, 'features/lobby/gameGroups (메인 묶음)': GROUPED_GAME_IDS };
    const unknown = Object.entries(tables).flatMap(([table, ids]) =>
      ids.filter((id) => !known.has(id)).map((id) => `${table} 의 ${id} 는 서버에 없다`),
    );
    expect(unknown).toEqual([]);
  });
});
