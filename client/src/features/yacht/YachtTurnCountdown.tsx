import { useEffect, useState } from 'react';
import { FinalCount } from '@/components/game/FinalCount';
import { useYachtStore } from './yachtStore';

// D-293 — 내 차례가 이만큼 남으면 큰 숫자와 소리로 센다(3·2·1). D-336 부터 공용 부품의 값·기록을 그대로 쓴다.
export { FINAL_COUNT_SECONDS, resetFinalCount } from '@/components/game/FinalCount';

export const TURN_URGENT_SECONDS = 5;

/**
 * 차례 전체 남은 시간(초, 올림). 기준은 서버다 — resync 의 `tableView.turnRemainingMs`(엔진 계산)로 맞추고 `TURN_CHANGED` 에서 방의
 * 턴 제한부터 다시 센다. 굴림·홀드로는 다시 세지 않는다(서버도 그렇다). 턴 제한이 없거나 시계가 없으면 null.
 * 시계 배지와 마지막 3초 연출(D-293)이 이 훅 하나를 같이 써서 두 숫자가 어긋나지 않는다.
 */
export function useTurnSecondsLeft(turnSeconds: number): number | null {
  const clock = useYachtStore((s) => s.turnClock);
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

/**
 * 차례 전체 남은 시간(D-183). 0 이 되면 서버가 자동 기록한다.
 * 원카드 `OneCardTurnCountdown` 과 같은 방식이고 `aria-live="off"`(매초 낭독하지 않는다).
 */
export function YachtTurnCountdown({ turnSeconds }: { turnSeconds: number }) {
  const seconds = useTurnSecondsLeft(turnSeconds);
  if (seconds === null) return null;
  const urgent = seconds <= TURN_URGENT_SECONDS;
  return (
    <span
      className={`yt-badge yt-countdown${urgent ? ' yt-countdown-urgent' : ''}`}
      role="timer"
      aria-live="off"
      aria-label={`이번 차례 남은 시간 ${seconds}초`}
      title="0초가 되면 점수가 가장 높은 칸에 자동으로 기록합니다"
    >
      <span className="yt-countdown-icon" aria-hidden>
        ⏱{' '}
      </span>
      {seconds}초
    </span>
  );
}

interface FinalCountProps {
  turnSeconds: number;
  /** 내 차례이고 판이 진행 중일 때만 true — 아니면 숫자도 소리도 없다. */
  active: boolean;
  /** 차례 하나를 가리키는 값(방·좌석·라운드). 같은 값의 같은 숫자는 한 번만 울린다. */
  turnKey: string;
  /** 연출 설정 — 꺼져 있으면 큰 숫자가 움직임 없이 바뀌기만 한다(소리는 음소거만 따른다). */
  animate: boolean;
}

/**
 * D-293 — 내 차례 마지막 3초: 주사위 판 가운데의 큰 3·2·1 + 초마다 짧은 "똑"(1 은 조금 높게). D-336 — 공용 `FinalCount` 를 쓴다:
 * 남은 초는 시계 배지와 같은 `useTurnSecondsLeft`, 판이 끝나면 울린 기록을 비운다(같은 방 다음 판에서 다시 울리도록).
 */
export function YachtFinalCount({ turnSeconds, active, turnKey, animate }: FinalCountProps) {
  const seconds = useTurnSecondsLeft(turnSeconds);
  const ended = useYachtStore((s) => s.result !== null);
  return <FinalCount seconds={seconds} turnSeconds={turnSeconds} active={active} turnKey={turnKey} ended={ended} animate={animate} />;
}
