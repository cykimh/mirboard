/* eslint-disable @typescript-eslint/ban-ts-comment */
import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/features/auth/authStore';
import { useCardAnimStore } from '@/features/theme/cardAnimStore';
import { responsiveCssSource, wordtempCssSource } from '@/styles/cssSources';
import type { HintView, MatchResult } from '@/types/wordtemp';
import { HintBoard, SLOW_SCORING_MS } from './HintBoard';
import { resetFinalCount } from './WordTempFinalCount';
import { WordTempMatchEnd } from './WordTempMatchEnd';
import { WordTempTable } from './WordTempTable';
import { wordTempRoomSink } from './wordTempRoomSink';
import { useWordTempStore } from './wordTempStore';
import { mine, seat, seedStore } from './wordTempTestFixtures';

/**
 * D-328 — 낱말 온도 연출: 이 세션이 받은 이벤트에만 걸리고(스냅샷으로 받은 판은 움직이지도 울리지도 않는다), 정적 표시는 연출이 꺼져도 남는다.
 * 소리 표는 `wordTempSfx.test`, 마지막 3초의 소리는 `WordTempFinalCount.test`.
 */
vi.mock('@/ws/useStompRoom', () => ({
  useStompRoom: () => ({
    connected: true,
    sendAction: () => true,
    sendChat: vi.fn(),
    sendReaction: vi.fn(),
    sendVoice: vi.fn(),
    subscribeVoice: () => () => {},
    chatPanelOpenRef: { current: false },
    requestResync: vi.fn(),
  }),
}));
const playChime = vi.fn();
let muted = false;
vi.mock('@/features/sound/useSfx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/sound/useSfx')>();
  return { ...actual, useSfx: () => ({ muted, toggleMute: vi.fn(), playChime }) };
});
vi.mock('@/features/sound/tableSfx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/sound/tableSfx')>();
  return { ...actual, playTableSfx: () => true, playCues: () => {} };
});

const PLAYERS = [10, 20, 30, 40];
const NAMES = { 10: '가람', 20: '나래', 30: '다온', 40: '봇 라온' };
const st = () => useWordTempStore.getState();
const pub = (type: string, payload: unknown) => act(() => void wordTempRoomSink.applyEvent({ type, payload }));
const pass = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const renderTable = (props: Partial<React.ComponentProps<typeof WordTempTable>> = {}) =>
  render(<WordTempTable roomId="r1" playerIds={PLAYERS} myUserId={10} usernames={NAMES} botSeats={[3]} onExit={vi.fn()} {...props} />);
const SELECTING = {
  phase: 'WORD_SELECT' as const,
  turnNo: 0,
  setterSeat: -1,
  attempt: 0,
  phaseRemainingMs: 20_000,
  seats: [seat(0, { chosen: false }), seat(1, { chosen: false }), seat(2, { chosen: false }), seat(3, { bot: true, chosen: false })],
};
const H = (text: string, temp: number, attempt = 1): HintView => ({ text, attempt, status: 'SCORED', temp });
const vibrate = vi.fn();

