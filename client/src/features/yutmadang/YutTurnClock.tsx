import { FinalCount } from '@/components/game/FinalCount';
import { deadlineOf, useSecondsLeft } from '@/components/game/turnClock';
import { useYutMadangStore } from './yutMadangStore';

export const TURN_URGENT_SECONDS = 5;

/** 차례 전체 남은 초(D-183 — 던지기·옮기기로 다시 세지 않는다, 서버와 같다). 턴 제한이 없으면 null. */
export function useTurnSecondsLeft(turnSeconds: number): number | null {
  return useSecondsLeft(deadlineOf(useYutMadangStore((s) => s.turnClock), turnSeconds));
}

/** 시작 카드 고르기 남은 초(20초, 룰 §4). */
export function useDraftSecondsLeft(): number | null {
  return useSecondsLeft(deadlineOf(useYutMadangStore((s) => s.draftClock), 20));
}

export function YutTurnCountdown({ turnSeconds }: { turnSeconds: number }) {
  const seconds = useTurnSecondsLeft(turnSeconds);
  if (seconds === null) return null;
  return (
    <span
      className={`ym-badge ym-countdown${seconds <= TURN_URGENT_SECONDS ? ' ym-countdown-urgent' : ''}`}
      role="timer"
      aria-live="off"
      aria-label={`이번 차례 남은 시간 ${seconds}초`}
      title="0초가 되면 남은 던지기·옮기기를 자동으로 합니다"
    >
      <span aria-hidden>⏱ </span>
      {seconds}초
    </span>
  );
}

/** 내 차례 마지막 3초(D-336 공용 부품) — 시계 배지와 같은 훅으로 센다. */
export function YutFinalCount(props: { turnSeconds: number; active: boolean; turnKey: string; ended: boolean; animate: boolean }) {
  const seconds = useTurnSecondsLeft(props.turnSeconds);
  return <FinalCount seconds={seconds} {...props} className="ym-final-count" />;
}
