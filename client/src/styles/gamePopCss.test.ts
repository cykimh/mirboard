import { describe, expect, it } from 'vitest';
import {
  appFxCssSource,
  appPopCssSource,
  gameMenuCssSource,
  gamePopCssSource,
  indexCssSource,
  roomChatCssSource,
} from './cssSources';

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

describe('game-pop.css — 게임 중 shadcn 창(D-375)', () => {
  const DIALOG = `${HEAD} :is(.app-shell.ui-dialog, .app-shell .ui-dialog)`;

  it('창은 B2 틀(2px 남색 선·떨어지는 그림자)이고 안쪽 shadcn 변수를 B2 값으로 갈아 끼운다', () => {
    const body = bodyOf(DIALOG);
    expect(body).toContain('border: 2px solid hsl(var(--line))');
    expect(body).toContain('box-shadow: 0 6px 0 hsl(var(--drop))');
    expect(body).toContain('--background: var(--tile)');
    expect(body).toContain('--foreground: var(--ink)');
    expect(body).toContain('--muted-foreground: var(--ink-soft)');
  });

  it('제목·버튼은 Jua, 버튼은 누르면 내려앉고 위 빈자리를 투명 층으로 메운다', () => {
    expect(bodyOf(`${DIALOG} .ui-dialog-title`)).toContain('font-family: var(--font-display)');
    expect(bodyOf(`${DIALOG} .ui-btn`)).toContain('font-family: var(--font-display)');
    expect(bodyOf(`${DIALOG} .ui-btn:active:not(:disabled)`)).toContain('transform: translateY(var(--btn-drop))');
    const hit = bodyOf(`${DIALOG} .ui-btn:active:not(:disabled, [data-variant='ghost'], [data-variant='link'])::before`);
    expect(hit).toMatch(/inset: calc\(-2px - var\(--btn-drop\)\) -2px -2px;/);
    expect(bodyOf(`:where(${DIALOG} .ui-btn)`)).toContain('position: relative');
  });

  it('창 뒤 가림막은 남색(--scrim)', () => {
    expect(bodyOf(`${HEAD} .ui-dialog-overlay`)).toContain('background-color: hsl(var(--scrim))');
  });
});

describe('떠 있는 층 — ⋮ 메뉴 판·방 채팅·레이팅 카드(D-375)', () => {
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '');
  const ruleOf = (src: string, sel: string) =>
    new RegExp(`(^|})\\s*${escape(sel)}\\s*\\{([^}]*)\\}`).exec(strip(src))?.[2] ?? '';

  it.each([
    ['⋮ 메뉴 판', gameMenuCssSource, '.gm-menu'],
    ['방 채팅', roomChatCssSource, '.room-chat-panel'],
    ['레이팅 카드', appFxCssSource, '.fx-rating'],
  ])('%s — 카드 색·2px 남색 선·떨어지는 그림자', (_name, src, sel) => {
    const body = ruleOf(src, sel);
    expect(body).toContain('background: hsl(var(--tile))');
    expect(body).toContain('color: hsl(var(--ink))');
    expect(body).toContain('2px solid hsl(var(--line))');
    expect(body).toMatch(/box-shadow: 0 5px 0 hsl\(var\(--drop\)\)/);
  });

  it('slate 다크 덮어쓰기가 남지 않는다(다크는 팔레트가 맡는다)', () => {
    expect(strip(appFxCssSource)).not.toMatch(/\.dark \.fx-rating\s*\{/);
    expect(strip(roomChatCssSource)).not.toMatch(/rgba\(18, 20, 26/);
  });
});
