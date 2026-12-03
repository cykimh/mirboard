import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TURN_TITLE_INTERVAL_MS,
  TURN_TITLE_TEXT,
  resetTurnTitleAlert,
  useTurnTitleAlert,
} from './useTurnTitleAlert';

/** D-332 — 숨긴 탭에서 내 차례가 오면 탭 제목이 깜빡인다. */
const BASE = '방 제목';

function setHidden(hidden: boolean, dispatch = true) {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
  Object.defineProperty(document, 'visibilityState', { value: hidden ? 'hidden' : 'visible', configurable: true });
  if (dispatch) document.dispatchEvent(new Event('visibilitychange'));
}

function renderAlert(myTurn: boolean) {
  return renderHook(({ turn }: { turn: boolean }) => useTurnTitleAlert(turn), { initialProps: { turn: myTurn } });
}

describe('useTurnTitleAlert (D-332)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setHidden(false, false);
    document.title = BASE;
  });

  afterEach(() => {
    resetTurnTitleAlert();
    vi.useRealTimers();
    setHidden(false, false);
    document.title = '';
  });

  it('숨긴 탭에서 내 차례가 되면 곧바로 알림 글자로 바꾸고 1초마다 원래 제목과 번갈아 보인다', () => {
    const { rerender } = renderAlert(false);
    act(() => setHidden(true));
    expect(document.title).toBe(BASE);

    rerender({ turn: true });
    expect(document.title).toBe(TURN_TITLE_TEXT);
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS));
    expect(document.title).toBe(BASE);
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS));
    expect(document.title).toBe(TURN_TITLE_TEXT);
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS));
    expect(document.title).toBe(BASE);
  });

  it('다시 보이면 원래 제목으로 돌아오고 더 바꾸지 않는다', () => {
    const { rerender } = renderAlert(false);
    act(() => setHidden(true));
    rerender({ turn: true });
    expect(document.title).toBe(TURN_TITLE_TEXT);

    act(() => setHidden(false));
    expect(document.title).toBe(BASE);
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS * 5));
    expect(document.title).toBe(BASE);
  });

  it('내 차례가 끝나면(myTurn false) 원래 제목으로 돌아온다 — 알림 글자가 떠 있던 순간이어도', () => {
    const { rerender } = renderAlert(false);
    act(() => setHidden(true));
    rerender({ turn: true });
    expect(document.title).toBe(TURN_TITLE_TEXT);

    rerender({ turn: false });
    expect(document.title).toBe(BASE);
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS * 5));
    expect(document.title).toBe(BASE);
  });

  it('언마운트하면 원래 제목으로 돌아오고 타이머를 거둔다', () => {
    const { rerender, unmount } = renderAlert(false);
    act(() => setHidden(true));
    rerender({ turn: true });
    expect(document.title).toBe(TURN_TITLE_TEXT);

    unmount();
    expect(document.title).toBe(BASE);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('보이는 탭에서는 내 차례가 와도 제목을 건드리지 않는다', () => {
    const { rerender } = renderAlert(false);
    rerender({ turn: true });
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS * 3));
    expect(document.title).toBe(BASE);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('이미 화면에서 본 내 차례는 탭을 옮겨도 깜빡이지 않는다 — 다음 차례는 깜빡인다', () => {
    const { rerender } = renderAlert(true);
    act(() => setHidden(true));
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS * 3));
    expect(document.title).toBe(BASE);

    rerender({ turn: false });
    rerender({ turn: true });
    expect(document.title).toBe(TURN_TITLE_TEXT);
  });

  it('숨긴 채 붙었는데 이미 내 차례면(못 본 차례) 깜빡인다', () => {
    setHidden(true, false);
    renderAlert(true);
    expect(document.title).toBe(TURN_TITLE_TEXT);
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS));
    expect(document.title).toBe(BASE);
  });

  it('깜빡이는 동안 다른 코드가 바꾼 제목을 덮어쓰지 않는다 — 그 제목과 번갈아 보이고, 끝나면 그 제목으로 돌아온다', () => {
    const { rerender } = renderAlert(false);
    act(() => setHidden(true));
    rerender({ turn: true });
    expect(document.title).toBe(TURN_TITLE_TEXT);

    document.title = '새 제목';
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS));
    expect(document.title).toBe(TURN_TITLE_TEXT);
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS));
    expect(document.title).toBe('새 제목');
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS));
    expect(document.title).toBe(TURN_TITLE_TEXT);

    rerender({ turn: false });
    expect(document.title).toBe('새 제목');
  });

  it('언마운트 전에 다른 코드가 제목을 바꿨으면(방을 떠나며 기본 제목) 그 제목을 그대로 둔다', () => {
    const { rerender, unmount } = renderAlert(false);
    act(() => setHidden(true));
    rerender({ turn: true });
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS)); // 원래 제목이 떠 있는 순간
    document.title = '기본 제목';

    unmount();
    expect(document.title).toBe('기본 제목');
  });

  it('게임판 둘이 동시에 깜빡여 달라고 해도 interval 은 하나이고, 둘 다 그만둬야 멈춘다', () => {
    setHidden(true, false);
    const a = renderAlert(true);
    const b = renderAlert(true);
    expect(vi.getTimerCount()).toBe(1);
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS));
    expect(document.title).toBe(BASE);

    a.unmount();
    expect(vi.getTimerCount()).toBe(1);
    act(() => vi.advanceTimersByTime(TURN_TITLE_INTERVAL_MS));
    expect(document.title).toBe(TURN_TITLE_TEXT);

    b.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(document.title).toBe(BASE);
  });
});
