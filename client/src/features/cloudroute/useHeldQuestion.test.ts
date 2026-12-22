import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudRoutePending } from '@/types/cloudroute';
import { QUESTION_HOLD_MAX_MS, questionHoldMs, useHeldQuestion } from './useHeldQuestion';

/** D-397 — 도착해서 생기는 질문은 연출이 끝난 뒤에 보이되, 어떤 경우에도 버튼이 영영 안 나오는 일은 없다. */
const takeover = (tile = 7): CloudRoutePending => ({ kind: 'TAKEOVER', tile, owner: 1, price: 300 });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function mount(pending: CloudRoutePending | null, busy: () => boolean, over: { fromEvent?: boolean; motion?: boolean; turnSeconds?: number } = {}) {
  return renderHook(
    ({ p, n }: { p: CloudRoutePending | null; n: number }) => {
      void n;
      return useHeldQuestion(p, { isBusy: busy, fromEvent: true, motion: true, turnSeconds: 30, ...over });
    },
    { initialProps: { p: pending, n: 0 } },
  );
}

describe('questionHoldMs', () => {
  it('턴 제한이 있으면 그 20% 까지, 많아야 상한', () => {
    expect(questionHoldMs(0)).toBe(QUESTION_HOLD_MAX_MS);
    expect(questionHoldMs(5)).toBe(1000);
    expect(questionHoldMs(10)).toBe(2000);
    expect(questionHoldMs(60)).toBe(QUESTION_HOLD_MAX_MS);
  });
});

describe('useHeldQuestion', () => {
  it('연출이 도는 동안 붙잡고, 끝나면 보인다 — 한 번 보인 질문은 다시 숨기지 않는다', () => {
    let busy = true;
    const p = takeover();
    const { result, rerender } = mount(p, () => busy);
    expect(result.current).toBe(true);
    busy = false;
    rerender({ p, n: 1 });
    expect(result.current).toBe(false);
    busy = true;
    rerender({ p, n: 2 });
    expect(result.current).toBe(false);
  });

  it('연출이 안 끝나도 상한이 지나면 저절로 보인다(다시 그리기가 없어도)', () => {
    const { result } = mount(takeover(), () => true, { turnSeconds: 10 });
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(1900));
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(150));
    expect(result.current).toBe(false);
  });

  it('굴리기·소용돌이는 붙잡지 않는다', () => {
    expect(mount({ kind: 'ROLL' }, () => true).result.current).toBe(false);
    expect(mount({ kind: 'WHIRLPOOL', canPay: true, canUseBuoy: false }, () => true).result.current).toBe(false);
  });

  it('연출이 꺼졌거나 스냅샷으로 받은 질문은 바로 보인다', () => {
    expect(mount(takeover(), () => true, { motion: false }).result.current).toBe(false);
    expect(mount(takeover(), () => true, { fromEvent: false }).result.current).toBe(false);
  });

  it('새 질문은 다시 붙잡지만, 잇달아 파는 중에는 붙잡지 않는다', () => {
    const { result, rerender } = mount(null, () => true);
    rerender({ p: takeover(3), n: 1 });
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(QUESTION_HOLD_MAX_MS + 10));
    expect(result.current).toBe(false);
    rerender({ p: takeover(4), n: 2 });
    expect(result.current).toBe(true);
    const sale = (tile: number): CloudRoutePending => ({ kind: 'SALE', debt: 10, creditor: 1, reason: 'TOLL', tile, monopoly: false, festival: false, candidates: [1] });
    act(() => vi.advanceTimersByTime(QUESTION_HOLD_MAX_MS + 10));
    rerender({ p: sale(4), n: 3 });
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(QUESTION_HOLD_MAX_MS + 10));
    rerender({ p: sale(4), n: 4 });
    expect(result.current).toBe(false);
  });
});
