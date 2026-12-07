import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLL_ANIMATION_MS } from './DiceTray';
import { BEST_PICKS, BONUS_CHEER_DELAY_MS, SCORE_FLASH_MS, YachtTable, bestPicks } from './YachtTable';
import { YachtMatchEnd, yachtEndView, yachtOutcomeCue } from './YachtMatchEnd';
import { useYachtStore } from './yachtStore';
import { useAuthStore } from '@/features/auth/authStore';
import { useCardAnimStore } from '@/features/theme/cardAnimStore';
import { NOTICE_AUTO_CLOSE_MS } from '@/components/notice/FloatingNotice';
import { NOTICE_LAYER_ID } from '@/components/notice/noticeLayer';
import { MATCH_END_BACK, MATCH_END_EXIT } from '@/components/game/matchEnd';
import { responsiveCssSource } from '@/styles/cssSources';
import type { Dice, Held, MatchResult, YachtSeatView, YachtTableView } from '@/types/yacht';

/** D-340 — 얏추 손맛: 후보 점수는 착지 뒤에, 상단 보너스 축하음, 최고 후보 칩, 자동 기록 안내, 판 끝 제목·버튼·붙잡기·승패음. */
vi.mock('@/ws/useStompRoom', () => ({
  useStompRoom: () => ({
    connected: true,
    sendAction: vi.fn(),
    sendPreview: vi.fn(),
    sendChat: vi.fn(),
    sendReaction: vi.fn(),
    sendVoice: vi.fn(),
    subscribeVoice: () => () => {},
    chatPanelOpenRef: { current: false },
    requestResync: vi.fn(),
  }),
}));
vi.mock('@/features/sound/useSfx', () => ({
  isSfxMuted: () => true,
  getAudioCtx: () => null,
  useSfx: () => ({
    muted: false,
    toggleMute: vi.fn(),
    playChime: vi.fn(),
    playYacht: vi.fn(),
    playMade: vi.fn(),
    playRoll: vi.fn(),
    startShake: () => () => {},
  }),
}));
const playTableSfx = vi.fn();
vi.mock('@/features/sound/tableSfx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/sound/tableSfx')>();
  return { ...actual, playTableSfx: (cue: string, opts?: unknown) => playTableSfx(cue, opts) };
});
vi.mock('@/api/users', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/users')>();
  return { ...actual, usersApi: { ...actual.usersApi, stats: () => Promise.resolve({ games: [] }) } };
});

const NONE: Held = [false, false, false, false, false];
const seat = (n: number, over: Partial<YachtSeatView> = {}): YachtSeatView => ({
  seat: n,
  scores: {},
  upperSubtotal: 0,
  bonus: 0,
  total: 0,
  deserted: false,
  ...over,
});

function seed(over: Partial<YachtTableView> = {}) {
  const t: YachtTableView = {
    phase: 'PLAYING',
    seats: [seat(0), seat(1)],
    round: 1,
    turnSeat: 0,
    dice: null,
    held: NONE,
    rolls: 0,
    candidates: {},
    turnRemainingMs: null,
    result: null,
    ...over,
  };
  act(() => {
    useYachtStore.getState().reset('r-1');
    useYachtStore.getState().applySnapshot({
      roomId: 'r-1',
      phase: t.phase,
      eventSeq: 1,
      tableView: t,
      privateHand: null,
      disconnectedSeats: [],
    });
  });
}

const renderTable = (props: Partial<Parameters<typeof YachtTable>[0]> = {}) =>
  render(
    <YachtTable
      roomId="r-1"
      playerIds={[10, 20]}
      myUserId={10}
      usernames={{ 10: '민지', 20: '준호' }}
      onExit={vi.fn()}
      {...props}
    />,
  );

const event = (type: string, payload: unknown) =>
  act(() => {
    useYachtStore.getState().applyEvent({ type, seq: 9, payload });
  });
const rolled = (dice: Dice, candidates: Record<string, number>, rolls = 1) =>
  event('DICE_ROLLED', { seat: 0, dice, held: NONE, rolls, candidates });
