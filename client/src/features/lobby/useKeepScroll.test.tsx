import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useKeepScroll } from './useKeepScroll';

/** D-393 — 화면 위로 지나간 칸의 높이가 바뀌면 그만큼 스크롤을 같이 옮긴다. */
describe('useKeepScroll (D-393)', () => {
  let fire: () => void;
  let height = 74;
  let top = 0;
  const scrollBy = vi.fn();

  function Box() {
    const ref = useKeepScroll<HTMLDivElement>();
    return <div ref={ref} />;
  }

  beforeEach(() => {
    height = 74;
    scrollBy.mockReset();
    vi.stubGlobal('scrollBy', scrollBy);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          fire = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => height);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ top, bottom: top + height }) as DOMRect,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const grow = (to: number) => {
    height = to;
    fire();
  };

  it('칸이 화면 위로 지나갔으면 늘고 준 만큼 옮긴다', () => {
    vi.stubGlobal('CSS', { supports: () => false });
    top = -900;
    render(<Box />);
    grow(364);
    expect(scrollBy).toHaveBeenLastCalledWith({ top: 290, behavior: 'instant' });
    grow(74);
    expect(scrollBy).toHaveBeenLastCalledWith({ top: -290, behavior: 'instant' });
  });

  it('칸이 조금이라도 보이면 옮기지 않는다', () => {
    vi.stubGlobal('CSS', { supports: () => false });
    top = -40;
    render(<Box />);
    grow(364);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('스크롤 고정이 있는 브라우저에서는 보지도 않는다(두 번 옮기지 않게)', () => {
    vi.stubGlobal('CSS', { supports: () => true });
    fire = () => {};
    top = -900;
    render(<Box />);
    grow(364);
    expect(scrollBy).not.toHaveBeenCalled();
  });
});
