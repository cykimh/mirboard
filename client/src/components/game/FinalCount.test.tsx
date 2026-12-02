import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FINAL_COUNT_MIN_TURN_SECONDS, FINAL_COUNT_SECONDS, FinalCount, resetFinalCount } from './FinalCount';
import type { FinalCountArgs } from './FinalCount';

/**
 * D-336 — 게임 중립 마지막 3·2·1. 남은 초는 게임이 넘기고(시계 배지와 같은 값), 부품은 숫자마다 한 번만 "똑"을 낸다(D-293 규칙).
 */
const playTableSfx = vi.fn();
vi.mock('@/features/sound/tableSfx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/sound/tableSfx')>();
  return { ...actual, playTableSfx: (cue: string) => playTableSfx(cue) };
});

const cues = () => playTableSfx.mock.calls.map((c) => c[0] as string);
const big = (c: HTMLElement) => c.querySelector('.game-final-count');

const BASE: FinalCountArgs = { seconds: 10, turnSeconds: 30, active: true, turnKey: 'r-1:0:1', ended: false };

function view(over: Partial<FinalCountArgs> = {}, animate = true) {
  return <FinalCount {...BASE} {...over} animate={animate} />;
}

describe('D-336 — FinalCount', () => {
  beforeEach(() => {
    playTableSfx.mockClear();
    resetFinalCount();
  });
  afterEach(() => resetFinalCount());

  it('3·2 는 clock.tick, 1 은 clock.last 로 숫자마다 한 번씩 울리고 1 에는 last 표시가 붙는다', () => {
    const { container, rerender } = render(view({ seconds: 4 }));
    expect(big(container)).toBeNull();
    rerender(view({ seconds: 3 }));
    expect(big(container)).toHaveTextContent('3');
    rerender(view({ seconds: 2 }));
    rerender(view({ seconds: 1 }));
    expect(big(container)).toHaveClass('game-final-count-last');
    rerender(view({ seconds: 0 }));
    expect(big(container)).toBeNull();
    expect(cues()).toEqual(['clock.tick', 'clock.tick', 'clock.last']);
    expect(cues()).toHaveLength(FINAL_COUNT_SECONDS);
  });

  it('시계가 3→4→3 으로 물러나도 같은 숫자를 다시 울리지 않는다', () => {
    const { rerender } = render(view({ seconds: 3 }));
    rerender(view({ seconds: 4 }));
    rerender(view({ seconds: 3 }));
    expect(cues()).toEqual(['clock.tick']);
  });

  it('게임판이 다시 붙어도(같은 차례 키) 다시 울리지 않는다', () => {
    const first = render(view({ seconds: 3 }));
    first.unmount();
    render(view({ seconds: 3 }));
    expect(cues()).toEqual(['clock.tick']);
  });

  it('판이 끝나면 기록을 비워 다음 판의 같은 차례 키에서 다시 울린다', () => {
    const { rerender } = render(view({ seconds: 3 }));
    rerender(view({ seconds: 2 }));
    rerender(view({ seconds: 1 }));
    rerender(view({ seconds: null, ended: true }));
    rerender(view({ seconds: 3, ended: false }));
    expect(cues()).toEqual(['clock.tick', 'clock.tick', 'clock.last', 'clock.tick']);
  });

  it(`턴 제한이 ${FINAL_COUNT_MIN_TURN_SECONDS}초 미만이면 숫자도 소리도 없다`, () => {
    const { container } = render(view({ seconds: 3, turnSeconds: 5 }));
    expect(big(container)).toBeNull();
    expect(cues()).toEqual([]);
  });

  it('내 차례가 아니거나 시계가 없으면 숫자도 소리도 없다', () => {
    const off = render(view({ seconds: 3, active: false }));
    expect(big(off.container)).toBeNull();
    off.unmount();
    const noClock = render(view({ seconds: null }));
    expect(big(noClock.container)).toBeNull();
    expect(cues()).toEqual([]);
  });

  it('연출을 끄면 움직이는 표시(live)만 빠지고 소리는 그대로 난다', () => {
    const { container } = render(view({ seconds: 3 }, false));
    expect(big(container)).not.toHaveClass('game-final-count-live');
    expect(big(container)).toHaveAttribute('aria-hidden', 'true');
    expect(cues()).toEqual(['clock.tick']);
  });

  it('className 을 덧붙일 수 있다', () => {
    const { container } = render(<FinalCount {...BASE} seconds={2} animate className="yt-final-spot" />);
    expect(big(container)).toHaveClass('game-final-count', 'game-final-count-live', 'yt-final-spot');
  });
});
