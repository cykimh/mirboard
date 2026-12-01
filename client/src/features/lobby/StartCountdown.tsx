import { useEffect, useRef, useState } from 'react';
import { playTableSfx, type TableCue } from '@/features/sound/tableSfx';

/** 숫자가 바뀌는지 보는 간격(ms). */
const TICK_MS = 100;

/** 남은 ms → 화면 숫자(3·2·1, 끝나면 0 = "시작!"). */
export function countdownDigit(remainingMs: number): number {
  return remainingMs <= 0 ? 0 : Math.ceil(remainingMs / 1000);
}

function cueOf(digit: number): TableCue {
  if (digit === 0) return 'lobby.go';
  return digit === 1 ? 'clock.last' : 'clock.tick';
}

/**
 * D-333 — 대기실 시작 카운트다운. 방장이 [N명으로 시작]을 누르면 방 안 모두의 화면에 큰 3·2·1 → "시작!"이 뜬다(고정 위치·눌림 통과 —
 * 아래 화면을 막지 않는다). 숫자가 바뀔 때 한 번씩 소리(3·2 `clock.tick`, 1 `clock.last`, 시작 `lobby.go`). 움직임은 CSS(`fx-count-digit`)라
 * 연출을 끄면 숫자만 바뀐다. 끄는 것은 방 화면이 한다(방이 대기실을 벗어나거나 끝난 뒤 잠시).
 */
export function StartCountdown({ endsAt }: { endsAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(t);
  }, [endsAt]);
  const digit = countdownDigit(endsAt - now);

  // 같은 숫자는 한 번만 울린다(다시 그려도).
  const played = useRef<{ endsAt: number; digits: Set<number> }>({ endsAt, digits: new Set() });
  useEffect(() => {
    if (played.current.endsAt !== endsAt) played.current = { endsAt, digits: new Set() };
    if (played.current.digits.has(digit)) return;
    played.current.digits.add(digit);
    playTableSfx(cueOf(digit), { priority: true });
  }, [digit, endsAt]);

  return (
    <div className="fx-countdown" role="status" aria-live="assertive">
      <span key={digit} className={`fx-count-digit${digit === 0 ? ' fx-count-go' : ''}`}>
        {digit === 0 ? '시작!' : digit}
      </span>
    </div>
  );
}
