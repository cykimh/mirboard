/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-ignore — 클라 tsconfig 에 @types/node 가 없다. vitest 는 Node 에서 돌아 런타임은 안전하다
// (features/sharedBoundary.test.ts 와 같은 패턴).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function here(relative: string): URL {
  // 리터럴 `new URL('…', import.meta.url)` 은 Vite 가 자산 주소로 바꾼다 — 인자로 받아 넘긴다.
  return new URL(relative, import.meta.url);
}

type Entry = { name: string; isDirectory(): boolean };
const listDir = readdirSync as unknown as (p: URL, o: { withFileTypes: true }) => Entry[];
const read = (url: URL) => (readFileSync as unknown as (p: URL, enc: string) => string)(url, 'utf-8');

const SRC = here('../../');

/** `src` 아래 테스트가 아닌 .ts/.tsx 의 `src` 기준 경로. */
function sourceFiles(dir: URL = SRC, prefix = ''): string[] {
  return listDir(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`)
      : /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
        ? [`${prefix}${entry.name}`]
        : [],
  );
}

const files = sourceFiles().map((path) => ({ path, source: read(new URL(path, SRC)) }));

/** D-368 — 후원 진입점은 메인 번들을 키우지 않고, 링크는 한 곳에만 있다. */
describe('후원 — 원문 검사 (D-368)', () => {
  it('QR 부품(qrcode-generator)은 지연 로딩되는 후원 창 본문만 부른다', () => {
    const users = files.filter((f) => /from\s*'qrcode-generator'|import\(\s*'qrcode-generator'\s*\)/.test(f.source)).map((f) => f.path);
    expect(users).toEqual(['features/support/SupportBody.tsx']);
  });

  it('후원 창 본문은 정적으로 import 하지 않는다(동적 import 는 SupportDialog 하나)', () => {
    const staticImport = /^import (?!type\b)[^;]*?from '(?:\.\/|@\/features\/support\/)SupportBody';/m;
    expect(files.filter((f) => staticImport.test(f.source)).map((f) => f.path)).toEqual([]);
    const dynamic = files.filter((f) => /\bimport\(\s*'(?:\.\/|@\/features\/support\/)SupportBody'\s*\)/.test(f.source)).map((f) => f.path);
    expect(dynamic).toEqual(['features/support/SupportDialog.tsx']);
  });

  it('카카오페이 링크는 supportLink.ts 한 곳에만 적는다', () => {
    const holders = files.filter((f) => f.source.includes('qr.kakaopay.com')).map((f) => f.path);
    expect(holders).toEqual(['features/support/supportLink.ts']);
  });
});
