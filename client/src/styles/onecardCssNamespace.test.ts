import { describe, expect, it } from 'vitest';
import { indexCssSource, onecardCssSource, responsiveCssSource } from './cssSources';

/**
 * `.oc-` 네임스페이스 규칙을 기계로 강제한다 (D-129, 스컬킹 `skullkingCssNamespace.test` 와 같은 규칙).
 *
 * 원카드 게임판 CSS 가 공용 클래스(`.card-chip`, `.my-hand` …)를 재정의하면 다른 게임판이 조용히 번진다.
 * 캐스케이드 순서(19 가 18 뒤·17 앞)와 "19 에 폭 미디어 0개"도 함께 고정한다.
 */

/** 주석과 @keyframes 블록 제거본 — 키프레임의 `from`/`to` 는 선택자가 아니다. */
const cssCode = onecardCssSource
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');

/** 선언 블록 앞의 선택자 그룹만 뽑는다. */
function selectorGroups(source: string): string[] {
  const groups: string[] = [];
  const re = /(^|})\s*([^{}@]+?)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    const sel = m[2].trim();
    if (sel) groups.push(sel);
  }
  return groups;
}

describe('19-onecard-table.css — 네임스페이스 격리', () => {
  const groups = selectorGroups(cssCode);

  it('선택자 그룹이 실제로 추출된다 (파서 자체 가드)', () => {
    expect(groups.length).toBeGreaterThan(40);
  });

  it('모든 선택자가 .oc- 클래스를 포함한다', () => {
    const offenders = groups.filter((g) => g.split(',').some((one) => !one.includes('.oc-')));
    expect(offenders, `.oc- 없는 선택자: ${offenders.join(' | ')}`).toEqual([]);
  });

  it('공용 클래스를 단독으로 재정의하지 않는다', () => {
    const shared = [
      '.seat',
      '.card-chip',
      '.my-hand',
      '.action-bar',
      '.table-arena',
      '.hand-cards',
      '.match-end',
      '.status-tag',
    ];
    const offenders = groups.filter((g) =>
      g
        .split(',')
        .map((s) => s.trim())
        .some((one) => shared.includes(one)),
    );
    expect(offenders, `공용 클래스 단독 재정의: ${offenders.join(' | ')}`).toEqual([]);
  });

  it('폭 미디어 쿼리가 0개다 (17 앞에 import 되므로 두면 덮인다)', () => {
    expect(cssCode).not.toMatch(/@media/);
  });
});

/** 선택자가 정확히 `selector` 인 첫 블록의 `--토큰: 값` 을 뽑는다. */
function tokensOf(selector: string): Map<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(^|})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(cssCode);
  const tokens = new Map<string, string>();
  if (!m) return tokens;
  for (const [, name, value] of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens.set(name, value.trim());
  }
  return tokens;
}

/**
 * 튜토리얼 다이얼로그는 body 포털이라 `.oc-table` 밖이다. 토큰이 안 풀리면 칩 글자색·조커 배경·연습 버튼 색이
 * 빠지는데 jsdom(css:false)은 이를 못 잡는다. 그래서 `.oc-tokens` 가 같은 값을 선언하는지 원문으로 고정한다.
 */
describe('19-onecard-table.css — .oc-tokens (튜토리얼 포털 토큰)', () => {
  const PORTAL_TOKENS = [
    '--oc-card-bg',
    '--oc-card-red',
    '--oc-card-black',
    '--oc-joker-black-bg',
    '--oc-joker-black-fg',
    '--oc-joker-color-bg',
    '--oc-joker-color-fg',
    '--oc-race-call',
    '--oc-race-catch',
  ];
  const table = tokensOf('.oc-table');
  const portal = tokensOf('.oc-tokens');

  it('칩과 연습 버튼이 쓰는 토큰을 모두 선언한다', () => {
    for (const t of PORTAL_TOKENS) expect(portal.get(t), t).toBeTruthy();
  });

  it('값이 게임판(.oc-table) 토큰과 같다', () => {
    expect(portal.size).toBeGreaterThan(0);
    for (const [name, value] of portal) {
      expect(value, name).toBe(table.get(name));
    }
  });

  it('레이아웃 속성은 갖지 않는다 — 토큰만 푸는 클래스다', () => {
    const block = /(^|})\s*\.oc-tokens\s*\{([^}]*)\}/.exec(cssCode)?.[2] ?? '';
    expect(block).not.toMatch(/(^|[;\s])(display|padding|min-height|gap)\s*:/);
  });
});

