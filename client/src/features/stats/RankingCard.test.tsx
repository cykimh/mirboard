import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RankingCard } from './RankingCard';
import { HUB_SCROLL } from '@/features/lobby/hubScroll';
import type { GameSummary } from '@/types/api';

const { ranking, rankingGames, stats } = vi.hoisted(() => ({ ranking: vi.fn(), rankingGames: vi.fn(), stats: vi.fn() }));
vi.mock('@/api/users', () => ({ RANKING_ALL: 'ALL', usersApi: { ranking, rankingGames, stats } }));

const game = (id: string, displayName: string): GameSummary => ({
  id,
  displayName,
  shortDescription: '',
  minPlayers: 2,
  maxPlayers: 8,
  status: 'AVAILABLE',
  supportedRoomOptions: [],
});

const entry = (userId: number, username: string, over: Record<string, unknown> = {}) => ({
  rank: 1,
  userId,
  username,
  rating: 1000,
  tier: 'MISSILE' as const,
  winCount: 1,
  loseCount: 0,
  desertCount: 0,
  winRate: 100,
  recent: 'W',
  ...over,
});

const CATALOG = [game('SKULL_KING', '스컬킹'), game('ONE_CARD', '원카드'), game('TICHU', '티츄')];

const select = () => screen.getByRole('combobox', { name: '랭킹 게임' }) as HTMLSelectElement;

