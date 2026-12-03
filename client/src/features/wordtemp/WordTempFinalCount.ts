import { useEffect, useState } from 'react';
import { FINAL_COUNT_MIN_TURN_SECONDS, useFinalCountCue } from '@/components/game/FinalCount';
import { attemptPassed, iAmPlaying, iAmSetter, scoringInProgress, type PhaseClock, type WordTempRoomState } from './wordTempStore';

/** D-328 — 마감이 이만큼 남으면 시계가 커지고 초마다 "똑"(3·2·1). 공용 값(D-336). */
export { FINAL_COUNT_SECONDS } from '@/components/game/FinalCount';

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

/**
 * 울린 기록을 비운다 — 기록은 공용 `useFinalCountCue`(D-336) 한 곳에 있다(D-337 — 낱말 온도도 그 기록을 쓴다). 테스트용.
 */
export { resetFinalCount } from '@/components/game/FinalCount';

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
  // D-337 — 숫자마다 한 번 울리기는 공용 `useFinalCountCue`(D-336). 낱말 온도의 단계 시간은 늘 10초 이상이라(힌트·추리) 턴 제한 문턱은
  // 그 하한을 넘겨 준다(방의 `turnSeconds` 는 이 게임의 단계 시간이 아니다). 모양은 그대로 시계 키우기(큰 숫자 없음).
  return useFinalCountCue({
    seconds: remainingMs === null ? null : Math.ceil(remainingMs / 1000),
    turnSeconds: FINAL_COUNT_MIN_TURN_SECONDS,
    active,
    turnKey,
    ended,
  });
}
