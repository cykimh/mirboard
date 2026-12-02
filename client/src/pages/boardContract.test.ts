/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-ignore — 클라 tsconfig 에 @types/node 가 없다. vitest 는 Node 에서 돌아 런타임은 안전하다
// (features/tutorial/gameTutorials.test.ts 와 같은 패턴).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * D-360 — 게임판 루트가 지켜야 할 공용 약속을 게임판마다 원문으로 본다. 게임판 루트 = `pages/gameTables.ts` 가 동적 import 하는 파일
 * (손 목록이 아니다 — 새 게임판은 거기 한 줄을 더하는 순간 검사에 들어온다).
 *
 * - D-269 — 게임판 거절 안내는 공용 `ErrorNotice`(화면 위 층)로.
 * - 재연결 배너는 공용 `ReconnectBanner` 로.
 *
 * 공용 약속이 늘면(내 차례 제목 알림·판 끝 제목·결과 유지·멈춘 차례 복구 등) 아래 표에 한 줄씩 더한다.
 */
const read = (url: URL) => (readFileSync as unknown as (p: URL, enc: string) => string)(url, 'utf-8');
// 리터럴 `new URL('…', import.meta.url)` 은 Vite 가 자산 주소로 바꾼다 — 인자로 받아 넘긴다.
const here = (relative: string) => new URL(relative, import.meta.url);

const boardFiles = [...read(here('./gameTables.ts')).matchAll(/import\('@\/features\/([a-z]+\/\w+)'\)/g)].map(
  (m) => `features/${m[1]}.tsx`,
);

const CONTRACT: { what: string; pattern: RegExp }[] = [
  { what: '<ErrorNotice> (D-269 공용 거절 안내)', pattern: /<ErrorNotice\b/ },
  { what: '<ReconnectBanner> (공용 재연결 배너)', pattern: /<ReconnectBanner\b/ },
];

describe('게임판 루트 공용 약속 (D-360)', () => {
  it('게임판 루트를 gameTables 의 동적 import 에서 찾는다', () => {
    expect(boardFiles.length).toBeGreaterThanOrEqual(10);
    expect(boardFiles).toContain('features/tichu/GameTable.tsx');
  });

  it.each(boardFiles)('%s 는 공용 약속을 모두 지킨다', (file) => {
    const source = read(here(`../${file}`));
    const missing = CONTRACT.filter((c) => !c.pattern.test(source)).map((c) => c.what);
    expect(missing).toEqual([]);
  });
});
