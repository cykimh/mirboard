// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { indexCssSource } from './cssSources';
// @ts-ignore — 테스트에서만 쓰는 Node 모듈(cssSources 와 같은 이유).
import { readFileSync } from 'node:fs';

/**
 * D-361 — Jua 글꼴이 첫 화면 CSS 를 불리지 않게.
 * - 조각(woff2)은 작아도 CSS 에 base64 로 끼워 넣지 않는다. Vite 기본값(4KB 미만 자산은 끼워 넣음)이면 조각 19개가 들어가 진입 CSS 가
 *   gzip 81KB → 156KB 로 늘고, Jua 를 쓰지 않는 게임판 화면에도 매번 실린다.
 * - @font-face 87개(조각마다 unicode-range 목록, gzip 약 13KB)는 진입 CSS(styles/index.css) 밖, 그린 뒤 불러오는 CSS(styles/fonts.ts)에 둔다.
 * - 예비 형식(woff)은 걷는다 — 앱 화면 꼴(:has)을 입는 브라우저는 모두 woff2 를 읽는다. 남기면 dist(서버 jar)에 조각마다 파일만 는다.
 */
// 경로를 변수로 넘겨 tsc 가 따라가지 않게 한다 — vite.config.ts 는 tsconfig.node 쪽 파일이다.
const CONFIG_PATH = '../../vite.config.ts';
type TransformResult = { code: string } | string | null | undefined;
type LoosePlugin = { name?: string; enforce?: string; transform?: (code: string, id: string) => TransformResult };
type LooseConfig = {
  build?: { assetsInlineLimit?: number | ((file: string, content: Uint8Array) => boolean | undefined) };
  plugins?: unknown[];
};

async function viteConfig(): Promise<LooseConfig> {
  return ((await import(/* @vite-ignore */ CONFIG_PATH)) as { default: LooseConfig }).default;
}

const source = (relative: string) =>
  (readFileSync as unknown as (p: URL, enc: string) => string)(new URL(relative, import.meta.url), 'utf-8');

describe('Jua 글꼴과 첫 화면 CSS (D-361)', () => {
  it('woff2·woff 는 크기와 상관없이 따로 받는 파일, 나머지 자산은 Vite 기본 규칙', async () => {
    const limit = (await viteConfig()).build?.assetsInlineLimit;
    expect(typeof limit).toBe('function');
    const decide = limit as (file: string, content: Uint8Array) => boolean | undefined;
    const tiny = new Uint8Array(100);
    expect(decide('/repo/client/node_modules/@fontsource/jua/files/jua-2-400-normal.woff2', tiny)).toBe(false);
    expect(decide('/repo/client/node_modules/@fontsource/jua/files/jua-2-400-normal.woff', tiny)).toBe(false);
    expect(decide('/repo/client/src/assets/logo.svg', tiny)).toBeUndefined();
    expect(decide('/repo/client/src/assets/chip.png', tiny)).toBeUndefined();
  });

  it('@fontsource CSS 에서 woff 예비 형식을 걷고 woff2 만 남긴다(다른 CSS 는 손대지 않는다)', async () => {
    const plugins = ((await viteConfig()).plugins ?? []).flat(3) as LoosePlugin[];
    const plugin = plugins.find((p) => p?.name === 'mirboard:fontsource-woff2-only');
    expect(plugin?.enforce).toBe('pre');
    const face =
      "@font-face {\n  font-family: 'Jua';\n  src: url(./files/jua-2-400-normal.woff2) format('woff2'), url(./files/jua-2-400-normal.woff) format('woff');\n}";
    const out = plugin!.transform!(face, '/repo/client/node_modules/@fontsource/jua/400.css');
    const code = typeof out === 'string' ? out : out?.code;
    expect(code).toContain("src: url(./files/jua-2-400-normal.woff2) format('woff2');");
    expect(code).not.toMatch(/\.woff\)/);
    expect(plugin!.transform!(face, '/repo/client/src/styles/app-pop.css')).toBeFalsy();
  });

  it('진입 CSS(index.css)는 글꼴을 싣지 않고, main.tsx 가 그린 뒤 styles/fonts 를 불러온다', () => {
    const indexCode = indexCssSource.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(indexCode).not.toContain('@fontsource');
    expect(source('./fonts.ts')).toMatch(/^import '@fontsource\/jua\/400\.css';$/m);
    expect(source('../main.tsx')).toMatch(/import\('\.\/styles\/fonts'\)/);
  });
});
