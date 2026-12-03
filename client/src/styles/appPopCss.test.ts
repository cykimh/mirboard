import { describe, expect, it } from 'vitest';
import { appFxCssSource, appPopCssSource } from './cssSources';

/**
 * D-361 — 앱 화면 "캐주얼 팝"(B2) 꼴(`styles/app-pop.css`) 원문 검사. 화면에서만 드러나는 잘못(누른 버튼 위 끝에서 클릭이 사라짐,
 * 포커스가 남색 테두리에 묻힘, 창 닫기 영역이 작음, 받는 중 자리표시가 흰 카드에 묻힘)이 다시 생기지 않게 규칙 모양을 붙잡는다.
 */
const css = appPopCssSource.replace(/\/\*[\s\S]*?\*\//g, '');
const SCOPE = 'html:not(:has(.game-surface)) .app-shell';
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 선택자 묶음(쉼표 앞뒤 공백 무시)이 정확히 이것인 규칙의 본문. */
const bodyOf = (selector: string) => {
  const m = new RegExp(`(^|})\\s*${escape(selector).replace(/,\\s*/g, ',\\s*')}\\s*\\{([^}]*)\\}`).exec(css);
  return m?.[2] ?? '';
};

describe('app-pop.css — 버튼 눌림(D-361)', () => {
  it('누르는 동안 버튼이 내려앉은 만큼 위쪽도 누르는 영역으로 남는다(위 끝을 눌러도 click 이 버튼에서 난다)', () => {
    // 내려앉기는 그대로다.
    expect(bodyOf(`${SCOPE} .ui-btn:active:not(:disabled)`)).toContain('transform: translateY(var(--btn-drop))');
    // 위로 넓힌 투명 층 — 외곽선(2px) + 내려앉은 만큼.
    const hit = bodyOf(`${SCOPE} .ui-btn:active:not(:disabled, [data-variant='ghost'], [data-variant='link'])::before`);
    expect(hit).toContain("content: ''");
    expect(hit).toContain('position: absolute');
    expect(hit).toMatch(/inset: calc\(-2px - var\(--btn-drop\)\) -2px -2px;/);
    // 층이 버튼에 붙으려면 버튼이 기준 상자여야 한다 — 명시도 0 이라 absolute·fixed 같은 위치 유틸이 이긴다.
    expect(bodyOf(`:where(${SCOPE} .ui-btn)`)).toContain('position: relative');
  });
});

describe('app-pop.css — 포커스(D-361)', () => {
  it('입력란·선택 상자·고르기 칩은 남색 테두리와 떨어진 2px 바깥선으로 포커스를 보인다', () => {
    const focus = bodyOf(`${SCOPE} :is(.ui-input, .ui-select-trigger, .ui-toggle):focus-visible`);
    expect(focus).toContain('outline: 2px solid hsl(var(--focus))');
    expect(focus).toContain('outline-offset: 2px');
    // 테두리에 붙어 묻히던 1px 링은 걷는다(떨어지는 그림자 --tw-shadow 는 그대로).
    expect(focus).toContain('--tw-ring-shadow: 0 0 #0000');
    expect(focus).toContain('--tw-ring-offset-shadow: 0 0 #0000');
  });
});

describe('app-pop.css — 창 닫기·받는 중 자리표시(D-361)', () => {
  it('창 닫기(×)는 보이는 동그라미(2rem)보다 넓게(사방 6px → 44px) 눌린다 — 층의 기준은 외곽선(2px) 안쪽이라 -8px', () => {
    const close = 'html:not(:has(.game-surface)) :is(.app-shell.ui-dialog, .app-shell .ui-dialog) .ui-dialog-close';
    expect(bodyOf(close)).toContain('width: 2rem');
    const after = bodyOf(`${close}::after`);
    expect(after).toContain("content: ''");
    expect(after).toContain('position: absolute');
    expect(after).toContain('inset: -8px');
  });

  it('받는 중 자리표시(Skeleton)는 흰 카드·줄 바탕 위에서 보이는 구분선 색이다', () => {
    expect(bodyOf(`${SCOPE} .ui-skeleton`)).toContain('background-color: hsl(var(--rule))');
  });
});

/** 규칙 머리(선택자 묶음)들 — 쉼표는 괄호 밖에서만 나눈다(`:is(a, b)` 는 한 선택자). @-규칙·키프레임은 없다(미디어 0개). */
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

describe('app-pop.css — 범위(D-361·D-362)', () => {
  const HEAD = 'html:not(:has(.game-surface))';
  /** 범위 머리 없이 쓰는 규칙 — 팔레트(새 이름뿐), 앱 화면 바탕, #root 폭 풀기, Jua 글꼴 보정. */
  const UNSCOPED = new Set([
    ':root',
    '.dark',
    'html:has(> body > #root > .app-shell)',
    '#root > .app-shell',
    '#root:has(> .hub-page)',
    '#root:has(> .room-wait)',
    '.font-display',
  ]);

  it('모든 꼴 규칙은 게임판이 떠 있지 않을 때만 걸린다(머리가 html:not(:has(.game-surface)))', () => {
    const leaks = selectorsOf(css).filter(
      (s) => !UNSCOPED.has(s) && !s.startsWith(HEAD) && !s.startsWith(`:where(${HEAD}`),
    );
    expect(leaks).toEqual([]);
  });

  it('대기실은 메인처럼 #root 의 폭 상한·여백을 풀고 제 틀을 쓴다', () => {
    const body = bodyOf('#root:has(> .room-wait)');
    expect(body).toContain('max-width: none');
    expect(body).toContain('padding: 0');
  });

  it('토스트·떠 있는 안내는 body 포털이라 화면 바탕과 같은 조건(앱 화면 + 게임판 없음)으로 고른다', () => {
    const APP = `${HEAD}:has(> body > #root > .app-shell)`;
    expect(bodyOf(`${APP} .ui-toast`)).toContain('border: 2px solid hsl(var(--line))');
    expect(bodyOf(`${APP} .ui-toast[data-tone='error']`)).toContain('background-color: hsl(var(--danger))');
    expect(bodyOf(`${APP} .ui-notice`)).toContain('border: 2px solid hsl(var(--line))');
  });

  it('이어 붙인 칸(ui-seg)은 넘침을 자르므로 포커스 선을 칸 안쪽에 그린다(바깥선이면 잘려 안 보인다)', () => {
    expect(bodyOf(`${SCOPE} .ui-seg`)).toContain('overflow: hidden');
    const focus = bodyOf(`${SCOPE} .ui-seg > .ui-toggle:focus-visible`);
    expect(focus).toMatch(/outline-offset: -\d+px/);
  });
});

describe('30-app-fx.css — 시작 3·2·1 은 B2 팔레트(D-362)', () => {
  const fx = appFxCssSource.replace(/\/\*[\s\S]*?\*\//g, '');
  const ruleOf = (sel: string) => new RegExp(`(^|})\\s*${escape(sel)}\\s*\\{([^}]*)\\}`).exec(fx)?.[2] ?? '';

  it('숫자는 카드 색·외곽선·떨어지는 그림자, "시작!"은 강조 노랑에 진한 글자(흰 글자 2.5:1 을 걷음)', () => {
    const digit = ruleOf('.fx-count-digit');
    expect(digit).toContain('background: hsl(var(--tile))');
    expect(digit).toContain('color: hsl(var(--ink))');
    expect(digit).toContain('border: 3px solid hsl(var(--line))');
    const go = ruleOf('.fx-count-go');
    expect(go).toContain('background: hsl(var(--pop))');
    expect(go).toContain('color: hsl(var(--pop-foreground))');
  });

  it('다크 덮어쓰기가 없다 — 다크 값은 팔레트(.dark)가 맡는다(예전 slate·초록 덮어쓰기가 B2 를 이겼다)', () => {
    expect(fx).not.toMatch(/\.dark[^{]*\.fx-count/);
  });
});
