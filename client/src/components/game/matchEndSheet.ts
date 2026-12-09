import { useCallback, useLayoutEffect, useRef, type Ref, type RefCallback } from 'react';

/**
 * D-384 — 판 끝 결과 시트(`MatchEndCard`·`GameEndedNote`, 화면 아래 고정)의 높이를 `<html>` 인라인 CSS 변수로 둔다. 판 끝 레이팅 카드
 * (`30-app-fx.css` 의 `.fx-rating-layer`)가 이 값으로 시트 바로 위에 쌓인다. 시트가 모두 사라지면 변수를 지운다 — 그때 레이팅 카드는
 * 예전 자리(위쪽 가운데)다.
 */
export const GAME_END_SHEET_VAR = '--game-end-sheet-h';

/** 지금 떠 있는 시트들(보통 하나). 마지막에 높이가 바뀐 시트의 값을 쓴다. */
const live = new Set<HTMLElement>();

function write(el: HTMLElement | null) {
  const root = document.documentElement;
  if (!el) {
    root.style.removeProperty(GAME_END_SHEET_VAR);
    return;
  }
  // offsetHeight 는 등장 연출의 transform 과 무관한 레이아웃 높이다.
  root.style.setProperty(GAME_END_SHEET_VAR, `${Math.round(el.offsetHeight)}px`);
}

/** 시트 요소에 붙이는 ref — 붙어 있는 동안 높이를 재 변수에 쓰고(ResizeObserver), 떨어지면 지운다. 게임이 넘긴 ref 도 같이 채운다. */
export function useMatchEndSheetHeight<T extends HTMLElement>(outer?: Ref<T>): RefCallback<T> {
  const node = useRef<T | null>(null);
  const outerRef = useRef(outer);
  outerRef.current = outer;

  useLayoutEffect(() => {
    const el = node.current;
    if (!el) return;
    live.add(el);
    write(el);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => write(el));
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      live.delete(el);
      const rest = [...live];
      write(rest.length > 0 ? rest[rest.length - 1] : null);
    };
  }, []);

  return useCallback((el: T | null) => {
    node.current = el;
    const o = outerRef.current;
    if (typeof o === 'function') o(el);
    else if (o) (o as { current: T | null }).current = el;
  }, []);
}
