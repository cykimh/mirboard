import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTICE_AUTO_CLOSE_MS } from '@/components/notice/FloatingNotice';
import { NOTICE_LAYER_ID } from '@/components/notice/noticeLayer';
import { TimeoutNotice, timeoutNoticeText } from './TimeoutNotice';

/** D-336 — 시간 초과로 자동 처리됐을 때 화면 위에 뜨는 한 줄. 문구는 표 하나(설계 §5.2). */
describe('timeoutNoticeText', () => {
  it('마지막 기회가 아니면 무엇을 했는지만 말한다', () => {
    expect(timeoutNoticeText('1장 먹었어요', null)).toBe('시간이 지나 자동으로 1장 먹었어요');
  });
  it('한 번 더면 지는 게임', () => {
    expect(timeoutNoticeText('뒀어요', 'lose')).toBe('시간이 지나 자동으로 뒀어요 — 한 번 더 넘기면 져요');
  });
  it('한 번 더면 빠지는 게임', () => {
    expect(timeoutNoticeText('옮겼어요', 'out')).toBe('시간이 지나 자동으로 옮겼어요 — 한 번 더 넘기면 빠져요');
  });
});

describe('TimeoutNotice', () => {
  const layer = () => document.getElementById(NOTICE_LAYER_ID);
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('경고 안내로 화면 위 층에 뜨고 6초 뒤 닫는다', () => {
    const onClose = vi.fn();
    render(<TimeoutNotice seq={1} did="뒀어요" lastChance="lose" onClose={onClose} />);
    const notice = layer()!.querySelector('[data-floating-notice="warning"]');
    expect(notice).toHaveTextContent('시간이 지나 자동으로 뒀어요 — 한 번 더 넘기면 져요');
    act(() => vi.advanceTimersByTime(NOTICE_AUTO_CLOSE_MS - 1));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('자동 처리가 또 오면(순번이 바뀌면) 닫는 시간을 다시 잰다', () => {
    const onClose = vi.fn();
    const { rerender } = render(<TimeoutNotice seq={1} did="뒀어요" lastChance={null} onClose={onClose} />);
    act(() => vi.advanceTimersByTime(4000));
    rerender(<TimeoutNotice seq={2} did="뒀어요" lastChance={null} onClose={onClose} />);
    act(() => vi.advanceTimersByTime(4000));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(NOTICE_AUTO_CLOSE_MS - 4000));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('순번이 없으면 아무것도 그리지 않는다', () => {
    render(<TimeoutNotice seq={null} did="뒀어요" lastChance={null} onClose={() => {}} />);
    expect(layer()?.querySelector('[data-floating-notice]') ?? null).toBeNull();
  });
});
