import { MATCH_END_BACK, MATCH_END_EXIT } from '@/components/game/matchEnd';
import type { MatchResult } from '@/types/starsquare';
import { CrownConstellationArt } from './starSquareArt';
import { starSquareEndTitle, starSquareEndView, type SoloBest } from './starSquareEnd';
import { clockText } from './starSquareMath';

const REASON_TEXT: Record<MatchResult['reason'], string> = {
  FINISHED: '',
  NO_HUMANS: '사람이 모두 나가 판이 끝났어요.',
  LAST_SEAT: '한 사람만 남아 판이 끝났어요.',
};

interface Props {
  result: MatchResult;
  mySeat: number;
  nameOf: (seat: number) => string;
  solo: boolean;
  /** 혼자 판을 다 풀었고 걸린 시간을 알면 — 이번 시간과 이 기기 최고 기록(D-339). */
  soloBest: SoloBest | null;
  onExit?: () => void;
  onBackToRoom?: () => void;
}

/**
 * 매치 끝(§8.2, D-339) — 퍼즐 결과보다 <b>위에</b> 둔다. 제목·버튼은 공용 표(D-336 `matchEndTitle` — 1:1 "이겼어요!"/"졌어요",
 * 3인 이상 "1위!"/"N위", 관전 "판이 끝났어요"), 혼자 판은 "M:SS 만에 완성" + 이 기기 최고 기록. 순위는 점수 합 → 1등 횟수.
 */
export function StarSquareMatchEnd({ result, mySeat, nameOf, solo, soloBest, onExit, onBackToRoom }: Props) {
  const view = starSquareEndView(result, mySeat);
  const won = !view.spectator && view.rank === 1 && !view.draw;
  const title = starSquareEndTitle(result, mySeat, solo, soloBest?.ms ?? null);
  return (
    <section className={`sq-end${won ? ' sq-end-won' : ''}`} aria-label="판 결과">
      {won && !solo && <CrownConstellationArt className="sq-end-crown" />}
      <h2 className="sq-end-title">{title}</h2>
      {solo && soloBest && (
        <p className={`sq-end-best${soloBest.isNew ? ' sq-end-best-new' : ''}`}>
          {soloBest.isNew ? '이 기기 최고 기록!' : `이 기기 최고 기록 ${clockText(soloBest.best)}`}
        </p>
      )}
      {REASON_TEXT[result.reason] && <p className="sq-end-reason">{REASON_TEXT[result.reason]}</p>}
      {!solo && (
        <ol className="sq-end-rows">
          {result.placements.map((p) => (
            <li key={p.seat} className={`sq-end-row${p.seat === mySeat ? ' sq-end-me' : ''}`}>
              <span className="sq-end-rank">{p.deserted ? '—' : `${p.rank}위`}</span>
              <span className="sq-end-name">
                {nameOf(p.seat)}
                {p.seat === mySeat ? ' (나)' : ''}
              </span>
              <span className="sq-end-points">
                {p.points}점{p.firsts > 0 ? ` · 1등 ${p.firsts}번` : ''}
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="sq-end-actions">
        {onBackToRoom && (
          <button type="button" className="sq-primary" onClick={onBackToRoom}>
            {MATCH_END_BACK}
          </button>
        )}
        {onExit && (
          <button type="button" className={onBackToRoom ? 'sq-secondary' : 'sq-primary'} onClick={onExit}>
            {MATCH_END_EXIT}
          </button>
        )}
      </div>
    </section>
  );
}
