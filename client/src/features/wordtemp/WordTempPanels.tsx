import { useState } from 'react';
import type { CandidateInfo, HintView, PublicAttempt, Revealed, TurnEndReason, TurnReveal } from '@/types/wordtemp';
import { ThermometerArt } from './wordTempArt';
import { floorStanding, type FloorStanding } from './wordTempMath';
import { WordInput } from './WordInput';
import type { HintRestore } from './wordTempStore';

// ───────────────────────── 낱말 고르기 ─────────────────────────

interface PickerProps {
  round: number;
  candidates: CandidateInfo[];
  chosen: number;
  busy: boolean;
  onPick: (index: number) => void;
}

/**
 * 낱말 고르기(§3.1) — 내 후보(본인만 본다) 가운데 이번 라운드에 낼 정답 하나. 한 번 고르면 못 바꾼다. 후보마다 은행의 뜻풀이 한 줄(D-327 —
 * 채점이 이 뜻으로 고정되니 출제자가 알아야 한다. 두 줄이 넘으면 말줄임).
 */
export function WordPicker({ round, candidates, chosen, busy, onPick }: PickerProps) {
  const picked = chosen >= 0;
  return (
    <section className="wt-panel wt-picker" aria-label="낱말 고르기">
      <h3 className="wt-panel-title">{picked ? '낱말을 골랐어요' : `${round}라운드에 낼 낱말을 골라 주세요`}</h3>
      <p className="wt-panel-help">
        {picked ? '다른 사람이 고르기를 기다려요. 내 차례가 오면 이 낱말이 정답이 돼요.' : '나만 보여요. 고른 낱말은 내 출제 차례의 정답이 돼요.'}
      </p>
      <ul className="wt-cands">
        {candidates.map((c) => {
          const mine = c.index === chosen;
          const off = !c.available && !mine;
          return (
            <li key={c.index}>
              <button
                type="button"
                className={`wt-cand${mine ? ' wt-cand-picked' : ''}${off ? ' wt-cand-used' : ''}`}
                disabled={off || (picked && !mine)}
                aria-pressed={mine}
                aria-disabled={busy || picked || undefined}
                onClick={() => {
                  if (!picked && !busy) onPick(c.index);
                }}
              >
                <span className="wt-cand-category">{c.category}</span>
                <span className="wt-cand-word">{c.word}</span>
                {c.gloss && <span className="wt-cand-gloss">{c.gloss}</span>}
                {mine && <span className="wt-cand-tag">고름</span>}
                {off && <span className="wt-cand-tag">이미 냄</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ───────────────────────── 출제자 ─────────────────────────

interface SetterProps {
  answer: string | null;
  /** 정답의 뜻풀이(은행) — 있으면 정답 옆 (i) 로 펼친다(D-327). */
  gloss?: string;
  attempt: number;
  /** 이 출제 차례의 차수 수(서버가 준 기준 온도의 개수) — 마지막 차수의 문구가 다르다(D-327). */
  attemptTotal?: number;
  /** 이번 차수의 기준 온도(서버가 준 값) — 없으면 안내에서 뺀다. */
  floor: number | null;
  /** 이번 차수에 낸 힌트 개수(확정 + 채점 중). */
  hintCount: number;
  maxHints: number;
  /** 채점 중인 힌트가 있다 — 풀릴 때까지 입력을 잠근다(한 번에 하나, §6.2). */
  scoring: boolean;
  /** 힌트를 낼 수 있는 단계인가(`HINT`). 아니면 정답만 보여 준다. */
  hinting: boolean;
  /** 이번 차수의 힌트가 기준을 넘겼다(D-323) — 더 낼 수 없다. 추리 단계에서는 그 까닭을 말해 준다. */
  passed?: boolean;
  busy: boolean;
  /** 남은 시간 글자 — 자판이 올라와 머리 줄이 가려져도 입력란 곁에서 보이게. */
  clock?: string | null;
  /** 마지막 3초의 숫자(3·2·1, D-328) — 입력란 곁 시계가 그 숫자에 맞춰 커진다. 아니면 null. */
  finalCount?: number | null;
  /** 이번 차수에 아무도 못 맞히면 출제자가 얻는 점수(차수 점수 × 라운드, D-334) — 안내에 보인다. */
  stake?: number | null;
  /** 내 출제 차례가 방금 시작됐다(D-328) — 정답 낱말이 한 번 튄다. */
  fresh?: boolean;
  /** 거절된 힌트를 입력란에 되돌려 넣으라는 신호(D-327). */
  restore?: HintRestore | null;
  /** 이번 차수에 방금 낸 힌트(D-337) — 입력란 밑 "방금: 낱말 N° · 상태" 한 줄. 자판이 올라오면 아래 힌트 판이 가려진다. */
  latest?: HintView | null;
  onHint: (text: string) => boolean;
  onEnd: () => void;
}

/**
 * 출제자 칸(§3.2, D-320) — <b>출제자 본인에게만 그린다.</b> 정답(나만 본다), 이번 차수의 기준 온도, 힌트 입력, [그만 내기].
 * 낸 힌트와 온도는 위 온도계 판에 모두와 같이 보인다 — 기준 온도 이상의 힌트가 나오면 그 자리에서 추리로 넘어간다.
 */
export function SetterPanel({
  answer,
  gloss = '',
  attempt,
  attemptTotal = 5,
  floor,
  hintCount,
  maxHints,
  scoring,
  hinting,
  passed = false,
  busy,
  clock = null,
  finalCount = null,
  stake = null,
  fresh = false,
  restore = null,
  latest = null,
  onHint,
  onEnd,
}: SetterProps) {
  const [showGloss, setShowGloss] = useState(false);
  const full = hintCount >= maxHints;
  const last = attempt >= attemptTotal;
  // 입력이 잠긴 까닭 — 앞의 것이 먼저다(D-323: 버튼이 꺼져 있으면 왜인지 늘 보인다).
  const lockedReason = passed
    ? '기준을 넘겼어요 — 추리 차례'
    : scoring
      ? '채점 중… 온도가 나오면 다음 힌트를 낼 수 있어요'
      : full
        ? `힌트 ${maxHints}개를 다 냈어요`
        : null;
  const endReason = hintCount === 0 ? '힌트를 하나 이상 내야 그만 낼 수 있어요' : '기준을 못 넘긴 채로 추리로 넘어가요';
  return (
    <section className={`wt-panel wt-setter${fresh ? ' wt-setter-fresh' : ''}`} aria-label="내 문제">
      <div className="wt-setter-head">
        <span className="wt-answer">
          <span className="wt-answer-label">정답</span>
          <span className="wt-answer-word">{answer ?? '…'}</span>
          {answer && gloss && (
            <button
              type="button"
              className="wt-gloss-toggle"
              aria-expanded={showGloss}
              aria-label={`${answer} 뜻풀이`}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => setShowGloss((v) => !v)}
            >
              i
            </button>
          )}
        </span>
        <span className="wt-setter-meta">
          <span className="wt-count" aria-label={`힌트 ${hintCount}개, 최대 ${maxHints}개`}>
            힌트 {hintCount}/{maxHints}
          </span>
          {hinting && clock && <InlineClock key={finalCount ?? 'clock'} clock={clock} finalCount={finalCount} />}
        </span>
      </div>
      {answer && gloss && showGloss && (
        <p className="wt-answer-gloss">
          <span className="wt-answer-label">뜻</span> {gloss}
        </p>
      )}
      {hinting && (
        <p className="wt-panel-help">
          {floor !== null ? (
            <>
              <strong className="wt-target">
                {attempt}차 기준 {floor}°
              </strong>{' '}
              이상이 나오면 바로 추리로.
              {stake !== null && stake > 0 && (
                <>
                  {' '}
                  <span className="wt-stake">아무도 못 맞히면 +{stake}점</span>
                </>
              )}
            </>
          ) : (
            '힌트와 온도는 낼 때마다 모두에게 보여요.'
          )}
        </p>
      )}
      {hinting && (
        <WordInput
          label="힌트 낱말"
          placeholder="한글 낱말"
          submitLabel="힌트 내기"
          locked={lockedReason !== null}
          // 채점 중에는 입력란을 켜 둔다(D-327 — 끄면 휴대폰 자판이 내려간다). 다음 낱말을 미리 써 둘 수 있고, 보내기만 막는다.
          inputLocked={passed || full}
          lockedReason={lockedReason}
          busy={busy}
          restore={restore}
          onSubmit={onHint}
        >
          <button
            type="button"
            className="wt-secondary"
            disabled={hintCount === 0 || scoring || passed}
            aria-disabled={busy || undefined}
            title={endReason}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              if (!busy) onEnd();
            }}
          >
            그만 내기
          </button>
        </WordInput>
      )}
      {hinting && latest && <LatestHint hint={latest} floor={floor} />}
      {!hinting && (
        <p className="wt-panel-help" role="status">
          {last
            ? '마지막 차수예요 — 아무도 못 맞히면 정답이 공개돼요.'
            : passed
              ? '기준을 넘겼어요 — 지금은 추리 차례예요.'
              : '지금은 추리 차례예요. 힌트는 다음 차수에 다시 낼 수 있어요.'}
        </p>
      )}
      {hinting && (
        <p className="wt-setter-note">
          {hintCount === 0 && !scoring
            ? '힌트를 하나도 내지 않고 시간이 끝나면 이 차례가 바로 끝나요(정답 공개).'
            : `시간이 끝나거나 ${maxHints}개를 다 내도록 기준을 못 넘기면, 아무도 못 맞혀도 이번 차수 점수가 없어요.`}
        </p>
      )}
    </section>
  );
}

const LATEST_TEXT: Record<FloorStanding, string> = { below: '못 미침', near: '거의!', pass: '통과!' };

/** 출제자 입력란 밑 "방금: 낱말 N° · 상태"(D-337) — 색은 힌트 판 줄과 같은 기준 견줌. 채점 중이면 "채점 중…". */
export function LatestHint({ hint, floor }: { hint: HintView; floor: number | null }) {
  const standing = hint.status === 'SCORED' && floor !== null ? floorStanding(hint.temp, floor) : null;
  return (
    <p className={`wt-latest${standing ? ` wt-latest-${standing}` : ''}`} aria-live="polite">
      <span className="wt-latest-label">방금</span>
      <span className="wt-latest-word">{hint.text}</span>
      {hint.status === 'PENDING' ? (
        <span className="wt-latest-state">채점 중…</span>
      ) : (
        <>
          <span className="wt-latest-temp">{hint.temp}°</span>
          {standing && <span className="wt-latest-state">{LATEST_TEXT[standing]}</span>}
        </>
      )}
    </p>
  );
}

/**
 * 입력란 곁의 작은 시계. 마지막 3초(D-328)에는 숫자에 맞춰 커지고 색이 바뀐다 — transform 과 색만 써서 줄을 밀지 않는다. 숫자마다 새로
 * 붙여(쓰는 쪽의 key) 연출이 켜져 있으면 한 번씩 튄다. 남은 시간은 머리 줄 시계가 읽어 준다(`aria-hidden`).
 */
function InlineClock({ clock, finalCount }: { clock: string; finalCount: number | null }) {
  const final = finalCount !== null;
  return (
    <span
      className={`wt-inline-clock${final ? ' wt-inline-clock-final' : ''}${finalCount === 1 ? ' wt-inline-clock-last' : ''}`}
      aria-hidden="true"
    >
      {clock}
    </span>
  );
}

// ───────────────────────── 추리자 ─────────────────────────

interface GuessProps {
  /**
   * 힌트 단계의 추리 메모(D-337) — 보내기는 잠기고 입력란은 열려 있다. 게임판이 추리 단계에도 <b>같은 자리에서 같은 칸</b>을 그리므로
   * 추리가 시작되면 쓴 낱말이 그대로 남는다(입력란 상태 유지).
   */
  memo?: boolean;
  /** 이번 차수의 기준 온도 — 메모 안내에만. */
  floor?: number | null;
  attempt: number;
  myGuess: string | null;
  busy: boolean;
  /** 남은 시간 글자 — 자판이 올라와 머리 줄이 가려져도 입력란 곁에서 보이게. */
  clock?: string | null;
  /** 마지막 3초의 숫자(3·2·1, D-328) — 입력란 곁 시계가 그 숫자에 맞춰 커진다. 아니면 null. */
  finalCount?: number | null;
  /** 추리가 방금 시작됐다(D-328) — 칸이 아래에서 올라오고 입력란 테두리가 두 번 빛난다. */
  fresh?: boolean;
  /** 이 출제 차례에 공개된 힌트 낱말 — 같은 답은 정답일 수 없다(힌트는 정답·같은 말을 품을 수 없다, §5.2). 쓰면 주의를 띄운다(D-327). */
  hintWords?: readonly string[];
  /** 앞 차수에서 누군가 낸 오답 — 같은 답을 쓰면 주의를 띄운다(D-327). */
  wrongWords?: readonly string[];
  /** 이 시각(epoch ms)에 써 둔 낱말을 스스로 낸다(D-327 — 추리 마감 직전). */
  autoSubmitAt?: number | null;
  onGuess: (text: string) => boolean;
  /** 자동 제출로 보낸다(거절되면 문구 없이 패스). 없으면 `onGuess`. */
  onAutoGuess?: (text: string) => boolean;
}

/** 써 둔 답이 공개 힌트·앞 차수 오답과 같으면 주의 한 줄(버튼은 막지 않는다 — 판정은 서버). */
export function guessWarning(text: string, hintWords: readonly string[], wrongWords: readonly string[]): string | null {
  if (hintWords.includes(text)) return '이미 나온 힌트예요 — 정답이 될 수 없어요';
  if (wrongWords.includes(text)) return '앞 차수에서 틀린 답이에요';
  return null;
}

/** 마감 몇 ms 전에 써 둔 답을 스스로 내는가(D-327) — 휴대폰 망 지연에도 서버 마감 전에 닿게(서버는 마감이 지나면 거절한다). */
export const AUTO_SUBMIT_LEAD_MS = 1500;
/** 자동 제출을 알리는 안내 — 입력란 아래 줄이 비었을 때. */
export const AUTO_SUBMIT_NOTE = '시간이 끝나면 쓴 낱말이 그대로 나가요';

/**
 * 추리 칸(§3.3) — 답 하나(또는 패스). 한 번 내면 바꿀 수 없고, 공개 전에는 내 답만 보인다. 마감 {@link AUTO_SUBMIT_LEAD_MS} 전에 입력란에
 * 낼 수 있는 꼴의 낱말이 있으면 그대로 낸다(D-327 — 다 써 놓고 Enter 를 못 눌러 패스가 되던 억울함. 오답 벌점이 없어 손해가 없다).
 */
export function GuessPanel({
  memo = false,
  floor = null,
  attempt,
  myGuess,
  busy,
  clock = null,
  finalCount = null,
  fresh = false,
  hintWords = [],
  wrongWords = [],
  autoSubmitAt = null,
  onGuess,
  onAutoGuess,
}: GuessProps) {
  if (myGuess !== null && !memo) {
    return (
      <section className="wt-panel wt-guess" aria-label="내 답">
        <h3 className="wt-panel-title">{myGuess === '' ? '패스했어요' : '답을 냈어요'}</h3>
        {myGuess !== '' && (
          <p className="wt-my-guess">
            <span className="wt-my-guess-label">내 답</span>
            <span className="wt-my-guess-word">{myGuess}</span>
          </p>
        )}
        <p className="wt-panel-help">모두가 내면 한꺼번에 공개돼요.</p>
      </section>
    );
  }
  return (
    <section
      className={`wt-panel wt-guess${memo ? ' wt-guess-memo' : ''}${fresh && !memo ? ' wt-guess-fresh' : ''}`}
      aria-label={memo ? '추리 메모' : '정답 맞히기'}
    >
      <h3 className="wt-panel-title wt-panel-title-row">
        <span>{memo ? `${attempt}차 추리 메모` : `${attempt}차 추리 — 정답은 무엇일까요?`}</span>
        {!memo && clock && <InlineClock key={finalCount ?? 'clock'} clock={clock} finalCount={finalCount} />}
      </h3>
      <p className="wt-panel-help">
        {memo
          ? `떠오르는 답을 미리 써 두세요 — ${floor !== null ? `기준 ${floor}° 를 넘기면 ` : ''}추리가 시작되고 바로 낼 수 있어요.`
          : '답은 한 번만 낼 수 있어요. 모르겠으면 패스!'}
      </p>
      <WordInput
        label="정답 낱말"
        placeholder="한글 낱말"
        submitLabel="답 내기"
        locked={memo}
        inputLocked={false}
        lockedReason={memo ? '추리가 시작되면 낼 수 있어요' : null}
        busy={busy}
        onSubmit={onGuess}
        warn={(text) => guessWarning(text, hintWords, wrongWords)}
        note={autoSubmitAt !== null ? AUTO_SUBMIT_NOTE : null}
        autoSubmitAt={autoSubmitAt}
        onAutoSubmit={onAutoGuess}
      >
        <button
          type="button"
          className="wt-secondary"
          disabled={memo}
          aria-disabled={busy || undefined}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            if (!busy && !memo) onGuess('');
          }}
        >
          패스
        </button>
      </WordInput>
    </section>
  );
}

// ───────────────────────── [다음으로] (D-330) ─────────────────────────

export interface SkipControls {
  /** 내가 이미 눌렀다(보내는 중 포함). */
  pressed: boolean;
  /** 누른 사람 / 판에 남은 사람(봇 제외). */
  count: number;
  needed: number;
  onSkip: () => void;
}

/** 결과 보기·정답 공개를 다 봤으면 누른다 — 판에 남은 사람이 모두 누르면 기다리지 않고 바로 넘어간다. */
export function SkipButton({ skip }: { skip: SkipControls }) {
  const solo = skip.needed <= 1;
  return (
    <div className="wt-skip">
      {!solo && (
        <span className="wt-skip-count" aria-label={`${skip.needed}명 중 ${skip.count}명이 다음으로를 눌렀어요`}>
          {skip.count}/{skip.needed}
        </span>
      )}
      <button
        type="button"
        className="wt-secondary wt-skip-btn"
        aria-pressed={skip.pressed}
        aria-disabled={skip.pressed || undefined}
        onClick={() => {
          if (!skip.pressed) skip.onSkip();
        }}
      >
        {skip.pressed ? (solo ? '넘어가는 중…' : '다른 사람 기다리는 중') : '다음으로 ›'}
      </button>
    </div>
  );
}

// ───────────────────────── 차수 결과 ─────────────────────────

/** 맞힌 사람 한 줄(D-337) — 나 혼자면 "내가 정답!", 여럿이면 "나 · 가람 정답!", 남만이면 "가람 · 나래 정답!". */
export function solversText(seats: number[], mySeat: number, nameOf: (seat: number) => string): string {
  if (seats.length === 1 && seats[0] === mySeat) return '내가 정답!';
  return `${seats.map((x) => (x === mySeat ? '나' : nameOf(x))).join(' · ')} 정답!`;
}

interface ResultProps {
  attempt: PublicAttempt;
  setterSeat: number;
  mySeat: number;
  revealed: Revealed | undefined;
  nameOf: (seat: number) => string;
  fresh: boolean;
  /** [다음으로](D-330) — 판에 앉은 사람에게만. */
  skip?: SkipControls;
}

/**
 * 차수 결과(§3.4) — 모두의 답을 한꺼번에 보여 준다. 오답도 낱말 그대로(가려진 답은 서버가 `···` 로 보낸다), 맞힌 사람과 얻은 점수(서버가 준
 * `guessGain` — 정답 점수 × 라운드, D-367), 아무도 못 맞혔으면 출제자 점수(`setterGain` — 차수 점수 × 라운드, D-334) — 그 차수가 기준 온도를
 * 못 넘겼으면 점수가 없는 이유를 말해 준다(D-320).
 */
export function AttemptResultPanel({ attempt, setterSeat, mySeat, revealed, nameOf, fresh, skip }: ResultProps) {
  const solvers = attempt.guesses.filter((g) => g.correct);
  const solved = solvers.length > 0;
  const iSolved = solvers.some((g) => g.seat === mySeat);
  // 아무도 못 맞혀 출제자가 점수를 얻었다(D-328) — 이 차수의 주인공은 출제자다: 칸이 따뜻한 바탕이 된다(정적).
  const setterScored = !solved && attempt.setterGain > 0;
  let summary: string;
  // D-337 — 나를 남처럼 부르지 않는다("내가 정답!", "내가 +1점")
  if (solved) {
    summary = `${solversText(solvers.map((g) => g.seat), mySeat, nameOf)} +${attempt.guessGain}점${solvers.length > 1 ? '씩' : ''}`;
  } else if (attempt.setterGain > 0) {
    summary =
      setterSeat === mySeat
        ? `아무도 못 맞혔어요 — 출제한 내가 +${attempt.setterGain}점`
        : `아무도 못 맞혔어요 — 출제자 ${nameOf(setterSeat)} +${attempt.setterGain}점`;
  } else if (revealed && !revealed.floorMet) {
    summary = '아무도 못 맞혔지만, 기준을 못 넘겨 출제자도 이번 차수 점수가 없어요';
  } else {
    summary = '아무도 못 맞혔어요';
  }
  return (
    <section
      className={`wt-panel wt-result${solved ? ' wt-result-solved' : ''}${setterScored ? ' wt-result-setter' : ''}${fresh ? ' wt-result-fresh' : ''}`}
      aria-label={`${attempt.attempt}차 결과`}
    >
      <h3 className="wt-panel-title">{attempt.attempt}차 결과</h3>
      <ul className="wt-guesses">
        {attempt.guesses.map((g, i) => (
          <li
            key={g.seat}
            className={`wt-guess-row${g.correct ? ' wt-guess-correct' : ''}${g.pass ? ' wt-guess-pass' : ''}`}
            style={{ ['--wt-i' as string]: i }}
          >
            <span className="wt-guess-name">
              {nameOf(g.seat)}
              {g.seat === mySeat ? ' (나)' : ''}
            </span>
            <span className="wt-guess-word" aria-label={g.masked ? '가려진 답' : undefined}>
              {g.pass ? '패스' : g.text}
            </span>
            <span className="wt-guess-mark">{g.correct ? '정답!' : g.pass ? '' : '아쉬워요'}</span>
          </li>
        ))}
      </ul>
      <p className="wt-result-summary" role="status">
        {summary}
      </p>
      {skip && <SkipButton skip={skip} />}
      {/* 정답 축하 — 작은 불꽃 방울들(장식, 눌림 통과). 내가 맞혔으면 더 크게 */}
      {fresh && solved && (
        <span className={`wt-fx-cheer${iSolved ? ' wt-fx-cheer-mine' : ''}`} aria-hidden="true">
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} className="wt-fx-spark" style={{ ['--wt-i' as string]: i }} />
          ))}
        </span>
      )}
    </section>
  );
}

