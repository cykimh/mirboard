import { useLayoutEffect, useRef, useState } from 'react';

/**
 * D-361 — 메인 넓은 화면의 왼쪽 단(랭킹·열린 방)이 긴 오른쪽 단(게임 묶음)을 따라오게 하는 sticky 의 `top`(px).
 *
 * 단이 화면보다 짧으면 위에서 `gap` 만큼 띄워 붙는다(`top-4` 와 같다). 화면보다 길면 `top` 이 음수가 되어, 단의 **아래 끝이
 * 화면 아래에서 `gap` 만큼 보일 때까지** 그대로 스크롤된 뒤 붙는다 — 그냥 위에 붙이면 화면보다 긴 단의 아래쪽(방 목록·관전
 * 입력)이 페이지 끝에 닿을 때까지 가려진다. 단 높이(ResizeObserver)·화면 높이(resize)가 바뀔 때마다 다시 잰다.
 * sticky 가 아닌 폭(한 단)에서는 `top` 이 무시되므로 그대로 둬도 된다.
 */
export function useStickyTop<T extends HTMLElement>(gap = 16) {
  const ref = useRef<T>(null);
  const [top, setTop] = useState(gap);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setTop(Math.min(gap, Math.round(window.innerHeight - el.offsetHeight - gap)));
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(el);
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [gap]);

  return { ref, top };
}
