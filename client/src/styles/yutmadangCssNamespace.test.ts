import { describe, expect, it } from 'vitest';
import { yutmadangCssSource, indexCssSource } from './cssSources';

/** `.ym-` 네임스페이스 규칙(담바둑 `dambadukCssNamespace.test` 와 같은 규칙)과 캐스케이드 순서를 고정한다. */
const cssCode = yutmadangCssSource
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');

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

describe('31-yutmadang-table.css — 네임스페이스 격리', () => {
  const groups = selectorGroups(cssCode);

  it('선택자 그룹이 실제로 추출된다 (파서 자체 가드)', () => {
    expect(groups.length).toBeGreaterThan(30);
  });

  it('모든 선택자가 .ym- 클래스를 포함한다', () => {
    const offenders = groups.filter((g) => g.split(',').some((one) => !one.includes('.ym-')));
    expect(offenders, `.ym- 없는 선택자: ${offenders.join(' | ')}`).toEqual([]);
  });

  it('미디어 쿼리가 0개다 (17 앞에 import 되므로 두면 덮인다)', () => {
    expect(cssCode).not.toMatch(/@media/);
  });

  it('29 다음, 17-responsive 앞에 import 된다', () => {
    const wordtemp = indexCssSource.indexOf("parts/29-wordtemp-table.css'");
    const ym = indexCssSource.indexOf("parts/31-yutmadang-table.css'");
    const responsive = indexCssSource.indexOf("parts/17-responsive.css'");
    expect(wordtemp).toBeGreaterThan(-1);
    expect(ym).toBeGreaterThan(wordtemp);
    expect(responsive).toBeGreaterThan(ym);
  });

  it('튜토리얼 포털이 쓰는 판 토큰을 .ym-tokens 가 선언한다', () => {
    const m = /(^|})\s*\.ym-tokens\s*\{([^}]*)\}/.exec(cssCode);
    expect(m).not.toBeNull();
    for (const t of ['--ym-ink', '--ym-paper', '--ym-line', '--ym-red', '--ym-blue', '--ym-yellow', '--ym-green']) {
      expect(m![2]).toContain(t);
    }
  });

  it('글꼴을 따로 정하지 않는다(앱 기본 글꼴 하나 — 얏추 D-264 와 같은 규칙)', () => {
    expect(cssCode).not.toMatch(/font-family/);
  });
});
