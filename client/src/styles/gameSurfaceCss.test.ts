import { describe, expect, it } from 'vitest';
import {
  appFxCssSource,
  artilleryCssSource,
  cloudrouteCssSource,
  dambadukCssSource,
  gameSurfaceCssSource,
  indexCssSource,
  omokCssSource,
  onecardCssSource,
  responsiveCssSource,
  skullkingCssSource,
  starsquareCssSource,
  tichuLacquerCssSource,
  wordtempCssSource,
  yachtCssSource,
  yutmadangCssSource,
} from './cssSources';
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
    // D-384 — 아래 시트라 그림자는 위로.
    expect(card).toContain('0 -4px 0 var(--game-end-drop, hsl(var(--drop)))');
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

/**
 * D-384 — 판 끝 결과 카드는 화면 아래 고정 시트(28 `.game-end`). 게임 CSS 는 색 변수와 안쪽 줄만 정하고 자리·등장·넘침을 다시 정하지
 * 않는다 — 다시 정하면(명시도가 높거나 28 뒤의 part) 시트가 흐름 속 카드로 되돌아가거나 가운데 겹침이 된다.
 */
describe('28-game-surface.css — 결과 아래 시트(D-384)', () => {
  it('화면 아래 고정·가운데 최대 폭·최대 높이 60dvh·안쪽 스크롤·안전 영역 여백', () => {
    const sheet = bodyOf('.game-end');
    for (const decl of [
      'position: fixed',
      'bottom: 0',
      'width: min(100%, 560px)',
      'margin: 0 auto',
      'max-height: 60dvh',
      'overflow-y: auto',
      'overflow-x: hidden',
    ]) {
      expect(sheet, decl).toContain(decl);
    }
    // D-394 — 아래 여백(안전 영역)은 맨 끝에 붙는 버튼 줄이 가진다.
    expect(bodyOf('.game-end-actions')).toContain('env(safe-area-inset-bottom, 0px)');
  });

  it('층은 게임판 위·다이얼로그(z-50) 아래', () => {
    const z = Number(/z-index: var\(--game-end-z, (\d+)\)/.exec(bodyOf('.game-end'))?.[1]);
    expect(z).toBeGreaterThan(40);
    expect(z).toBeLessThan(50);
  });

  it('아래에서 올라오고(늦춤은 --game-end-delay), 다 올라온 뒤에는 transform 이 남지 않는다', () => {
    expect(bodyOf('.game-end')).toMatch(/animation: game-end-sheet-in [\d.]+s var\(--game-end-delay, 0s\) [^;]* backwards/);
    const frames = /@keyframes game-end-sheet-in \{([\s\S]*?)\n\}/.exec(cssCode)?.[1] ?? '';
    expect(frames).toContain('transform: translateY(100%)');
    expect(frames).toMatch(/100% \{[^}]*transform: none/);
  });

  it('동작 줄이기·연출 끄기면 바로 놓인다(17 의 D-384 블록 + motion-off 짝)', () => {
    const responsive = responsiveCssSource.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(responsive).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*:root:not\(\.motion-forced\) \.game-end \{\s*animation: none;/);
    expect(responsive).toMatch(/:root\.motion-off \.game-end \{\s*animation: none;/);
  });

  it('접으면 제목과 버튼 한 줄 — 손잡이는 위에 붙어 있다', () => {
    expect(bodyOf('.game-end.game-end-folded')).toContain('flex-direction: row');
    expect(bodyOf('.game-end-folded > .game-end-actions')).toContain('margin-top: 0');
    const grip = bodyOf('.game-end-grip');
    expect(grip).toContain('position: sticky');
    expect(grip).toContain('top: 0');
  });

  it('결과가 길어 시트 안에서 스크롤해도 버튼 줄은 맨 아래에 붙어 있다 (D-394 — 티츄 3라운드 이상에서 [대기실로]가 잘렸다)', () => {
    const actions = bodyOf('.game-end-actions');
    expect(actions).toContain('position: sticky');
    expect(actions).toContain('bottom: 0');
    expect(actions).toContain('var(--game-end-foot-bg');
    // 접힌 시트는 한 줄이라 붙일 것이 없다.
    expect(bodyOf('.game-end-folded > .game-end-actions')).toContain('position: static');
  });

  it('레이팅 카드는 시트가 있으면 시트 높이(--game-end-sheet-h) 위에 쌓인다(30-app-fx)', () => {
    const fx = appFxCssSource.replace(/\/\*[\s\S]*?\*\//g, '');
    const m = /:root:has\(\.game-end\) \.fx-rating-layer \{([^}]*)\}/.exec(fx);
    expect(m).not.toBeNull();
    expect(m![1]).toContain('top: auto');
    expect(m![1]).toContain('bottom: calc(var(--game-end-sheet-h, 0px) + 10px)');
    // 시트가 없으면 예전 자리(위쪽).
    expect(fx).toMatch(/(^|})\s*\.fx-rating-layer \{[^}]*top: 64px/);
  });

  /** 게임별 결과 카드 클래스 — MatchEndCard·GameEndedNote 에 넘기는 것. */
  const GAME_END: [string, string, string][] = [
    ['티츄(25)', tichuLacquerCssSource, 'match-ended'],
    ['스컬킹(18)', skullkingCssSource, 'sk-match-end'],
    ['원카드(19)', onecardCssSource, 'oc-match-end'],
    ['얏추(20)', yachtCssSource, 'yt-end'],
    ['오목(21)', omokCssSource, 'om-end'],
    ['구름항로(22)', cloudrouteCssSource, 'cr-match-end'],
    ['씨앗포(23)', artilleryCssSource, 'ar-end'],
    ['담바둑(26)', dambadukCssSource, 'db-end'],
    ['별자리 수판(27)', starsquareCssSource, 'sq-end'],
    ['낱말 온도(29)', wordtempCssSource, 'wt-end'],
    ['윷마당(31)', yutmadangCssSource, 'ym-end'],
    ['반응형(17)', responsiveCssSource, '(?:match-ended|sk-match-end|oc-match-end|yt-end|om-end|cr-match-end|ar-end|db-end|sq-end|wt-end|ym-end)'],
  ];
  /** 시트 자리·등장·넘침을 정하는 속성. 색·글자·간격(gap·align-items·text-align)은 게임 몫이다. */
  const PLACEMENT = /(^|;)\s*(position|top|right|bottom|left|inset|margin(-[a-z]+)?|width|max-width|max-height|transform|animation(-[a-z]+)?|overflow(-[xy])?|scroll-margin|z-index|grid-(row|column)|align-self)\s*:/;

  it.each(GAME_END)('%s — 결과 카드 클래스는 자리·등장을 정하지 않는다', (_name, css, cls) => {
    const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
    // 선택자의 마지막 덩어리(주어)가 결과 카드 클래스 자신인 규칙 — `::before`·`::after` 장식과 자손은 뺀다.
    const subject = new RegExp(`\\.${cls}(?:[.:][\\w-]+(?:\\([^)]*\\))?)*$`);
    const bad: string[] = [];
    for (const m of code.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selectors = m[1].split(',').map((x) => x.trim());
      if (!selectors.some((sel) => subject.test(sel) && !/::?(before|after)$/.test(sel))) continue;
      if (PLACEMENT.test(m[2])) bad.push(m[1].trim());
    }
    expect(bad).toEqual([]);
  });
});
