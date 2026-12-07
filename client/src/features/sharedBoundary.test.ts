/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-ignore — 클라 tsconfig 에 @types/node 가 없다. vitest 는 Node 에서 돌아 런타임은 안전하다
// (features/tutorial/gameTutorials.test.ts 와 같은 패턴).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * D-360(D-132 후속 m5 `chatBoundary.test` 를 넓힘) — 공용 코드는 게임 폴더를 모른다. 의존은 게임 → 공용 한 방향이고, 게임 이름을 아는
 * 공용 파일은 게임 id → 게임판·튜토리얼 표 두 곳뿐이다(`pages/gameTables.ts`·`features/tutorial/gameTutorials.ts`). 티츄 경기장에만
 * 뜨는 말풍선이 티츄 좌석 매핑을 쓰듯 게임 전용인 것은 그 게임 폴더에 둔다.
 *
 * - 게임 폴더 = `features/*` 중 `*RoomSink.ts` 가 있는 폴더(디렉터리를 훑는다 — 손 목록 아님).
 * - 공용 = `src` 아래 게임 폴더 밖의 모든 .ts/.tsx(테스트 파일 제외 — 테스트는 여러 게임을 엮어 볼 수 있다).
 * - `import type` 도 센다(번들에는 안 남아도 의존 방향이 거꾸로다).
 */
function here(relative: string): URL {
  // 리터럴 `new URL('…', import.meta.url)` 은 Vite 가 자산 주소로 바꾼다 — 인자로 받아 넘긴다.
  return new URL(relative, import.meta.url);
}

type Entry = { name: string; isDirectory(): boolean };
const listDir = readdirSync as unknown as (p: URL, o: { withFileTypes: true }) => Entry[];
const read = (url: URL) => (readFileSync as unknown as (p: URL, enc: string) => string)(url, 'utf-8');

const SRC = here('../');
const FEATURES = here('./');

/** 게임 이름을 알아도 되는 공용 파일(`src` 기준 경로). */
const ALLOWED = new Set(['pages/gameTables.ts', 'features/tutorial/gameTutorials.ts']);

function gameFolders(): string[] {
  return listDir(FEATURES, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((dir) =>
      listDir(new URL(`${dir}/`, FEATURES), { withFileTypes: true }).some(
        (f) => !f.isDirectory() && /RoomSink\.ts$/.test(f.name),
      ),
    );
}

/** `src` 아래 모든 .ts/.tsx 의 `src` 기준 경로. */
function sourceFiles(dir: URL = SRC, prefix = ''): string[] {
  return listDir(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`)
      : /\.tsx?$/.test(entry.name)
        ? [`${prefix}${entry.name}`]
        : [],
  );
}

/** 파일 하나가 import 하는 경로(정적 `from`·부수 효과 `import '…'`·동적 `import('…')`)를 `src` 기준으로 푼다. 패키지는 뺀다. */
function importsOf(file: string): string[] {
  const source = read(new URL(file, SRC));
  const specs = [
    ...source.matchAll(/\bfrom\s*'([^']+)'/g),
    ...source.matchAll(/^\s*import\s*'([^']+)'/gm),
    ...source.matchAll(/\bimport\(\s*'([^']+)'\s*\)/g),
  ].map((m) => m[1]);
  return specs.flatMap((spec) => {
    if (spec.startsWith('@/')) return [spec.slice(2)];
    if (spec.startsWith('.')) return [new URL(spec, new URL(file, SRC)).href.slice(SRC.href.length)];
    return [];
  });
}

describe('공용 코드는 게임 폴더를 import 하지 않는다 (D-360, D-132 후속)', () => {
  const games = gameFolders();
  const isGameFile = (path: string) => games.some((g) => path === `features/${g}` || path.startsWith(`features/${g}/`));
  const shared = sourceFiles().filter((f) => !/\.test\.tsx?$/.test(f) && !isGameFile(f));

  it('게임 폴더·공용 파일을 디렉터리에서 찾는다', () => {
    expect(games.length).toBeGreaterThanOrEqual(10);
    expect(games).toEqual(expect.arrayContaining(['tichu', 'onecard', 'wordtemp']));
    expect(shared).toEqual(expect.arrayContaining(['App.tsx', 'pages/RoomPage.tsx', 'features/chat/RoomChat.tsx', 'ws/useStompRoom.ts']));
    for (const allowed of ALLOWED) expect(shared, allowed).toContain(allowed);
  });

  it('예외 두 파일 말고는 어떤 공용 파일도 게임 폴더를 import 하지 않는다', () => {
    const offenders = shared
      .filter((file) => !ALLOWED.has(file))
      .flatMap((file) => importsOf(file).filter(isGameFile).map((target) => `${file} → ${target}`));
    expect(offenders).toEqual([]);
  });
});
