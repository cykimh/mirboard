import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserStats } from '@/api/users';
import { useCardAnimStore } from '@/features/theme/cardAnimStore';
import {
  MatchRatingCard,
  RATING_CARD_MS,
  RATING_MIN_DELAY_MS,
  tierRose,
  useMatchRatingChange,
} from './MatchRatingChange';

const { stats } = vi.hoisted(() => ({ stats: vi.fn() }));
vi.mock('@/api/users', () => ({ usersApi: { stats } }));
vi.mock('@/features/sound/tableSfx', () => ({ playTableSfx: vi.fn() }));

const ST = (rating: number, tier: UserStats['tier'], wins: number): UserStats =>
  ({
    userId: 1,
    username: '나래',
    winCount: 0,
    loseCount: 0,
    rating,
    tier,
    desertCount: 0,
    games: [{ gameType: 'ONE_CARD', rating, tier, winCount: wins, loseCount: 0, desertCount: 0 }],
  }) as UserStats;

type Props = Parameters<typeof useMatchRatingChange>[0];
const base: Props = { token: 't', userId: 1, username: '나래', status: 'IN_GAME', gameType: 'ONE_CARD', seated: true };

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('useMatchRatingChange (D-331)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    stats.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('판이 끝나 레이팅이 바뀌면 전후 값을 낸다', async () => {
    stats.mockResolvedValueOnce(ST(1012, 'MISSILE', 3));
    const { result, rerender } = renderHook((p: Props) => useMatchRatingChange(p), { initialProps: base });
    await flush();
    stats.mockResolvedValue(ST(1044, 'BRONZE_STAR', 4));
    rerender({ ...base, status: 'WAITING' });
    await act(async () => {
      vi.advanceTimersByTime(800);
    });
    await flush();
    // 첫 물음에 바뀐 값이 와도 결과 카드가 먼저 — 판이 끝난 때부터 RATING_MIN_DELAY_MS 전에는 띄우지 않는다.
    expect(result.current.change).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(RATING_MIN_DELAY_MS - 800);
    });
    expect(result.current.change).toEqual({ from: 1012, to: 1044, fromTier: 'MISSILE', toTier: 'BRONZE_STAR' });
    expect(tierRose(result.current.change!)).toBe(true);
  });

  it('늦게 알게 되면 기다리지 않고 바로 낸다', async () => {
    stats.mockResolvedValueOnce(ST(1012, 'MISSILE', 3));
    const { result, rerender } = renderHook((p: Props) => useMatchRatingChange(p), { initialProps: base });
    await flush();
    stats.mockResolvedValueOnce(ST(1012, 'MISSILE', 3)); // 800ms — 아직 기록 전
    stats.mockResolvedValueOnce(ST(1012, 'MISSILE', 3)); // 2000ms — 아직
    stats.mockResolvedValue(ST(1018, 'MISSILE', 4)); // 4000ms
    rerender({ ...base, status: 'WAITING' });
    await act(async () => {
      vi.advanceTimersByTime(4000);
    });
    await flush();
    expect(result.current.change).toEqual({ from: 1012, to: 1018, fromTier: 'MISSILE', toTier: 'MISSILE' });
  });

  it('기록이 없으면(강제 종료) 아무것도 없다', async () => {
    stats.mockResolvedValue(ST(1012, 'MISSILE', 3));
    const { result, rerender } = renderHook((p: Props) => useMatchRatingChange(p), { initialProps: base });
    await flush();
    rerender({ ...base, status: 'FINISHED' });
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    await flush();
    expect(result.current.change).toBeNull();
  });

  it('게스트·관전자는 묻지도 않는다', async () => {
    renderHook(() => useMatchRatingChange({ ...base, username: 'guest-abc' }));
    renderHook(() => useMatchRatingChange({ ...base, seated: false }));
    await flush();
    expect(stats).not.toHaveBeenCalled();
  });
});

describe('MatchRatingCard (D-331)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useCardAnimStore.setState({ enabled: false, forced: false });
  });
  afterEach(() => vi.useRealTimers());

  it('연출이 꺼져 있으면 바로 최종값 — 증감 칩, 계급 상승 문구, 시간이 지나면 닫힌다', () => {
    const onClose = vi.fn();
    render(<MatchRatingCard change={{ from: 1012, to: 1044, fromTier: 'MISSILE', toTier: 'BRONZE_STAR' }} onClose={onClose} />);
    expect(document.querySelector('.fx-rating-to')).toHaveTextContent('1044');
    expect(document.querySelector('.fx-rating-delta')).toHaveTextContent('+32');
    expect(screen.getByText(/계급 상승!/)).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(RATING_CARD_MS + 3000);
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('내려가면 − 칩, 축하 없음', () => {
    render(<MatchRatingCard change={{ from: 1044, to: 1038, fromTier: 'BRONZE_STAR', toTier: 'BRONZE_STAR' }} onClose={vi.fn()} />);
    expect(document.querySelector('.fx-rating-delta')).toHaveTextContent('−6');
    expect(screen.queryByText(/계급 상승!/)).toBeNull();
  });
});
