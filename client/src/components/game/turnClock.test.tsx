import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STALE_TURN_GRACE_MS,
  STALE_TURN_JITTER_MS,
  deadlineOf,
  useSecondsLeft,
  useStaleTurnRecovery,
  type TurnClock,
} from './turnClock';

/**
 * D-360(A8) — 게임판마다 복사하던 차례 시계 계산과 D-140 멈춘 차례 복구를 한 곳에. 복구는 "카운트다운 0 + 2초 + 지터(0~1초) 뒤에도
 * 같은 차례면 그 차례에 한 번"이다 — 같은 차례 키로는 한 번만, 키가 바뀌면 걸어 둔 것은 취소.
 */
const NOW = 1_000_000;

describe('deadlineOf', () => {
  it('시계가 없거나 턴 제한이 꺼져 있으면 마감이 없다', () => {
    expect(deadlineOf(null, 30)).toBeNull();
    expect(deadlineOf({ since: NOW, remainingMs: 5_000 }, 0)).toBeNull();
  });

  it('남은 시간이 없으면(null) 한 턴 전체, 있으면 그만큼 — 한 턴을 넘는 서버 값은 자른다', () => {
    expect(deadlineOf({ since: NOW, remainingMs: null }, 30)).toBe(NOW + 30_000);
    expect(deadlineOf({ since: NOW, remainingMs: 4_000 }, 30)).toBe(NOW + 4_000);
    expect(deadlineOf({ since: NOW, remainingMs: 31_000 }, 30)).toBe(NOW + 30_000);
    expect(deadlineOf({ since: NOW, remainingMs: 0 }, 30)).toBe(NOW);
  });
});

describe('useSecondsLeft', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('마감이 없으면 null', () => {
    const { result } = renderHook(() => useSecondsLeft(null));
    expect(result.current).toBeNull();
  });

  it('올림 초로 세고 정수 초 경계에서 바뀌며 0 에서 멈춘다', () => {
    const { result } = renderHook(() => useSecondsLeft(NOW + 2_500));
    expect(result.current).toBe(3);
    act(() => vi.advanceTimersByTime(499));
    expect(result.current).toBe(3);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(2);
    act(() => vi.advanceTimersByTime(2_000));
    expect(result.current).toBe(0);
    act(() => vi.advanceTimersByTime(10_000));
    expect(result.current).toBe(0);
  });

  it('마감이 바뀐 첫 그리기도 지금 시각으로 센다 — 낡은 틱으로 한 턴보다 큰 값을 보이지 않는다', () => {
    const { result, rerender } = renderHook(({ deadline }: { deadline: number }) => useSecondsLeft(deadline), {
      initialProps: { deadline: NOW + 1_000 },
    });
    act(() => vi.advanceTimersByTime(5_000));
    expect(result.current).toBe(0);
    // 0 에서 멈춘 뒤 다음 차례가 한 턴 전체(30초)로 왔다 — 지난 틱 시각(NOW+1000)으로 세면 34초가 보였다.
    rerender({ deadline: NOW + 5_000 + 30_000 });
    expect(result.current).toBe(30);
  });
});