// ───────────────────────── 차례 끝 ─────────────────────────

export const END_TEXT: Record<TurnEndReason, string> = {
  SOLVED: '정답을 맞혔어요!',
  ALL_ATTEMPTS: '마지막 차수까지 아무도 못 맞혔어요.',
  THREE_ATTEMPTS: '마지막 차수까지 아무도 못 맞혔어요.',
  // 주인 결정 D2 — 힌트 0개로 힌트 시간이 끝나면 추리 없이 차례가 끝난다(그 차수 출제 점수 없음).
  NO_HINTS: '힌트가 없어 차례가 끝났어요.',
  SETTER_OUT: '출제자가 나가 차례가 끝났어요.',
};

interface TurnEndProps {
  reveal: TurnReveal;
  reason: TurnEndReason | null;
  setterName: string;
  /** 이 출제 차례의 차수 결과(공개된 것) — 누가 맞혔는지·출제자가 몇 점을 어느 차수에 얻었는지 한 줄(D-327). */
  attempts?: PublicAttempt[];
  nameOf?: (seat: number) => string;
  /** 다음에 무슨 일이 있나(다음 출제자·다음 라운드·판 끝). */
  next: string;
  /** 내가 이 차례의 출제자인가(D-337 — "내 정답", "출제한 내가 +N점"). */
  setterIsMe?: boolean;
  mySeat?: number;
  /** [다음으로](D-330) — 판에 앉은 사람에게만. */
  skip?: SkipControls;
}