describe('낱말 온도 연출 (D-328)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    playChime.mockClear();
    vibrate.mockClear();
    muted = false;
    resetFinalCount();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    useAuthStore.setState({ token: 't' } as never);
    useCardAnimStore.setState({ enabled: true, forced: false });
  });
  afterEach(() => {
    vi.useRealTimers();
    // @ts-ignore — 테스트가 꽂은 것을 걷는다
    delete navigator.vibrate;
  });

  // ── 내 출제 차례 ──
  it('내가 출제자가 되는 순간 알림음 + 진동 한 번, 정답 낱말이 한 번 튄다 — 다시 붙은 판(스냅샷)·남의 출제에는 없다', () => {
    seedStore(SELECTING, mine({ chosen: 0 }));
    const { container } = renderTable();
    pub('TURN_STARTED', { turnNo: 1, round: 1, setterSeat: 0 });
    pub('HINT_PHASE_STARTED', { turnNo: 1, attempt: 1, remainingMs: 90_000 });
    expect(playChime).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledWith(120);
    expect(screen.getByRole('region', { name: '내 문제' })).toHaveClass('wt-setter-fresh');
    expect(container.querySelector('.wt-seat-mark')).toHaveClass('wt-seat-mark-fresh');
    // 힌트를 내는 동안 다시 그려져도 또 울리지 않는다
    pub('HINT_SCORED', { seat: 0, text: '여름', temp: 58, count: 1 });
    expect(playChime).toHaveBeenCalledTimes(1);
    // 남의 출제 차례
    pub('TURN_ENDED', { turnNo: 1, answer: '바다', reason: 'NO_HINTS', totals: [0, 0, 0, 0], hints: [], remainingMs: 10_000 });
    pub('TURN_STARTED', { turnNo: 2, round: 1, setterSeat: 1 });
    expect(playChime).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('출제 중에 다시 붙으면(스냅샷) 알림도 튐도 없다. 음소거면 진동도 하지 않는다', () => {
    seedStore({ setterSeat: 0 }, mine({ answer: '바다' }));
    renderTable();
    expect(playChime).not.toHaveBeenCalled();
    expect(vibrate).not.toHaveBeenCalled();
    expect(screen.getByRole('region', { name: '내 문제' })).not.toHaveClass('wt-setter-fresh');
  });

  it('음소거면 진동하지 않는다(알림음은 훅이 스스로 막는다)', () => {
    muted = true;
    seedStore(SELECTING, mine({ chosen: 0 }));
    renderTable();
    pub('TURN_STARTED', { turnNo: 1, round: 1, setterSeat: 0 });
    expect(vibrate).not.toHaveBeenCalled();
  });

  // ── 추리 시작 ──
  it('추리 시작 — 추리 칸이 새로 올라오고(wt-guess-fresh) 진동 한 번. 출제자·관전자·스냅샷에는 없다', () => {
    seedStore({ hints: [H('갈매기', 71)], hintCount: 1 });
    const view = renderTable();
    pub('GUESS_PHASE_STARTED', { attempt: 1, seats: [0, 2, 3], remainingMs: 30_000 });
    expect(screen.getByRole('region', { name: '정답 맞히기' })).toHaveClass('wt-guess-fresh');
    expect(vibrate).toHaveBeenCalledTimes(1);
    // 남이 답을 내면 그 좌석의 '냈어요'가 한 번 튄다(내용 없음)
    pub('GUESS_SUBMITTED', { seat: 2 });
    const done = within(screen.getByRole('list', { name: '좌석' })).getByText('냈어요');
    expect(done).toHaveClass('wt-seat-doing-fresh');
    expect(vibrate).toHaveBeenCalledTimes(1);
    view.unmount();
    // 추리 단계에 다시 붙었다 — 칸은 그대로 서 있고 진동도 없다
    seedStore({ phase: 'GUESS', phaseRemainingMs: 20_000, guessedSeats: [2] });
    renderTable();
    expect(screen.getByRole('region', { name: '정답 맞히기' })).not.toHaveClass('wt-guess-fresh');
    expect(within(screen.getByRole('list', { name: '좌석' })).getByText('냈어요')).not.toHaveClass('wt-seat-doing-fresh');
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('출제자·관전자에게는 추리 시작 진동이 없다', () => {
    seedStore({ setterSeat: 0 }, mine({ answer: '바다' }));
    const mineView = renderTable();
    pub('GUESS_PHASE_STARTED', { attempt: 1, seats: [1, 2, 3], remainingMs: 30_000 });
    mineView.unmount();
    seedStore({}, null, -1);
    renderTable({ spectator: true });
    pub('GUESS_PHASE_STARTED', { attempt: 1, seats: [0, 2, 3], remainingMs: 30_000 });
    expect(vibrate).not.toHaveBeenCalled();
  });

  // ── 기준 통과 ──
  it("기준을 넘기는 순간 '통과!' 도장 + 차수 알약이 통과색 — 결과 공개·다시 그리기에 도장이 다시 붙지 않고, 다음 차수에서 걷힌다", () => {
    seedStore();
    const { container } = renderTable();
    pub('HINT_SCORED', { seat: 1, text: '여름', temp: 58, count: 1 });
    expect(container.querySelector('.wt-pass-stamp')).toBeNull();
    expect(container.querySelector('.wt-attempt-now')).not.toHaveClass('wt-attempt-passed');
    pub('HINT_SCORED', { seat: 1, text: '갈매기', temp: 71, count: 2 });
    const stamp = container.querySelector('.wt-pass-stamp');
    expect(stamp).toHaveTextContent('통과!');
    expect(stamp).toHaveAttribute('aria-hidden', 'true');
    expect(stamp?.closest('.wt-round-now')).not.toBeNull();
    expect(container.querySelector('.wt-attempt-now')).toHaveClass('wt-attempt-passed');
    // 차수 공개·추리·결과를 지나도 같은 도장 요소 그대로다(연출이 처음부터 다시 돌지 않는다)
    pub('HINT_REVEALED', { attempt: 1, text: '갈매기', temp: 71, floor: 70, floorMet: true });
    pub('GUESS_PHASE_STARTED', { attempt: 1, seats: [0, 2, 3], remainingMs: 30_000 });
    pub('GUESSES_REVEALED', { attempt: 1, setterSeat: 1, setterGain: 1, guessGain: 0, guesses: [], scores: [], remainingMs: 8_000 });
    expect(container.querySelector('.wt-pass-stamp')).toBe(stamp);
    // 다음 차수 — 도장은 걷히고, 지난 차수 알약은 통과색으로 남는다. 새 차수 알약이 한 번 튄다
    pub('HINT_PHASE_STARTED', { turnNo: 1, attempt: 2, remainingMs: 90_000 });
    expect(container.querySelector('.wt-pass-stamp')).toBeNull();
    const pills = container.querySelectorAll('.wt-attempt');
    expect(pills[0]).toHaveClass('wt-attempt-done', 'wt-attempt-passed');
    expect(pills[1]).toHaveClass('wt-attempt-now', 'wt-attempt-fresh');
    expect(pills[1]).not.toHaveClass('wt-attempt-passed');
  });

  it('통과한 판에 다시 붙으면 도장은 없고 알약의 통과색만 남는다', () => {
    seedStore({ phase: 'GUESS', hints: [H('갈매기', 71)], revealed: [{ attempt: 1, text: '갈매기', temp: 71, floor: 70, floorMet: true }] });
    const { container } = renderTable();
    expect(container.querySelector('.wt-pass-stamp')).toBeNull();
    expect(container.querySelector('.wt-attempt-now')).toHaveClass('wt-attempt-passed');
    expect(container.querySelector('.wt-attempt-fresh')).toBeNull();
  });

  // ── 걸린 점수·라운드 배수 ──
  it('걸린 점수 — 알약마다 정답 점수(4·4·3·3·2, D-367)·출제 차수 점수(1·1·2·2·3, D-334) × 라운드, 2라운드부터 머리 줄 ×N 과 출제자 안내. 마지막 차수 알약은 "마지막"', () => {
    seedStore({ round: 2, setterSeat: 0, attempt: 5 }, mine({ answer: '바다' }));
    const { container } = renderTable();
    const pills = screen.getByRole('list', { name: '차수 5 / 5' });
    expect(within(pills).getAllByLabelText('아무도 못 맞히면 출제자 2점')).toHaveLength(2); // 1·2차
    expect(within(pills).getAllByLabelText('아무도 못 맞히면 출제자 4점')).toHaveLength(2); // 3·4차
    expect(within(pills).getByLabelText('아무도 못 맞히면 출제자 6점')).toHaveTextContent('출제+6');
    // 맞히면 받는 점수 — 2라운드라 4·4·3·3·2 × 2
    expect(within(pills).getAllByLabelText('맞히면 8점')).toHaveLength(2); // 1·2차
    expect(within(pills).getAllByLabelText('맞히면 6점')).toHaveLength(2); // 3·4차
    expect(within(pills).getByLabelText('맞히면 4점')).toHaveTextContent('정답+4');
    expect(container.querySelector('.wt-attempt-last')).toHaveTextContent('마지막88°정답+4출제+6');
    expect(screen.getByLabelText('2라운드, 모두 2라운드, 점수 2배')).toHaveTextContent('2/2 라운드×2');
    expect(screen.getByRole('region', { name: '내 문제' })).toHaveTextContent('아무도 못 맞히면 +6점');
  });

  it('1라운드에는 배수 표시가 없다', () => {
    seedStore();
    const { container } = renderTable();
    expect(container.querySelector('.wt-mult')).toBeNull();
    expect(container.querySelector('.wt-attempt-last')).toBeNull();
    expect(screen.getByLabelText('1라운드, 모두 2라운드')).toBeInTheDocument();
  });

  it('2라운드 시작 — "점수 2배!" 띠. 이 세션이 라운드 시작을 봤으면 한 번 튀고, 다시 붙은 판은 서 있기만 한다. 첫 출제가 시작되면 걷힌다', () => {
    seedStore({ phase: 'TURN_END', turnNo: 4 });
    const view = renderTable();
    expect(view.container.querySelector('.wt-round-banner')).toBeNull();
    pub('WORD_SELECT_STARTED', { round: 2, remainingMs: 20_000 });
    const banner = view.container.querySelector('.wt-round-banner');
    expect(banner).toHaveTextContent('2라운드');
    expect(banner).toHaveTextContent('점수 2배!');
    expect(banner).toHaveClass('wt-round-banner-fresh');
    pub('TURN_STARTED', { turnNo: 5, round: 2, setterSeat: 1 });
    pub('HINT_PHASE_STARTED', { turnNo: 5, attempt: 1, remainingMs: 90_000 });
    expect(view.container.querySelector('.wt-round-banner')).toBeNull();
    view.unmount();
    seedStore({ ...SELECTING, round: 2 }, mine({ chosen: -1 }));
    const again = renderTable();
    expect(again.container.querySelector('.wt-round-banner')).not.toHaveClass('wt-round-banner-fresh');
    again.unmount();
    // 1라운드의 낱말 고르기에는 띠가 없다
    seedStore(SELECTING, mine({ chosen: -1 }));
    expect(renderTable().container.querySelector('.wt-round-banner')).toBeNull();
  });

  // ── 출제자 득점 ──
  it('아무도 못 맞혀 출제자가 점수를 얻으면 결과 칸이 따뜻한 바탕, 출제자 좌석의 +N 이 크게', () => {
    seedStore({ phase: 'GUESS', attempt: 3 });
    const { container } = renderTable();
    pub('GUESSES_REVEALED', {
      attempt: 3,
      setterSeat: 1,
      setterGain: 3,
      guessGain: 0,
      guesses: [{ seat: 0, text: '항구', pass: false, correct: false, masked: false }],
      scores: [{ seat: 1, delta: 3, total: 3 }],
      remainingMs: 8_000,
    });
    expect(screen.getByRole('region', { name: '3차 결과' })).toHaveClass('wt-result-setter');
    expect(container.querySelector('[data-seat="1"] .wt-seat-delta')).toHaveClass('wt-seat-delta-big');
  });

  it('누가 맞혔으면 결과 칸은 정답 모습 그대로 — 맞힌 사람의 +N 은 보통 크기', () => {
    seedStore({ phase: 'GUESS' });
    const { container } = renderTable();
    pub('GUESSES_REVEALED', {
      attempt: 1,
      setterSeat: 1,
      setterGain: 0,
      guessGain: 4,
      guesses: [{ seat: 2, text: '바다', pass: false, correct: true, masked: false }],
      scores: [{ seat: 2, delta: 4, total: 4 }],
      remainingMs: 8_000,
    });
    expect(screen.getByRole('region', { name: '1차 결과' })).not.toHaveClass('wt-result-setter');
    expect(container.querySelector('[data-seat="2"] .wt-seat-delta')).not.toHaveClass('wt-seat-delta-big');
  });

  // ── 마지막 3초 ──
  it('마지막 3초 — 내가 추리할 때 머리 줄 시계와 입력란 곁 시계가 커진다(판 위에 큰 숫자를 띄우지 않는다). 남의 일에는 그대로', () => {
    seedStore({ phase: 'GUESS', phaseRemainingMs: 4_200 });
    const { container } = renderTable();
    const head = screen.getByRole('timer');
    const inline = () => container.querySelector('.wt-guess .wt-inline-clock');
    expect(head).not.toHaveClass('wt-clock-final');
    pass(1_500);
    expect(head).toHaveClass('wt-clock-final');
    expect(inline()).toHaveClass('wt-inline-clock-final');
    expect(inline()).toHaveTextContent('3');
    pass(2_000);
    expect(head).toHaveClass('wt-clock-final', 'wt-clock-final-last');
    expect(inline()).toHaveClass('wt-inline-clock-last');
    // 무대에 덮는 숫자는 없다 — 입력란은 그대로 보인다
    expect(container.querySelector('.wt-final')).toBeNull();
    expect(screen.getByRole('textbox', { name: '정답 낱말' })).toBeInTheDocument();
  });

  it('마지막 3초 — 기다리는 사람(힌트 단계의 추리자)의 시계는 커지지 않는다', () => {
    seedStore({ phaseRemainingMs: 2_500 });
    renderTable();
    pass(500);
    expect(screen.getByRole('timer')).toHaveClass('wt-clock-warn');
    expect(screen.getByRole('timer')).not.toHaveClass('wt-clock-final');
  });
});

describe('HintBoard 연출 (D-328)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const props: React.ComponentProps<typeof HintBoard> = {
    phase: 'HINT',
    attempt: 1,
    floors: [60, 65, 70, 75, 80],
    hints: [],
    revealed: [],
    maxHints: 10,
    setterName: '나래',
    freshText: null,
    freshSeq: 0,
  };

  it("아깝게 못 넘긴 힌트(기준 −5° 이상)에는 '거의!' — 넘긴 줄은 '통과', 먼 줄은 딱지 없음", () => {
    render(<HintBoard {...props} hints={[H('여름', 54), H('모래', 55), H('파도', 59), H('갈매기', 60)]} />);
    const row = (text: string) => screen.getByText(text).closest('li')!;
    expect(within(row('여름')).queryByText('거의!')).toBeNull();
    expect(within(row('모래')).getByText('거의!')).toHaveClass('wt-hint-near');
    expect(within(row('파도')).getByLabelText('기준 60도에 아깝게 못 미침')).toBeInTheDocument();
    expect(within(row('갈매기')).getByText('통과')).toBeInTheDocument();
    expect(within(row('갈매기')).queryByText('거의!')).toBeNull();
  });

  it('채점이 4초를 넘으면 문구가 "조금 늦어요"로 바뀐다', () => {
    render(<HintBoard {...props} hints={[{ text: '짠맛', attempt: 1, status: 'PENDING', temp: -1 }]} />);
    expect(screen.getByRole('status')).toHaveTextContent('채점 중…');
    act(() => {
      vi.advanceTimersByTime(SLOW_SCORING_MS);
    });
    expect(screen.getByRole('status')).toHaveTextContent('채점이 조금 늦어요…');
  });

  it("도장은 방금 넘긴 차수 칸에만 — 지난 차수·넘기지 않은 판에는 없다", () => {
    const hints = [H('갈매기', 61), H('모래', 40, 2)];
    const { container, rerender } = render(<HintBoard {...props} attempt={2} hints={hints} freshPass={1} />);
    expect(container.querySelector('.wt-pass-stamp')).toBeNull();
    rerender(<HintBoard {...props} attempt={2} hints={hints} freshPass={2} />);
    expect(container.querySelector('.wt-round-now .wt-pass-stamp')).not.toBeNull();
  });
});

