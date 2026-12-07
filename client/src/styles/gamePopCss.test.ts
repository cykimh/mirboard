import { describe, expect, it } from 'vitest';
import { appPopCssSource, gamePopCssSource, indexCssSource } from './cssSources';

/**
 * D-375 — 게임판이 떠 있을 때의 B2 꼴(`styles/game-pop.css`). app-pop.css 와 반대 조건(`html:has(.game-surface)`)으로만 걸리고,
 * 팔레트는 app-pop.css 의 것을 그대로 쓴다.
 */
const css = gamePopCssSource.replace(/\/\*[\s\S]*?\*\//g, '');
const HEAD = 'html:has(.game-surface)';
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const bodyOf = (selector: string) =>
  new RegExp(`(^|})\\s*${escape(selector)}\\s*\\{([^}]*)\\}`).exec(css)?.[2] ?? '';

/** 규칙 머리(선택자 묶음)들 — 쉼표는 괄호 밖에서만 나눈다. */
function selectorsOf(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/(?:^|})\s*([^{}]+?)\s*\{/g)) {
    let depth = 0;
    let cur = '';
    for (const ch of m[1]) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) {
        out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    out.push(cur.trim());
  }
  return out;
}

describe('game-pop.css — 범위(D-375)', () => {
  it('모든 규칙은 게임판이 떠 있을 때만 걸린다(머리가 html:has(.game-surface))', () => {
    const selectors = selectorsOf(css);
    expect(selectors.length).toBeGreaterThan(0);
    expect(selectors.filter((s) => !s.startsWith(HEAD) && !s.startsWith(`:where(${HEAD}`))).toEqual([]);
  });

  it('미디어가 없고 새 팔레트 값을 만들지 않는다(app-pop.css 의 :root·.dark 를 쓴다)', () => {
    expect(css).not.toMatch(/@media/);
    expect(css).not.toMatch(/(^|[\s;{])--(paper|tile|ink|line|drop)\s*:/);
  });

  it('app-pop.css 바로 뒤에 import 된다', () => {
    const pop = indexCssSource.indexOf("@import './app-pop.css'");
    const game = indexCssSource.indexOf("@import './game-pop.css'");
    expect(pop).toBeGreaterThan(-1);
    expect(game).toBeGreaterThan(pop);
    expect(indexCssSource.indexOf("@import './parts/01-base.css'")).toBeGreaterThan(game);
  });

  it('app-pop.css 는 여전히 게임판이 없을 때만이다(두 파일의 조건이 겹치지 않는다)', () => {
    expect(appPopCssSource).not.toContain('html:has(.game-surface)');
  });
});

describe('game-pop.css — 화면 바탕(D-375)', () => {
  it('게임판 바깥은 크림(다크 남보라) 단색 — 점무늬 없이', () => {
    const body = bodyOf(HEAD);
    expect(body).toContain('background-color: hsl(var(--paper))');
    expect(body).toContain('background-image: none');
  });
});
