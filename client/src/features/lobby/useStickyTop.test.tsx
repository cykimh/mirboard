import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useStickyTop } from './useStickyTop';

function Side() {
  const side = useStickyTop<HTMLDivElement>();
  return <div ref={side.ref} data-testid="side" style={{ top: side.top }} />;
}

function stubHeights(element: number, viewport: number) {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(element);
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(viewport);
}

describe('useStickyTop — D-361 메인 왼쪽 단', () => {
  afterEach(() => vi.restoreAllMocks());

  it('단이 화면보다 짧으면 위에서 16px 띄워 붙는다', () => {
    stubHeights(500, 900);
    render(<Side />);
    expect(screen.getByTestId('side').style.top).toBe('16px');
  });

  it('단이 화면보다 길면 아래 끝이 화면 아래에서 16px 보이는 자리(음수 top)에 붙는다', () => {
    stubHeights(1060, 900);
    render(<Side />);
    expect(screen.getByTestId('side').style.top).toBe('-176px');
  });

  it('화면 높이가 바뀌면 다시 잰다', () => {
    stubHeights(1060, 900);
    render(<Side />);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(1200);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.getByTestId('side').style.top).toBe('16px');
  });
});
