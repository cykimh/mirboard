import { useEffect, useState } from 'react';
import { FinalCount } from '@/components/game/FinalCount';
import { useOmokStore } from './omokStore';

export const TURN_URGENT_SECONDS = 5;

/**
 * D-131 — 지금 차례의 남은 시간(초, 올림 — 원카드 `OneCardTurnCountdown` 과 같은 계산, 기준은 서버). resync 의 `turnRemainingMs` 로
 * 맞추고 `TURN_CHANGED` 에서 방의 턴 제한부터 다시 센다. 턴 제한이 없거나 시계가 없으면 null.
 * D-340 — 시계 배지와 마지막 3초 큰 숫자(`OmokFinalCount`)가 이 훅 하나를 같이 써서 두 숫자가 어긋나지 않는다.
 */
export function useOmokSecondsLeft(turnSeconds: number): number | null {
  const clock = useOmokStore((s) => s.turnClock);
  const fullTurnMs = turnSeconds * 1000;
  const deadline =
    turnSeconds > 0 && clock !== null ? clock.since + Math.min(clock.remainingMs ?? fullTurnMs, fullTurnMs) : null;
  const [tick, setTick] = useState(() => ({ deadline, now: Date.now() }));

  useEffect(() => {
    if (deadline === null) return;
    let timer = 0;
    const run = () => {
      const current = Date.now();
      setTick({ deadline, now: current });
      const left = deadline - current;
      if (left <= 0) return;
      timer = window.setTimeout(run, left % 1000 || 1000);
    };
    run();
    return () => window.clearTimeout(timer);
  }, [deadline]);

  if (deadline === null) return null;
  const now = tick.deadline === deadline ? tick.now : Date.now();
  return Math.ceil(Math.max(0, deadline - now) / 1000);
}

/** 차례 명패의 남은 시간 배지. 0 이 되면 서버가 자동 한 수(같은 사람 연속 두 번째면 시간패)를 둔다. */
export function OmokTurnCountdown({ turnSeconds }: { turnSeconds: number }) {
  const seconds = useOmokSecondsLeft(turnSeconds);
  if (seconds === null) return null;
  return (
    <span
      className={`om-badge om-countdown${seconds <= TURN_URGENT_SECONDS ? ' om-countdown-urgent' : ''}`}
      role="timer"
      aria-live="off"
      aria-label={`이번 차례 남은 시간 ${seconds}초`}
      title="0초가 되면 자동으로 한 수 둡니다(같은 사람 두 번째면 집니다)"
    >
      <span aria-hidden>⏱ </span>
      {seconds}초
    </span>
  );
}

interface FinalCountProps {
  turnSeconds: number;
  /** 내 차례이고 판이 진행 중일 때만 true — 아니면 숫자도 소리도 없다. */
  active: boolean;
  /** 차례 하나를 가리키는 값(방·좌석·수 번호). 같은 값의 같은 숫자는 한 번만 울린다. */
  turnKey: string;
  /** 판이 끝났다(결과·방 종료) — 울린 기록을 비운다. */
  ended: boolean;
  /** 연출 설정 — 꺼져 있으면 큰 숫자가 움직임 없이 바뀌기만 한다(소리는 음소거만 따른다). */
  animate: boolean;
}

/**
 * D-340 — 내 차례 마지막 3초: 판 가운데 큰 3·2·1 + 초마다 "똑"(공용 `FinalCount`, D-336). 남은 초는 시계 배지와 같은
 * `useOmokSecondsLeft`. 눌림을 가로채지 않아(`pointer-events: none`) 교차점을 그대로 누를 수 있다. 색은 21 의 `.om-final-count`.
 */
export function OmokFinalCount({ turnSeconds, active, turnKey, ended, animate }: FinalCountProps) {
  const seconds = useOmokSecondsLeft(turnSeconds);
  return (
    <FinalCount
      seconds={seconds}
      turnSeconds={turnSeconds}
      active={active}
      turnKey={turnKey}
      ended={ended}
      animate={animate}
      className="om-final-count"
    />
  );
}
