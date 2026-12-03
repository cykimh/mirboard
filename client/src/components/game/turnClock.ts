import { useEffect, useRef, useState } from 'react';

/**
 * D-131 — 턴 카운트다운의 기준. 서버가 턴 데드라인을 다시 거는 순간의 공개 이벤트에서 "지금부터 한 턴 전체"로, resync 에서는
 * 서버가 알려 준 남은 시간으로 잡는다. 표시 쪽이 방의 턴 제한으로 마감 시각을 계산한다({@link deadlineOf}).
 */
export interface TurnClock {
  /** 이 클라 시계로 기준을 잡은 시각(ms). */
  since: number;
  /** 그때 남은 시간(ms). null 이면 한 턴 전체(방의 턴 제한) — 서버가 바로 그 순간 데드라인을 처음부터 다시 걸었다. */
  remainingMs: number | null;
}

/**
 * D-140 — 턴 카운트다운이 0 이 된 뒤 이만큼(+ 무작위 0~{@link STALE_TURN_JITTER_MS}) 지나도 같은 차례면 시간 초과 처리를 못 받은
 * 것으로 보고 그 차례에 한 번 권위 스냅샷을 다시 받는다(서버 resync 는 진행 킥으로 사라진 턴 데드라인·엔진 타이머를 다시 건다).
 * 지터는 폴러가 밀린 순간 그 방의 모든 클라가 한꺼번에 resync 하지 않게. 이 두 값은 여기에만 둔다(D-360).
 */
export const STALE_TURN_GRACE_MS = 2000;
export const STALE_TURN_JITTER_MS = 1000;

/**
 * 이 차례의 마감 시각(ms, 이 클라 시계). 턴 제한이 꺼졌거나(0) 시계가 없으면 null. 서버 값도 한 턴(방의 턴 제한)을 넘지 않게
 * 자른다 — 무장한 인스턴스와 resync 를 읽은 인스턴스의 시계 차이 등으로 넘으면 '31초'가 보였다.
 */
export function deadlineOf(clock: TurnClock | null, turnSeconds: number): number | null {
  if (clock === null || turnSeconds <= 0) return null;
  const full = turnSeconds * 1000;
  return clock.since + Math.min(clock.remainingMs ?? full, full);
}

/**
 * 마감까지 남은 초(올림, 0 에서 멈춤). 마감이 없으면 null. 다음 정수 초가 바뀌는 순간에만 다시 그린다. 마감이 바뀐 첫 그리기는
 * 지난 틱의 시각이 아니라 지금 시각으로 센다 — 0 에서 멈춘 뒤 새 차례가 오면 낡은 시각으로는 한 턴보다 큰 값이 한 프레임 보였다.
 */
export function useSecondsLeft(deadline: number | null): number | null {
  const [tick, setTick] = useState(() => ({ deadline, now: Date.now() }));

  useEffect(() => {
    if (deadline === null) return;
    let timer = 0;
    const run = () => {
      const current = Date.now();
      setTick({ deadline, now: current });
      const left = deadline - current;
      if (left <= 0) return;
      // 표시는 올림 초라 다음 정수 초 경계에서만 바뀐다.
      timer = window.setTimeout(run, left % 1000 || 1000);
    };
    run();
    return () => window.clearTimeout(timer);
  }, [deadline]);

  if (deadline === null) return null;
  const now = tick.deadline === deadline ? tick.now : Date.now();
  return Math.ceil(Math.max(0, deadline - now) / 1000);
}

export interface StaleTurnRecoveryOptions<K extends string | number> {
  /** 카운트다운이 보이는 동안만 true — 끝난 판·경쟁 창·연출 대기처럼 차례 시계가 멈춰 있는 때는 false. */
  active: boolean;
  clock: TurnClock | null;
  /** 방의 턴 제한(초). 0 이면 끔. */
  turnSeconds: number;
  /**
   * 차례 키 — 차례가 바뀔 때마다 바뀌는 값(스토어 `turnEpoch`, `좌석:차례 번호` 등). 같은 키로는 한 번만 부르고, 키가 바뀌면 걸어 둔
   * 것은 취소한다.
   */
  turnKey: K;
  /** 발화 때 스토어의 **지금 값**(`getState()`)으로 아직 그 차례인지. 받는 키는 무장할 때의 키다. */
  isStillSame: (turnKey: K) => boolean;
  /** 멈춘 차례 — 권위 스냅샷을 청한다(스토어의 다시 받기 신호든 `requestResync` 든). */
  onStale: (turnKey: K) => void;
}

/**
 * D-140 멈춘 차례 복구(D-360 — 게임판마다 복사하던 effect 를 한 곳에). 카운트다운이 0 이 되고 {@link STALE_TURN_GRACE_MS} + 무작위
 * 0~{@link STALE_TURN_JITTER_MS} 가 지나도 같은 차례면 `onStale` 을 그 차례 키에 **한 번** 부른다 — 응답이 또 0 을 줘도(폴러가 밀렸다)
 * 같은 키로는 다시 부르지 않아 모든 클라가 몇 초마다 resync 하지 않는다. 키가 바뀌면 걸어 둔 것은 취소하고 새 차례를 다시 잰다
 * (한 번 부른 키도 다른 키를 지나 다시 오면 — 새 판 — 새 차례다).
 *
 * <p>콜백은 렌더마다 새 함수여도 된다 — 마지막 것을 발화 때 부르고, 콜백이 바뀌었다고 다시 걸지 않는다. 턴 제한이 있는 게임판은
 * 이 훅을 부를 것(빠뜨리면 서버 타이머를 잃은 판이 누가 새로고침할 때까지 0초에서 멈춘다).
 */
export function useStaleTurnRecovery<K extends string | number>({
  active,
  clock,
  turnSeconds,
  turnKey,
  isStillSame,
  onStale,
}: StaleTurnRecoveryOptions<K>): void {
  const callbacks = useRef({ isStillSame, onStale });
  callbacks.current = { isStillSame, onStale };
  /** 부른 차례 키 — 키가 바뀌면 비운다. */
  const firedFor = useRef<{ key: K } | null>(null);
  const deadline = active ? deadlineOf(clock, turnSeconds) : null;

  useEffect(() => {
    if (firedFor.current !== null && firedFor.current.key !== turnKey) firedFor.current = null;
    if (deadline === null || firedFor.current !== null) return;
    const jitter = Math.random() * STALE_TURN_JITTER_MS;
    const timer = window.setTimeout(
      () => {
        if (!callbacks.current.isStillSame(turnKey)) return;
        firedFor.current = { key: turnKey };
        callbacks.current.onStale(turnKey);
      },
      Math.max(0, deadline + STALE_TURN_GRACE_MS + jitter - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [deadline, turnKey]);
}
