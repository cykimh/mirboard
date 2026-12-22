import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLinger } from './useLinger';

/** D-394 — 이미 지나간 모습(라운드 마지막 트릭)을 잠깐 더 그리는 훅. 반드시 시간이 지나면 풀린다. */
interface Tail {
  id: number;
}
const mount = (item: Tail | null, ms = 1200) =>
  renderHook(({ item: i, ms: m }: { item: Tail | null; ms: number }) => useLinger(i, m), {
    initialProps: { item, ms },
  });

describe('useLinger (D-394)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('새로 생긴 값을 그 렌더부터 ms 동안 돌려주고 그 뒤 null', () => {
    const { result, rerender } = mount(null);
    expect(result.current).toBeNull();
    const a = { id: 1 };
    rerender({ item: a, ms: 1200 });
    expect(result.current).toBe(a);
    act(() => vi.advanceTimersByTime(1199));
    expect(result.current).toBe(a);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBeNull();
    rerender({ item: a, ms: 1200 });
    expect(result.current).toBeNull();
  });

  it('다시 그려도(같은 값) 처음부터 다시 세지 않는다 — resync·남의 예측이 와도 1.2초에 풀린다', () => {
    const { result, rerender } = mount(null);
    const a = { id: 1 };
    rerender({ item: a, ms: 1200 });
    act(() => vi.advanceTimersByTime(700));
    rerender({ item: a, ms: 1200 });
    act(() => vi.advanceTimersByTime(500));
    expect(result.current).toBeNull();
  });

  it('값이 사라지면 바로 null, 다른 값이면 그것을 새로 붙잡는다', () => {
    const { result, rerender } = mount(null);
    const a = { id: 1 };
    const b = { id: 2 };
    rerender({ item: a, ms: 1200 });
    act(() => vi.advanceTimersByTime(600));
    rerender({ item: b, ms: 1200 });
    expect(result.current).toBe(b);
    act(() => vi.advanceTimersByTime(700));
    expect(result.current).toBe(b);
    rerender({ item: null, ms: 1200 });
    expect(result.current).toBeNull();
  });

  it('마운트 때 이미 있던 값은 지난 일이라 붙잡지 않는다', () => {
    const { result } = mount({ id: 9 });
    expect(result.current).toBeNull();
  });
});
