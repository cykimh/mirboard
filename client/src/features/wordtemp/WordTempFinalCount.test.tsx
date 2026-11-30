import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WordTempPrivateView, WordTempTableView } from '@/types/wordtemp';
import { FINAL_COUNT_SECONDS, finalCountActive, finalCountKey, resetFinalCount, useFinalCount, useRemaining } from './WordTempFinalCount';
import { clockText } from './wordTempMath';
import { wordTempRoomSink } from './wordTempRoomSink';
import { useWordTempStore } from './wordTempStore';
import { mine, seedStore } from './wordTempTestFixtures';

/**
 * D-328 — 마지막 3초: 지금 해야 할 사람의 시계가 3·2·1 에 맞춰 커지고 "똑"이 난다(얏추 D-293 의 규칙 — 숫자마다 한 번, 다시 그려도·
 * 다시 붙어도 또 울리지 않는다). 가짜 시계로 초를 넘기며 무엇이 울렸는지 본다(합성·음소거 규칙은 `tableSfx.test`).
 */
const playTableSfx = vi.fn();
vi.mock('@/features/sound/tableSfx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/sound/tableSfx')>();
  return { ...actual, playTableSfx: (cue: string) => playTableSfx(cue), playCues: () => {} };
});

/** 게임판이 하는 그대로 — 스토어의 시계로 남은 시간을 재고, 같은 값으로 숫자와 시계 글자를 낸다. */
function Harness({ roomFinished = false }: { roomFinished?: boolean }) {
  const s = useWordTempStore();
  const remaining = useRemaining(s.result ? null : s.clock);
  const count = useFinalCount({
    active: finalCountActive(s, roomFinished),
    remainingMs: remaining,
    turnKey: finalCountKey(s),
    ended: s.result !== null,
  });
  return (
    <>
      <span data-testid="clock">{remaining === null ? '' : clockText(remaining)}</span>
      <span data-testid="count">{count ?? ''}</span>
    </>
  );
}

const pass = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const cues = () => playTableSfx.mock.calls.map(([c]) => c);
const count = (c: HTMLElement) => c.querySelector('[data-testid="count"]')!.textContent;
const clock = (c: HTMLElement) => c.querySelector('[data-testid="clock"]')!.textContent;
const st = () => useWordTempStore.getState();

/** 추리 단계 — 나는 추리자(좌석 0), 출제자는 좌석 1. */
const guess = (ms: number, over: Partial<WordTempTableView> = {}, priv: Partial<WordTempPrivateView> = {}) =>
  seedStore({ phase: 'GUESS', phaseRemainingMs: ms, ...over }, mine(priv));
/** 힌트 단계 — 내가 출제자(좌석 0). */
const hint = (ms: number, over: Partial<WordTempTableView> = {}) =>
  seedStore({ phase: 'HINT', setterSeat: 0, phaseRemainingMs: ms, ...over }, mine({ answer: '바다' }));

