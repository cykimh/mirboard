import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { END_HOLD_MAX_MS, useEndHold } from './useEndHold';

/** D-336 — 판 끝 붙잡기: 결과가 와도 마지막 수 연출이 끝날 때까지 판을 두고, 그 뒤에 결과 카드를 보인다(2초 상한). */
describe('useEndHold', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('결과가 오면 holdMs 동안 붙잡았다가 보인다', () => {
    const { result, rerender } = renderHook(({ arrived }) => useEndHold(arrived, 1200), { initialProps: { arrived: false } });
    expect(result.current).toBe(false);
    rerender({ arrived: true });
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1199));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(true);
  });

  it(`붙잡기는 ${END_HOLD_MAX_MS}ms 를 넘지 않는다`, () => {
    const { result, rerender } = renderHook(({ arrived }) => useEndHold(arrived, 5000), { initialProps: { arrived: false } });
    rerender({ arrived: true });
    act(() => vi.advanceTimersByTime(END_HOLD_MAX_MS));
    expect(result.current).toBe(true);
  });

  it('마운트할 때 이미 결과가 있으면(판이 끝난 뒤 resync·늦게 들어옴) 붙잡지 않고 바로 보인다', () => {
    const { result } = renderHook(() => useEndHold(true, 1200));
    expect(result.current).toBe(true);
  });

  it('결과가 사라졌다가(다음 판) 다시 오면 또 붙잡는다', () => {
    const { result, rerender } = renderHook(({ arrived }) => useEndHold(arrived, 800), { initialProps: { arrived: false } });
    rerender({ arrived: true });
    act(() => vi.advanceTimersByTime(800));
    expect(result.current).toBe(true);
    rerender({ arrived: false });
    expect(result.current).toBe(false);
    rerender({ arrived: true });
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(800));
    expect(result.current).toBe(true);
  });

  it('holdMs 가 0 이면 결과가 온 즉시 보인다', () => {
    const { result, rerender } = renderHook(({ arrived }) => useEndHold(arrived, 0), { initialProps: { arrived: false } });
    rerender({ arrived: true });
    expect(result.current).toBe(true);
  });
});