describe('RankingCard (D-199·D-376 — 누적 랭킹, 전체·게임별)', () => {
  beforeEach(() => {
    rankingGames.mockReset();
    rankingGames.mockResolvedValue({ games: [] });
    ranking.mockReset();
    ranking.mockImplementation((_t: string, _l: number, gameType: string) =>
      Promise.resolve({
        gameType,
        entries:
          gameType === 'ALL'
            ? [entry(1, 'all_top', { winCount: 5, loseCount: 3, winRate: 63, recent: 'WLWWL' })]
            : [entry(2, `top_${gameType}`)],
      }),
    );
  });

  it('처음에는 "전체" 랭킹을 받는다 — 게임 탭은 없고 오른쪽 위 선택 상자다', async () => {
    render(<RankingCard token="tok" games={CATALOG} />);

    expect(await screen.findByText('all_top')).toBeTruthy();
    expect(select().value).toBe('ALL');
    expect(ranking).toHaveBeenCalledTimes(1);
    expect(ranking).toHaveBeenCalledWith('tok', 20, 'ALL');
    expect(screen.queryByRole('tab')).toBeNull();
    // D-306·D-376 — 설명은 "누적 전적" 한 마디(기간 문구 없음).
    expect(screen.getByText('누적 전적')).toBeTruthy();
    expect(screen.queryByText(/이번 달|올해/)).toBeNull();
    expect(screen.queryByText(/초기화/)).toBeNull();
  });

  it('게임을 고르면 그 게임 랭킹을 다시 받는다', async () => {
    render(<RankingCard token="tok" games={CATALOG} />);
    await screen.findByText('all_top');

    fireEvent.change(select(), { target: { value: 'TICHU' } });

    expect(await screen.findByText('top_TICHU')).toBeTruthy();
    expect(ranking).toHaveBeenLastCalledWith('tok', 20, 'TICHU');
    expect(screen.queryByText('all_top')).toBeNull();
  });

  it('선택지는 "전체" 다음에 많이 한 게임부터 — 판수 없는 게임은 카탈로그 순서로 뒤에 (D-160)', async () => {
    rankingGames.mockResolvedValue({ games: [{ gameType: 'TICHU', plays: 40 }, { gameType: 'ONE_CARD', plays: 12 }] });
    render(<RankingCard token="tok" games={CATALOG} />);

    await waitFor(() =>
      expect(Array.from(select().options).map((o) => o.textContent)).toEqual(['전체', '티츄', '원카드', '스컬킹']),
    );
    // 순서를 받아도 고른 것은 "전체" 그대로다.
    expect(select().value).toBe('ALL');
  });

  it('판수를 못 받으면 카탈로그 순서 그대로', async () => {
    rankingGames.mockRejectedValue(new Error('down'));
    render(<RankingCard token="tok" games={CATALOG} />);

    await screen.findByText('all_top');
    expect(Array.from(select().options).map((o) => o.textContent)).toEqual(['전체', '스컬킹', '원카드', '티츄']);
  });

  it('머리 줄은 등수·유저·전적·승률·최근 5경기 — "#"·계급 칸이 없다', async () => {
    render(<RankingCard token="tok" games={CATALOG} />);
    await screen.findByText('all_top');

    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toEqual(['등수', '유저', '전적', '승률', '최근 5경기', '탈주']);
    expect(screen.getByRole('columnheader', { name: '최근 5경기' })).toHaveAttribute(
      'title',
      '왼쪽이 오래된 경기, 오른쪽이 가장 최근 경기',
    );
  });

  it('계급 아이콘은 별명 왼쪽, 같은 칸 안에 있다 — 통합 계급이라 기준 게임을 밝히지 않는다(D-305)', async () => {
    render(<RankingCard token="tok" games={CATALOG} />);
    const name = await screen.findByText('all_top');

    const cell = name.closest('td')!;
    const icon = within(cell).getByRole('img', { name: '미사일' });
    expect(icon.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(name).toHaveAttribute('title', 'all_top');
  });

  it('승률과 최근 5경기 점(오래된 것 → 최근)을 그린다', async () => {
    render(<RankingCard token="tok" games={CATALOG} />);
    const row = (await screen.findByText('all_top')).closest('tr')!;

    expect(within(row).getByText('5승 3패')).toBeTruthy();
    expect(within(row).getByText('63%')).toBeTruthy();
    const dots = within(row).getByRole('img', { name: /최근 5경기\(왼쪽이 오래된 경기\): 승 패 승 승 패/ });
    expect(Array.from(dots.children).map((d) => d.getAttribute('data-result'))).toEqual(['W', 'L', 'W', 'W', 'L']);
  });

  it('다섯 판이 안 되면 왼쪽부터 채우고 빈 칸을 남긴다 — 승·패가 없으면 승률은 "-"', async () => {
    ranking.mockResolvedValue({
      gameType: 'ALL',
      entries: [entry(1, 'draw_only', { winCount: 0, loseCount: 0, winRate: null, recent: 'DW' })],
    });
    render(<RankingCard token="tok" games={CATALOG} />);
    const row = (await screen.findByText('draw_only')).closest('tr')!;

    expect(within(row).getByText('-')).toBeTruthy();
    const dots = within(row).getByRole('img', { name: /최근 2경기.*: 무 승/ });
    expect(Array.from(dots.children).map((d) => d.getAttribute('data-result'))).toEqual(['D', 'W', '', '', '']);
  });

  it('기록이 없으면 빈 안내', async () => {
    ranking.mockResolvedValue({ gameType: 'ALL', entries: [] });
    render(<RankingCard token="tok" games={CATALOG} />);

    expect(await screen.findByText('아직 기록이 없어요')).toBeTruthy();
  });

  it('받는 중·빈 목록·목록 모두 같은 고정 높이 스크롤 상자 안이다 — 카드 높이가 바뀌지 않는다', async () => {
    render(<RankingCard token="tok" games={[]} />);

    // 받는 중 — 카탈로그(게임 목록)가 아직 없어도 자리를 잡는다.
    const box = screen.getByTestId('ranking-scroll');
    expect(within(box).getByText('불러오는 중…')).toBeTruthy();
    for (const cls of ['h-[18.25rem]', ...HUB_SCROLL.split(' ')]) expect(box).toHaveClass(cls);
    expect(HUB_SCROLL).toContain('overflow-y-auto');
    expect(HUB_SCROLL).toContain('[scrollbar-width:thin]');

    await screen.findByText('all_top');
    expect(screen.getByTestId('ranking-scroll')).toBe(box);
    expect(within(box).getByRole('table')).toBeTruthy();
  });

  it('collapseEmpty(휴대폰 메인) — 받는 중·전체 기록 없음은 표 없이 한 줄, 기록이 오면 표가 된다 (D-393)', async () => {
    const { unmount } = render(<RankingCard token="tok" games={CATALOG} collapseEmpty />);
    const line = screen.getByTestId('ranking-empty');
    expect(within(line).getByRole('heading', { level: 2, name: '랭킹' })).toBeTruthy();
    expect(within(line).getByText('불러오는 중…')).toBeTruthy();
    expect(screen.queryByTestId('ranking-scroll')).toBeNull();
    expect(await screen.findByText('all_top')).toBeTruthy();
    expect(screen.queryByTestId('ranking-empty')).toBeNull();
    unmount();

    ranking.mockResolvedValue({ gameType: 'ALL', entries: [] });
    render(<RankingCard token="tok" games={CATALOG} collapseEmpty />);
    expect(await screen.findByText('아직 기록이 없어요')).toBeTruthy();
    expect(screen.getByTestId('ranking-empty')).toBeTruthy();
    expect(screen.queryByTestId('ranking-scroll')).toBeNull();
    expect(screen.getByRole('button', { name: '계급표' })).toBeTruthy();
  });

  it('collapseEmpty 여도 고른 게임만 비었으면 표 높이와 고르는 상자를 지킨다 (D-393)', async () => {
    render(<RankingCard token="tok" games={CATALOG} collapseEmpty />);
    await screen.findByText('all_top');
    ranking.mockResolvedValue({ gameType: 'TICHU', entries: [] });
    fireEvent.change(select(), { target: { value: 'TICHU' } });

    expect(await screen.findByText('아직 기록이 없어요')).toBeTruthy();
    expect(screen.getByTestId('ranking-scroll')).toBeTruthy();
    expect(select().value).toBe('TICHU');
  });

  it('내 줄은 강조하고 별명 옆에 "나" 칩을 단다 (D-361)', async () => {
    render(<RankingCard token="tok" games={CATALOG} myUserId={1} />);

    const row = (await screen.findByText('all_top')).closest('tr')!;
    expect(row).toHaveAttribute('data-me', 'true');
    expect(within(row).getByText('나')).toBeTruthy();
  });

  it('1~3등은 메달 띠, 그 밖은 맨 줄 — 남의 줄에는 "나" 칩이 없다 (D-361)', async () => {
    ranking.mockResolvedValue({
      gameType: 'ALL',
      entries: [1, 2, 3, 4].map((rank) => entry(10 + rank, `p${rank}`, { rank })),
    });
    render(<RankingCard token="tok" games={CATALOG} myUserId={1} />);
    await screen.findByText('p1');

    const medalOf = (name: string) => screen.getByText(name).closest('tr')!.getAttribute('data-medal');
    expect(['p1', 'p2', 'p3', 'p4'].map(medalOf)).toEqual(['1', '2', '3', null]);
    expect(screen.queryByText('나')).toBeNull();
  });

  it('최근 경기는 색이 아니라 모양으로 가른다 — 승 체크 원·패 빈 원·무 가로줄·빈 칸 점 (D-361)', async () => {
    ranking.mockResolvedValue({ gameType: 'ALL', entries: [entry(1, 'shapes', { recent: 'WLD' })] });
    render(<RankingCard token="tok" games={CATALOG} />);

    const row = (await screen.findByText('shapes')).closest('tr')!;
    const slots = Array.from(within(row).getByRole('img', { name: /최근 3경기/ }).children);
    const shape = (el: Element) =>
      Array.from(el.children)
        .map((c) => `${c.tagName}${c.getAttribute('fill') === 'none' ? '-' : ''}`)
        .join('+');
    expect(slots.map(shape)).toEqual(['circle+path-', 'circle-', 'path-', 'circle', 'circle']);
  });
});

/** D-266·D-305 — 머리 줄 [계급표]: 내 통합 계급을 강조한다(내 전적은 열 때 받는다). 어느 게임을 골라도 같다. */
describe('RankingCard — 계급표 (D-266·D-305)', () => {
  const rec = (gameType: string, w: number) => ({
    gameType,
    rating: 1000,
    tier: 'SILVER_MEDAL',
    winCount: w,
    loseCount: 0,
    desertCount: 0,
  });

  beforeEach(() => {
    rankingGames.mockReset();
    rankingGames.mockResolvedValue({ games: [] });
    ranking.mockReset();
    ranking.mockImplementation((_t: string, _l: number, gameType: string) =>
      Promise.resolve({ gameType, entries: [entry(9, 'someone')] }),
    );
    stats.mockReset();
    stats.mockResolvedValue({
      userId: 1,
      username: '철수',
      rating: 1215,
      tier: 'SILVER_MEDAL',
      games: [rec('TICHU', 9), rec('ONE_CARD', 2)],
    });
  });

  const current = () =>
    within(screen.getByRole('dialog', { name: '계급표' }))
      .getAllByRole('listitem')
      .filter((li) => li.getAttribute('aria-current') === 'true')
      .map((li) => li.getAttribute('data-tier'));

  it('선택 상자 옆 버튼으로 열고, 내 통합 계급과 레이팅을 보인다', async () => {
    render(<RankingCard token="tok" games={CATALOG} myUserId={1} />);
    await screen.findByText('someone');

    const button = screen.getByRole('button', { name: '계급표' });
    expect(button.parentElement).toBe(select().parentElement);
    fireEvent.click(button);

    expect(within(screen.getByRole('dialog')).getAllByRole('listitem')).toHaveLength(16);
    expect(stats).toHaveBeenCalledWith('tok', 1);
    await waitFor(() => expect(current()).toEqual(['SILVER_MEDAL']));
    expect(screen.getByRole('dialog')).toHaveTextContent('1215점');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('기준');
  });

  it('게임을 골라도 같은 통합 계급이다 — 안 해 본 게임이어도', async () => {
    render(<RankingCard token="tok" games={CATALOG} myUserId={1} />);
    await screen.findByText('someone');

    fireEvent.change(select(), { target: { value: 'SKULL_KING' } });
    fireEvent.click(screen.getByRole('button', { name: '계급표' }));
    await waitFor(() => expect(current()).toEqual(['SILVER_MEDAL']));
  });

  it('게스트는 강조하지 않는다', async () => {
    stats.mockResolvedValue({ userId: 1, username: 'guest-ab12cd34', rating: 1000, tier: 'MISSILE', games: [] });
    render(<RankingCard token="tok" games={CATALOG} myUserId={1} />);
    await screen.findByText('someone');

    fireEvent.click(screen.getByRole('button', { name: '계급표' }));
    await waitFor(() => expect(stats).toHaveBeenCalled());
    await waitFor(() => expect(current()).toEqual([]));
  });
});
