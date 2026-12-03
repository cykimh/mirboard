/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-ignore — 클라 tsconfig 에 @types/node 가 없다. vitest 는 Node 에서 돌아 런타임은 안전하다
// (features/tutorial/gameTutorials.test.ts 와 같은 패턴).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function here(relative: string): URL {
  // 리터럴 `new URL('…', import.meta.url)` 은 Vite 가 자산 주소로 바꾼다 — 인자로 받아 넘긴다.
  return new URL(relative, import.meta.url);
}

const read = (url: URL) => (readFileSync as unknown as (p: URL, enc: string) => string)(url, 'utf-8');
const list = readdirSync as unknown as (p: URL, o?: { withFileTypes: true }) => { name: string; isDirectory(): boolean }[];

/**
 * 게임 폴더 = `features/*` 중 `*RoomSink.ts` 가 있는 폴더(D-103 — 게임판마다 자기 sink 를 가진다). 손 목록이 아니라 디렉터리를 훑으므로
 * 게임을 더하고 이 파일을 고치지 않아도 새 게임이 검사에 들어온다(D-360).
 */
function gameFolders(): string[] {
  const features = here('../features/');
  return list(features, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((dir) =>
      list(new URL(`${dir}/`, features), { withFileTypes: true }).some((f) => !f.isDirectory() && /RoomSink\.ts$/.test(f.name)),
    )
    .sort();
}

/**
 * 첫 화면(로그인·허브)이 게임판 코드를 받지 않게, 게임판은 `pages/gameTables` 의 지연 로딩으로만 들어온다. 어느 페이지든 게임판 파일을
 * 정적으로 import 하면 그 게임 코드가 다시 첫 번들에 섞인다(D-141).
 */
describe('게임판은 지연 로딩으로만 (번들 나누기)', () => {
  // D-360 — 게임 이름을 나열하지 않는 일반형. `import type` 은 번들에 남지 않아 뺀다.
  const staticTableImport = /^import (?!type\b)[^;]*?from '@\/features\/[a-z]+\/\w*Table';/m;
  const pageFiles = list(here('./'), { withFileTypes: true })
    .map((f) => f.name)
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .map((name) => `./${name}`);

  it('게임 폴더를 디렉터리에서 찾는다(손 목록 아님)', () => {
    expect(gameFolders().length).toBeGreaterThanOrEqual(10);
    expect(pageFiles).toEqual(expect.arrayContaining(['./RoomPage.tsx', './GameHubPage.tsx', './gameTables.ts']));
  });

  it.each([...pageFiles, '../App.tsx', '../main.tsx'])('%s 는 게임판 파일을 정적으로 import 하지 않는다', (file) => {
    expect(read(here(file))).not.toMatch(staticTableImport);
  });

  it('gameTables 는 게임 폴더마다 게임판을 동적 import 한다', () => {
    const src = read(here('./gameTables.ts'));
    for (const dir of gameFolders()) {
      expect(src, dir).toContain(`import('@/features/${dir}/`);
    }
  });

  it('D-360 — 게임판 export 는 모두 boardLazy(지연 로딩 + 오류 경계)를 거친다', () => {
    const src = read(here('./gameTables.ts'));
    const exportsOfTables = [...src.matchAll(/^export const (\w+Table) = (\w+)\(/gm)];
    expect(exportsOfTables.length).toBe(gameFolders().length);
    for (const [, name, factory] of exportsOfTables) expect(factory, name).toBe('boardLazy');
    // 경계 없이 lazy 를 바로 내보내는 길이 남지 않게 — lazy 는 boardLazy 안 한 곳에서만 부른다.
    expect(src.match(/\blazy\(/g)?.length).toBe(1);
  });
});