/** 쉼표 그룹 안에 `selector` 가 (정확히) 들어 있는 규칙의 본문들 — 공백은 접어서 비교한다. */
function bodiesOf(selector: string): string[] {
  const bodies: string[] = [];
  // 앞 규칙의 `}` 까지 본문으로 먹으므로 `(^|})` 앵커를 두지 않는다 — 주석을 걷어 낸 원문이라 규칙 사이엔 공백뿐이다.
  const re = /([^{}@]+?)\s*\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cssCode)) !== null) {
    const group = m[1].split(',').map((one) => one.replace(/\s+/g, ' ').trim());
    if (group.includes(selector)) bodies.push(m[2]);
  }
  return bodies;
}

/** `selector` 규칙들 중 `prop` 을 정한 첫 값. 없으면 undefined. */
function declared(selector: string, prop: string): string | undefined {
  const decl = new RegExp(`(^|[;\\s])${prop}\\s*:\\s*([^;]+);`);
  for (const body of bodiesOf(selector)) {
    const m = decl.exec(body);
    if (m) return m[2].trim();
  }
  return undefined;
}

/**
 * 같은 특이도에선 뒤 규칙이 이긴다 — `selector` 를 포함한 규칙들 중 `prop` 의 **마지막** 값(D-132). `declared` 는 첫 값이라
 * `.oc-felt-left, .oc-felt-right { flex-direction: column }` 그룹 규칙을 읽어 `.oc-felt-left` 의 `column-reverse` 를 놓친다.
 */
function lastDeclared(selector: string, prop: string): string | undefined {
  const decl = new RegExp(`(^|[;\\s])${prop}\\s*:\\s*([^;]+);`);
  let last: string | undefined;
  for (const body of bodiesOf(selector)) {
    const m = decl.exec(body);
    if (m) last = m[2].replace(/\s+/g, ' ').trim();
  }
  return last;
}

/**
 * jsdom(css:false)은 캐스케이드를 계산하지 않는다 — 전역 규칙이 OC 규칙을 이기는지는 원문으로 고정한다.
 * `01-base.css` 의 `button:disabled { opacity: .5 }`(0,1,1)와 `08-hand.css` 의 `.card-chip:hover:not(:disabled)`(0,3,0)는
 * 단일 클래스(0,1,0) 규칙을 이긴다. 그래서 hover·disabled 상태를 19 가 직접 선언한다(스컬킹 C5 와 같은 문제). 01-base 의 전역
 * button hover 는 D-360 부터 `button:where(…)`(0,0,1)라 단일 클래스에 진다(그 전에는 (0,2,1)).
 */
describe('19-onecard-table.css — 전역 hover·disabled 규칙을 이기는 상태 규칙', () => {
  const HOVER_BACKGROUNDS = [
    '.oc-play',
    '.oc-draw',
    '.oc-race-call',
    '.oc-race-catch',
    '.oc-suit-opt',
    '.oc-card-joker-black',
    '.oc-card-joker-color',
  ];

  it.each(HOVER_BACKGROUNDS)('%s 는 hover 에서도 기본 배경을 지킨다', (selector) => {
    const base = declared(selector, 'background');
    const hover = declared(`${selector}:hover:not(:disabled)`, 'background');

    expect(base, `${selector} 의 기본 배경`).toBeTruthy();
    expect(hover, `${selector}:hover:not(:disabled) 규칙`).toBe(base);
  });

  it.each(['.oc-play:disabled', '.oc-draw:disabled'])(
    '%s 는 불투명으로 고정한다 — 전역 button:disabled 의 opacity .5 를 이긴다',
    (selector) => {
      expect(declared(selector, 'opacity'), `${selector} 의 opacity`).toBe('1');
    },
  );

  it('차례이면서 1장 남은 좌석은 차례 링과 1장 링을 함께 그린다', () => {
    const shadow = declared('.oc-seat-turn.oc-seat-last', 'box-shadow');

    expect(shadow, '.oc-seat-turn.oc-seat-last 규칙').toBeTruthy();
    expect(shadow).toContain('var(--oc-accent)');
    expect(shadow).toContain('var(--oc-race-catch)');
  });
});

