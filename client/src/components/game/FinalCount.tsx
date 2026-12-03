import { useEffect } from 'react';
import { playTableSfx } from '@/features/sound/tableSfx';

/** D-293·D-336 — 남은 시간이 이만큼이면 큰 숫자와 소리로 센다(3·2·1). */
export const FINAL_COUNT_SECONDS = 3;
/** D-336 — 턴 제한이 이보다 짧은 방(예: 원카드 5초)에서는 세지 않는다. 매 차례 째깍이면 시끄럽다. */
export const FINAL_COUNT_MIN_TURN_SECONDS = 10;

// 이미 울린 숫자(차례 하나에 숫자마다 한 번). 모듈에 둬서 게임판이 다시 그려지거나 resync 로 시계가 조금 물러나도 다시 울리지 않는다.
// 게임판은 한 번에 하나만 떠 있다. 기록의 주인(차례 키)은 **울릴 때만** 바꾼다 — 게임판이 다시 붙을 때(스토어 초기화 → 스냅샷)
// 키가 잠깐 흔들려도 같은 차례의 숫자를 또 울리지 않게. 판이 끝나면 비운다(같은 방 다음 판의 같은 차례 키에서 다시 울리도록).
let rung: { key: string; seconds: Set<number> } = { key: '', seconds: new Set() };

/** 울린 기록을 비운다(판이 끝날 때 — 테스트에서도 쓴다). */
export function resetFinalCount() {
  rung = { key: '', seconds: new Set() };
}

export interface FinalCountArgs {
  /** 남은 초(올림) — 게임의 시계 배지와 **같은 훅**에서 읽은 값. 시계가 없으면 null. */
  seconds: number | null;
  /** 방의 턴 제한(초). 0(끔)이거나 {@link FINAL_COUNT_MIN_TURN_SECONDS} 미만이면 세지 않는다. */
  turnSeconds: number;
  /** 지금 해야 할 사람이 나이고 판이 진행 중일 때만 true. */
  active: boolean;
  /** 차례 하나를 가리키는 값(방·좌석·라운드 등). 같은 값의 같은 숫자는 한 번만 울린다. */
  turnKey: string;
  /** 판이 끝났으면 true — 울린 기록을 비운다. */
  ended: boolean;
}

/** 지금 보일 숫자(3·2·1, 아니면 null)를 돌려주고 숫자마다 한 번 "똑"(1 은 `clock.last`)을 낸다. 소리는 음소거만 따른다. */
export function useFinalCountCue({ seconds, turnSeconds, active, turnKey, ended }: FinalCountArgs): number | null {
  const count =
    active && turnSeconds >= FINAL_COUNT_MIN_TURN_SECONDS && seconds !== null && seconds >= 1 && seconds <= FINAL_COUNT_SECONDS
      ? seconds
      : null;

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

/**
 * D-336 — 마지막 3초의 큰 3·2·1(판 위 가운데 겹침). 꾸밈이라 `aria-hidden` — 남은 시간은 시계 배지가 읽어 준다. 눌림을 가로채지
 * 않는다(CSS `pointer-events: none`). 모양은 `28-game-surface.css` 의 `.game-final-count`, 색·크기는 게임이 CSS 변수로 덮어쓴다.
 * 입력이 판 전체인 게임(낱말 온도·별자리)은 큰 숫자 대신 {@link useFinalCountCue} 만 쓰고 시계를 키운다.
 */
export function FinalCount({ animate, className, ...args }: FinalCountArgs & { animate: boolean; className?: string }) {
  const count = useFinalCountCue(args);
  if (count === null) return null;
  const classes = ['game-final-count', animate && 'game-final-count-live', count === 1 && 'game-final-count-last', className]
    .filter(Boolean)
    .join(' ');
  return (
    <span key={count} className={classes} aria-hidden="true">
      {count}
    </span>
  );
}
