import { useEffect, useState } from 'react';
import type { FlagDirection, HintView, PublicAttempt, Revealed, WordTempPhase } from '@/types/wordtemp';
import { TempGauge } from './wordTempArt';

interface Props {
  phase: WordTempPhase | null;
  /** 지금 차수(1 부터). */
  attempt: number;
  /** 차수별 기준 온도(서버가 준 값). */
  floors: number[];
  /** 이 출제 차례의 힌트 전부 — 낸 순서. */
  hints: HintView[];
  /** 끝난 힌트 단계의 요약(기준을 넘겼는지). */
  revealed: Revealed[];
  /** 공개된 차수 결과 — 차수 머리 줄에 그 차수의 오답·패스 수를 붙인다(D-327 — 결과 칸은 몇 초 뒤 사라진다). */
  attempts?: PublicAttempt[];
  maxHints: number;
  setterName: string;
  /** 내가 출제자인가 — 빈 판의 문구만 다르다. */
  mine?: boolean;
  /** 방금 채점된 힌트 — 그 줄의 수은주가 차오른다. */
  freshText: string | null;
  /**
   * 방금 채점된 줄의 연출 열쇠 — 스토어의 `freshScoredSeq`(`HINT_SCORED` 때만 오른다, D-327). 같은 낱말이 다시 채점돼도 연출이 처음부터
   * 돌고, 차수 공개·결과·차례 끝처럼 다른 이벤트에는 줄이 다시 붙지 않는다(예전에는 그때마다 수은주·통과 빛이 다시 돌았다).
   */
  freshSeq: number;
  /** 방금 기준을 넘긴 차수(D-328) — 그 차수 칸 머리에 '통과!' 도장이 한 번 찍혔다 사라진다. 스냅샷으로 받은 판에는 없다(null). */
  freshPass?: number | null;
  /** "온도가 이상해요"(D-323) — 판에 앉은 사람에게만 준다(관전자·빠진 좌석은 없다). */
  flag?: FlagControls;
}

export interface FlagControls {
  /** 내가 이미 알린 힌트 낱말(이 출제 차례). */
  flagged: string[];
  /** 이 판에서 더 알릴 수 있는 횟수(모르면 null). */
  left: number | null;
  /** 보낸 것을 기다리는 중. */
  busy: boolean;
  onFlag: (text: string, direction: FlagDirection) => void;
}

const FLAG_CHOICES: { direction: FlagDirection; label: string }[] = [
  { direction: 'LOW', label: '너무 낮아요' },
  { direction: 'HIGH', label: '너무 높아요' },
  { direction: 'UNSURE', label: '그냥 이상해요' },
];

/** 기준에 이만큼 못 미친 힌트에는 '거의!' 딱지(D-328 — 기준 −5° 이상, 기준 미만). */
export const NEAR_BELOW_FLOOR = 5;
/** 채점이 이보다 오래 걸리면 문구를 바꾼다(ms). */
export const SLOW_SCORING_MS = 4000;

/** 채점 중 문구 — {@link SLOW_SCORING_MS} 가 지나면 "조금 늦어요"로 바뀐다(소리 없음. 줄이 사라지면 타이머도 걷힌다). */
function ScoringNote() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), SLOW_SCORING_MS);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <span className="wt-scoring" role="status">
      <span className="wt-scoring-dots" aria-hidden="true" />
      {slow ? '채점이 조금 늦어요…' : '채점 중…'}
    </span>
  );
}

