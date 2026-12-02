import { MATCH_END_BACK, MATCH_END_EXIT, matchEndTitle, matchOutcomeCue, type MatchEndView } from '@/components/game/matchEnd';
import type { MatchResult, TurnSummary } from '@/types/wordtemp';
import { ThermometerArt } from './wordTempArt';
import { tempBand } from './wordTempMath';

const REASON_TEXT: Record<MatchResult['endReason'], string> = {
  FINISHED: '',
  NO_HUMANS: '사람이 모두 나가 판이 끝났어요.',
  LAST_SEAT: '한 사람만 남아 판이 끝났어요.',
};

interface Props {
  result: MatchResult;
  history: TurnSummary[];
  mySeat: number;
  nameOf: (seat: number) => string;
  /** 판 끝을 이 세션이 지켜봤다(D-328) — 순위 줄이 80ms 간격으로 들어오고 줄마다의 수은주가 차오른다. 다시 붙어 받은 결과는 그대로 서 있다. */
  fresh?: boolean;
  onExit?: () => void;
  onBackToRoom?: () => void;
}

/**
 * D-336 표로 본 이 판의 나 — 낱말 온도는 3~6인 순위전이다. 빠진 사람도 서버가 순위를 준다(남은 사람 다음, 같은 순위) → "N위".
 * 관전자(좌석 없음)는 `spectator`.
 */
export function wordTempEndView(result: MatchResult, mySeat: number): MatchEndView {
  const me = result.standings.find((s) => s.seat === mySeat);
  return { spectator: me === undefined, draw: result.draw, ranked: true, won: false, rank: me ? me.rank : null };
}

/** 판 끝 소리(D-336) — 1위 `match.win`, 2위 이하·비김은 조용한 마침음 `match.draw`. 관전자는 null(게임 소리 표가 정한다). */
export function wordTempOutcomeCue(result: MatchResult, mySeat: number) {
  return matchOutcomeCue(wordTempEndView(result, mySeat));
}

/**
 * 판 끝(§8) — 총점 순위(같으면 공동 순위), 출제·추리 점수를 나눠 보여 주고, 아래에 출제 차례마다의 정답과 차수별 가장 높은 힌트·맞힌 사람을 돌아본다.
 * 안 쓴 후보는 끝까지 공개되지 않는다(서버가 보내지 않는다).
 */
export function WordTempMatchEnd({ result, history, mySeat, nameOf, fresh = false, onExit, onBackToRoom }: Props) {
  const me = result.standings.find((s) => s.seat === mySeat);
  const won = me !== undefined && me.rank === 1 && !me.out && !result.draw;
  // D-336 — 제목은 게임 공통 표 하나(3인 이상 순위전: "1위!"·"N위"·"비겼어요"·관전자 "판이 끝났어요")
  // 서버는 좌석 순서로 보낸다 — 순위 순으로(빠진 사람은 맨 아래, 같은 순위는 좌석 순) 그린다.
  const rows = [...result.standings].sort((x, y) => Number(x.out) - Number(y.out) || x.rank - y.rank || x.seat - y.seat);
  const title = matchEndTitle(wordTempEndView(result, mySeat));
  // 줄마다의 수은주 — 1위 점수를 가득으로 본 비율(장식. 점수는 숫자가 말한다)
  const best = Math.max(1, ...result.standings.filter((p) => !p.out).map((p) => p.total));
  return (
    <section className={`wt-end${won ? ' wt-end-won' : ''}${fresh ? ' wt-end-fresh' : ''}`} role="status" aria-label="판 결과">
      {won && <ThermometerArt className="wt-end-art" size={56} level={1} />}
      <h2 className="wt-end-title">{title}</h2>
      {REASON_TEXT[result.endReason] && <p className="wt-end-reason">{REASON_TEXT[result.endReason]}</p>}
      <ol className="wt-end-rows">
        {rows.map((p, i) => (
          <li
            key={p.seat}
            className={`wt-end-row${p.seat === mySeat ? ' wt-end-me' : ''}${p.out ? ' wt-end-out' : ''}${!p.out && p.rank === 1 ? ' wt-end-first' : ''}`}
            style={{ ['--wt-i' as string]: i, ['--wt-share' as string]: p.out ? 0 : Math.max(0, p.total) / best }}
          >
            <span className="wt-end-fill" aria-hidden="true" />
            {/* 빠진 사람도 서버 순위(남은 사람 다음)를 보인다(D-336 표 — 제목과 같은 값) */}
            <span className="wt-end-rank">{p.rank}위</span>
            <span className="wt-end-name">
              {nameOf(p.seat)}
              {p.seat === mySeat ? ' (나)' : ''}
              {p.out ? ' · 나감' : ''}
            </span>
            <span className="wt-end-split">
              출제 {p.setterPoints} · 추리 {p.guessPoints}
            </span>
            <span className="wt-end-points">{p.total}점</span>
          </li>
        ))}
      </ol>
      {/* 버튼은 순위 바로 아래(D-337) — 낱말 돌아보기가 길어 휴대폰 첫 화면 밖이었다 */}
      <div className="wt-end-actions">
        {onBackToRoom && (
          <button type="button" className="wt-primary" onClick={onBackToRoom}>
            {MATCH_END_BACK}
          </button>
        )}
        {onExit && (
          <button type="button" className="wt-secondary" onClick={onExit}>
            {MATCH_END_EXIT}
          </button>
        )}
      </div>
      {history.length > 0 && (
        <details className="wt-end-history" open={history.length <= 4}>
          <summary>낱말 돌아보기 ({history.length})</summary>
          <ol className="wt-end-turns">
            {history.map((h) => (
              <li key={h.turnNo} className="wt-end-turn">
                <span className="wt-end-turn-head">
                  <span className="wt-end-turn-round">{h.round}R</span>
                  <span className="wt-end-turn-setter">{nameOf(h.setterSeat)}</span>
                  <strong className="wt-end-turn-answer">{h.answer}</strong>
                </span>
                <span className="wt-end-turn-hints">
                  {h.revealed.filter((r) => r.text !== null).length === 0
                    ? '힌트 없음'
                    : h.revealed
                        .filter((r) => r.text !== null)
                        .map((r) => (
                          <span key={r.attempt} className={`wt-band-chip wt-band-${tempBand(r.temp)}`}>
                            {r.attempt}차 {r.text} {r.temp}°
                          </span>
                        ))}
                </span>
                <span className="wt-end-turn-solvers">
                  {h.solvers.length > 0
                    ? `맞힘: ${h.solvers.map(nameOf).join(' · ')}`
                    : h.setterGain > 0
                      ? `못 맞힘 · 출제자 +${h.setterGain}`
                      : '못 맞힘'}
                </span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