describe('판 끝 연출 (D-328)', () => {
  const result: MatchResult = {
    endReason: 'FINISHED',
    draw: false,
    standings: [
      { seat: 0, rank: 2, total: 4, setterPoints: 3, guessPoints: 1, out: false },
      { seat: 1, rank: 1, total: 8, setterPoints: 5, guessPoints: 3, out: false },
      { seat: 2, rank: 3, total: 0, setterPoints: 0, guessPoints: 0, out: true },
    ],
  };
  const nameOf = (s: number) => ['가람', '나래', '다온'][s];

  it('순위 줄마다 차례(--wt-i)와 수은주 비율(1위 = 가득) — 지켜본 판만 들어오는 연출이 걸린다', () => {
    const { container, rerender } = render(<WordTempMatchEnd result={result} history={[]} mySeat={0} nameOf={nameOf} fresh />);
    expect(container.querySelector('.wt-end')).toHaveClass('wt-end-fresh');
    const rows = [...container.querySelectorAll<HTMLElement>('.wt-end-row')];
    expect(rows.map((r) => r.style.getPropertyValue('--wt-i'))).toEqual(['0', '1', '2']);
    expect(rows.map((r) => r.style.getPropertyValue('--wt-share'))).toEqual(['1', '0.5', '0']);
    expect(rows[0]).toHaveClass('wt-end-first');
    expect(rows[0].querySelector('.wt-end-fill')).toHaveAttribute('aria-hidden', 'true');
    rerender(<WordTempMatchEnd result={result} history={[]} mySeat={0} nameOf={nameOf} />);
    expect(container.querySelector('.wt-end')).not.toHaveClass('wt-end-fresh');
  });

  it('스토어 — 판 끝을 이벤트로 받았을 때만 freshEnd, 다시 받은 결과는 아니다', () => {
    seedStore({ phase: 'TURN_END' });
    act(() => void wordTempRoomSink.applyEvent({ type: 'MATCH_ENDED', payload: { result } }));
    expect(st().freshEnd).toBe(true);
    seedStore({ phase: 'FINISHED', result });
    expect(st().freshEnd).toBe(false);
  });
});

