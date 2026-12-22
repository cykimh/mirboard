import { useEffect, useState } from 'react';

/**
 * D-394 — 서버 상태는 이미 다음으로 넘어갔지만 **보여 주는 것만** 잠깐 늦출 때 쓴다(라운드의 마지막 트릭 — 서버가 마지막 카드와 다음
 * 라운드를 한꺼번에 보낸다). `item` 이 새로 생긴 렌더부터 `ms` 동안 그 값을 돌려주고, 그 뒤로는 null 이다.
 *
 * 스토어는 순수 리듀서로 두고 지난 모습을 값 하나로 남긴다 — 이 훅이 그것을 얼마나 보일지만 정한다. 시간은 `item` 이 바뀔 때만 새로
 * 센다(다시 그리기·resync 로는 늘어나지 않는다). `item` 이 null 이 되면 바로 끝난다. 연출 설정과 무관한 정지 화면이라 연출을 꺼도
 * 같은 시간만 머문다. 마운트 때 이미 있던 값은 지난 일이다(게임판은 마운트 뒤 스토어를 비운다).
 */
export function useLinger<T extends object>(item: T | null, ms: number): T | null {
  const [doneFor, setDoneFor] = useState<T | null>(item);

  useEffect(() => {
    if (item === null || item === doneFor) return;
    const id = window.setTimeout(() => setDoneFor(item), ms);
    return () => window.clearTimeout(id);
  }, [item, doneFor, ms]);

  return item !== null && item !== doneFor ? item : null;
}