describe('낱말 온도 D-328 — 마지막 3초', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    playTableSfx.mockReset();
    resetFinalCount();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('3초 남기 전에는 조용하고, 3·2·1 이 한 번씩 울린다 — 3·2 는 "똑", 1 은 높은 소리. 숫자는 시계 글자와 같다', () => {
    guess(5_500);
    const { container } = render(<Harness />);
    expect(count(container)).toBe('');
    pass(2_000);
    expect(cues()).toEqual([]);
    pass(750);
    // 2.75초 남음 → 3
    expect(count(container)).toBe('3');
    expect(clock(container)).toBe('3');
    expect(cues()).toEqual(['clock.tick']);
    pass(1_000);
    expect(count(container)).toBe('2');
    expect(clock(container)).toBe('2');
    expect(cues()).toEqual(['clock.tick', 'clock.tick']);
    pass(1_000);
    expect(count(container)).toBe('1');
    expect(cues()).toEqual(['clock.tick', 'clock.tick', 'clock.last']);
    pass(1_000);
    // 0초 — 숫자가 걷히고 더 울리지 않는다
    expect(count(container)).toBe('');
    pass(3_000);
    expect(cues()).toHaveLength(FINAL_COUNT_SECONDS);
  });

  it('다시 받기로 시계가 조금 물러나도, 게임판이 다시 그려져도 같은 숫자는 다시 울리지 않는다', () => {
    guess(2_900);
    const first = render(<Harness />);
    expect(cues()).toEqual(['clock.tick']);
    pass(1_250);
    expect(cues()).toEqual(['clock.tick', 'clock.tick']);
    // 다시 붙음 — 서버는 2.4초 남았다고 한다(화면은 1.65초였다). 숫자는 3 으로 물러나지만 소리는 없다
    guess(2_400);
    expect(count(first.container)).toBe('3');
    expect(cues()).toHaveLength(2);
    first.unmount();
    const again = render(<Harness />);
    expect(count(again.container)).toBe('3');
    expect(cues()).toHaveLength(2);
    pass(1_500);
    // 아직 안 울린 1 만 울린다
    expect(cues()).toEqual(['clock.tick', 'clock.tick', 'clock.last']);
  });

  it('다음 단계(다른 차수)에서는 다시 센다 — 판이 끝나면 기록을 비운다(다음 판의 같은 번호 단계)', () => {
    guess(1_500);
    render(<Harness />);
    expect(cues()).toEqual(['clock.tick']);
    guess(1_500, { attempt: 2 });
    expect(cues()).toEqual(['clock.tick', 'clock.tick']);
    // 판 끝 → 기록이 비워진다
    act(() => {
      useWordTempStore.setState({
        result: { endReason: 'FINISHED', draw: false, standings: [] },
        phase: 'FINISHED',
        clock: null,
      });
    });
    // 같은 방의 다음 판 — 같은 번호(1번 출제 차례·2차·추리)가 다시 온다
    guess(1_500, { attempt: 2 });
    expect(cues()).toEqual(['clock.tick', 'clock.tick', 'clock.tick']);
  });

  it('관전자·빠진 좌석·남의 일에는 숫자도 소리도 없다', () => {
    // 관전자(비공개 뷰 없음, 좌석 −1)
    seedStore({ phase: 'GUESS', phaseRemainingMs: 2_500 }, null, -1);
    const spectator = render(<Harness />);
    pass(2_600);
    expect(count(spectator.container)).toBe('');
    spectator.unmount();
    // 추리 단계의 출제자 — 기다리는 사람이다
    seedStore({ phase: 'GUESS', setterSeat: 0, phaseRemainingMs: 2_500 }, mine({ answer: '바다' }));
    const setter = render(<Harness />);
    pass(2_600);
    expect(count(setter.container)).toBe('');
    setter.unmount();
    // 힌트 단계의 추리자 — 힌트는 출제자의 일이다
    seedStore({ phase: 'HINT', phaseRemainingMs: 2_500 });
    const waiting = render(<Harness />);
    pass(2_600);
    expect(count(waiting.container)).toBe('');
    waiting.unmount();
    // 이번 차수의 추리 좌석이 아니다(빠진 좌석)
    guess(2_500);
    act(() => {
      useWordTempStore.setState({ seats: st().seats.map((x) => (x.seat === 0 ? { ...x, alive: false } : x)) });
    });
    const out = render(<Harness />);
    pass(2_600);
    expect(count(out.container)).toBe('');
    out.unmount();
    // 방이 끝났다
    guess(2_500);
    const finished = render(<Harness roomFinished />);
    expect(count(finished.container)).toBe('');
    expect(cues()).toEqual([]);
  });

  it('답을 낸 뒤에는 멈춘다 — 보낸 답의 응답을 기다리는 동안에도, 받아들여진 뒤에도', () => {
    guess(2_900);
    const { container } = render(<Harness />);
    expect(count(container)).toBe('3');
    expect(cues()).toEqual(['clock.tick']);
    // 답을 보냈다(자동 제출도 같다) — 응답 전
    act(() => st().noteSent({ '@action': 'SUBMIT_GUESS', turnNo: 1, attempt: 1, text: '바다' }));
    expect(count(container)).toBe('');
    pass(1_000);
    expect(cues()).toHaveLength(1);
    act(() => wordTempRoomSink.applyPrivateEvent({ eventId: 'e', type: 'GUESS_ACCEPTED', ts: 0, payload: { seat: 0, text: '바다' } }));
    pass(1_500);
    expect(count(container)).toBe('');
    expect(cues()).toHaveLength(1);
    // 이미 답을 낸 채로 다시 붙었다
    guess(2_500, {}, { myGuess: '' });
    expect(count(container)).toBe('');
    expect(cues()).toHaveLength(1);
  });

  it('출제자 — 아직 기준을 못 넘겼을 때만 센다. 채점을 기다리는 중이거나 기준을 넘겼으면 멈춘다', () => {
    hint(2_900);
    const { container } = render(<Harness />);
    expect(count(container)).toBe('3');
    expect(cues()).toEqual(['clock.tick']);
    // 채점 중인 힌트가 있다
    act(() => void wordTempRoomSink.applyEvent({ type: 'HINT_PENDING', payload: { seat: 0, text: '여름' } }));
    expect(count(container)).toBe('');
    // 기준(70°) 아래로 채점됐다 — 다시 센다
    pass(1_000);
    act(() => void wordTempRoomSink.applyEvent({ type: 'HINT_SCORED', payload: { seat: 0, text: '여름', temp: 58, count: 1 } }));
    expect(count(container)).toBe('2');
    expect(cues()).toEqual(['clock.tick', 'clock.tick']);
    // 기준을 넘겼다 — 멈춘다
    act(() => void wordTempRoomSink.applyEvent({ type: 'HINT_SCORED', payload: { seat: 0, text: '갈매기', temp: 71, count: 2 } }));
    expect(count(container)).toBe('');
    pass(1_500);
    expect(cues()).toHaveLength(2);
  });
});
