import { useEffect, useMemo, useState } from 'react';
import { RANKING_ALL, usersApi, type RankEntry, type UserStats } from '@/api/users';
import type { GameSummary } from '@/types/api';
import { TierBadge } from '@/components/TierBadge';
import { Card } from '@/components/ui/card';
import { HUB_SCROLL } from '@/features/lobby/hubScroll';
import { cn } from '@/lib/utils';
import { isGuestName } from './playerTiers';
import { TierTableButton } from './TierTableButton';

interface Props {
  token: string;
  /** 게임 선택지. 게임 이름을 클라에 박지 않는다(D-106). 순서는 많이 한 게임부터(D-160), 판수 없는 게임은 이 순서로 뒤에. */
  games: GameSummary[];
  myUserId?: number;
  /**
   * D-393 — 받는 중이거나 "전체"에 기록이 하나도 없으면 표 자리를 잡지 않고 한 줄로 줄인다(휴대폰 메인 — 맨 아래라 밀 카드가 없다).
   * 기록이 있는데 고른 게임만 비었으면 줄이지 않는다 — 고르는 상자가 손가락 밑에서 움직이지 않게.
   */
  collapseEmpty?: boolean;
}

const RECENT_SLOTS = 5;
const RESULT_WORD: Record<string, string> = { W: '승', L: '패', D: '무' };

/**
 * 최근 결과 다섯 칸. 왼쪽이 오래된 경기, 오른쪽이 가장 최근. D-361 — 색만으로 가르지 않고 **모양**으로: 승 = 체크가 든 채운 원,
 * 패 = 빈 원, 무 = 가로줄, 아직 없는 칸 = 작은 점(글자색 40% — 메달 띠 위에서도 보이게). 글자색(`currentColor`)으로 그리고 체크는 줄 바탕색(`--pip-in`)으로 파낸다.
 */
function RecentDots({ recent }: { recent: string }) {
  const results = recent.slice(-RECENT_SLOTS).split('').filter((c) => c in RESULT_WORD);
  const label =
    results.length === 0
      ? '최근 경기 없음'
      : `최근 ${results.length}경기(왼쪽이 오래된 경기): ${results.map((c) => RESULT_WORD[c]).join(' ')}`;
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex items-center gap-0.5 sm:gap-[3px]">
      {Array.from({ length: RECENT_SLOTS }, (_, i) => {
        const c = results[i];
        return (
          <svg key={i} aria-hidden data-result={c ?? ''} width="16" height="16" viewBox="0 0 16 16" className="block shrink-0">
            {c === 'W' && (
              <>
                <circle cx="8" cy="8" r="7" fill="currentColor" />
                <path
                  d="M4.6 8.3l2.3 2.3 4.5-4.8"
                  fill="none"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ stroke: 'var(--pip-in)' }}
                />
              </>
            )}
            {c === 'L' && <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" />}
            {c === 'D' && <path d="M4.5 8h7" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />}
            {c === undefined && <circle cx="8" cy="8" r="1.6" fill="currentColor" className="opacity-40" />}
          </svg>
        );
      })}
    </span>
  );
}

/** D-361 — 1~3등 메달 띠(금·은·동), 내 줄, 나머지(맨 줄). 줄 바탕·외곽선·체크 파냄 색을 변수로 정해 칸(td)이 같이 쓴다. */
function rowTone(rank: number, me: boolean): string {
  if (rank === 1) return '[--rk-bg:hsl(var(--medal-gold))] [--rk-line:hsl(var(--line))] [--pip-in:hsl(var(--medal-gold))] text-medal-foreground';
  if (rank === 2) return '[--rk-bg:hsl(var(--medal-silver))] [--rk-line:hsl(var(--line))] [--pip-in:hsl(var(--medal-silver))] text-medal-foreground';
  if (rank === 3) return '[--rk-bg:hsl(var(--medal-bronze))] [--rk-line:hsl(var(--line))] [--pip-in:hsl(var(--medal-bronze))] text-medal-foreground';
  if (me) return '[--rk-bg:hsl(var(--row))] [--rk-line:hsl(var(--line))] [--pip-in:hsl(var(--row))]';
  return '[--rk-bg:transparent] [--rk-line:transparent] [--pip-in:hsl(var(--card))]';
}

