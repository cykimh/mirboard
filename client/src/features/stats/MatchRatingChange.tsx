import { useEffect, useRef, useState } from 'react';
import { usersApi, type Tier, type UserStats } from '@/api/users';
import { TierIcon } from '@/components/TierIcon';
import { tierLabel } from '@/components/TierBadge';
import { playTableSfx } from '@/features/sound/tableSfx';
import { motionReduced, useCardAnimStore } from '@/features/theme/cardAnimStore';
import { isGuestName } from './playerTiers';
import { TIER_ORDER } from './tierTable';

/** 판이 끝난 뒤 전적을 다시 묻는 시각(ms) — 기록기가 늦게 쓸 수 있어 바뀔 때까지 몇 번. */
export const RATING_POLL_MS = [800, 2000, 4000] as const;
/**
 * 판이 끝난 때부터 카드를 띄우기까지 최소 시간(ms) — 게임판의 결과 카드가 먼저 뜨게(D-336 붙잡기 상한 2초 + 여유, D-369).
 * 더 늦게 알게 되면 기다리지 않고 바로.
 */
export const RATING_MIN_DELAY_MS = 2400;
/** 숫자가 올라가는 시간(ms). */
export const RATING_COUNT_MS = 1200;
/** 카드가 떠 있는 시간(ms) — 계급이 오르면 조금 더. */
export const RATING_CARD_MS = 7000;
export const TIER_UP_CARD_MS = 10000;

export interface RatingChange {
  from: number;
  to: number;
  fromTier: Tier;
  toTier: Tier;
}

interface Baseline {
  rating: number;
  tier: Tier;
  plays: number;
}

function playsOf(stats: UserStats, gameType: string): number {
  const rec = stats.games.find((g) => g.gameType === gameType);
  return rec ? rec.winCount + rec.loseCount : 0;
}

export function tierRose(change: RatingChange): boolean {
  return TIER_ORDER.indexOf(change.toTier) > TIER_ORDER.indexOf(change.fromTier);
}

/**
 * D-331 — 판 끝 레이팅 변화. 내가 앉은 판이 진행 중일 때(게스트 아님) 통합 레이팅·계급·이 게임 판 수를 기억해 두고, 방이 IN_GAME 에서
 * 벗어나면(대기실 복귀·끝남) 잠시 뒤 다시 물어 레이팅이나 판 수가 바뀌었을 때만 변화를 돌려준다(끝난 때부터 `RATING_MIN_DELAY_MS` 뒤에) — 강제 종료·얏추 1인 판처럼 기록이
 * 없으면 아무것도 없다. 서버 계산은 그대로이고 화면은 전후 값만 본다.
 */
