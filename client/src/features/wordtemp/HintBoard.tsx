import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { FlagDirection, HintView, PublicAttempt, Revealed, WordTempPhase } from '@/types/wordtemp';
import { TempGauge } from './wordTempArt';
import { floorStanding } from './wordTempMath';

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
  /**
   * D-337 — 고르는 모드(⋮ 메뉴 "온도가 이상해요"): 켜져 있을 때만 줄마다 [이상해요] 가 보인다. 평소에는 줄을 길게 누르거나(우클릭)
   * 그 줄의 고르는 칸이 바로 펼쳐진다 — 모든 줄에 버튼이 붙어 판이 시끄러웠다.
   */
  mode?: boolean;
  /** 고르는 모드를 끈다(닫기·하나를 알림). */
  onModeEnd?: () => void;
  onFlag: (text: string, direction: FlagDirection) => void;
}

const FLAG_CHOICES: { direction: FlagDirection; label: string }[] = [
  { direction: 'LOW', label: '너무 낮아요' },
  { direction: 'HIGH', label: '너무 높아요' },
  { direction: 'UNSURE', label: '그냥 이상해요' },
];

/** 줄을 이만큼 누르고 있으면 "온도가 이상해요" 칸이 펼쳐진다(ms, D-337). */
export const FLAG_HOLD_MS = 500;
/** 누르는 동안 손가락이 이만큼 움직이면 스크롤로 보고 취소한다(px). */
const FLAG_HOLD_SLOP = 10;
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
 * 온도계 판(D-320) — <b>힌트는 낼 때마다 모두에게 공개된다.</b> 낱말과 온도(온도계 한 줄)를 차수별로 묶어 보여 준다.
 * D-330 — <b>최신이 맨 위</b>(지금 차수가 맨 위, 차수 안에서도 방금 낸 힌트가 위)이고 <b>지난 차수도 접지 않는다</b>(힌트가 다 보여야
 * 추리가 된다 — 예전에는 지난 차수를 한 줄 요약으로 접었다). 지난 차수는 테두리 없는 칸 + 얇은 머리 줄이라 힌트 줄이 눈에 먼저 든다.
 * 온도계 관 위의 세로 선이 그 차수의 기준 온도다. 채점 중인 낱말은 "채점 중…"으로 보인다.
 *
 * <p>"온도가 이상해요"(D-323) — 줄을 길게 누르거나(D-337) ⋮ 메뉴로 고르는 모드를 켜면 그 줄 아래에 "너무 낮아요 / 너무 높아요 / 그냥
 * 이상해요"가 펼쳐지고, 하나를 고르면 서버로 간다(낱말과 온도만 남는다 — 누가 알렸는지는 남지 않는다). 알린 줄은 모드에서 "알림 ✓".
 *
 * <p>D-337 — 줄의 온도 관은 딱지 칸(통과·거의!)을 늘 같은 폭으로 잡아 <b>줄마다 길이가 같고</b>, 색은 그 차수 기준과 견준 값이다.
 * 지금 차수의 판정은 판정 한 줄(`wt-verdict`)만 말하고, 머리 줄의 판정은 지난 차수에만 붙는다(같은 말을 두 번 하지 않는다).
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
  const mode = flag?.mode === true;
  // 길게 누르기(D-337) — 누른 줄·시작 자리·타이머. 손을 떼거나 움직이면(스크롤) 취소.
  const hold = useRef<{ text: string; x: number; y: number; timer: number } | null>(null);
  const cancelHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  };
  useEffect(() => cancelHold, []);
  const canFlag = (h: HintView) => flag !== undefined && h.status === 'SCORED' && flag.left !== 0 && !flag.flagged.includes(h.text);
  const holdProps = (h: HintView) =>
    canFlag(h)
      ? {
          onPointerDown: (e: ReactPointerEvent) => {
            if (e.button > 0) return; // 왼쪽 버튼·손가락만(오른쪽은 onContextMenu)
            cancelHold();
            const timer = window.setTimeout(() => {
              hold.current = null;
              setAsking(h.text);
            }, FLAG_HOLD_MS);
            hold.current = { text: h.text, x: e.clientX, y: e.clientY, timer };
          },
          onPointerMove: (e: ReactPointerEvent) => {
            const at = hold.current;
            if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > FLAG_HOLD_SLOP) cancelHold();
          },
          onPointerUp: cancelHold,
          onPointerCancel: cancelHold,
          onPointerLeave: cancelHold,
          onContextMenu: (e: ReactMouseEvent) => {
            e.preventDefault();
            cancelHold();
            setAsking(h.text);
          },
        }
      : {};
  // D-330 — 최신 차수가 위(지금 → 1차)
  const attempts = Array.from({ length: Math.max(attempt, 0) }, (_, i) => attempt - i);
  return (
    <section className="wt-board" aria-label="힌트">
      <h3 className="wt-board-title">
        힌트 <span className="wt-board-sub">높을수록 정답에 가까워요</span>
      </h3>
      {flag && mode && (
        <p className="wt-flag-bar" role="status">
          <span>
            온도가 이상한 힌트를 골라 주세요{flag.left !== null ? ` · ${flag.left}번 남음` : ''}
          </span>
          <button
            type="button"
            className="wt-flag-bar-close"
            onClick={() => {
              setAsking(null);
              flag.onModeEnd?.();
            }}
          >
            닫기
          </button>
        </p>
      )}
      <ol className="wt-rounds">
        {attempts.map((a) => {
          // D-330 — 차수 안에서도 방금 낸 힌트가 위
          const list = hints.filter((h) => h.attempt === a).reverse();
          const summary = revealed.find((r) => r.attempt === a);
          const wrong = wrongSummary(results.find((r) => r.attempt === a));
          const floor = floors[a - 1] ?? summary?.floor ?? null;
          const current = a === attempt;
          const hinting = current && phase === 'HINT' && !summary;
          const rows = (
            <ol className="wt-hints" aria-label={`${a}차 힌트`}>
              {list.map((h) => {
                const fresh = current && h.status === 'SCORED' && freshText === h.text;
                const standing = h.status === 'SCORED' && floor !== null ? floorStanding(h.temp, floor) : null;
                const pass = standing === 'pass';
                // 아깝게 못 넘겼다 — 통과 딱지 자리에 '거의!'(정적, 소리 없음)
                const near = standing === 'near';
                return (
                  <li
                    key={fresh ? `${h.text}-${freshSeq}` : h.text}
                    className={`wt-hint${h.status === 'PENDING' ? ' wt-hint-pending' : ''}${pass ? ' wt-hint-pass' : ''}${fresh ? ' wt-hint-fresh' : ''}`}
                    {...holdProps(h)}
                  >
                    <span className="wt-hint-word">{h.text}</span>
                    {h.status === 'PENDING' ? (
                      <ScoringNote />
                    ) : (
                      <TempGauge temp={h.temp} floor={floor ?? undefined} small fresh={fresh} vsFloor />
                    )}
                    {/* 딱지 칸은 늘 같은 폭(D-337) — 딱지가 있든 없든 온도 관 길이가 줄마다 같다 */}
                    {h.status === 'SCORED' && (
                      <span className="wt-hint-tags">
                        {pass && <span className="wt-hint-tag">통과</span>}
                        {near && (
                          <span className="wt-hint-near" aria-label={`기준 ${floor}도에 아깝게 못 미침`}>
                            거의!
                          </span>
                        )}
                      </span>
                    )}
                    {flag &&
                      mode &&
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
                              flag.onModeEnd?.();
                            }}
                          >
                            {c.label}
                          </button>
                        ))}
                        <button type="button" className="wt-flag-choice wt-flag-cancel" onClick={() => setAsking(null)}>
                          취소
                        </button>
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
              {/* 지금 차수의 판정은 아래 판정 한 줄이 말한다(D-337 — 같은 말 두 번 금지) */}
              {summary && !current && (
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
              <div className="wt-round-head">{head}</div>
              {/* D-328 — 기준을 넘긴 순간의 도장(장식 — 판정은 줄과 딱지가 말한다). 눌림 통과, 연출이 꺼져 있으면 보이지 않는다 */}
              {current && freshPass === a && (
                <span className="wt-pass-stamp" aria-hidden="true">
                  통과!
                </span>
              )}
              {/* 판정 한 줄은 힌트 위(D-330 — 최신이 위라 방금 일어난 일이 맨 위에 온다) */}
              {current && summary && (
                <p className={`wt-verdict ${summary.floorMet ? 'wt-verdict-met' : 'wt-verdict-miss'}`} role="status">
                  {verdictText(summary)}
                </p>
              )}
              {rows}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