/**
 * 이 출제 차례의 점수 한 줄(D-327) — "나래 정답! +4점(2차)" / "출제자 가람 +9점(1·3·5차)" / "이번 차례에는 아무도 점수를 얻지 못했어요".
 * 맞힌 사람의 점수는 서버가 준 그 차수의 `guessGain`(D-367 — 차수마다 다르다).
 */
export function turnScoreLine(
  attempts: PublicAttempt[],
  setterName: string,
  nameOf: (seat: number) => string,
  mySeat = -1,
  setterIsMe = false,
): string | null {
  if (attempts.length === 0) return null;
  const solved = attempts.find((a) => a.guesses.some((g) => g.correct));
  const solvers = solved ? solved.guesses.filter((g) => g.correct).map((g) => g.seat) : [];
  const setterGain = attempts.reduce((sum, a) => sum + a.setterGain, 0);
  const paid = attempts.filter((a) => a.setterGain > 0).map((a) => a.attempt);
  const parts: string[] = [];
  if (solved && solvers.length > 0) {
    parts.push(`${solversText(solvers, mySeat, nameOf)} +${solved.guessGain}점${solvers.length > 1 ? '씩' : ''}(${solved.attempt}차)`);
  }
  // D-337 — 나를 남처럼 부르지 않는다
  if (setterGain > 0) parts.push(`${setterIsMe ? '출제한 내가' : `출제자 ${setterName}`} +${setterGain}점(${paid.join('·')}차)`);
  return parts.length > 0 ? parts.join(' · ') : '이번 차례에는 아무도 점수를 얻지 못했어요';
}

