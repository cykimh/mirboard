import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/features/auth/authStore';
import { resetFinalCount } from '@/components/game/FinalCount';
import { MATCH_END_BACK, MATCH_END_EXIT } from '@/components/game/matchEnd';
import type { MatchResult } from '@/types/wordtemp';
import { TempGauge } from './wordTempArt';
import { floorStanding } from './wordTempMath';
import { WordTempMatchEnd, wordTempEndView, wordTempOutcomeCue } from './WordTempMatchEnd';
import { WordTempTable } from './WordTempTable';
import { wordTempRoomSink } from './wordTempRoomSink';
import { mine, seedStore } from './wordTempTestFixtures';

/** D-337 — 낱말 온도 손맛 2단계(온도 관·추리 메모·"방금" 줄·1인칭·판 끝 표). */

const sendAction = vi.fn((_: Record<string, unknown>) => true);
vi.mock('@/ws/useStompRoom', () => ({
  useStompRoom: () => ({
    connected: true,
    sendAction: (a: Record<string, unknown>) => sendAction(a),
    sendChat: vi.fn(),
    sendReaction: vi.fn(),
    sendVoice: vi.fn(),
    subscribeVoice: () => () => {},
    chatPanelOpenRef: { current: false },
    requestResync: vi.fn(),
  }),
}));

const PLAYERS = [10, 20, 30, 40];
const NAMES = { 10: '가람', 20: '나래', 30: '다온', 40: '봇 라온' };
const pub = (type: string, payload: unknown) => act(() => void wordTempRoomSink.applyEvent({ type, payload }));

