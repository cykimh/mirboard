import { useEffect, useRef } from 'react';
import { MATCH_END_BACK, MATCH_END_EXIT, matchEndTitle } from '@/components/game/matchEnd';
import type { YutMatchResult, YutMode } from '@/types/yutmadang';
import { SIDE_KEY, SIDE_NAME } from './yutMadangData';

export const END_REASON_TEXT = {
  FINISHED: '말을 모두 냈어요',
  DESERTED: '나간 사람이 있어 끝났어요',
  LAST_STANDING: '한 사람만 남았어요',
} as const;

/** 판 끝 결과 카드 — 제목·승패는 공용 표(D-336), 순위표는 난 말 → 남은 걸음(룰 §13). */
export function YutMadangMatchEnd({
  result,
  mode,
  mySeat,
  nameOf,
  onExit,
  onBackToRoom,
}: {
  result: YutMatchResult;
  mode: YutMode;
  mySeat: number;
  nameOf: (seat: number) => string;
  onExit?: () => void;
  onBackToRoom?: () => void;
}) {
  const me = result.standings.find((s) => s.seat === mySeat);
  // 결과 카드는 손 카드 아래 흐름에 있다 — 휴대폰에서 스크롤하지 않아도 보이게 한 번 데려온다.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, []);
  const title = matchEndTitle({
    spectator: !me,
    draw: false,
    ranked: mode === 'SOLO' && result.standings.length > 2,
    won: !!me && me.rank === 1 && !me.out,
    rank: me && !me.out ? me.rank : null,
  });
  return (
    <section ref={ref} className="ym-end" aria-label="판 결과">
      <h2 className="ym-end-title">{title}</h2>
      <p className="ym-end-reason">{END_REASON_TEXT[result.reason]}</p>
      <ol className="ym-end-list">
        {result.standings.map((s) => (
          <li key={s.seat} className={`ym-end-row ym-side-${SIDE_KEY[s.side]}${s.seat === mySeat ? ' ym-end-me' : ''}`}>
            <span className="ym-end-rank">{s.out ? '–' : `${s.rank}위`}</span>
            <span className="ym-end-name">
              {nameOf(s.seat)}
              {mode === 'TEAMS_2V2' ? ` · ${SIDE_NAME[s.side]}` : ''}
            </span>
            <span className="ym-end-stat">
              {s.out ? '나감' : `난 말 ${s.finished} · 남은 걸음 ${s.remaining}`}
            </span>
          </li>
        ))}
      </ol>
      <div className="ym-end-actions">
        {onBackToRoom && (
          <button type="button" className="ym-primary" onClick={onBackToRoom}>
            {MATCH_END_BACK}
          </button>
        )}
        {onExit && (
          <button type="button" className="ym-secondary" onClick={onExit}>
            {MATCH_END_EXIT}
          </button>
        )}
      </div>
    </section>
  );
}