describe('useStaleTurnRecovery', () => {
  type P = {
    active?: boolean;
    clock: TurnClock | null;
    turnSeconds?: number;
    turnKey: number | string;
    same?: (key: number | string) => boolean;
  };
  let onStale: ReturnType<typeof vi.fn<(key: number | string) => void>>;

  const mount = (initial: P) =>
    renderHook(
      ({ active = true, clock, turnSeconds = 30, turnKey, same = () => true }: P) =>
        useStaleTurnRecovery({
          active,
          clock,
          turnSeconds,
          turnKey,
          // 게임판처럼 렌더마다 새 함수를 넘긴다 — 함수가 바뀌어도 걸어 둔 시각이 밀리지 않아야 한다.
          isStillSame: (key) => same(key),
          onStale: (key) => onStale(key),
        }),
      { initialProps: initial },
    );

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    onStale = vi.fn<(key: number | string) => void>();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('0초 + 유예 + 지터에 한 번 부른다 — 지터는 0~1초', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    mount({ clock: { since: NOW, remainingMs: 4_000 }, turnKey: 7 });

    act(() => vi.advanceTimersByTime(4_000 + STALE_TURN_GRACE_MS + 500 - 1));
    expect(onStale).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onStale).toHaveBeenCalledTimes(1);
    expect(onStale).toHaveBeenCalledWith(7);
  });

  it('지터가 어떻든 유예 전에는 부르지 않고, 유예 + 지터 상한 안에는 부른다', () => {
    mount({ clock: { since: NOW, remainingMs: 1_000 }, turnKey: 1 });
    act(() => vi.advanceTimersByTime(1_000 + STALE_TURN_GRACE_MS - 1));
    expect(onStale).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(STALE_TURN_JITTER_MS + 1));
    expect(onStale).toHaveBeenCalledTimes(1);
  });

  it('같은 차례 키로는 한 번만 — 다시 받은 스냅샷이 또 0 을 줘도 다시 부르지 않는다', () => {
    const { rerender } = mount({ clock: { since: NOW, remainingMs: 1_000 }, turnKey: 3 });
    act(() => vi.advanceTimersByTime(1_000 + STALE_TURN_GRACE_MS + STALE_TURN_JITTER_MS));
    expect(onStale).toHaveBeenCalledTimes(1);

    rerender({ clock: { since: Date.now(), remainingMs: 0 }, turnKey: 3 });
    act(() => vi.advanceTimersByTime((STALE_TURN_GRACE_MS + STALE_TURN_JITTER_MS) * 5));
    expect(onStale).toHaveBeenCalledTimes(1);
  });

  it('키가 바뀌면 걸어 둔 것은 취소하고, 새 차례가 또 멈추면 그 차례에도 한 번', () => {
    const { rerender } = mount({ clock: { since: NOW, remainingMs: 1_000 }, turnKey: 'a' });
    act(() => vi.advanceTimersByTime(1_500));
    // 제때 다음 차례가 왔다 — 한 턴 전체로 다시 센다.
    rerender({ clock: { since: Date.now(), remainingMs: null }, turnKey: 'b' });
    act(() => vi.advanceTimersByTime(STALE_TURN_GRACE_MS + STALE_TURN_JITTER_MS + 1));
    expect(onStale).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(30_000));
    expect(onStale).toHaveBeenCalledTimes(1);
    expect(onStale).toHaveBeenLastCalledWith('b');
  });

  it('한 번 부른 키도, 다른 차례를 지나 다시 오면(새 판) 새 차례로 본다', () => {
    const { rerender } = mount({ clock: { since: NOW, remainingMs: 0 }, turnKey: 0 });
    act(() => vi.advanceTimersByTime(STALE_TURN_GRACE_MS + STALE_TURN_JITTER_MS));
    expect(onStale).toHaveBeenCalledTimes(1);
    rerender({ clock: null, turnKey: 1 });
    rerender({ clock: { since: Date.now(), remainingMs: 0 }, turnKey: 0 });
    act(() => vi.advanceTimersByTime(STALE_TURN_GRACE_MS + STALE_TURN_JITTER_MS));
    expect(onStale).toHaveBeenCalledTimes(2);
  });

  it('발화 때 이미 다른 차례면(isStillSame=false) 부르지 않는다 — 무장할 때의 키로 묻는다', () => {
    const same = vi.fn(() => false);
    mount({ clock: { since: NOW, remainingMs: 0 }, turnKey: 9, same });
    act(() => vi.advanceTimersByTime(STALE_TURN_GRACE_MS + STALE_TURN_JITTER_MS));
    expect(same).toHaveBeenCalledWith(9);
    expect(onStale).not.toHaveBeenCalled();
  });

  it('카운트다운이 없으면(꺼짐·시계 없음·턴 제한 끔) 부르지 않는다', () => {
    mount({ active: false, clock: { since: NOW, remainingMs: 0 }, turnKey: 1 });
    mount({ clock: null, turnKey: 1 });
    mount({ clock: { since: NOW, remainingMs: 0 }, turnSeconds: 0, turnKey: 1 });
    act(() => vi.advanceTimersByTime(120_000));
    expect(onStale).not.toHaveBeenCalled();
  });

  it('렌더마다 새 콜백이 와도 다시 걸지 않는다 — 지터를 새로 뽑아 발화가 밀리지 않는다', () => {
    // 처음 무장의 지터는 0, 다시 걸면 0.9초 — 다시 걸었다면 마감 + 2초에 부르지 못한다.
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValue(0.9);
    const clock = { since: NOW, remainingMs: 1_000 };
    const { rerender } = mount({ clock, turnKey: 5 });
    for (let i = 0; i < 2; i++) {
      act(() => vi.advanceTimersByTime(1_000));
      rerender({ clock, turnKey: 5 });
    }
    // 지금 NOW + 2000, 발화는 NOW + 1000 + 2000.
    act(() => vi.advanceTimersByTime(1_000 + STALE_TURN_GRACE_MS - 2_000 - 1));
    expect(onStale).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onStale).toHaveBeenCalledTimes(1);
  });
});