export function useMatchRatingChange(opts: {
  token: string | null;
  userId: number | undefined;
  username: string | undefined;
  status: string | null;
  gameType: string | null;
  seated: boolean;
}): { change: RatingChange | null; dismiss: () => void } {
  const { token, userId, username, status, gameType, seated } = opts;
  const [change, setChange] = useState<RatingChange | null>(null);
  const baseline = useRef<Baseline | null>(null);
  const prevStatus = useRef<string | null>(null);
  const eligible = !!token && userId != null && !isGuestName(username) && !!gameType;

  // 진행 중인 판에 앉아 있으면 그 판의 시작 값을 한 번 기억한다.
  useEffect(() => {
    if (!eligible || status !== 'IN_GAME' || !seated || baseline.current) return;
    let cancelled = false;
    usersApi
      .stats(token!, userId!)
      .then((st) => {
        if (cancelled || baseline.current) return;
        baseline.current = { rating: st.rating, tier: st.tier, plays: playsOf(st, gameType!) };
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [eligible, status, seated, token, userId, gameType]);

  // IN_GAME 에서 벗어나는 전이를 보면 다시 묻는다.
  useEffect(() => {
    const prev = prevStatus.current;
    prevStatus.current = status;
    if (prev !== 'IN_GAME' || status === 'IN_GAME' || status === null) return;
    const base = baseline.current;
    baseline.current = null;
    if (!base || !eligible) return;
    let done = false;
    const endedAt = Date.now();
    let showTimer = 0;
    const timers = RATING_POLL_MS.map((ms) =>
      window.setTimeout(() => {
        if (done) return;
        usersApi
          .stats(token!, userId!)
          .then((st) => {
            if (done) return;
            if (st.rating === base.rating && playsOf(st, gameType!) === base.plays) return;
            done = true;
            const next = { from: base.rating, to: st.rating, fromTier: base.tier, toTier: st.tier };
            const wait = endedAt + RATING_MIN_DELAY_MS - Date.now();
            if (wait <= 0) setChange(next);
            else showTimer = window.setTimeout(() => setChange(next), wait);
          })
          .catch(() => {});
      }, ms),
    );
    return () => {
      done = true;
      timers.forEach((t) => window.clearTimeout(t));
      window.clearTimeout(showTimer);
    };
    // 상태 전이만 본다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  return { change, dismiss: () => setChange(null) };
}

/** 지금 화면이 숫자를 굴려도 되는가 — 연출 끔·동작 줄이기면 바로 최종값. */
function animate(): boolean {
  return useCardAnimStore.getState().enabled && !motionReduced();
}

/**
 * D-331 — 판 끝 레이팅 카드(위쪽 가운데 고정, 본문은 눌림 통과 — [×] 만 눌린다). "레이팅 1012 → 1018"의 숫자가 1.2초 동안 올라가고
 * 증감 칩이 붙는다. 계급이 오르면 새 계급 아이콘이 튀어나오며 반짝이고 "계급 상승!" + 팡파르. 정해진 시간 뒤 스스로 닫힌다.
 */
export function MatchRatingCard({ change, onClose }: { change: RatingChange; onClose: () => void }) {
  const delta = change.to - change.from;
  const rose = tierRose(change);
  const [shown, setShown] = useState(() => (animate() ? change.from : change.to));
  const [counted, setCounted] = useState(() => !animate());

  useEffect(() => {
    if (!animate()) {
      setShown(change.to);
      setCounted(true);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / RATING_COUNT_MS);
      const eased = 1 - (1 - p) ** 3;
      setShown(Math.round(change.from + (change.to - change.from) * eased));
      if (p < 1) raf = requestAnimationFrame(step);
      else setCounted(true);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [change]);

  // 숫자가 다 올라가면 소리 한 번.
  useEffect(() => {
    if (!counted) return;
    if (rose) playTableSfx('tier.up', { priority: true });
    else if (delta > 0) playTableSfx('score.commit');
  }, [counted, rose, delta]);

  useEffect(() => {
    const t = window.setTimeout(onClose, rose ? TIER_UP_CARD_MS : RATING_CARD_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [change]);

  const sign = delta > 0 ? '+' : delta < 0 ? '−' : '±';
  return (
    <div className="fx-rating-layer">
      <section className={`fx-rating${rose ? ' fx-rating-up' : ''}`} role="status" aria-label="이번 판 레이팅 변화">
        <button type="button" className="fx-rating-close" aria-label="닫기" onClick={onClose}>
          ×
        </button>
        <div className="fx-rating-row">
          <span className={`fx-rating-tier${rose && counted ? ' fx-tier-pop' : ''}`}>
            <TierIcon tier={counted ? change.toTier : change.fromTier} label={tierLabel(counted ? change.toTier : change.fromTier)} size={28} />
          </span>
          <span className="fx-rating-label">레이팅</span>
          <span className="fx-rating-num" aria-label={`${change.from}에서 ${change.to}`}>
            <span className="fx-rating-from">{change.from}</span>
            <span aria-hidden="true"> → </span>
            <span className="fx-rating-to">{shown}</span>
          </span>
          <span className={`fx-rating-delta ${delta > 0 ? 'fx-delta-up' : delta < 0 ? 'fx-delta-down' : 'fx-delta-same'}`}>
            {sign}
            {Math.abs(delta)}
          </span>
        </div>
        {rose && counted && (
          <p className="fx-rating-tierup">
            <span className="fx-sparkle" aria-hidden="true">
              ✦
            </span>
            계급 상승! {tierLabel(change.toTier)}
            <span className="fx-sparkle" aria-hidden="true">
              ✦
            </span>
          </p>
        )}
      </section>
    </div>
  );
}
