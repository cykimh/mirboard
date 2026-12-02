import { useEffect, useState } from 'react';
import { FinalCount } from '@/components/game/FinalCount';
import { useYutMadangStore, type Clock } from './yutMadangStore';

export const TURN_URGENT_SECONDS = 5;

function useSecondsLeft(clock: Clock | null, fullSeconds: number): number | null {
  const fullMs = fullSeconds * 1000;
  const deadline = fullSeconds > 0 && clock !== null ? clock.since + Math.min(clock.remainingMs ?? fullMs, fullMs) : null;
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

/** 차례 전체 남은 초(D-183 — 던지기·옮기기로 다시 세지 않는다, 서버와 같다). 턴 제한이 없으면 null. */
export function useTurnSecondsLeft(turnSeconds: number): number | null {
  return useSecondsLeft(useYutMadangStore((s) => s.turnClock), turnSeconds);
}

/** 시작 카드 고르기 남은 초(20초, 룰 §4). */
export function useDraftSecondsLeft(): number | null {
  return useSecondsLeft(useYutMadangStore((s) => s.draftClock), 20);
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
