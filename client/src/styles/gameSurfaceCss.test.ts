import { describe, expect, it } from 'vitest';
import { gameSurfaceCssSource, indexCssSource, responsiveCssSource } from './cssSources';
// @ts-ignore — 테스트에서만 쓰는 Node 모듈(cssSources 와 같은 이유).
import { readFileSync } from 'node:fs';

/**
 * D-292 — 게임판에서 글자 선택·길게 누르기 메뉴·그림 끌기를 막는 규칙은 `28-game-surface.css` 한 곳에만 있고, `RoomPage` 가 두
 * 게임판 갈래(티츄 / 나머지 여섯) 모두의 `<main>` 에 `game-surface` 를 얹는다.
 */
const cssCode = gameSurfaceCssSource.replace(/\/\*[\s\S]*?\*\//g, '');
const bodyOf = (selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(cssCode)?.[2] ?? '';
};
// 리터럴 `new URL('…', import.meta.url)` 은 Vite 가 자산 주소로 바꾼다 — 인자로 받아 넘긴다.
const source = (relative: string) =>
  (readFileSync as unknown as (p: URL, enc: string) => string)(new URL(relative, import.meta.url), 'utf-8');

describe('28-game-surface.css — 게임판 공통 조작(D-292)', () => {
  it('게임판 루트에서 글자 선택·길게 누르기 메뉴를 막는다', () => {
    const root = bodyOf('.game-surface');
    expect(root).toContain('user-select: none');
    expect(root).toContain('-webkit-user-select: none');
    expect(root).toContain('-webkit-touch-callout: none');
  });

  it('그림·링크 끌기를 막는다', () => {
    expect(cssCode).toMatch(/\.game-surface img,[^{]*\{\s*-webkit-user-drag: none;/);
  });

  it('입력란과 game-selectable 은 예외로 선택된다', () => {
    const m = /\.game-surface input,([^{]*)\{([^}]*)\}/.exec(cssCode);
    expect(m).not.toBeNull();
    const selectors = `.game-surface input,${m![1]}`;
    for (const s of ['.game-surface textarea', '.game-surface select', '[contenteditable]', '.game-surface .game-selectable']) {
      expect(selectors, s).toContain(s);
    }
    expect(m![2]).toContain('user-select: text');
    expect(m![2]).toContain('-webkit-user-select: text');
  });

  it('모든 선택자가 .game- 클래스를 포함하고 미디어가 없다(공용 클래스 재정의 금지)', () => {
    // D-336 — 키프레임(`@keyframes game-…`)의 0%·16% 같은 단계는 선택자가 아니다. 이름만 `game-` 접두를 지키는지 보고 뺀 뒤 센다.
    const keyframes = /@keyframes\s+([\w-]+)\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g;
    expect([...cssCode.matchAll(keyframes)].map((k) => k[1]).filter((name) => !name.startsWith('game-'))).toEqual([]);
    const groups = [...cssCode.replace(keyframes, '').matchAll(/(^|})\s*([^{}@]+?)\s*\{/g)].map((g) => g[2].trim());
    expect(groups.length).toBeGreaterThan(2);
    expect(groups.flatMap((g) => g.split(',')).filter((one) => !one.includes('.game-'))).toEqual([]);
    expect(cssCode).not.toMatch(/@media/);
  });

  it('D-336 — 마지막 3초의 큰 숫자(.game-final-count)는 눌림을 가로채지 않고, 움직임 줄이기·연출 끄기에서는 움직이지 않는다', () => {
    expect(bodyOf('.game-final-count')).toContain('pointer-events: none');
    expect(cssCode).toMatch(/\.game-final-count-live \{[^}]*animation: game-final-pop/);
    const responsive = responsiveCssSource.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(responsive).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*:root:not\(\.motion-forced\) \.game-final-count\.game-final-count-live \{\s*animation: none;/,
    );
    expect(responsive).toMatch(/:root\.motion-off \.game-final-count\.game-final-count-live \{\s*animation: none;/);
  });

  it('index.css 에서 게임판 part 뒤, 17 앞에 import 된다', () => {
    const i25 = indexCssSource.indexOf("'./parts/25-tichu-lacquer.css'");
    const i28 = indexCssSource.indexOf("'./parts/28-game-surface.css'");
    const i17 = indexCssSource.indexOf("'./parts/17-responsive.css'");
    expect(i28).toBeGreaterThan(i25);
    expect(i17).toBeGreaterThan(i28);
  });

  it('RoomPage 의 게임판 <main> 은 모두 game-surface 를 단다 — 대기실 셸은 달지 않는다', () => {
    const page = source('../pages/RoomPage.tsx');
    const mains = [...page.matchAll(/<main className="([^"]*)"/g)].map((m) => m[1]);
    expect(mains.length).toBe(2);
    for (const cls of mains) expect(cls.split(' ')).toEqual(expect.arrayContaining(['room-page', 'game-surface']));
    expect(page.match(/game-surface/g)?.length).toBe(2);
  });

  it('방 채팅 목록은 복사할 수 있게 game-selectable 을 단다', () => {
    const chat = source('../features/chat/RoomChat.tsx');
    expect(chat).toContain('className="room-chat-list game-selectable"');
  });
});

/**
 * D-360 — `01-base.css` 의 전역 회색 hover 는 명시도가 (0,2,1)이라, 클래스로 바탕을 정한 버튼(게임판 `.wt-primary`·`.ar-fire`, 허브 shadcn
 * `hover:bg-primary/90` (0,2,0))의 바탕까지 덮어 hover 때 흰 글자가 회색 위에 놓였다. hover 조건을 `:where()` 안에 넣어 명시도를
 * `button` 요소 하나(0,0,1)로 낮춘다 — 같은 파일의 `button { background }`(0,0,1)보다 뒤라서 맨 버튼에는 그대로 뜨고, 클래스 규칙(0,1,0)에는 진다.
 * (`:where(button:hover…)` 로 통째 감싸면 (0,0,0)이 되어 맨 버튼의 `button { background }` 에도 져 hover 가 아예 사라진다.)
 */
describe('01-base.css — 전역 button hover 는 클래스 바탕을 덮지 않는다(D-360)', () => {
  const base = source('./parts/01-base.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...base.matchAll(/(^|})\s*([^{}@]+?)\s*\{/g)].flatMap((m) => m[2].split(',').map((s) => s.trim()));

  it('hover 규칙은 button:where(:hover:not(:disabled)) — :where 밖에 :hover 가 없다', () => {
    expect(base).toMatch(/(^|})\s*button:where\(:hover:not\(:disabled\)\)\s*\{\s*background: var\(--color-border-subtle\);\s*\}/);
    const hovers = selectors.filter((s) => s.includes(':hover'));
    expect(hovers.length).toBeGreaterThan(0);
    for (const s of hovers) expect(s, s).toMatch(/^button:where\([^{]*:hover[^{]*\)$/);
  });

  it('button:disabled(0,1,1)는 그대로 — 게임들이 꺼진 버튼 0.5 투명에 기댄다', () => {
    expect(base).toMatch(/(^|})\s*button:disabled\s*\{[^}]*opacity: 0\.5;/);
  });
});

/**
 * D-375 — 판 끝 결과 카드(`.game-end`)·판 밖 공용 버튼(`.game-btn`)은 28 한 곳. B2 꼴(2px 선·떨어지는 그림자·Jua)이고 게임은 색만
 * `--game-end-*`·`--game-btn-*` 변수로 바꾼다. 내려앉는 눌림은 위쪽 빈자리를 투명 층으로 메우고, 동작 줄이기·연출 끄기면 내려앉지 않는다.
 */
describe('28-game-surface.css — 결과 카드·공용 버튼(D-375)', () => {
  it('.game-end 는 2px 선·떨어지는 그림자·B2 바탕, 색은 변수로', () => {
    const card = bodyOf('.game-end');
    expect(card).toContain('border: 2px solid var(--game-end-line, hsl(var(--line)))');
    expect(card).toContain('box-shadow: 0 5px 0 var(--game-end-drop, hsl(var(--drop)))');
    expect(card).toContain('background: var(--game-end-bg, hsl(var(--tile)))');
    expect(card).toContain('color: var(--game-end-fg, hsl(var(--ink)))');
    expect(card).toContain('box-sizing: border-box');
  });

  it('.game-end-title 은 Jua(게임이 바꾸면 그 글꼴 — 오목 명조)', () => {
    expect(bodyOf('.game-end-title')).toContain('font-family: var(--game-end-title-font, var(--font-display))');
  });

  it('.game-btn 은 Jua·2px 선·떨어지는 그림자, 주 버튼은 진한 바탕', () => {
    const btn = bodyOf('.game-btn');
    expect(btn).toContain('font-family: var(--font-display)');
    expect(btn).toContain('border: 2px solid var(--game-btn-line, hsl(var(--line)))');
    expect(btn).toContain('box-shadow: 0 4px 0 var(--game-btn-drop, hsl(var(--drop)))');
    expect(btn).toContain('position: relative');
    expect(btn).toContain('min-height: 44px');
    expect(bodyOf('.game-btn.game-btn-primary')).toContain('background: var(--game-btn-primary-bg, hsl(var(--solid)))');
  });

  it('눌림은 4px 내려앉고 위쪽 빈자리는 ::before 투명 층이 메운다', () => {
    expect(bodyOf('.game-btn:active:not(:disabled)')).toContain('transform: translateY(4px)');
    const fill = bodyOf('.game-btn:active:not(:disabled)::before');
    expect(fill).toContain("content: ''");
    expect(fill).toContain('position: absolute');
  });

  it('동작 줄이기·연출 끄기면 공용 버튼·배지 단추가 내려앉지 않는다(17 의 D-375 블록 + motion-off 짝)', () => {
    const responsive = responsiveCssSource.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(responsive).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*:root:not\(\.motion-forced\) \.game-btn:active:not\(:disabled\),\s*:root:not\(\.motion-forced\) button\.gm-badge:active:not\(:disabled\) \{\s*transform: none;/,
    );
    expect(responsive).toMatch(
      /:root\.motion-off \.game-btn:active:not\(:disabled\),\s*:root\.motion-off button\.gm-badge:active:not\(:disabled\) \{\s*transform: none;/,
    );
  });
});

/** D-375 — 판 밖 패널 버튼(방 채팅 전송·스컬킹 라운드 결과·티츄 라운드 끝)은 공용 `.game-btn` — shadcn·게임별 버튼 꼴을 쓰지 않는다. */
describe('판 밖 패널 버튼은 공용 .game-btn(D-375)', () => {
  it.each([
    ['../features/chat/RoomChat.tsx', /<button type="submit" className="game-btn game-btn-primary game-btn-sm">\s*전송/],
    ['../features/skullking/SkullScorePanels.tsx', /className="game-btn"[^>]*>\s*점수표 전체/],
    ['../features/skullking/SkullScorePanels.tsx', /className="game-btn game-btn-primary" onClick=\{onDismiss\}>\s*닫기/],
    ['../features/tichu/GameTable.tsx', /className="game-btn game-btn-primary game-btn-sm" onClick=\{\(\) => m\.setRoundEnded\(null\)\}/],
  ])('%s', (path, pattern) => {
    expect(source(path)).toMatch(pattern);
  });

  it('게임별 라운드 결과 버튼 꼴(.sk-round-result-btn)은 남아 있지 않다', () => {
    expect(source('./parts/18-skullking-table.css')).not.toContain('sk-round-result-btn');
  });
});
