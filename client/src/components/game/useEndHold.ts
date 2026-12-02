import { useEffect, useState } from 'react';

/** D-336 — 판 끝 붙잡기의 상한. 판 흐름을 늦추지 않게(설계 반목표) 어떤 게임도 이보다 오래 붙잡지 않는다. */
export const END_HOLD_MAX_MS = 2000;

/**
 * D-336 — 결과 카드를 지금 보여도 되는지. 결과(`MATCH_ENDED`)가 와도 마지막 수 연출(담 착지·집 번짐, 별자리 완성 무대 등)이 끝날
 * 때까지 `holdMs`(최대 {@link END_HOLD_MAX_MS}) 동안 판을 그대로 두고 그 뒤에 true. 화면 전용 — 서버와 무관하다.
 * 마운트할 때 이미 결과가 있으면(판이 끝난 뒤 resync·늦게 들어옴) 그 순간은 지나갔으니 바로 true. 결과가 사라지면(다음 판) 다시 처음부터.
 */
export function useEndHold(resultArrived: boolean, holdMs: number): boolean {
  const ms = Math.min(Math.max(holdMs, 0), END_HOLD_MAX_MS);
  // 첫 렌더에 이미 결과가 있으면 붙잡지 않는다.
  const [shown, setShown] = useState(resultArrived);

  useEffect(() => {
    if (!resultArrived) {
      setShown(false);
      return;
    }
    if (shown || ms === 0) return;
    const id = window.setTimeout(() => setShown(true), ms);
    return () => window.clearTimeout(id);
  }, [resultArrived, shown, ms]);

  return resultArrived && (shown || ms === 0);
}
