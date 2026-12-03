import { FinalCount } from '@/components/game/FinalCount';
import { deadlineOf, useSecondsLeft } from '@/components/game/turnClock';
import { useDambadukStore } from './dambadukStore';

export const TURN_URGENT_SECONDS = 5;

/**
 * D-131 — 지금 차례의 남은 시간(초, 올림 — 기준은 서버). resync 의 `turnRemainingMs` 로 맞추고 `TURN_CHANGED` 에서 방의 턴 제한부터
 * 다시 센다. 턴 제한이 없거나 시계가 없으면 null. 계산은 공용 `turnClock`(D-360) — D-338 부터 시계 배지와 마지막 3초(`FinalCount`)가
 * 이 훅 하나를 같이 써서 두 숫자가 어긋나지 않는다(D-293 규칙).
 */
export function useDambadukSecondsLeft(turnSeconds: number): number | null {
  const clock = useDambadukStore((s) => s.turnClock);
  return useSecondsLeft(deadlineOf(clock, turnSeconds));
}

/** 0 이 되면 서버가 자동 한 수를 둔다(같은 사람 연속 두 번째면 빠진다 — 룰 §8). */
export function DambadukTurnCountdown({ turnSeconds }: { turnSeconds: number }) {
  const seconds = useDambadukSecondsLeft(turnSeconds);
  if (seconds === null) return null;
  return (
    <span
      className={`db-badge db-countdown${seconds <= TURN_URGENT_SECONDS ? ' db-countdown-urgent' : ''}`}
      role="timer"
      aria-live="off"
      aria-label={`이번 차례 남은 시간 ${seconds}초`}
      title="0초가 되면 자동으로 한 수 둡니다(같은 사람 연속 두 번째면 빠집니다)"
    >
      <span aria-hidden>⏱ </span>
      {seconds}초
    </span>
  );
}

/**
 * D-338 — 내 차례 마지막 3초의 큰 3·2·1(판 가운데 겹침, 공용 `FinalCount` — 눌림을 가로채지 않는다). 차례 열쇠는 판 크기(옮김 수·돌 수)라
 * 다시 붙어도(스냅샷) 같은 차례의 같은 숫자를 또 울리지 않는다.
 */
export function DambadukFinalCount(props: {
  turnSeconds: number;
  active: boolean;
  turnKey: string;
  ended: boolean;
  animate: boolean;
}) {
  const seconds = useDambadukSecondsLeft(props.turnSeconds);
  return <FinalCount seconds={seconds} className="db-final-count" {...props} />;
}
