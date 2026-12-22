import { describe, expect, it } from 'vitest';
import { responsiveCssSource, yutmadangCssSource } from './cssSources';
import { YUT_LAND_FRACTION, YUT_TOSS_PATTERNS } from '@/features/yutmadang/YutSticks';

/**
 * D-370 — 윷마당 판 위치·카드 칸 고정과 던지기 연출을 원문으로 지킨다(jsdom 은 크기를 재지 못한다).
 * 구조가 상태와 무관하게 같다는 것은 `YutMadangTable.test` 의 "자리 고정"이 본다.
 */
const css = yutmadangCssSource.replace(/\/\*[\s\S]*?\*\//g, '');

/** 선택자 그룹 그대로의 첫 규칙 본문. */
function ruleBody(selector: string): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(^|})\\s*${esc}\\s*\\{([^}]*)\\}`).exec(css);
  expect(m, `규칙 없음: ${selector}`).not.toBeNull();
  return m![2];
}

function keyframes(name: string): string {
  const m = new RegExp(`@keyframes ${name}\\s*\\{((?:[^{}]*\\{[^{}]*\\})*[^{}]*)\\}`).exec(css);
  expect(m, `키프레임 없음: ${name}`).not.toBeNull();
  return m![1];
}

describe('31-yutmadang-table.css — 자리 고정(D-370)', () => {
  it('좌석 카드는 고정 높이 + 두 줄 격자, 이름 줄·말 줄은 접히지 않는다', () => {
    const seat = ruleBody('.ym-seat');
    expect(seat).toMatch(/(^|[;\s])height:\s*\d+px/);
    expect(seat).toMatch(/grid-template-rows:\s*\d+px \d+px/);
    expect(seat).toMatch(/overflow:\s*hidden/);
    expect(ruleBody('.ym-seat-top, .ym-seat-info')).toMatch(/flex-wrap:\s*nowrap/);
    expect(ruleBody('.ym-seat-slot')).toMatch(/min-width:/);
  });

  it('좌석 위 겹침(내보내기·카드 대상·채팅)은 흐름 밖이다', () => {
    for (const sel of ['.ym-seat-kick', '.ym-target-seat', '.ym-seat-chat']) {
      expect(ruleBody(sel), sel).toMatch(/position:\s*absolute/);
    }
  });

  it('머리 줄은 접히지 않는다', () => {
    expect(ruleBody('.ym-header-badges, .ym-header-actions')).toMatch(/flex-wrap:\s*nowrap/);
  });

  it('멍석은 가락 칸 / 결과·버튼 줄 격자, 버튼 자리·결과 줄은 높이 고정·한 줄', () => {
    const mat = ruleBody('.ym-mat');
    expect(mat).toMatch(/display:\s*grid/);
    expect(mat).toMatch(/grid-template-rows:\s*auto \d+px/);
    expect(ruleBody('.ym-actions')).toMatch(/height:\s*\d+px/);
    const results = ruleBody('.ym-results');
    expect(results).toMatch(/flex-wrap:\s*nowrap/);
    expect(results).toMatch(/overflow-x:\s*auto/);
    // 가락 칸 높이는 가락 높이에서 나온다(도장·연출이 늘리지 않는다)
    expect(ruleBody('.ym-sticks')).toMatch(/height:\s*calc\(var\(--ym-stick-h\)/);
    expect(ruleBody('.ym-sticks-stamp-slot')).toMatch(/width:\s*var\(--ym-stamp\);\s*height:\s*var\(--ym-stamp\)/);
  });

  it('안내 줄은 한 줄 고정 높이', () => {
    const status = ruleBody('.ym-status');
    expect(status).toMatch(/(^|[;\s])height:\s*\d+px/);
    expect(status).toMatch(/white-space:\s*nowrap/);
  });

  it('손의 카드 칸·빈 칸은 같은 고정 높이(D-379 — 앞면은 이름 + 갈래만, 설명은 창으로)', () => {
    expect(ruleBody('.ym-hand .ym-card, .ym-card-slot')).toMatch(/(^|[;\s])height:\s*\d+px/);
  });

  it('카드 계급 표시는 없다(D-379 — D-373 의 딱지·테두리 색을 걷음)', () => {
    expect(css).not.toMatch(/ym-tier/);
    expect(css).not.toMatch(/ym-card-tier/);
  });

  it('카드 설명 창은 화면 위 층, 남의 손 갈래 쪽지는 좌석 말 줄에서 접히지 않는다(D-379)', () => {
    expect(ruleBody('.ym-card-sheet-backdrop')).toMatch(/position:\s*fixed/);
    expect(ruleBody('.ym-seat-info .ym-card-backs')).toMatch(/flex:\s*none/);
    expect(ruleBody('.ym-card-back.ym-card-back-g')).toMatch(/white-space:\s*nowrap/);
  });

  it('윷가락은 예전(16×60)보다 1.4배 넘게 크다', () => {
    const sticks = ruleBody('.ym-sticks');
    const w = Number(/--ym-stick-w:\s*(\d+)px/.exec(sticks)![1]);
    const h = Number(/--ym-stick-h:\s*(\d+)px/.exec(sticks)![1]);
    expect(w / 16).toBeGreaterThanOrEqual(1.4);
    expect(h / 60).toBeGreaterThanOrEqual(1.4);
  });
});

describe('31-yutmadang-table.css — 던지기 연출(D-370)', () => {
  it('연출 키프레임은 transform·opacity 만 움직인다(레이아웃을 밀지 않는다)', () => {
    for (const name of ['ym-stick-toss', 'ym-stick-shake', 'ym-stick-wait', 'ym-impact', 'ym-stamp', 'ym-stamp-big', 'ym-flare', 'ym-spark']) {
      const props = [...keyframes(name).matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      expect(props.length, name).toBeGreaterThan(0);
      for (const p of props) expect(['transform', 'opacity', 'animation-timing-function'], `${name}: ${p}`).toContain(p);
    }
  });

  it('가락이 처음 닿는 단계가 YUT_LAND_FRACTION 과 같다(소리 박자의 기준)', () => {
    expect(keyframes('ym-stick-toss')).toMatch(new RegExp(`(^|\\s|})${Math.round(YUT_LAND_FRACTION * 100)}%\\s*\\{`));
  });

  it('박자는 YutSticks 가 넣는 변수로만 쓴다(숫자를 따로 쓰지 않는다)', () => {
    expect(ruleBody('.ym-sticks-landed .ym-stick')).toMatch(/var\(--ym-toss-ms\)/);
    expect(ruleBody('.ym-sticks-landed .ym-stick')).toMatch(/var\(--ym-step-ms\)/);
    expect(ruleBody('.ym-sticks-result')).toMatch(/var\(--ym-result-ms\)/);
  });

  it('흔드는 동안 지난 도장(윷·모 포함)은 감춘다 — 윷·모 도장 규칙보다 뒤에서 같은 명시도로', () => {
    const hide = css.indexOf('.ym-sticks-shaking .ym-sticks-stamp-slot .ym-sticks-result');
    const big = css.indexOf('.ym-sticks-big:not(.ym-sticks-compact) .ym-sticks-result');
    expect(hide).toBeGreaterThan(-1);
    expect(hide).toBeGreaterThan(big);
  });

  it('사라지는 연출(먼지 자국·빛 번짐·불티)은 바탕이 보이지 않는다 — 움직임이 꺼지면 남지 않는다', () => {
    for (const sel of ['.ym-sticks-impact', '.ym-sticks-flare', '.ym-spark']) {
      expect(ruleBody(sel), sel).toMatch(/opacity:\s*0;/);
    }
  });

  it('던지기 패턴(D-377)마다 키프레임이 있고, transform·opacity 만 움직이며 60%·84% 에 닿고 100% 에 같은 자리에 멈춘다', () => {
    const finalPose = /translate\(var\(--ym-dx\), var\(--ym-rise\)\) rotate\(var\(--ym-tilt\)\)/;
    for (const pattern of YUT_TOSS_PATTERNS) {
      const name = pattern === 'spin' ? 'ym-stick-toss' : `ym-toss-${pattern}`;
      const body = keyframes(name);
      const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      for (const p of props) expect(['transform', 'opacity', 'animation-timing-function'], `${name}: ${p}`).toContain(p);
      expect(body, `${name} 60%`).toMatch(new RegExp(`(^|\\s|})${Math.round(YUT_LAND_FRACTION * 100)}%\\s*\\{`));
      expect(body, `${name} 84%`).toMatch(/(^|\s|})84%\s*\{/);
      const last = /100%\s*\{([^}]*)\}/.exec(body);
      expect(last, `${name} 100%`).not.toBeNull();
      expect(last![1], `${name} 100%`).toMatch(finalPose);
      if (pattern !== 'spin') {
        expect(css, `${name} 연결`).toContain(`.ym-toss-${pattern}.ym-sticks-landed .ym-stick { animation-name: ${name};`);
      }
    }
  });

  it('던지기 버튼(D-377) 줄은 높이 고정 — 버튼은 고정 폭·높이', () => {
    expect(ruleBody('.ym-mat.ym-mat-throw')).toMatch(/grid-template-rows:\s*auto \d+px \d+px/);
    const btn = ruleBody('.ym-throw.ym-throw-main');
    expect(btn).toMatch(/(^|[;\s])width:\s*min\(100%, \d+px\)/);
    expect(btn).toMatch(/(^|[;\s])height:\s*\d+px/);
    expect(responsiveCssSource).toContain('.ym-mat.ym-mat-throw {');
  });

  it('17 의 동작 줄이기 블록과 motion-off 짝이 윷가락 연출을 끈다', () => {
    for (const head of [':root:not(.motion-forced) ', ':root.motion-off ']) {
      for (const sel of ['.ym-sticks-impact', '.ym-sticks-burst', '.ym-sticks-shaking .ym-sticks-sticks', '.ym-sticks-waiting .ym-sticks-sticks']) {
        expect(responsiveCssSource, head + sel).toContain(head + sel);
      }
    }
  });
});

describe('31-yutmadang-table.css — 힘 게이지·낙·입체 가락·카드 알림(D-382·D-383)', () => {
  it('새 연출 키프레임도 transform·opacity 만 움직인다', () => {
    for (const name of ['ym-toss-far', 'ym-stick-side', 'ym-stick-nak', 'ym-card-wiggle']) {
      const props = [...keyframes(name).matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      expect(props.length, name).toBeGreaterThan(0);
      for (const p of props) expect(['transform', 'opacity', 'animation-timing-function'], `${name}: ${p}`).toContain(p);
    }
  });

  it('공중 쏠림은 처음 닿기(60%) 전에 0 으로 돌아온다 — 멈춘 자리·박자 불변', () => {
    expect(keyframes('ym-toss-far')).toMatch(/60%\s*\{\s*transform:\s*translateX\(0\)/);
    expect(keyframes('ym-toss-far')).toMatch(/100%\s*\{\s*transform:\s*translateX\(0\)/);
  });

  it('힘 게이지는 버튼 위 겹침 층(흐름 밖·누름 통과), 낙 위험 띠는 --ym-nak-from 에서 시작하고 애니메이션을 쓰지 않는다', () => {
    const gauge = ruleBody('.ym-gauge');
    expect(gauge).toMatch(/position:\s*absolute/);
    expect(gauge).toMatch(/pointer-events:\s*none/);
    expect(gauge).not.toMatch(/animation/);
    expect(ruleBody('.ym-gauge-risk')).toMatch(/left:\s*calc\(var\(--ym-nak-from\) \* 100%\)/);
    expect(ruleBody('.ym-gauge-fill')).not.toMatch(/animation|transition/);
    expect(css).toMatch(/\.ym-throw\.ym-throw-main\s*\{\s*position:\s*relative;/);
  });

  it('낙 가락은 패턴 연결보다 강하게 덮이고, 멈추면(연출이 꺼져도) 흐린 가락으로 남는다', () => {
    const body = ruleBody('.ym-sticks-nak.ym-sticks-landed .ym-stick.ym-stick-nak');
    expect(body).toMatch(/animation-name:\s*ym-stick-nak/);
    expect(body).toMatch(/opacity:\s*0\.3/);
  });

  it('입체 가락 — 몸통 색은 그라데이션 속성(CSS 가 fill 로 덮지 않는다), 옆면은 멈추면 투명', () => {
    expect(ruleBody('.ym-stick-body')).not.toMatch(/(^|[;\s])fill:/);
    expect(css).not.toMatch(/\.ym-stick-flat \.ym-stick-body\s*\{/);
    expect(ruleBody('.ym-stick-side')).toMatch(/opacity:\s*0;/);
  });

  it('흔들기 프레임 값은 JS 가 돌 때(ym-sticks-live)만 — 그때는 CSS 한 박자 흔들기를 끈다', () => {
    const body = ruleBody('.ym-sticks-shaking.ym-sticks-live .ym-stick');
    expect(body).toMatch(/animation:\s*none/);
    expect(body).toMatch(/var\(--ym-jx, 0px\)/);
  });

  it('카드 알림 — 흔들림은 한 번(무한 아님), 빛 맥박은 겹침 층 투명도', () => {
    expect(ruleBody('.ym-card-wiggle')).not.toMatch(/infinite/);
    const glow = ruleBody('.ym-card-ready::after');
    expect(glow).toMatch(/ym-glow/);
    // D-385 — "지금!" 표는 [쓰기]가 대신한다
    expect(css).not.toMatch(/ym-card-now/);
  });
});

describe('31-yutmadang-table.css — 카드 줄 위로·[쓰기]·알림 (D-385)', () => {
  it('내 카드 칸은 한 줄 두 칸·고정 높이(휴대폰에서도 납작하게 — 64px 미만)', () => {
    expect(ruleBody('.ym-hand')).toMatch(/grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
    const h = Number(/(?:^|[;\s])height:\s*(\d+)px/.exec(ruleBody('.ym-hand .ym-card, .ym-card-slot'))![1]);
    expect(h).toBeLessThan(64);
    expect(h).toBeGreaterThanOrEqual(52);
    expect(ruleBody('.ym-hand .ym-card-name')).toMatch(/text-overflow:\s*ellipsis/);
  });

  it('[쓰기]는 카드 위 겹침 층이고 누를 높이가 40px 이상', () => {
    const use = ruleBody('.ym-card-use');
    expect(use).toMatch(/position:\s*absolute/);
    expect(Number(/(?:^|[;\s])height:\s*(\d+)px/.exec(use)![1])).toBeGreaterThanOrEqual(40);
    expect(ruleBody('.ym-hand-cell')).toMatch(/position:\s*relative/);
    expect(ruleBody('.ym-hand .ym-card.ym-card-has-use')).toMatch(/padding-right:\s*\d+px/);
  });

  it('알림 띠·안내 띠는 카드 줄 흐름 밖(줄 높이 불변), 알림 띠는 누름 통과, 안내 띠의 [그만]은 44px', () => {
    const alert = ruleBody('.ym-hand-alert');
    expect(alert).toMatch(/position:\s*absolute/);
    expect(alert).toMatch(/pointer-events:\s*none/);
    expect(ruleBody('.ym-hand')).toMatch(/position:\s*relative/);
    expect(ruleBody('.ym-hand-guide')).toMatch(/position:\s*absolute;[^}]*inset:\s*0/);
    expect(ruleBody('.ym-hand-guide .ym-hand-guide-stop')).toMatch(/min-height:\s*44px/);
    // 처음엔 크게, 그 뒤 작게 — 크기는 transform 만
    expect(alert).toMatch(/transform:\s*translateX\(-50%\) scale\(0\.\d+\)/);
    expect(ruleBody('.ym-hand-alert.ym-hand-alert-fresh')).toMatch(/transform:\s*translateX\(-50%\) scale\(1\.\d+\)/);
  });

  it('새 연출(칸 흔들림·알림 띠 등장)은 transform·opacity 만, 칸 빛·[쓰기] 빛은 겹침 층 투명도 맥박', () => {
    for (const name of ['ym-card-wiggle', 'ym-alert-pop']) {
      const props = [...keyframes(name).matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      for (const p of props) expect(['transform', 'opacity'], `${name}: ${p}`).toContain(p);
    }
    expect(ruleBody('.ym-hand-ready::before')).toMatch(/animation:\s*ym-ring/);
    expect(ruleBody('.ym-card-use::after')).toMatch(/animation:\s*ym-ring/);
    expect(keyframes('ym-card-wiggle')).toMatch(/scale\(1\.0\d\)/); // D-383 보다 크게
  });

  it('17 의 동작 줄이기 블록과 motion-off 짝이 [쓰기] 눌림의 자리 옮김을 뺀다', () => {
    for (const head of [':root:not(.motion-forced) ', ':root.motion-off ']) {
      expect(responsiveCssSource, head + '.ym-card-use:active').toContain(head + '.ym-card-use:active');
    }
  });
});

describe('31-yutmadang-table.css — 대기 말 트레이·말 이동 연출(D-378)', () => {
  it('대기 말 트레이는 멍석 흐름 밖(절대 위치) — 개수·버튼 여부가 멍석 높이를 바꾸지 않는다', () => {
    expect(ruleBody('.ym-tray')).toMatch(/position:\s*absolute/);
  });

  it('이동 연출 키프레임은 transform·opacity 만 움직인다', () => {
    for (const name of ['ym-seg', 'ym-hop-arc', 'ym-travel-show', 'ym-travel-appear', 'ym-travel-finish', 'ym-arrive-gate']) {
      const props = [...keyframes(name).matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      expect(props.length, name).toBeGreaterThan(0);
      for (const p of props) expect(['transform', 'opacity'], `${name}: ${p}`).toContain(p);
    }
  });

  it('뛰어가는 말은 기본이 투명(연출 동안만 보임), 도착·잡기 연출은 도착 시각 뒤', () => {
    expect(ruleBody('.ym-traveler')).toMatch(/opacity:\s*0;/);
    expect(ruleBody('.ym-stack-landed')).toMatch(/var\(--ym-total, 0ms\)/);
    expect(ruleBody('.ym-ghost-body')).toMatch(/var\(--ym-total, 0ms\)/);
  });

  it('17 의 동작 줄이기 블록과 motion-off 짝이 뛰어가는 말을 그리지 않는다', () => {
    for (const head of [':root:not(.motion-forced) ', ':root.motion-off ']) {
      expect(responsiveCssSource, head + '.ym-traveler').toContain(head + '.ym-traveler');
    }
  });
});

describe('17-responsive.css — 윷마당 휴대폰은 스크롤 없이 한 화면(D-395)', () => {
  const start = responsiveCssSource.indexOf('/* D-395');
  const phone = responsiveCssSource.slice(start, responsiveCssSource.indexOf('/* 판 끝 시트(D-384) 아래 빈 자리를 두지 않는다', start) + 400).replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = (selector: string) => {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`(?:^|[{}])\\s*${esc}\\s*\\{([^{}]*)\\}`).exec(phone);
    expect(m, `규칙 없음: ${selector}`).not.toBeNull();
    return m![1];
  };

  it('480px 이하에서만 — 높이는 dvh(못 쓰면 vh), 판 줄은 모두 정해진 높이라 단계가 바뀌어도 움직이지 않는다', () => {
    expect(start).toBeGreaterThan(-1);
    expect(phone).toMatch(/^\s*@media \(max-width: 480px\)/);
    const table = rule('.ym-table');
    expect(table).toMatch(/--ym-vh:\s*100vh/);
    expect(phone).toMatch(/@supports \(height: 100dvh\)\s*\{\s*\.ym-table\s*\{\s*--ym-vh:\s*100dvh/);
    const rows = /grid-template-rows:\s*([^;]+);/.exec(table)![1];
    expect(rows).not.toMatch(/auto|fr|content/);
  });

  it('윷판 한 변은 300px 아래로 내리지 않고, 남는 높이는 멍석이 받는다', () => {
    const table = rule('.ym-table');
    expect(table).toMatch(/--ym-len:\s*clamp\(min\(300px, var\(--ym-w\)\)/);
    expect(table).toMatch(/--ym-mat-h:\s*clamp\(\d+px, calc\(var\(--ym-room\) - 1\.07 \* var\(--ym-len\)\)/);
    expect(rule('.ym-board-wrap')).toMatch(/width:\s*var\(--ym-len\)/);
  });

  it('줄 높이의 합이 `--ym-room` 에서 뺀 값과 같다(어긋나면 스크롤이 생긴다)', () => {
    const table = rule('.ym-table');
    const [header, strip] = /grid-template-rows:\s*(\d+)px (\d+)px/.exec(table)!.slice(1).map(Number);
    const hand = Number(/--ym-hand-row:\s*(\d+)px/.exec(table)![1]);
    const pad = Number(/padding:\s*(\d+)px;/.exec(table)![1]);
    const gaps = 5 + 4; // 판 앞 5, 멍석 앞 4 (grid-template-rows 의 뒤 두 줄)
    expect(table).toMatch(/calc\(1\.07 \* var\(--ym-len\) \+ 5px\) calc\(var\(--ym-mat-h\) \+ 4px\)/);
    const room = Number(/--ym-room:\s*calc\(var\(--ym-vh\) - (\d+)px\)/.exec(table)![1]);
    expect(room).toBe(header + strip + hand + gaps + pad * 2);
    const watching = Number(/--ym-room:\s*calc\(var\(--ym-vh\) - (\d+)px\)/.exec(rule('.ym-table.ym-watching'))![1]);
    expect(watching).toBe(room - hand);
  });

  it('좌석은 한 줄, 멍석은 2단 고정 폭, [쓰기]는 40px 이상', () => {
    expect(rule('.ym-strip')).toBeTruthy();
    expect(phone).toMatch(/grid-auto-flow:\s*column;\s*grid-auto-columns:\s*minmax\(0, 1fr\)/);
    expect(phone).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) \d+px;/);
    expect(Number(/height:\s*(\d+)px/.exec(rule('.ym-card-use'))![1])).toBeGreaterThanOrEqual(40);
  });

  it('던지기의 가로 거리는 --ym-reach 배율(기본 1)로만 줄인다', () => {
    expect(phone).toMatch(/--ym-reach:\s*0\.\d+/);
    expect(css).toMatch(/var\(--ym-far\) \* var\(--ym-reach, 1\)/);
    expect(css).not.toMatch(/var\(--ym-side\) (\+|\* -?0)/);
  });
});