/**
 * `RaceButton` 의 레이어와 튜토리얼 연습 칸이 같은 `clamp(var(--oc-race-half-w), …)` 로 가장자리를 보정한다(`raceLeftCss`).
 * 변수는 버튼을 담는 쪽이 정의해야 하고, 없으면 `clamp()` 가 계산 시점에 무효가 되어 `left` 가 auto 로 떨어진다.
 */
describe('19-onecard-table.css — 버튼 반폭(--oc-race-half-w)', () => {
  it('경쟁 레이어와 연습 칸이 같은 값으로 정의한다', () => {
    const layer = declared('.oc-race-layer', '--oc-race-half-w');
    const practice = declared('.oc-practice-area', '--oc-race-half-w');

    expect(layer, '.oc-race-layer').toBe('60px');
    expect(practice, '.oc-practice-area').toBe(layer);
    expect(declared('.oc-race-layer', '--oc-race-half-h')).toBe(declared('.oc-practice-area', '--oc-race-half-h'));
  });

  // D-154 — 휴대폰에서 버튼이 화면 가장자리에 잘린다는 피드백. 최소 폭이 아니라 **최대 폭** 기준이어야 한다 — 큰 글씨 설정이면
  // 글자가 최소 폭을 넘겨 버튼이 반폭 보정보다 넓어졌다. 버튼을 줄이고(최대 112px) 반폭은 그 절반 이상으로.
  it('버튼 최대 폭(.oc-race-btn max-width)의 절반 이상이다 — 큰 글씨여도 clamp 한 중심에서 버튼이 화면 안에 머문다', () => {
    const half = Number.parseFloat(declared('.oc-race-layer', '--oc-race-half-w') ?? '0');
    const maxWidth = Number.parseFloat(declared('.oc-race-btn', 'max-width') ?? '0');

    expect(maxWidth).toBeGreaterThan(0);
    expect(maxWidth).toBeLessThanOrEqual(112);
    expect(half).toBeGreaterThanOrEqual(maxWidth / 2);
  });

  // D-174 — 사각이 너무 잘 보여 원형으로. 지름이 곧 폭·높이라 세로 보정(반높이)도 반지름 이상이어야 위·아래 가장자리에서 안 잘린다.
  it('버튼은 원형이다 — 크기마다 폭 = 높이, 반지름 이하의 가장자리 보정', () => {
    expect(declared('.oc-race-btn', 'border-radius')).toBe('50%');
    const sizes: [string, string][] = [
      ['.oc-race-btn', '.oc-race-layer'],
      ['.oc-race-size-small .oc-race-btn', '.oc-race-layer.oc-race-size-small'],
      ['.oc-race-size-large .oc-race-btn', '.oc-race-layer.oc-race-size-large'],
    ];
    for (const [btn, layer] of sizes) {
      const w = declared(btn, 'width');
      expect(w, btn).toBeDefined();
      expect(declared(btn, 'height'), btn).toBe(w);
      const radius = Number.parseFloat(w ?? '0') / 2;
      expect(Number.parseFloat(declared(layer, '--oc-race-half-h') ?? '0'), layer).toBeGreaterThanOrEqual(radius);
      expect(Number.parseFloat(declared(layer, '--oc-race-half-w') ?? '0'), layer).toBeGreaterThanOrEqual(radius);
    }
  });

  it('버튼은 작게 — 최소 44px 높이(손가락)·글자 16px', () => {
    expect(declared('.oc-race-btn', 'min-height')).toBe('44px');
    expect(declared('.oc-race-btn', 'font-size')).toBe('16px');
    expect(Number.parseFloat(declared('.oc-race-layer', '--oc-race-half-h') ?? '0')).toBeGreaterThanOrEqual(22);
  });
});