/** 차수 머리 줄의 오답 요약(D-327) — "오답: 당근, 배추 · 패스 1". 가려진 답은 `···`(쉼표로 가른다 — 가운뎃점이면 `···` 와 섞인다). 오답·패스가 없으면 null. */
export function wrongSummary(attempt: PublicAttempt | undefined): string | null {
  if (!attempt) return null;
  const wrong = attempt.guesses.filter((g) => !g.correct && !g.pass).map((g) => (g.masked ? '···' : (g.text ?? '···')));
  const passes = attempt.guesses.filter((g) => g.pass).length;
  const parts: string[] = [];
  if (wrong.length > 0) parts.push(`오답: ${wrong.join(', ')}`);
  if (passes > 0) parts.push(`패스 ${passes}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** 차수 하나의 판정 문구 — 기준을 넘겼는지(D-320). */
export function verdictText(r: Revealed): string {
  return r.floorMet ? `기준 ${r.floor}° 넘김 → 추리` : '기준 못 넘김 — 맞히는 사람이 없어도 이번 차수 점수 없음';
}

/**
 * 온도계 판(D-320) — <b>힌트는 낼 때마다 모두에게 공개된다.</b> 낱말과 온도(온도계 한 줄)를 차수별로 묶어 보여 준다: 지금 차수는 펼쳐서
 * (기준 온도·개수와 함께), 지난 차수는 한 줄 요약으로 접어 둔다(누르면 펼친다 — 한 출제 차례에 힌트가 50개까지 쌓일 수 있다).
 * 온도계 관 위의 세로 선이 그 차수의 기준 온도다. 채점 중인 낱말은 "채점 중…"으로 보인다.
 *
 * <p>온도가 나온 줄에는 작은 [이상해요] 가 있다(D-323) — 누르면 그 줄 아래에 "너무 낮아요 / 너무 높아요 / 그냥 이상해요"가 펼쳐지고,
 * 하나를 고르면 서버로 간다(낱말과 온도만 남는다 — 누가 알렸는지는 남지 않는다). 알린 줄은 "알림 ✓" 로 바뀐다.
 */
export function HintBoard({
  phase,
  attempt,
  floors,
  hints,
  revealed,
  attempts: results = [],
  maxHints,
  setterName,
  mine = false,
  freshText,
  freshSeq,
  freshPass = null,
  flag,
}: Props) {
  // 펼친 줄(낱말) — 한 번에 하나.
  const [asking, setAsking] = useState<string | null>(null);
  const attempts = Array.from({ length: Math.max(attempt, 0) }, (_, i) => i + 1);
  return (
    <section className="wt-board" aria-label="힌트">
      <h3 className="wt-board-title">
        힌트 <span className="wt-board-sub">낼 때마다 모두에게 보여요 · 온도가 높을수록 정답에 가까워요</span>
      </h3>
      <ol className="wt-rounds">
        {attempts.map((a) => {
          const list = hints.filter((h) => h.attempt === a);
          const summary = revealed.find((r) => r.attempt === a);
          const wrong = wrongSummary(results.find((r) => r.attempt === a));
          const floor = floors[a - 1] ?? summary?.floor ?? null;
          const current = a === attempt;
          const hinting = current && phase === 'HINT' && !summary;
          const rows = (
            <ol className="wt-hints" aria-label={`${a}차 힌트`}>
              {list.map((h) => {
                const fresh = current && h.status === 'SCORED' && freshText === h.text;
                const pass = h.status === 'SCORED' && floor !== null && h.temp >= floor;
                // 아깝게 못 넘겼다 — 통과 딱지 자리에 '거의!'(정적, 소리 없음)
                const near = h.status === 'SCORED' && floor !== null && h.temp < floor && h.temp >= floor - NEAR_BELOW_FLOOR;
                return (
                  <li
                    key={fresh ? `${h.text}-${freshSeq}` : h.text}
                    className={`wt-hint${h.status === 'PENDING' ? ' wt-hint-pending' : ''}${pass ? ' wt-hint-pass' : ''}${fresh ? ' wt-hint-fresh' : ''}`}
                  >
                    <span className="wt-hint-word">{h.text}</span>
                    {h.status === 'PENDING' ? (
                      <ScoringNote />
                    ) : (
                      <TempGauge temp={h.temp} floor={floor ?? undefined} small fresh={fresh} />
                    )}
                    {pass && <span className="wt-hint-tag">통과</span>}
                    {near && (
                      <span className="wt-hint-near" aria-label={`기준 ${floor}도에 아깝게 못 미침`}>
                        거의!
                      </span>
                    )}
                    {flag &&
                      h.status === 'SCORED' &&
                      (flag.flagged.includes(h.text) ? (
                        <span className="wt-flag wt-flag-done" aria-label={`${h.text} 온도가 이상하다고 알렸어요`}>
                          알림 ✓
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="wt-flag"
                          aria-label={`${h.text} 온도가 이상해요`}
                          aria-expanded={asking === h.text}
                          disabled={flag.left === 0}
                          title={flag.left === 0 ? '이번 판에 알릴 수 있는 횟수를 다 썼어요' : '온도가 이상해요'}
                          onClick={() => setAsking(asking === h.text ? null : h.text)}
                        >
                          이상해요
                        </button>
                      ))}
                    {flag && asking === h.text && h.status === 'SCORED' && !flag.flagged.includes(h.text) && (
                      <div className="wt-flag-ask" role="group" aria-label={`${h.text} ${h.temp}도가 어떻게 이상한가요`}>
                        <span className="wt-flag-q">{h.temp}° 가…</span>
                        {FLAG_CHOICES.map((c) => (
                          <button
                            key={c.direction}
                            type="button"
                            className="wt-flag-choice"
                            aria-disabled={flag.busy || undefined}
                            onClick={() => {
                              if (flag.busy) return;
                              flag.onFlag(h.text, c.direction);
                              setAsking(null);
                            }}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
              {list.length === 0 && (
                <li className="wt-hint wt-hint-empty">
                  {hinting ? (mine ? '힌트를 내면 여기에 모두에게 보여요' : `${setterName} 님이 힌트를 고르는 중`) : '낸 힌트가 없어요'}
                </li>
              )}
            </ol>
          );
          const head = (
            <>
              <span className="wt-round-no">{a}차</span>
              {floor !== null && <span className="wt-round-floor">기준 {floor}°</span>}
              <span className="wt-round-count" aria-label={`힌트 ${list.length}개, 최대 ${maxHints}개`}>
                힌트 {list.length}/{maxHints}
              </span>
              {summary && (
                <span className={`wt-round-verdict ${summary.floorMet ? 'wt-verdict-met' : 'wt-verdict-miss'}`}>
                  {summary.floorMet ? '넘김' : '못 넘김'}
                  {summary.text !== null ? ` · 최고 ${summary.text} ${summary.temp}°` : ''}
                </span>
              )}
              {wrong && <span className="wt-round-wrong">{wrong}</span>}
            </>
          );
          return (
            <li key={a} className={`wt-round${current ? ' wt-round-now' : ' wt-round-past'}`} data-attempt={a}>
              {current ? (
                <>
                  <div className="wt-round-head">{head}</div>
                  {/* D-328 — 기준을 넘긴 순간의 도장(장식 — 판정은 아래 줄과 딱지가 말한다). 눌림 통과, 연출이 꺼져 있으면 보이지 않는다 */}
                  {freshPass === a && (
                    <span className="wt-pass-stamp" aria-hidden="true">
                      통과!
                    </span>
                  )}
                  {rows}
                  {summary && (
                    <p className={`wt-verdict ${summary.floorMet ? 'wt-verdict-met' : 'wt-verdict-miss'}`} role="status">
                      {verdictText(summary)}
                    </p>
                  )}
                </>
              ) : (
                <details className="wt-round-fold">
                  <summary className="wt-round-head">{head}</summary>
                  {rows}
                </details>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
