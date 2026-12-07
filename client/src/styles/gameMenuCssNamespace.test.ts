import { describe, expect, it } from 'vitest';
import { gameMenuCssSource, indexCssSource, responsiveCssSource } from './cssSources';

/**
 * D-186 — 게임판 ⋮ 메뉴·한 줄 머리 줄 CSS(24) 규칙. 모든 선택자가 `.gm-` 를 갖고(공용·게임 클래스를 단독 재정의하지 않는다),
 * 게임판 CSS(18~23) 뒤·17 앞에 import 되며(머리 줄 줄바꿈을 이기고 폭 미디어에는 진다), 폭 미디어는 0개다.
 */
const cssCode = gameMenuCssSource.replace(/\/\*[\s\S]*?\*\//g, '');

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

describe('24-game-menu.css', () => {
  const groups = selectorGroups(cssCode);

  it('선택자 그룹이 실제로 추출된다 (파서 자체 가드)', () => {
    expect(groups.length).toBeGreaterThan(10);
  });

  it('모든 선택자가 .gm- 클래스를 포함한다', () => {
    const offenders = groups.filter((g) => g.split(',').some((one) => !one.includes('.gm-')));
    expect(offenders, `.gm- 없는 선택자: ${offenders.join(' | ')}`).toEqual([]);
  });

  it('폭 미디어 쿼리가 0개다', () => {
    expect(cssCode).not.toMatch(/@media/);
  });

  it('게임판 CSS 뒤, 17-responsive 앞에 import 된다', () => {
    const at = (name: string) => indexCssSource.indexOf(`@import './parts/${name}'`);
    expect(at('24-game-menu.css')).toBeGreaterThan(at('23-artillery-table.css'));
    expect(at('24-game-menu.css')).toBeLessThan(at('17-responsive.css'));
  });
});

/** D-375 — 공용 머리 줄 배지 `.gm-badge`: B2 스티커(2px 선·높이 32px·Jua), 색은 변수, 단추는 눌림 + 위 빈자리 메움. */
describe('24-game-menu.css — 공용 머리 줄 배지(D-375)', () => {
  const bodyOf = (selector: string) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(cssCode)?.[2] ?? '';
  };

  it('2px 선·높이 32px·Jua, 색은 --gm-badge-* 변수(기본 B2 팔레트)', () => {
    const badge = bodyOf('.gm-badge');
    expect(badge).toContain('height: 32px');
    expect(badge).toContain('box-sizing: border-box');
    expect(badge).toContain('border: 2px solid var(--gm-badge-line, hsl(var(--line)))');
    expect(badge).toContain('background: var(--gm-badge-bg, hsl(var(--tile)))');
    expect(badge).toContain('color: var(--gm-badge-fg, hsl(var(--ink)))');
    expect(badge).toContain('font-family: var(--font-display)');
    expect(bodyOf('.gm-badge.gm-badge-title')).toContain('background: var(--gm-badge-title-bg, hsl(var(--pop)))');
  });

  it('단추는 떨어지는 그림자 3px, 누르면 내려앉고 위 빈자리를 투명 층으로 메운다', () => {
    expect(bodyOf('button.gm-badge')).toContain('box-shadow: 0 3px 0');
    expect(bodyOf('button.gm-badge')).toContain('position: relative');
    expect(bodyOf('button.gm-badge:active:not(:disabled)')).toContain('transform: translateY(3px)');
    const hit = bodyOf('button.gm-badge:active:not(:disabled)::before');
    expect(hit).toContain("content: ''");
    expect(hit).toContain('inset: -5px -2px -2px');
  });

  it('터치 44px 하한은 배지 꼴을 키우지 않고 위아래 투명 층으로(17 의 D-375 블록) — 게임별 머리 줄 블록(sk·oc)은 없다', () => {
    const responsive = responsiveCssSource.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(responsive).toMatch(/\.gm-header \.gm-header-actions > button\.gm-badge::after \{\s*content: '';\s*position: absolute;\s*inset: -8px 0;/);
    expect(responsive).not.toMatch(/\.sk-header button\.sk-badge|\.oc-header button\.oc-badge/);
  });
});
