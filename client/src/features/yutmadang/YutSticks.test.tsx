import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { YUT_LAND_MS, YUT_RESULT_MS, YUT_STICK_STEP_MS, YUT_TOSS_MS, YutSticks } from './YutSticks';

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

  it('흔드는 동안은 기다림보다 흔들기가 앞선다', () => {
    const { container } = render(<YutSticks sticks={null} result={null} shaking waiting fxKey={0} />);
    const root = container.querySelector('.ym-sticks')!;
    expect(root).toHaveClass('ym-sticks-shaking');
    expect(root).not.toHaveClass('ym-sticks-waiting');
  });
});
