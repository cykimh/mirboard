import { describe, expect, it } from 'vitest';
import {
  artilleryCssSource,
  cloudrouteCssSource,
  dambadukCssSource,
  onecardCssSource,
  responsiveCssSource,
  skullkingCssSource,
} from './cssSources';

/** D-392 — 휴대폰 게임판 가독성: 글자 대비와, 눈으로 재서 고친 자리(17 의 폭 규칙)를 원문으로 붙잡는다. */

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const responsive = strip(responsiveCssSource);

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => v * t + b[i] * (1 - t)) as Rgb;
const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** 원문에서 `이름: #rrggbb` 를 나온 차례대로(라이트 먼저, 다크 다음). */
const hexes = (css: string, name: string) =>
  [...strip(css).matchAll(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'g'))].map((m) => rgb(m[1]));

/** `query` 로 시작하는 미디어 블록 본문을 모두 이어 붙인다. */
function mediaBody(query: string): string {
  let out = '';
  for (let at = responsive.indexOf(`@media ${query} {`); at >= 0; at = responsive.indexOf(`@media ${query} {`, at + 1)) {
    let depth = 0;
    let i = responsive.indexOf('{', at);
    const start = i + 1;
    do {
      if (responsive[i] === '{') depth++;
      if (responsive[i] === '}') depth--;
      i++;
    } while (depth > 0);
    out += responsive.slice(start, i - 1);
  }
  return out.replace(/\s+/g, ' ');
}

const WHITE = rgb('#ffffff');
const SURFACE = { light: WHITE, dark: rgb('#22222a') };

describe('D-392 글자 대비 4.5 이상', () => {
  it('원카드 [먹기] — 흰 글자', () => {
    const bgs = [...strip(onecardCssSource).matchAll(/\.oc-draw(?::hover:not\(:disabled\))?\s*\{\s*background:\s*(#[0-9a-f]{6})/g)];
    expect(bgs).toHaveLength(2); // 기본·hover
    for (const m of bgs) expect(contrast(WHITE, rgb(m[1]))).toBeGreaterThanOrEqual(4.5);
  });

  it('원카드 네온 좌석의 "차례" 꼬리표 — 여섯 좌석 색 모두', () => {
    const css = strip(onecardCssSource);
    const ink = /\.oc-theme-neon \.oc-seat > \.oc-seat-now\s*\{\s*color:\s*(#[0-9a-f]{6})/.exec(css)![1];
    const neon = css.slice(css.indexOf('--oc-accent-0: #4fa8ff'));
    for (let i = 0; i < 6; i++) expect(contrast(rgb(ink), hexes(neon, `--oc-accent-${i}`)[0]), `좌석 ${i}`).toBeGreaterThanOrEqual(4.5);
  });

  it('씨앗포 마지막 몇 초 시계 — 라이트·다크 카드 위', () => {
    const [light, dark] = hexes(artilleryCssSource, '--ar-urgent');
    expect(contrast(light, SURFACE.light)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark, SURFACE.dark)).toBeGreaterThanOrEqual(4.5);
    expect(strip(artilleryCssSource).match(/\.ar-countdown-urgent\s*\{[^}]*color:\s*var\(--ar-urgent\)/g)).toHaveLength(2);
  });

  it('담바둑 차례 좌석의 점수 줄 — 인주 빛이 섞인 바탕 위', () => {
    const [light, dark] = hexes(dambadukCssSource, '--db-turn-muted');
    const accent = hexes(dambadukCssSource, '--db-accent')[0];
    expect(contrast(light, mix(accent, SURFACE.light, 0.07))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark, mix(accent, SURFACE.dark, 0.07))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('D-392 휴대폰 자리 (17-responsive)', () => {
  it('게임판 최소 높이는 #root 위아래 여백을 뺀 만큼 — 100vh 를 쓰는 여섯 게임', () => {
    const phone = mediaBody('(max-width: 720px)');
    const rule = /([^{}]*)\{ min-height: calc\(100dvh - 2 \* var\(--space-3\)\); \}/.exec(phone)!;
    for (const cls of ['.sk-table', '.oc-table', '.yt-table', '.om-table', '.cr-table', '.ar-table:not(.ar-layout-landscape)']) {
      expect(rule[1].split(',').map((s) => s.trim())).toContain(cls);
    }
  });

  it('티츄 머리 줄을 다시 두 줄로 감지 않는다', () => {
    expect(responsive).not.toMatch(/\.game-table-header\s*\{[^}]*flex-wrap:\s*wrap/);
  });

  it('구름항로 칸 이름·값은 9px 아래로 내려가지 않고, 넓은 화면 규칙(22)은 그대로다', () => {
    const narrow = mediaBody('(max-width: 560px)');
    for (const sel of ['.cr-storybook .cr-tile-name', '.cr-storybook .cr-tile-price, .cr-storybook .cr-tile-owner']) {
      const at = narrow.indexOf(`${sel} {`);
      expect(at, sel).toBeGreaterThan(-1);
      expect(Number(/font-size: clamp\(([\d.]+)px/.exec(narrow.slice(at))![1]), sel).toBeGreaterThanOrEqual(9);
    }
    expect(strip(cloudrouteCssSource)).toContain('clamp(7.5px, calc(var(--cr-u) * 1.72), 12px)');
  });

  it('별자리 수판 대각선 합은 판 안에 있다', () => {
    const phone = mediaBody('(max-width: 480px)');
    const rule = /\.sq-play \.sq-sum-diag, \.sq-play \.sq-sum-anti \{([^}]*)\}/.exec(phone)![1];
    const bottom = Number(/bottom: (-?\d+)px/.exec(rule)![1]);
    const height = Number(/height: (\d+)px/.exec(rule)![1]);
    const pad = Number(/\.sq-play \.sq-grid-wrap \{[^}]*padding-bottom: (\d+)px/.exec(phone)![1]);
    expect(bottom).toBeGreaterThanOrEqual(0);
    expect(pad).toBeGreaterThanOrEqual(bottom + height); // 세로 줄 합·목표 합을 덮지 않는다
  });

  it('스컬킹 — 예측 중에는 천이 남는 자리만 쓰고, 손패는 장수만큼 겹쳐 한 줄에 든다', () => {
    expect(mediaBody('(max-width: 480px)')).toMatch(/\.sk-table:has\(> \.sk-bid\) \.sk-felt \{ flex: 1 1 auto; min-height: 0; \}/);
    expect(strip(skullkingCssSource)).toMatch(/\.sk-hand \.sk-hand-cards\.overlap > \* \+ \* \{\s*margin-left: min\(6px, calc\(\(100% - var\(--sk-hand-n/);
    // 카드 폭 변수는 17 의 .card-chip 폭과 같다
    expect(mediaBody('(max-width: 768px)')).toMatch(/--sk-hand-card: 54px;.*\.card-chip \{ width: 54px;/);
    expect(mediaBody('(max-width: 480px)')).toMatch(/\.card-chip \{ width: 48px;.*--sk-hand-card: 48px;/);
  });
});
