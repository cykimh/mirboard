import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { END_HOLD_MAX_MS, useEndHold } from './useEndHold';

/**
 * D-336 — 판 끝 붙잡기: 이 세션이 **이벤트로** 받은 결과면 마지막 수 연출이 끝날 때까지 판을 두고 그 뒤에 결과 카드(2초 상한).
 * 스냅샷(resync·늦게 들어옴)으로 받은 결과는 그 순간이 이미 지났으니 바로 보인다.
 */
type P = { arrived: boolean; hold: number; fromEvent: boolean };
const mount = (initial: P) =>
  renderHook(({ arrived, hold, fromEvent }: P) => useEndHold(arrived, hold, fromEvent), { initialProps: initial });

describe('useEndHold', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('이벤트로 받은 결과는 holdMs 동안 붙잡았다가 보인다', () => {
    const { result, rerender } = mount({ arrived: false, hold: 1200, fromEvent: true });
    expect(result.current).toBe(false);
    rerender({ arrived: true, hold: 1200, fromEvent: true });
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1199));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(true);
  });

  it(`붙잡기는 ${END_HOLD_MAX_MS}ms 를 넘지 않는다`, () => {
    const { result, rerender } = mount({ arrived: false, hold: 5000, fromEvent: true });
    rerender({ arrived: true, hold: 5000, fromEvent: true });
    act(() => vi.advanceTimersByTime(END_HOLD_MAX_MS - 1));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(true);
  });

  it('스냅샷으로 받은 결과(fromEvent=false)는 마운트 뒤에 와도 바로 보인다', () => {
    const { result, rerender } = mount({ arrived: false, hold: 1200, fromEvent: false });
    rerender({ arrived: true, hold: 1200, fromEvent: false });
    expect(result.current).toBe(true);
  });

  it('마운트할 때 이미 결과가 있으면 바로 보인다', () => {
    const { result } = mount({ arrived: true, hold: 1200, fromEvent: true });
    expect(result.current).toBe(true);
  });

  it('붙잡는 도중 holdMs 가 바뀌어도 처음부터 다시 세지 않는다 — 결과가 온 때부터 잰다', () => {
    const { result, rerender } = mount({ arrived: false, hold: 1800, fromEvent: true });
    rerender({ arrived: true, hold: 1800, fromEvent: true });
    act(() => vi.advanceTimersByTime(1500));
    rerender({ arrived: true, hold: 1900, fromEvent: true });
    act(() => vi.advanceTimersByTime(399));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(true);
  });

  it('붙잡는 도중 holdMs 가 커져도 결과가 온 때부터 2초 상한을 지킨다', () => {
    const { result, rerender } = mount({ arrived: false, hold: 1800, fromEvent: true });
    rerender({ arrived: true, hold: 1800, fromEvent: true });
    act(() => vi.advanceTimersByTime(1500));
    rerender({ arrived: true, hold: 5000, fromEvent: true });
    act(() => vi.advanceTimersByTime(END_HOLD_MAX_MS - 1500 - 1));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(true);
  });

  it('holdMs 0 으로 보인 뒤 holdMs 가 커져도 결과 카드가 사라지지 않는다', () => {
    const { result, rerender } = mount({ arrived: false, hold: 0, fromEvent: true });
    rerender({ arrived: true, hold: 0, fromEvent: true });
    expect(result.current).toBe(true);
    rerender({ arrived: true, hold: 800, fromEvent: true });
    expect(result.current).toBe(true);
  });

  it('결과가 사라졌다가(다음 판) 다시 오면 또 붙잡는다', () => {
    const { result, rerender } = mount({ arrived: false, hold: 800, fromEvent: true });
    rerender({ arrived: true, hold: 800, fromEvent: true });
    act(() => vi.advanceTimersByTime(800));
    expect(result.current).toBe(true);
    rerender({ arrived: false, hold: 800, fromEvent: true });
    expect(result.current).toBe(false);
    rerender({ arrived: true, hold: 800, fromEvent: true });
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(800));
    expect(result.current).toBe(true);
  });
});