/** 차례 끝(§3) — 정답 낱말을 공개한다. 힌트와 온도는 위 온도계 판에 그대로 남아 있다(D-320 — 낼 때부터 공개였다). */
export function TurnEndPanel({
  reveal,
  reason,
  setterName,
  attempts = [],
  nameOf = (seat) => `#${seat}`,
  next,
  skip,
  setterIsMe = false,
  mySeat = -1,
}: TurnEndProps) {
  const top = reveal.hints.reduce((m, h) => Math.max(m, h.temp), 0);
  const score = turnScoreLine(attempts, setterName, nameOf, mySeat, setterIsMe);
  return (
    <section className="wt-panel wt-turn-end" aria-label="차례 끝">
      <p className="wt-turn-end-reason">{reason ? END_TEXT[reason] : '차례가 끝났어요.'}</p>
      <div className="wt-turn-answer">
        <ThermometerArt className="wt-turn-art" size={52} level={Math.max(0.15, top / 100)} />
        <span className="wt-turn-answer-text">
          <span className="wt-answer-label">{setterIsMe ? '내 문제의 정답' : `${setterName} 님의 정답`}</span>
          <span className="wt-turn-answer-word">{reveal.answer}</span>
        </span>
      </div>
      {score && <p className="wt-turn-score">{score}</p>}
      <p className="wt-turn-next">{next}</p>
      {skip && <SkipButton skip={skip} />}
    </section>
  );
}
