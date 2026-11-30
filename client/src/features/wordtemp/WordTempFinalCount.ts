import { useEffect, useState } from 'react';
import { playTableSfx } from '@/features/sound/tableSfx';
import { attemptPassed, iAmPlaying, iAmSetter, scoringInProgress, type PhaseClock, type WordTempRoomState } from './wordTempStore';

/** D-328 — 마감이 이만큼 남으면 시계가 커지고 초마다 "똑"(3·2·1). 얏추 D-293 과 같은 값. */
export const FINAL_COUNT_SECONDS = 3;

/** 지금 단계의 남은 시간 — 서버가 준 남은 ms(공개 뷰 `phaseRemainingMs`·단계 시작 이벤트)를 받은 때부터 줄인다. */
export function useRemaining(clock: PhaseClock | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!clock) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [clock]);
  if (!clock) return null;
  return Math.max(0, clock.remainingMs - (now - clock.since));
}

type CountState = Pick<
  WordTempRoomState,
  'mySeat' | 'seats' | 'result' | 'phase' | 'setterSeat' | 'attempt' | 'floors' | 'hints' | 'revealed' | 'guessSeats' | 'myGuess' | 'sending'
>;

/**
 * 마지막 3초를 세어 줄 사람인가 — <b>지금 무언가를 해야 하는 사람만</b>이다(모두에게 똑딱이면 시끄럽고 누가 급한지 흐려진다 — D-293 의
 * "내 차례만"과 같다). 힌트 단계는 아직 기준을 못 넘긴 출제자(채점을 기다리는 중이면 아님), 추리 단계는 아직 답을 안 낸 추리자(보낸 답의
 * 응답을 기다리는 중이면 아님). 관전자·빠진 좌석·끝난 판에는 없다.
 */
export function finalCountActive(s: CountState, roomFinished = false): boolean {
  if (roomFinished || !iAmPlaying(s)) return false;
  if (s.phase === 'HINT') return iAmSetter(s) && !attemptPassed(s) && !scoringInProgress(s);
  if (s.phase === 'GUESS') {
    const sentGuess = s.sending?.action['@action'] === 'SUBMIT_GUESS';
    return !iAmSetter(s) && s.guessSeats.includes(s.mySeat) && s.myGuess === null && !sentGuess;
  }
  return false;
}

/** 단계 하나를 가리키는 값 — 같은 값의 같은 숫자는 한 번만 울린다. */
export function finalCountKey(s: Pick<WordTempRoomState, 'roomId' | 'turnNo' | 'attempt' | 'phase'>): string {
  return `${s.roomId}:${s.turnNo}:${s.attempt}:${s.phase}`;
}

// 이미 울린 숫자(단계 하나에 숫자마다 한 번) — 모듈에 둬서 게임판이 다시 그려지거나 resync 로 시계가 조금 물러나도 다시 울리지 않는다
// (얏추 D-293 과 같은 규칙: 기록의 주인은 **울릴 때만** 바뀌고, 판이 끝나면 비운다). 게임판은 한 번에 하나만 떠 있다.
let rung: { key: string; seconds: Set<number> } = { key: '', seconds: new Set() };

/** 테스트용 — 울린 기록을 비운다. */
export function resetFinalCount() {
  rung = { key: '', seconds: new Set() };
}

interface FinalCountInput {
  /** {@link finalCountActive} — 아니면 숫자도 소리도 없다. */
  active: boolean;
  /** 시계와 같은 남은 ms({@link useRemaining}) — 숫자가 시계 글자와 어긋나지 않는다. */
  remainingMs: number | null;
  /** {@link finalCountKey}. */
  turnKey: string;
  /** 판이 끝났다 — 기록을 비운다(같은 방의 다음 판에 같은 번호의 단계가 다시 온다). */
  ended: boolean;
}

/**
 * D-328 — 마지막 3초: 3·2·1 을 돌려주고(시계가 그 숫자에 맞춰 커진다) 숫자마다 한 번 "똑"(1 은 조금 높게)을 울린다. 큰 숫자를 판 위에
 * 띄우지 않는다 — 휴대폰에서 마지막 글자를 치는 바로 그때 입력란을 가린다(얏추는 손대지 않는 주사위 판 위라 괜찮았다). 소리는 음소거만 따른다.
 */
export function useFinalCount({ active, remainingMs, turnKey, ended }: FinalCountInput): number | null {
  const seconds = remainingMs === null ? null : Math.ceil(remainingMs / 1000);
  const count = active && seconds !== null && seconds >= 1 && seconds <= FINAL_COUNT_SECONDS ? seconds : null;

  useEffect(() => {
    if (ended) resetFinalCount();
  }, [ended]);

  useEffect(() => {
    if (count === null) return;
    if (rung.key !== turnKey) rung = { key: turnKey, seconds: new Set() };
    if (rung.seconds.has(count)) return;
    rung.seconds.add(count);
    playTableSfx(count === 1 ? 'clock.last' : 'clock.tick');
  }, [count, turnKey]);

  return count;
}