function renderTable(props: Partial<React.ComponentProps<typeof WordTempTable>> = {}) {
  return render(
    <WordTempTable roomId="r1" playerIds={PLAYERS} myUserId={10} usernames={NAMES} botSeats={[3]} onExit={vi.fn()} {...props} />,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  sendAction.mockClear();
  useAuthStore.setState({ token: 't' } as never);
  resetFinalCount();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('온도 관 — 그 차수 기준과 견준 색', () => {
  it('floorStanding — 기준 미만 5° 안은 근접, 기준 이상은 통과', () => {
    expect([54, 55, 59, 60, 61].map((t) => floorStanding(t, 60))).toEqual(['below', 'near', 'near', 'pass', 'pass']);
  });

  it('힌트 줄의 온도계는 띠가 아니라 기준과 견준 클래스·이름을 쓴다(끓음은 그대로)', () => {
    const { container } = render(
      <>
        <TempGauge temp={58} floor={60} small vsFloor />
        <TempGauge temp={40} floor={60} small vsFloor />
        <TempGauge temp={62} floor={60} small vsFloor />
        <TempGauge temp={97} floor={60} small vsFloor />
        <TempGauge temp={58} floor={60} small />
      </>,
    );
    const gauges = [...container.querySelectorAll('.wt-gauge')];
    expect(gauges.map((g) => [...g.classList].find((c) => c.startsWith('wt-vs-')) ?? null)).toEqual([
      'wt-vs-near',
      'wt-vs-below',
      'wt-vs-pass',
      null,
      null,
    ]);
    expect(screen.getByRole('img', { name: '온도 58도, 기준에 근접(60도)' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '온도 97도, 거의 정답' })).toBeInTheDocument();
  });

  it('줄마다 딱지 칸(통과·거의!)을 늘 두어 온도 관 길이가 같다 — 평소에는 [이상해요]가 줄에 없다', () => {
    seedStore({
      hintCount: 3,
      floors: [60, 65, 70, 75, 80],
      hints: [
        { text: '승리', attempt: 1, status: 'SCORED', temp: 40 },
        { text: '횟수세기', attempt: 1, status: 'SCORED', temp: 58 },
        { text: '방패연', attempt: 1, status: 'SCORED', temp: 62 },
      ],
    });
    renderTable();
    const board = screen.getByRole('region', { name: '힌트' });
    const rows = [...board.querySelectorAll('.wt-hint')];
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row.querySelector('.wt-hint-tags')).not.toBeNull();
    expect(within(board).queryByRole('button', { name: /온도가 이상해요/ })).not.toBeInTheDocument();
  });
});

describe('추리 메모 — 힌트 단계의 추리자 칸', () => {
  it('힌트 단계에 써 둔 낱말을 추리가 시작되면 그대로 이어받아 낼 수 있다', () => {
    seedStore({ hintCount: 1, hints: [{ text: '여름', attempt: 1, status: 'SCORED', temp: 58 }] });
    renderTable();
    const memo = screen.getByRole('region', { name: '추리 메모' });
    const input = within(memo).getByRole('textbox', { name: '정답 낱말' });
    fireEvent.change(input, { target: { value: '바다' } });
    // 힌트 단계에는 보낼 수 없다 — 까닭 한 줄, Enter 도 보내지 않는다
    expect(within(memo).getByRole('button', { name: '답 내기' })).toBeDisabled();
    expect(within(memo).getByRole('button', { name: '패스' })).toBeDisabled();
    expect(memo).toHaveTextContent('추리가 시작되면 낼 수 있어요');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(sendAction).not.toHaveBeenCalled();

    pub('HINT_SCORED', { seat: 1, text: '갈매기', temp: 71, count: 2 });
    pub('HINT_REVEALED', { attempt: 1, text: '갈매기', temp: 71, floor: 70, floorMet: true });
    pub('GUESS_PHASE_STARTED', { attempt: 1, remainingMs: 30_000, seats: [0, 2, 3] });
    const guess = screen.getByRole('region', { name: '정답 맞히기' });
    const same = within(guess).getByRole('textbox', { name: '정답 낱말' });
    expect(same).toBe(input);
    expect(same).toHaveValue('바다');
    fireEvent.click(within(guess).getByRole('button', { name: '답 내기' }));
    expect(sendAction).toHaveBeenLastCalledWith({ '@action': 'SUBMIT_GUESS', turnNo: 1, attempt: 1, text: '바다' });
  });

  it('출제자·관전자에게는 메모가 없다', () => {
    seedStore({ setterSeat: 0 }, mine({ answer: '바다' }));
    const { unmount } = renderTable();
    expect(screen.queryByRole('region', { name: '추리 메모' })).not.toBeInTheDocument();
    unmount();
    seedStore({}, null, -1);
    renderTable({ spectator: true, myUserId: 99 });
    expect(screen.queryByRole('region', { name: '추리 메모' })).not.toBeInTheDocument();
  });
});

describe('출제자 입력란 밑 "방금" 한 줄', () => {
  it('방금 낸 힌트의 온도와 기준 견줌 — 채점 중이면 "채점 중…"', () => {
    seedStore(
      { setterSeat: 0, hintCount: 1, floors: [60, 65, 70, 75, 80], hints: [{ text: '승리', attempt: 1, status: 'SCORED', temp: 40 }] },
      mine({ answer: '제기차기' }),
    );
    renderTable();
    const panel = screen.getByRole('region', { name: '내 문제' });
    const latest = () => panel.querySelector('.wt-latest');
    expect(latest()).toHaveTextContent('방금승리40°못 미침');
    pub('HINT_SCORED', { seat: 0, text: '횟수세기', temp: 58, count: 2 });
    expect(latest()).toHaveTextContent('방금횟수세기58°거의!');
    expect(latest()).toHaveClass('wt-latest-near');
  });

  it('추리자 화면에는 없다', () => {
    seedStore({ hintCount: 1, hints: [{ text: '여름', attempt: 1, status: 'SCORED', temp: 58 }] });
    const { container } = renderTable();
    expect(container.querySelector('.wt-latest')).toBeNull();
  });
});

describe('1인칭 — 나를 남처럼 부르지 않는다', () => {
  it('아무도 못 맞혀 내가 출제 점수를 얻으면 "출제한 내가 +N점"', () => {
    seedStore(
      { phase: 'GUESS', setterSeat: 0, revealed: [{ attempt: 1, text: '갈매기', temp: 71, floor: 70, floorMet: true }] },
      mine({ answer: '바다' }),
    );
    renderTable();
    pub('GUESSES_REVEALED', {
      attempt: 1,
      setterSeat: 0,
      setterGain: 1,
      guesses: [{ seat: 1, text: '구름', pass: false, correct: false, masked: false }],
      scores: [{ seat: 0, delta: 1, total: 1 }],
      remainingMs: 5_000,
    });
    expect(within(screen.getByRole('region', { name: '1차 결과' })).getByRole('status')).toHaveTextContent(
      '아무도 못 맞혔어요 — 출제한 내가 +1점',
    );
  });

  it('차례 끝 — 다음 출제자가 나면 "다음은 내 차례!"', () => {
    seedStore({ phase: 'GUESS', setterSeat: 3, order: [3, 0, 1, 2], revealed: [{ attempt: 1, text: '갈매기', temp: 71, floor: 70, floorMet: true }] });
    renderTable();
    pub('TURN_ENDED', { turnNo: 1, answer: '동물원', hints: [], reason: 'SOLVED', totals: [], remainingMs: 10_000 });
    expect(screen.getByRole('region', { name: '차례 끝' })).toHaveTextContent('다음은 내 차례!');
  });
});

describe('판 끝 — D-336 표', () => {
  const result = (over: Partial<MatchResult> = {}): MatchResult => ({
    endReason: 'FINISHED',
    draw: false,
    standings: [
      { seat: 0, rank: 1, total: 4, setterPoints: 1, guessPoints: 3, out: false },
      { seat: 1, rank: 2, total: 1, setterPoints: 0, guessPoints: 1, out: false },
      { seat: 2, rank: 3, total: 0, setterPoints: 0, guessPoints: 0, out: true },
    ],
    ...over,
  });

  it('제목·승패음 — 1위 "1위!"·승리음, 2위 "2위"·조용한 마침음, 빠진 사람도 순위, 관전자 "판이 끝났어요"', () => {
    expect(wordTempEndView(result(), 0)).toMatchObject({ ranked: true, rank: 1, spectator: false });
    expect(wordTempOutcomeCue(result(), 0)).toBe('match.win');
    expect(wordTempOutcomeCue(result(), 1)).toBe('match.draw');
    expect(wordTempOutcomeCue(result(), 2)).toBe('match.draw');
    expect(wordTempOutcomeCue(result({ draw: true }), 0)).toBe('match.draw');
    expect(wordTempOutcomeCue(result(), -1)).toBeNull();
    const nameOf = (s: number) => ['가람', '나래', '다온'][s];
    const { rerender } = render(<WordTempMatchEnd result={result()} history={[]} mySeat={2} nameOf={nameOf} />);
    expect(screen.getByRole('heading')).toHaveTextContent('3위');
    rerender(<WordTempMatchEnd result={result()} history={[]} mySeat={-1} nameOf={nameOf} />);
    expect(screen.getByRole('heading')).toHaveTextContent('판이 끝났어요');
    rerender(<WordTempMatchEnd result={result({ draw: true })} history={[]} mySeat={0} nameOf={nameOf} />);
    expect(screen.getByRole('heading')).toHaveTextContent('비겼어요');
  });

  it('버튼은 [대기실로]·[나가기] — 순위 바로 아래, 낱말 돌아보기보다 먼저(휴대폰 첫 화면)', () => {
    const history = [
      { turnNo: 1, round: 1, setterSeat: 0, answer: '바다', revealed: [], solvers: [1], setterGain: 0, reason: 'SOLVED' as const },
    ];
    render(
      <WordTempMatchEnd result={result()} history={history} mySeat={0} nameOf={(s) => `#${s}`} onExit={vi.fn()} onBackToRoom={vi.fn()} />,
    );
    const end = screen.getByRole('status', { name: '판 결과' });
    const back = within(end).getByRole('button', { name: MATCH_END_BACK });
    expect(within(end).getByRole('button', { name: MATCH_END_EXIT })).toBeInTheDocument();
    const details = end.querySelector('.wt-end-history')!;
    // 버튼 줄이 돌아보기보다 앞(문서 순서)
    expect(back.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