/** 줄의 칸 — 칸마다 위아래 외곽선, 양 끝 칸만 옆 외곽선·둥근 모서리(표 줄에는 모서리가 없다). */
const CELL = 'h-[46px] border-y-2 border-[color:var(--rk-line)] bg-[var(--rk-bg)] px-1 py-0 align-middle sm:px-1.5';
const CELL_FIRST = 'rounded-l-[14px] border-l-2 pl-1.5';
/**
 * 표가 좁을 때(휴대폰, 그리고 메인이 두 단이 되며 왼쪽 단이 좁은 lg 폭)는 승률을 전적 칸 아래에 붙이고 승률·탈주 칸을 뺀다 —
 * 별명이 잘리지 않게. 넓을 때(sm~lg 한 단, xl 두 단)만 칸을 다 보인다.
 */
const WIDE_COL = 'hidden sm:table-cell lg:hidden xl:table-cell';
const NARROW_LINE = 'block sm:hidden lg:block xl:hidden';
/** 좁을 때 마지막으로 보이는 칸(최근 5경기)의 오른쪽 끝. */
const NARROW_LAST = 'rounded-r-[14px] border-r-2 pr-2 sm:rounded-r-none sm:border-r-0 sm:pr-1.5 lg:rounded-r-[14px] lg:border-r-2 lg:pr-2 xl:rounded-r-none xl:border-r-0 xl:pr-1.5';

/**
 * D-199·D-376 — 랭킹(리셋 없는 누적 전적). 오른쪽 위에서 게임을 고른다 — 기본은 "전체"(모든 게임 합), 선택지는 많이 한 게임부터(D-160).
 * 순서는 서버가 정한다(누적 승수 → 승률 → 판수, 기간 없음). 계급은 통합 레이팅 것(D-305 — 어느 게임을 골라도 같다)이라 별명 왼쪽에 아이콘으로만 둔다.
 */
