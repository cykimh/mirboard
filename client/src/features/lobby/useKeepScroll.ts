import { useEffect, useRef } from 'react';

/** 브라우저가 스스로 보던 자리를 지키는가(`overflow-anchor`). 사파리에는 없다. */
function nativeAnchoring(): boolean {
  return typeof CSS !== 'undefined' && !!CSS.supports?.('overflow-anchor', 'auto');
}

/**
 * D-393 — 휴대폰 메인의 "열린 방" 칸은 방이 생기고 없어질 때(5초 폴링) 높이가 달라진다. 그 칸이 이미 화면 위로 지나간 뒤라면
 * 달라진 높이만큼 스크롤을 같이 옮겨 보고 있던 게임 카드가 손가락 밑에서 움직이지 않게 한다. 칸이 조금이라도 보이면 그대로 둔다
 * (맨 위에서 보고 있으면 새 방이 펼쳐지는 것이 보여야 한다). 스크롤 고정이 있는 브라우저에서는 아무것도 하지 않는다(두 번 옮기지 않게).
 */
export function useKeepScroll<T extends HTMLElement>() {
  const ref = useRef<T>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined' || nativeAnchoring()) return;
    let last = el.offsetHeight;
    // ResizeObserver 는 레이아웃 뒤·그리기 전에 불려 옮긴 자리가 한 프레임도 어긋나 보이지 않는다.
    const observer = new ResizeObserver(() => {
      const delta = el.offsetHeight - last;
      last += delta;
      if (delta === 0) return;
      const bottomBefore = el.getBoundingClientRect().bottom - delta;
      if (bottomBefore <= 0) window.scrollBy({ top: delta, behavior: 'instant' });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return ref;
}