/** D-132 — 테이블 좌석 배치와 버튼 간격. jsdom(css:false)은 레이아웃을 재지 않으므로 원문으로 고정한다. */
describe('19-onecard-table.css — 테이블 배치 (D-132)', () => {
  // 보이는 간격 = 버튼 줄 gap 8px + 먹기의 시작 여백 24px = 32px(손가락 너비). 예전엔 여백이 32px 라 실제 간격이 40px 였다(최종 리뷰 I1).
  it('내기와 먹기 사이가 손가락 너비(32px) 떨어진다 — 붙어 있으면 먹기를 잘못 누른다', () => {
    expect(declared('.oc-actions', 'gap')).toBe('8px');
    expect(declared('.oc-play + .oc-draw', 'margin-inline-start')).toBe('24px');
  });

  // 간격을 넓힌 만큼 버튼 좌우 안쪽 여백을 18 → 12px 로 줄여 버튼 줄 폭이 변경 전으로 돌아온다 — 360·384px 안드로이드에서
  // "카드를 고르세요"·"내 차례 아님" 상태에도 한 줄이다(감기면 차례마다 sticky 버튼 줄 높이가 바뀌고 손패를 덮는다, 최종 리뷰 I1).
  it('간격을 넓힌 만큼 버튼 좌우 안쪽 여백을 줄여 좁은 폰에서도 버튼 줄이 한 줄이다', () => {
    expect(declared('.oc-play', 'padding')).toBe('10px 12px');
    expect(declared('.oc-draw', 'padding')).toBe('10px 12px');
    expect(declared('.oc-play', 'min-height')).toBe('44px');
  });

  it('테이블 색은 토큰이고 라이트 테마 값을 따로 둔다', () => {
    const dark = tokensOf('.oc-table').get('--oc-felt-bg');
    const light = tokensOf('html:not(.dark) .oc-table').get('--oc-felt-bg');

    expect(dark, '.oc-table --oc-felt-bg').toBeTruthy();
    expect(light, 'html:not(.dark) .oc-table --oc-felt-bg').toBeTruthy();
    expect(light).not.toBe(dark);
    expect(declared('.oc-felt', 'background')).toBe('var(--oc-felt-bg)');
  });

  it('옆줄 좌석 폭은 화면 폭을 따른다 — 폭 미디어 없이 clamp 로', () => {
    expect(declared('.oc-felt-left .oc-seat', 'width')).toBe('clamp(64px, 22vw, 150px)');
    expect(declared('.oc-felt-right .oc-seat', 'width')).toBe('clamp(64px, 22vw, 150px)');
  });

  // D-262 — 판은 내용 높이만큼만. 늘어나는 행(1fr)이나 휴대폰 최소 높이를 다시 두면 가운데 칸 아래가 비고 손패가 화면 밖으로 밀린다.
  it('판은 내용 높이다 — 늘어나는 행·휴대폰 최소 높이가 없고, 가운데 칸은 행 가운데에 놓인다 (D-262)', () => {
    expect(lastDeclared('.oc-felt', 'grid-template-rows')).not.toMatch(/fr/);
    expect(declared('.oc-felt', 'min-height')).toBeUndefined();
    expect(declared('.oc-felt > .oc-center', 'align-self')).toBe('center');
    const phoneFelt = [...responsiveCssSource.matchAll(/(^|\n)\s*\.oc-felt\s*\{([^}]*)\}/g)].map((m) => m[2]);
    expect(phoneFelt.length).toBeGreaterThan(0);
    for (const body of phoneFelt) expect(body).not.toMatch(/min-height/);
  });

  it('손패 칸은 판 안 맨 아래 행이고 천에서 이어지는 받침이다 — 라이트·다크 토큰 (D-262)', () => {
    expect(declared('.oc-felt > .oc-hand', 'grid-area')).toBe('hand');
    expect(declared('.oc-felt > .oc-hand', 'background')).toBe('var(--oc-hand-bg)');
    expect(declared('.oc-felt > .oc-hand', 'box-shadow')).toBe('none');
    expect(tokensOf('.oc-table').get('--oc-hand-bg')).toBeTruthy();
    expect(tokensOf('html:not(.dark) .oc-table').get('--oc-hand-bg')).toBeTruthy();
  });

  it('내 자리 전용 띠 규칙(.oc-me)이 남아 있지 않다 — 좌석 이름표 규칙을 그대로 쓴다 (D-262)', () => {
    expect(cssCode).not.toMatch(/\.oc-me[\s,{>]/);
    expect(responsiveCssSource.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/\.oc-me[\s,{>]/);
  });

  it('옆줄 사이 가운데 칸이 좁아지면 더미와 맨 위 카드가 줄을 바꾼다 — 넘쳐 옆 좌석을 덮지 않는다', () => {
    expect(declared('.oc-felt .oc-piles', 'flex-wrap')).toBe('wrap');
  });

  // 좌석 DOM 의 data-side 는 표식일 뿐 — 자리를 잡는 것은 이 CSS 다. 여기를 반시계로 뒤집으면 컴포넌트 테스트는 모두 통과한다.
  it('시계 방향 자리 — 왼쪽 옆줄은 왼쪽 칸에서 아래→위, 오른쪽 옆줄은 오른쪽 칸에서 위→아래', () => {
    // D-139 — 맨 위 상태 줄(왼쪽 남은 시간·오른쪽 방향)을 위해 status 행이 하나 더 있다.
    expect(lastDeclared('.oc-felt', 'grid-template-areas')).toBe(
      "'status status status' 'top top top' 'left center right' 'bottom bottom bottom' 'hand hand hand'",
    );
    expect(lastDeclared('.oc-felt-status', 'grid-area')).toBe('status');
    expect(lastDeclared('.oc-felt-status', 'justify-content')).toBe('space-between');
    // D-139 후속 — 상태 줄의 남은 시간·방향은 다른 배지보다 크게(사용자 요청).
    expect(lastDeclared('.oc-felt-status .oc-badge', 'font-size')).toBe('16px');
    expect(lastDeclared('.oc-felt-status .oc-badge', 'padding')).toBe('4px 12px');
    expect(lastDeclared('.oc-felt-status .oc-direction-arrow', 'font-size')).toBe('20px');
    expect(lastDeclared('.oc-felt-left', 'grid-area')).toBe('left');
    expect(lastDeclared('.oc-felt-left', 'flex-direction')).toBe('column-reverse');
    expect(lastDeclared('.oc-felt-right', 'grid-area')).toBe('right');
    expect(lastDeclared('.oc-felt-right', 'flex-direction')).toBe('column');
  });

  // 390px 옆줄 좌석 내용 ≈65px 에 아바타 28px 면 한 줄 이름 칸은 ≈31px(두 글자)다. 모바일은 title 툴팁이 뜨지 않는다.
  it('좁은 좌석에서는 이름이 아바타 아래 줄로 내려간다 — 한 줄에 아바타 + 이름 44px 가 안 들어가면', () => {
    expect(lastDeclared('.oc-seat-top', 'flex-wrap')).toBe('wrap');
    expect(lastDeclared('.oc-seat-name', 'flex')).toBe('1 1 44px');
  });

  // 390px 가운데 칸 ≈138px — 더미 뒷면 62px + 문구 + 맨 위 카드 48px 가 한 줄에 안 들어가 천이 ≈80px 높아졌다.
  // D-151 — 더미를 40px 뒷면 + 장수 배지로 줄여 폭을 따라 줄일 필요가 없어졌다. 간격만 화면 폭을 따른다.
  it('가운데 더미는 작은 고정 폭이고 간격은 폭을 따라 줄어 더미와 맨 위 카드가 한 줄에 든다', () => {
    expect(lastDeclared('.oc-pile', 'width')).toBe('40px');
    expect(lastDeclared('.oc-felt .oc-piles', 'gap')).toBe('8px clamp(6px, 2vw, 24px)');
  });

  // .oc-badge 는 nowrap 이라 "guest-ab12cd34 차례" ≈137px 가 가운데 칸(≈126px)을 넘어 옆줄 좌석에 걸쳤다. 헤더 배지는 그대로.
  // D-154 — 줄을 바꾸면 차례마다(이름 길이마다) 칸 높이가 바뀌어 게임판이 흔들렸다. 한 줄 + 말줄임으로 넘치지도, 흔들리지도 않게.
  it('가운데 칸 배지는 한 줄 말줄임이다 — 긴 이름의 "차례" 배지가 넘치지도 칸 높이를 바꾸지도 않는다', () => {
    expect(lastDeclared('.oc-felt .oc-center-info .oc-badge', 'white-space')).toBe('nowrap');
    expect(lastDeclared('.oc-felt .oc-center-info .oc-badge', 'text-overflow')).toBe('ellipsis');
    expect(lastDeclared('.oc-felt .oc-center-info .oc-badge', 'max-width')).toBe('100%');
    expect(lastDeclared('.oc-felt .oc-center-info', 'flex-wrap')).toBe('nowrap');
  });
});

/**
 * D-260 — 네온 파티 테마 층. 꾸밈은 전부 `.oc-theme-neon` 아래(또는 테마에서만 그려지는 조각 `.oc-fx*`·`.oc-party*`·`.oc-face`)라
 * `oneCardTheme.ts` 한 줄로 꺼진다. 경쟁 버튼의 위치·크기·찾기 난이도는 테마가 건드리지 않는다.
 */
describe('19-onecard-table.css — 네온 파티 테마 (D-260)', () => {
  const KEYFRAMES = /@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g;
  const groups = selectorGroups(cssCode).flatMap((g) => g.split(',').map((one) => one.replace(/\s+/g, ' ').trim()));
  const neonStart = onecardCssSource.indexOf('네온 파티 테마 (D-260');
  // 구역 머리 주석의 끝(`*/`)부터 — 주석을 걷어 낸 원문.
  const neonSource = onecardCssSource
    .slice(onecardCssSource.indexOf('*/', neonStart) + 2)
    .replace(/\/\*[\s\S]*?\*\//g, '');

  it('테마 구역이 기본 규칙 뒤(파일 끝)에 온다', () => {
    expect(neonStart).toBeGreaterThan(onecardCssSource.indexOf('.oc-tokens {'));
  });

  it('다크·라이트 토큰을 따로 두고, 포털(칩·연습 버튼)이 쓰는 토큰을 다시 푼다', () => {
    const dark = tokensOf('.oc-theme-neon');
    const light = tokensOf('html:not(.dark) .oc-theme-neon');
    for (const t of ['--oc-card-bg', '--oc-joker-black-bg', '--oc-joker-color-bg', '--oc-race-call', '--oc-race-catch']) {
      expect(dark.get(t), `다크 ${t}`).toBeTruthy();
    }
    for (const t of [
      '--oc-card-bg',
      '--oc-suit-spade',
      '--oc-suit-heart',
      '--oc-suit-diamond',
      '--oc-suit-club',
      '--oc-face-ink',
    ]) {
      expect(light.get(t), `라이트 ${t}`).toBeTruthy();
      expect(light.get(t), t).not.toBe(dark.get(t));
    }
    // D-261 — 판 표면(천·칸·손패 칸) 토큰은 다시 풀지 않는다: 기본 초록 천 그대로.
    for (const t of ['--oc-felt-bg', '--oc-felt-edge', '--oc-room-bg', '--oc-tray-bg', '--oc-panel-bg', '--oc-panel-solid']) {
      expect(dark.get(t), `다크 ${t}`).toBeUndefined();
      expect(light.get(t), `라이트 ${t}`).toBeUndefined();
    }
  });

  it('무늬 넷이 서로 다른 색이다', () => {
    const dark = tokensOf('.oc-theme-neon');
    const suits = ['spade', 'heart', 'diamond', 'club'];
    expect(new Set(suits.map((s) => dark.get(`--oc-suit-${s}`))).size).toBe(4);
    for (const s of suits) {
      expect(declared(`.oc-theme-neon .oc-s-${s}`, 'color')).toBe(`var(--oc-suit-${s})`);
    }
  });

  it('테마 구역의 선택자는 테마 클래스 아래이거나 테마에서만 그려지는 조각이다', () => {
    const neonGroups = selectorGroups(neonSource.replace(KEYFRAMES, ''))
      .flatMap((g) => g.split(','))
      .map((one) => one.replace(/\s+/g, ' ').trim());
    expect(neonGroups.length).toBeGreaterThan(60);
    const offenders = neonGroups.filter(
      (one) => !/\.oc-theme-neon|\.oc-fx|\.oc-party|\.oc-face|\.oc-fly-fan-card/.test(one),
    );
    expect(offenders, `테마 밖으로 새는 선택자: ${offenders.join(' | ')}`).toEqual([]);
  });

  it('경쟁 버튼 — 빛·깜빡임은 찾기 난이도 보통일 때만, 위치·크기·투명도는 건드리지 않는다', () => {
    const raceRules = groups.filter((one) => one.includes('.oc-theme-neon') && /\.oc-race-(btn|call|catch)/.test(one));
    expect(raceRules.length).toBeGreaterThan(0);
    for (const one of raceRules) {
      expect(one, one).toContain('.oc-race-vis-normal');
      for (const prop of ['left', 'top', 'width', 'height', 'max-width', 'opacity', 'transform', 'display']) {
        expect(declared(one, prop), `${one} { ${prop} }`).toBeUndefined();
      }
    }
    // 깜빡임 키프레임은 밝기만 — 투명도·위치를 움직이지 않는다.
    const flicker = /@keyframes oc-neon-flicker\s*\{([\s\S]*?)\n\}/.exec(neonSource)?.[1] ?? '';
    expect(flicker).toContain('brightness');
    expect(flicker).not.toMatch(/opacity|transform/);
  });

  it('판 표면은 기본 모습 그대로다 (D-261) — 경기장·손패 칸·좌석·버튼을 덧칠하지 않는다', () => {
    for (const sel of [
      '.oc-table.oc-theme-neon',
      '.oc-theme-neon .oc-felt',
      '.oc-theme-neon .oc-felt::before',
      '.oc-theme-neon .oc-felt-myturn',
      '.oc-theme-neon .oc-felt-myturn::after',
      '.oc-theme-neon .oc-center',
      '.oc-theme-neon .oc-seat',
      '.oc-theme-neon .oc-me',
      '.oc-theme-neon .oc-hand',
    ]) {
      expect(groups, sel).not.toContain(sel);
    }
    // 내 차례 빛(D-173)은 기본 규칙의 경기장 테두리 맥박 그대로.
    expect(declared('.oc-felt-myturn', 'border-color')).toBe('var(--oc-accent)');
  });

  it('판 끝 결과 카드는 네온 바탕·강조색만 정하고 틀은 공용 MatchEndCard (D-340 → D-375)', () => {
    expect(groups).toContain('.oc-theme-neon .oc-match-end');
    expect(declared('.oc-theme-neon .oc-match-end', '--game-end-accent')).toBe('var(--oc-neon-pink)');
    // 틀(테두리·모서리·그림자)은 28 의 `.game-end` 한 곳이다.
    expect(declared('.oc-theme-neon .oc-match-end', 'border-radius')).toBeUndefined();
    expect(declared('.oc-theme-neon .oc-match-end', 'border')).toBeUndefined();
  });

  it('탈락 좌석은 흑백이다', () => {
    expect(declared('.oc-theme-neon .oc-seat-out', 'filter')).toBe('grayscale(1)');
  });

  it('연출 키프레임은 transform·opacity·filter 만 움직인다 — 레이아웃을 흔들지 않는다', () => {
    const frames = [...neonSource.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)];
    expect(frames.length).toBeGreaterThan(15);
    for (const [, name, body] of frames) {
      const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      const bad = props.filter((prop) => !['transform', 'opacity', 'filter'].includes(prop));
      expect(bad, `${name}: ${bad.join(', ')}`).toEqual([]);
    }
  });

  it('연출 조각은 누를 수 없다 — 조작을 막지 않는다', () => {
    expect(declared('.oc-fx', 'pointer-events')).toBe('none');
    expect(declared('.oc-party', 'pointer-events')).toBe('none');
  });

  it('움직임 줄이기면 깜빡임을 멈추고 조각을 그리지 않는다 (17 의 .oc- 블록)', () => {
    const block =
      /D-260[\s\S]*?@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}\n/.exec(responsiveCssSource)?.[1] ?? '';
    for (const sel of [
      '.oc-theme-neon .oc-direction-arrow',
      '.oc-fx',
      '.oc-party',
    ]) {
      expect(block, sel).toContain(sel);
    }
    expect(block).toMatch(/animation:\s*none/);
    expect(block).toMatch(/display:\s*none/);
  });
});

describe('index.css — 캐스케이드 순서', () => {
  const order = [...indexCssSource.matchAll(/@import '\.\/parts\/(\d+)-[^']+'/g)].map((m) =>
    Number(m[1]),
  );

  it('19 가 18 뒤, 17 앞에 온다', () => {
    expect(order.indexOf(19)).toBeGreaterThan(order.indexOf(18));
    expect(order.indexOf(19)).toBeLessThan(order.indexOf(17));
  });

  it('17-responsive 가 여전히 마지막 part 다 (D-88 불변식)', () => {
    expect(order[order.length - 1]).toBe(17);
  });
});
