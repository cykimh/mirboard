import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  YUT_LAND_MS,
  YUT_RESULT_MS,
  YUT_STICK_STEP_MS,
  YUT_TOSS_LIMITS,
  YUT_TOSS_MS,
  YUT_TOSS_PATTERNS,
  YutSticks,
  tossPlan,
} from './YutSticks';

describe('tossPlan (D-377)', () => {
  it('결정적 — 같은 시드·모양은 늘 같은 장면, 다시 그려도 같은 변수', () => {
    for (let seed = 1; seed < 40; seed++) {
      expect(tossPlan(seed, seed & 0xf)).toEqual(tossPlan(seed, seed & 0xf));
    }
    const a = render(<YutSticks sticks={0b0101} result="GAE" shaking={false} fxKey={1} seed={77} />).container;
    const b = render(<YutSticks sticks={0b0101} result="GAE" shaking={false} fxKey={9} seed={77} />).container;
    const vars = (c: HTMLElement) =>
      [...c.querySelectorAll<HTMLElement>('.ym-stick')].map((el) => el.getAttribute('style'));
    expect(vars(a)).toEqual(vars(b));
    expect(a.querySelector('.ym-sticks')!.className).toBe(b.querySelector('.ym-sticks')!.className);
  });

  it('여러 던지기에 걸쳐 패턴이 여럿 나오고, 모든 패턴이 쓰인다', () => {
    const seen = new Set<string>();
    for (let seq = 1; seq <= 400; seq++) seen.add(tossPlan(seq * 8 + (seq % 4), seq % 16).pattern);
    expect(seen.size).toBeGreaterThanOrEqual(6);
    expect([...seen].sort()).toEqual([...YUT_TOSS_PATTERNS].sort());
    // 연달은 던지기 몇 개만 봐도 두 가지 이상
    const few = new Set([1, 2, 3, 4, 5, 6].map((seq) => tossPlan(seq * 8, 0b0011).pattern));
    expect(few.size).toBeGreaterThanOrEqual(2);
  });

  it('멈춘 자리는 좁은 범위 안 — 도장 쪽 끝 가락은 더 좁다', () => {
    for (let seed = 0; seed < 600; seed++) {
      const plan = tossPlan(seed, seed % 16);
      expect(plan.poses).toHaveLength(4);
      const maxTilt = plan.pattern === 'topple' ? YUT_TOSS_LIMITS.toppleTilt : YUT_TOSS_LIMITS.tilt;
      plan.poses.forEach((p, i) => {
        expect(Math.abs(p.tilt)).toBeLessThanOrEqual(maxTilt);
        expect(Math.abs(p.rise)).toBeLessThanOrEqual(YUT_TOSS_LIMITS.rise);
        expect(p.dx).toBeGreaterThanOrEqual(-YUT_TOSS_LIMITS.dx);
        expect(p.dx).toBeLessThanOrEqual(i === 3 ? YUT_TOSS_LIMITS.lastDx : YUT_TOSS_LIMITS.dx);
        expect(p.peak).toBeLessThan(0);
      });
    }
  });

  it('Math.random 을 쓰지 않는다', () => {
    const spy = vi.spyOn(Math, 'random');
    tossPlan(5, 3);
    render(<YutSticks sticks={0b1111} result="YUT" shaking={false} fxKey={1} seed={5} />);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('YutSticks (D-370)', () => {
  it('박자 — 첫 가락이 닿은 뒤 나머지가 차례로 닿고, 도장은 마지막 가락 뒤', () => {
    expect(YUT_LAND_MS).toBeGreaterThan(0);
    expect(YUT_LAND_MS).toBeLessThan(YUT_TOSS_MS);
    expect(YUT_RESULT_MS).toBeGreaterThan(YUT_LAND_MS + 3 * YUT_STICK_STEP_MS);
  });

  it('박자를 CSS 변수로 넣는다', () => {
    const { container } = render(<YutSticks sticks={0b0011} result="GAE" shaking={false} fxKey={1} />);
    const root = container.querySelector('.ym-sticks') as HTMLElement;
    expect(root.style.getPropertyValue('--ym-toss-ms')).toBe(`${YUT_TOSS_MS}ms`);
    expect(root.style.getPropertyValue('--ym-land-ms')).toBe(`${YUT_LAND_MS}ms`);
    expect(root.style.getPropertyValue('--ym-result-ms')).toBe(`${YUT_RESULT_MS}ms`);
    expect(container.querySelectorAll('.ym-stick')).toHaveLength(4);
    expect(container.querySelectorAll('.ym-stick-flat')).toHaveLength(2);
  });

  it('도장 자리는 결과가 없어도 있다(자리가 늘었다 줄었다 하지 않는다)', () => {
    const { container, rerender } = render(<YutSticks sticks={null} result={null} shaking={false} fxKey={0} />);
    expect(container.querySelectorAll('.ym-sticks-stamp-slot')).toHaveLength(1);
    expect(container.querySelector('.ym-sticks-result')).toBeNull();
    rerender(<YutSticks sticks={0b0111} result="GEOL" shaking={false} fxKey={1} />);
    expect(container.querySelectorAll('.ym-sticks-stamp-slot')).toHaveLength(1);
    expect(container.querySelector('.ym-sticks-result')).toHaveTextContent('걸');
  });

  it('윷·모만 빛 번짐과 불티가 있다', () => {
    const { container, rerender } = render(<YutSticks sticks={0b1111} result="YUT" shaking={false} fxKey={1} />);
    expect(container.querySelector('.ym-sticks')).toHaveClass('ym-sticks-big');
    expect(container.querySelectorAll('.ym-sticks-burst .ym-spark').length).toBeGreaterThanOrEqual(8);
    rerender(<YutSticks sticks={0b0001} result="DO" shaking={false} fxKey={2} />);
    expect(container.querySelector('.ym-sticks-burst')).toBeNull();
    // 작은 가락(오곡밥 고르기 창)은 짧게 떨어지기만
    rerender(<YutSticks sticks={0} result="MO" shaking={false} fxKey={3} compact />);
    expect(container.querySelector('.ym-sticks-burst')).toBeNull();
    expect(container.querySelector('.ym-sticks-impact')).toBeNull();
  });

  it('패턴 클래스는 흔들기·기다림·작은 가락에는 붙지 않는다(D-377)', () => {
    const { container, rerender } = render(<YutSticks sticks={0b0011} result="GAE" shaking fxKey={1} seed={42} />);
    expect(container.querySelector('.ym-sticks')!.className).not.toMatch(/ym-toss-/);
    rerender(<YutSticks sticks={0b0011} result="GAE" shaking={false} waiting fxKey={1} seed={42} />);
    expect(container.querySelector('.ym-sticks')!.className).not.toMatch(/ym-toss-/);
    rerender(<YutSticks sticks={0b0011} result="GAE" shaking={false} fxKey={1} seed={42} compact />);
    expect(container.querySelector('.ym-sticks')!.className).not.toMatch(/ym-toss-/);
    rerender(<YutSticks sticks={0b0011} result="GAE" shaking={false} fxKey={1} seed={42} />);
    const root = container.querySelector('.ym-sticks') as HTMLElement;
    const pattern = tossPlan(42, 0b0011).pattern;
    expect(root).toHaveClass(`ym-toss-${pattern}`);
    expect(root.dataset.toss).toBe(pattern);
  });

  it('흔드는 동안은 기다림보다 흔들기가 앞선다', () => {
    const { container } = render(<YutSticks sticks={null} result={null} shaking waiting fxKey={0} />);
    const root = container.querySelector('.ym-sticks')!;
    expect(root).toHaveClass('ym-sticks-shaking');
    expect(root).not.toHaveClass('ym-sticks-waiting');
  });
});