const scored = (seatNo: number, category: string, points: number, over: Record<string, unknown> = {}) =>
  event('SCORED', { seat: seatNo, category, points, upperSubtotal: 0, bonus: 0, total: points, auto: false, ...over });
const pass = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const cues = () => playTableSfx.mock.calls.map(([c]) => c);
const pickButton = () => screen.queryByRole('button', { name: '풀 하우스에 19점 기록' });

beforeEach(() => {
  playTableSfx.mockClear();
  useAuthStore.setState({ token: 't' } as never);
  useCardAnimStore.setState({ enabled: true });
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('후보 점수는 주사위가 멈춘 뒤에 (D-340)', () => {
  it('굴림이 오면 연출 길이(ROLL_ANIMATION_MS) 동안은 후보도 기록 버튼도 없고, 멈추면 뜬다', () => {
    seed();
    renderTable();
    rolled([3, 3, 3, 5, 5], { FULL_HOUSE: 19, YACHT: 0 });
    expect(pickButton()).toBeNull();
    expect(document.querySelector('.yt-pick')).toBeNull();
    pass(ROLL_ANIMATION_MS - 1);
    expect(pickButton()).toBeNull();
    pass(1);
    expect(pickButton()).not.toBeNull();
  });

  it('다음 굴림이 오면 다시 숨었다가 그 굴림이 멈출 때 뜬다', () => {
    seed();
    renderTable();
    rolled([3, 3, 3, 5, 5], { FULL_HOUSE: 19 });
    pass(ROLL_ANIMATION_MS);
    expect(pickButton()).not.toBeNull();
    rolled([3, 3, 3, 5, 5], { FULL_HOUSE: 19 }, 2);
    expect(pickButton()).toBeNull();
    pass(ROLL_ANIMATION_MS);
    expect(pickButton()).not.toBeNull();
  });

  it('연출을 끈 화면은 바로, 스냅샷(다시 받기)은 굴림이 아니라 바로 보인다', () => {
    useCardAnimStore.setState({ enabled: false });
    seed();
    renderTable();
    rolled([3, 3, 3, 5, 5], { FULL_HOUSE: 19 });
    expect(pickButton()).not.toBeNull();
    useCardAnimStore.setState({ enabled: true });
    seed({ dice: [3, 3, 3, 5, 5], rolls: 1, candidates: { FULL_HOUSE: 19 } });
    expect(pickButton()).not.toBeNull();
  });
});

describe('최고 후보 칩 (D-340)', () => {
  it('점수가 가장 높은 칸 둘(0점 제외), 같은 점수는 아래 칸 먼저', () => {
    expect(bestPicks({ ONES: 3, CHOICE: 19, FULL_HOUSE: 19, YACHT: 0, SIXES: 12 })).toEqual([
      { category: 'FULL_HOUSE', points: 19 },
      { category: 'CHOICE', points: 19 },
    ]);
    expect(bestPicks({ YACHT: 0, ONES: 0 })).toEqual([]);
    expect(BEST_PICKS).toBe(2);
  });

  it('내 차례에 멈춘 굴림의 최고 칸을 판 아래에서 바로 적는다 — 자리는 늘 있고 칩은 착지 뒤에만', () => {
    seed();
    const { container } = renderTable();
    const row = container.querySelector('.yt-felt .yt-best');
    expect(row).not.toBeNull();
    expect(row!.children).toHaveLength(0);
    rolled([2, 2, 5, 5, 5], { TWOS: 4, FIVES: 15, CHOICE: 19, FULL_HOUSE: 19, YACHT: 0 });
    expect(row!.children).toHaveLength(0);
    pass(ROLL_ANIMATION_MS);
    const picks = [...row!.querySelectorAll('button')];
    expect(picks.map((b) => b.getAttribute('aria-label'))).toEqual([
      '최고 후보 풀 하우스 19점 기록',
      '최고 후보 초이스 19점 기록',
    ]);
    act(() => picks[0].click());
    expect(useYachtStore.getState().lastSent?.action).toEqual({ '@action': 'SCORE', category: 'FULL_HOUSE' });
  });

  it('관전자에게는 자리도 없고, 넓은 화면(D-291 2단)에서는 숨긴다', () => {
    seed({ dice: [3, 3, 3, 5, 5], rolls: 1, candidates: { FULL_HOUSE: 19 } });
    const { container } = renderTable({ spectator: true, myUserId: 99 });
    expect(container.querySelector('.yt-best')).toBeNull();
    const wide = responsiveCssSource.slice(responsiveCssSource.indexOf('@media (min-width: 1024px)'));
    expect(wide).toMatch(/\.yt-table \.yt-best\s*\{\s*display: none;/);
  });
});

describe('상단 보너스 축하음 (D-340)', () => {
  it('내 기록으로 보너스가 처음 붙으면 도장 박자에 우선권 축하음 한 번', () => {
    seed({ seats: [seat(0, { upperSubtotal: 57, total: 57 }), seat(1)], dice: [6, 6, 1, 2, 3], rolls: 1, candidates: { SIXES: 12 } });
    renderTable();
    scored(0, 'SIXES', 12, { upperSubtotal: 69, bonus: 35, total: 104 });
    const bonus = playTableSfx.mock.calls.filter(([c]) => c === 'score.bonus');
    expect(bonus).toEqual([['score.bonus', { priority: true, delaySec: BONUS_CHEER_DELAY_MS / 1000 }]]);
  });

  it('남의 보너스·이미 있던 보너스에는 없다', () => {
    seed({ seats: [seat(0, { upperSubtotal: 69, bonus: 35 }), seat(1, { upperSubtotal: 57 })], turnSeat: 1 });
    renderTable();
    scored(1, 'SIXES', 12, { upperSubtotal: 69, bonus: 35, total: 104 });
    scored(0, 'ONES', 3, { upperSubtotal: 72, bonus: 35, total: 107 });
    expect(cues()).not.toContain('score.bonus');
  });
});

describe('자동 기록 안내 (D-340)', () => {
  const layer = () => document.getElementById(NOTICE_LAYER_ID);

  it('내 차례가 시간 초과로 자동 기록되면 화면 위에 한 번 — 6초 뒤 닫힌다(벌칙 없음 문구)', () => {
    seed({ dice: [1, 2, 3, 4, 6], rolls: 1, candidates: { CHOICE: 16 } });
    renderTable();
    scored(0, 'CHOICE', 16, { auto: true });
    const notice = layer()!.querySelector('[data-floating-notice="warning"]');
    expect(notice).toHaveTextContent('시간이 지나 자동으로 초이스 칸에 기록했어요');
    expect(notice?.textContent).not.toContain('한 번 더');
    pass(NOTICE_AUTO_CLOSE_MS);
    expect(layer()?.querySelector('[data-floating-notice="warning"]') ?? null).toBeNull();
  });

  it('남의 자동 기록·내가 고른 기록·스냅샷에는 없다', () => {
    seed({ turnSeat: 1 });
    renderTable();
    scored(1, 'CHOICE', 16, { auto: true });
    scored(0, 'CHOICE', 16);
    seed();
    expect(layer()?.querySelector('[data-floating-notice="warning"]') ?? null).toBeNull();
  });
});

describe('판 끝 (D-340)', () => {
  const two = (a: number, b: number): MatchResult => ({
    reason: 'FINISHED',
    placements: [
      { seat: 0, rank: a >= b ? 1 : 2, total: a, deserted: false },
      { seat: 1, rank: b >= a ? 1 : 2, total: b, deserted: false },
    ],
  });
  const three: MatchResult = {
    reason: 'FINISHED',
    placements: [
      { seat: 1, rank: 1, total: 200, deserted: false },
      { seat: 0, rank: 2, total: 180, deserted: false },
      { seat: 2, rank: 3, total: 10, deserted: true },
    ],
  };

  it('2인은 1:1 승패, 같은 점수면 비김, 3인 이상은 순위전, 탈주는 순위 밖, 앉지 않았으면 관전자', () => {
    expect(yachtEndView(two(200, 150), 0)).toMatchObject({ ranked: false, won: true, draw: false });
    expect(yachtEndView(two(150, 200), 0)).toMatchObject({ ranked: false, won: false });
    expect(yachtEndView(two(180, 180), 0)).toMatchObject({ draw: true });
    expect(yachtEndView(three, 0)).toMatchObject({ ranked: true, rank: 2 });
    expect(yachtEndView(three, 2)).toMatchObject({ ranked: true, rank: null });
    expect(yachtEndView(three, -1).spectator).toBe(true);
  });

  it('승패음 — 이김·짐·비김, 순위전 2위 이하·관전자는 마침음, 혼자 판은 새 기록이면 이김음', () => {
    expect(yachtOutcomeCue(two(200, 150), 0, false)).toBe('match.win');
    expect(yachtOutcomeCue(two(150, 200), 0, false)).toBe('match.lose');
    expect(yachtOutcomeCue(two(180, 180), 0, false)).toBe('match.draw');
    expect(yachtOutcomeCue(three, 1, false)).toBe('match.win');
    expect(yachtOutcomeCue(three, 0, false)).toBe('match.draw');
    expect(yachtOutcomeCue(three, -1, false)).toBe('match.draw');
    const solo: MatchResult = { reason: 'FINISHED', placements: [{ seat: 0, rank: 1, total: 200, deserted: false }] };
    expect(yachtOutcomeCue(solo, 0, true)).toBe('match.win');
    expect(yachtOutcomeCue(solo, 0, false)).toBe('match.draw');
  });

  it('제목은 공용 표, 혼자 판은 총점 — 버튼은 [대기실로]·[나가기]', () => {
    const { rerender } = render(<YachtMatchEnd result={two(200, 150)} mySeat={0} nameOf={String} onExit={vi.fn()} onBackToRoom={vi.fn()} />);
    expect(screen.getByRole('heading')).toHaveTextContent('이겼어요!');
    expect(screen.getByRole('button', { name: MATCH_END_BACK })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: MATCH_END_EXIT })).toBeInTheDocument();
    rerender(<YachtMatchEnd result={three} mySeat={0} nameOf={String} />);
    expect(screen.getByRole('heading')).toHaveTextContent('2위');
    rerender(<YachtMatchEnd result={two(150, 200)} mySeat={-1} nameOf={String} />);
    expect(screen.getByRole('heading')).toHaveTextContent('판이 끝났어요');
    rerender(
      <YachtMatchEnd result={{ reason: 'FINISHED', placements: [{ seat: 0, rank: 1, total: 210, deserted: false }] }} mySeat={0} nameOf={String} />,
    );
    expect(screen.getByRole('heading')).toHaveTextContent('총점 210점');
  });

  it('마지막 기록 바로 뒤의 결과는 기록 연출이 끝날 때까지 붙잡았다가 카드와 승패음을 함께 낸다', () => {
    seed({ round: 12, dice: [6, 6, 6, 6, 6], rolls: 1, candidates: { YACHT: 50 } });
    const { container } = renderTable();
    scored(0, 'YACHT', 50);
    event('MATCH_ENDED', two(250, 150));
    expect(container.querySelector('.yt-end')).toBeNull();
    expect(cues()).not.toContain('match.win');
    pass(SCORE_FLASH_MS - 1);
    expect(container.querySelector('.yt-end')).toBeNull();
    pass(1);
    expect(container.querySelector('.yt-end-title')).toHaveTextContent('이겼어요!');
    expect(cues().filter((c) => c.startsWith('match.'))).toEqual(['match.win']);
  });

  it('스냅샷으로 받은 결과는 바로 보이고 승패음은 없다', () => {
    seed({ phase: 'ENDED', turnSeat: -1, result: two(150, 200) });
    const { container } = renderTable();
    expect(container.querySelector('.yt-end-title')).toHaveTextContent('졌어요');
    pass(SCORE_FLASH_MS);
    expect(cues().filter((c) => c.startsWith('match.'))).toEqual([]);
  });

  it('[나가기]는 게임판 나가기 경로로 — 판이 끝났으니 묻지 않고 나간다', () => {
    const onExit = vi.fn();
    const confirm = vi.spyOn(window, 'confirm');
    seed({ phase: 'ENDED', turnSeat: -1, result: two(200, 150) });
    renderTable({ onExit });
    act(() => screen.getByRole('button', { name: MATCH_END_EXIT }).click());
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });
});
