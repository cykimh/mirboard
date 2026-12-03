import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playTableSfx } from '@/features/sound/tableSfx';
import { StartCountdown, countdownDigit } from './StartCountdown';

vi.mock('@/features/sound/tableSfx', () => ({ playTableSfx: vi.fn() }));

describe('StartCountdown (D-333)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(playTableSfx).mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('남은 시간 → 3·2·1·0', () => {
    expect(countdownDigit(3000)).toBe(3);
    expect(countdownDigit(2001)).toBe(3);
    expect(countdownDigit(1000)).toBe(1);
    expect(countdownDigit(0)).toBe(0);
  });

  it('3·2·1 뒤 "시작!", 숫자마다 소리 한 번', () => {
    render(<StartCountdown endsAt={Date.now() + 3000} />);
    const digit = () => document.querySelector('.fx-count-digit')!.textContent;
    expect(digit()).toBe('3');
    act(() => vi.advanceTimersByTime(1000));
    expect(digit()).toBe('2');
    act(() => vi.advanceTimersByTime(1000));
    expect(digit()).toBe('1');
    act(() => vi.advanceTimersByTime(1100));
    expect(digit()).toBe('시작!');
    act(() => vi.advanceTimersByTime(500));
    expect(vi.mocked(playTableSfx).mock.calls.map((c) => c[0])).toEqual(['clock.tick', 'clock.tick', 'clock.last', 'lobby.go']);
  });
});