export function RankingCard({ token, games, myUserId, collapseEmpty = false }: Props) {
  const [gameType, setGameType] = useState<string>(RANKING_ALL);
  /** null = 아직 한 번도 못 받았다(받는 중). 게임을 바꾸는 동안에는 앞 목록을 그대로 둔다 — 깜빡이지 않게. */
  const [entries, setEntries] = useState<RankEntry[] | null>(null);
  /** 게임별 판수. null = 아직 받는 중(카탈로그 순서로 둔다). */
  const [plays, setPlays] = useState<Record<string, number> | null>(null);
  /** D-266 — 내 전적. 계급표를 열 때만 받는다(랭킹 20위 밖이어도 내 계급을 강조하게). */
  const [myStats, setMyStats] = useState<UserStats | null>(null);

  useEffect(() => {
    let cancelled = false;
    usersApi
      .rankingGames(token)
      .then((r) => {
        if (!cancelled) setPlays(Object.fromEntries(r.games.map((g) => [g.gameType, g.plays])));
      })
      .catch(() => {
        if (!cancelled) setPlays({});
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const ordered = useMemo(
    () =>
      plays === null
        ? games
        : games
            .map((g, i) => ({ g, i }))
            .sort((a, b) => (plays[b.g.id] ?? 0) - (plays[a.g.id] ?? 0) || a.i - b.i)
            .map(({ g }) => g),
    [games, plays],
  );

  useEffect(() => {
    let cancelled = false;
    usersApi
      .ranking(token, 20, gameType)
      .then((r) => {
        if (!cancelled) setEntries(r.entries);
      })
      .catch(() => {
        if (!cancelled) setEntries([]);
      });
    return () => {
      cancelled = true;
    };
  }, [token, gameType]);

  // D-266·D-305 — 계급표에서 강조할 내 계급(통합 계급, 게스트는 없음). 내 전적을 받기 전에는 목록 속 내 줄의 것으로.
  const myEntry = entries?.find((e) => e.userId === myUserId) ?? null;
  const myGuest = myStats ? isGuestName(myStats.username) : false;
  const myTier = myStats ? (myGuest ? null : (myStats.tier ?? null)) : (myEntry?.tier ?? null);
  const myRating = myStats ? (myGuest ? null : (myStats.rating ?? null)) : (myEntry?.rating ?? null);
  const loadMyStats = () => {
    if (myUserId === undefined) return;
    usersApi
      .stats(token, myUserId)
      .then(setMyStats)
      .catch(() => {});
  };

  if (collapseEmpty && (entries === null || (entries.length === 0 && gameType === RANKING_ALL))) {
    return (
      <Card data-testid="ranking-empty" className="flex min-w-0 items-center gap-2 px-4 py-3.5 sm:px-[18px]">
        <h2 className="m-0 whitespace-nowrap font-display text-[26px] leading-none">랭킹</h2>
        <p className="m-0 min-w-0 flex-1 text-sm font-bold text-muted-foreground">
          {entries === null ? '불러오는 중…' : '아직 기록이 없어요'}
        </p>
        <TierTableButton myTier={myTier} rating={myRating} onOpen={loadMyStats} className="h-11 px-3 text-[15px]" />
      </Card>
    );
  }

  return (
    // D-361 — 굵은 외곽선 카드(Card 의 B2 꼴). 표는 고정 높이 상자 안에서만 스크롤한다(D-199).
    <Card className="flex flex-col gap-2.5 overflow-hidden px-3 pb-1.5 pt-4 sm:px-3.5">
      <div className="flex items-center gap-2 px-1">
        <div className="flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-2">
          <h2 className="m-0 whitespace-nowrap font-display text-[26px] leading-none">랭킹</h2>
          {/* D-306 — 설명은 이 한 마디만(D-376 — 리셋 없는 누적). */}
          <p className="m-0 mt-1 whitespace-nowrap text-[13px] font-bold text-muted-foreground sm:mt-0">누적 전적</p>
        </div>
        <span className="flex-1" />
        {/* D-266 — [계급표]는 게임 선택 상자 왼쪽. 휴대폰 폭에서 둘이 한 줄에 들도록 선택 상자 폭을 줄였다. */}
        <div className="flex shrink-0 items-center gap-2">
          <TierTableButton myTier={myTier} rating={myRating} onOpen={loadMyStats} className="h-11 px-3 text-[15px]" />
          <select
            aria-label="랭킹 게임"
            value={gameType}
            onChange={(e) => setGameType(e.target.value)}
            className="h-11 w-[7.5rem] shrink-0 cursor-pointer rounded-[14px] border-2 border-input bg-card px-2 font-display text-[15px] text-foreground shadow-lift focus:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-[8.5rem]"
          >
            <option value={RANKING_ALL}>전체</option>
            {ordered.map((g) => (
              <option key={g.id} value={g.id}>
                {g.displayName}
              </option>
            ))}
          </select>
        </div>
      </div>
      {/* 받는 중·빈 목록·긴 목록 모두 같은 높이의 상자 안에서 — 카드 높이가 바뀌지 않는다.
          D-361 — 휴대폰은 다섯 줄이 잘리지 않는 높이: 줄 간격 6 + 머리 줄 23 + 6 + (줄 46 + 6) × 5 − 6 = 289px → 18.25rem(292px). */}
      <div data-testid="ranking-scroll" className={cn('h-[18.25rem] pr-1 lg:h-[26rem]', HUB_SCROLL)}>
        {entries === null ? (
          <p className="m-0 flex h-full items-center justify-center text-sm text-muted-foreground">불러오는 중…</p>
        ) : entries.length === 0 ? (
          <p className="m-0 flex h-full items-center justify-center text-sm text-muted-foreground">
            아직 기록이 없어요
          </p>
        ) : (
          // D-164·D-361 — 좁은 표는 전적 칸 아래에 승률을 붙이고 승률·탈주 칸을 뺀다(WIDE_COL). 줄 사이를 띄운 표(border-separate)라
          // 머리 줄은 고정(sticky)한 채 줄마다 둥근 띠가 된다.
          <table className="w-full border-separate border-spacing-x-0 border-spacing-y-1.5 text-[13px] sm:text-[13.5px]">
            <thead className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card">
              <tr className="text-[12.5px] font-bold text-muted-foreground">
                <th className="w-9 whitespace-nowrap px-1 py-1 text-center font-bold">등수</th>
                <th className="w-full px-1 py-1 text-left font-bold">유저</th>
                <th className="whitespace-nowrap px-1 py-1 text-right font-bold">전적</th>
                <th className={cn(WIDE_COL, 'whitespace-nowrap px-1.5 py-1 text-right font-bold')}>승률</th>
                <th
                  className="whitespace-nowrap px-1 py-1 text-right font-bold"
                  title="왼쪽이 오래된 경기, 오른쪽이 가장 최근 경기"
                >
                  최근 5경기
                </th>
                {/* 탈주는 좁은 숫자 칸이라 왼쪽을 띄워 "최근 5경기" 제목과 붙지 않게 한다. */}
                <th className={cn(WIDE_COL, 'w-12 whitespace-nowrap py-1 pl-3 pr-1.5 text-right font-bold')}>탈주</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const me = e.userId === myUserId;
                const medal = e.rank >= 1 && e.rank <= 3;
                return (
                  <tr key={e.userId} data-me={me ? 'true' : undefined} data-medal={medal ? e.rank : undefined} className={rowTone(e.rank, me)}>
                    <td className={cn(CELL, CELL_FIRST, 'text-center')}>
                      <span
                        className={cn(
                          'mx-auto flex h-[30px] w-[30px] items-center justify-center font-display text-[17px] leading-none',
                          medal ? 'rounded-[10px] border-2 border-line bg-card text-card-foreground' : 'text-muted-foreground',
                        )}
                      >
                        {e.rank}
                      </span>
                    </td>
                    <td className={cn(CELL, 'max-w-0')}>
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="inline-flex shrink-0">
                          <TierBadge tier={e.tier} size={20} />
                        </span>
                        <span className="min-w-0 truncate font-display text-[16px] leading-tight sm:text-[17px]" title={e.username}>
                          {e.username}
                        </span>
                        {me && (
                          <span className="inline-flex h-6 shrink-0 items-center rounded-full border-2 border-line bg-card px-2 text-[12.5px] font-bold leading-none text-card-foreground">
                            나
                          </span>
                        )}
                      </span>
                    </td>
                    <td className={cn(CELL, 'whitespace-nowrap text-right leading-tight')}>
                      <span className="block font-bold">
                        {e.winCount}승 {e.loseCount}패
                      </span>
                      <span className={cn(NARROW_LINE, 'text-[12.5px]')}>승률 {e.winRate == null ? '-' : `${e.winRate}%`}</span>
                    </td>
                    <td className={cn(CELL, WIDE_COL, 'whitespace-nowrap text-right font-display text-[16px] tabular-nums')}>
                      {e.winRate == null ? '-' : `${e.winRate}%`}
                    </td>
                    <td className={cn(CELL, NARROW_LAST, 'text-right')}>
                      <span className="inline-flex justify-end">
                        <RecentDots recent={e.recent ?? ''} />
                      </span>
                    </td>
                    <td
                      className={cn(
                        CELL,
                        WIDE_COL,
                        // 칸(CELL)의 sm:px 를 이기도록 왼쪽 여백도 sm: 로(이 칸은 sm 위에서만 보인다).
                        'w-12 whitespace-nowrap rounded-r-[14px] border-r-2 pr-2.5 text-right font-bold sm:pl-3',
                      )}
                    >
                      {e.desertCount}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}
