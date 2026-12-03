import { useEffect, useRef, useState } from 'react';

/** D-336 — 판 끝 붙잡기의 상한. 판 흐름을 늦추지 않게(설계 반목표) 어떤 게임도 결과가 온 때부터 이보다 오래 붙잡지 않는다. */
export const END_HOLD_MAX_MS = 2000;

/**
 * D-336 — 결과 카드를 지금 보여도 되는지. 이 세션이 **이벤트로** 받은 결과(`MATCH_ENDED`)면 마지막 수 연출(담 착지·집 번짐,
 * 별자리 완성 무대 등)이 끝날 때까지 `holdMs`(결과가 온 때부터, 최대 {@link END_HOLD_MAX_MS}) 판을 그대로 두고 그 뒤에 true.
 * 스냅샷(resync·늦게 들어옴)으로 받은 결과(`fromEvent` false)는 그 순간이 이미 지났으니 바로 true — 게임판은 마운트 뒤 스토어를
 * 비우고 결과를 비동기로 받으므로 "마운트 때 결과가 있었나"로는 가를 수 없다(D-328 `fresh*` 처럼 스토어가 출처를 알려 줄 것).
 * 한 번 보인 결과 카드는 `holdMs` 가 바뀌어도 숨기지 않는다. 결과가 사라지면(다음 판) 다시 처음부터. 화면 전용 — 서버와 무관하다.
 */
export function useEndHold(resultArrived: boolean, holdMs: number, fromEvent: boolean): boolean {
  const ms = Math.min(Math.max(holdMs, 0), END_HOLD_MAX_MS);
  const [shown, setShown] = useState(resultArrived);
  // 결과가 온 시각 — holdMs 가 붙잡는 도중 바뀌어도 이때부터 잰다(처음부터 다시 세면 상한을 넘는다).
  const arrivedAt = useRef<number | null>(null);

  useEffect(() => {
    if (!resultArrived) {
      arrivedAt.current = null;
      setShown(false);
      return;
    }
    if (shown) return;
    if (!fromEvent || ms === 0) {
      setShown(true);
      return;
    }
    if (arrivedAt.current === null) arrivedAt.current = Date.now();
    const left = Math.max(0, arrivedAt.current + ms - Date.now());
    const id = window.setTimeout(() => setShown(true), left);
    return () => window.clearTimeout(id);
  }, [resultArrived, shown, ms, fromEvent]);

  return resultArrived && (shown || !fromEvent || ms === 0);
}