describe('낱말 온도 연출 CSS (D-328)', () => {
  const css = wordtempCssSource;
  const responsive = responsiveCssSource;
  const fx = css.slice(css.indexOf('D-328')).replace(/\/\*[\s\S]*?\*\//g, '');

  it('새 연출은 전부 .wt-anim 아래에서만 움직이고, 움직이는 것은 transform·opacity 뿐이다', () => {
    const animated = [...fx.matchAll(/([^{}]+)\{[^{}]*animation:[^{}]*\}/g)].map((m) => m[1].trim());
    expect(animated.length).toBeGreaterThan(8);
    for (const selector of animated) expect(selector, selector).toMatch(/^\.wt-anim /);
    const frames = [...fx.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g)].map((m) => m[1]);
    expect(frames.length).toBeGreaterThan(6);
    for (const body of frames) {
      const props = [...body.matchAll(/^\s+([a-z-]+):/gm)].map((m) => m[1]);
      expect(props.every((p) => p === 'transform' || p === 'opacity'), body).toBe(true);
    }
  });

  it('답 줄 뒤집힘의 간격은 소리(temp.flip)와 같은 90ms, 판 끝 줄은 80ms 간격', () => {
    expect(css).toMatch(/animation-delay: calc\(var\(--wt-i\) \* 90ms\)/);
    expect(fx).toMatch(/animation-delay: calc\(var\(--wt-i\) \* 80ms\)/);
  });

  it("도장은 기본이 투명·눌림 통과이고, 동작 줄이기와 그 짝(motion-off) 양쪽에서 그리지 않는다", () => {
    const stamp = fx.match(/\.wt-pass-stamp \{([^}]*)\}/)![1];
    expect(stamp).toMatch(/opacity: 0/);
    expect(stamp).toMatch(/pointer-events: none/);
    expect(responsive).toMatch(/:root:not\(\.motion-forced\) \.wt-pass-stamp \{\s*display: none/);
    expect(responsive).toMatch(/:root\.motion-off \.wt-pass-stamp \{\s*display: none/);
  });

  it('넓은 화면 격자 — 무대의 새 직계 자식(라운드 띠)에 칸을 정해 줬다', () => {
    expect(responsive).toMatch(/\.wt-stage > \.wt-round-banner,/);
  });
});
