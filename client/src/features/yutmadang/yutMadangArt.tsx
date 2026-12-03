import { useRef, type ReactNode } from 'react';
import type { YutCard } from '@/types/yutmadang';
import type { CardInfo } from './yutMadangData';

/**
 * 윷마당 "대보름 마당" 그림(D-350) — 전부 직접 그린 인라인 SVG(외부 그림·글꼴 없음, `id` 없음 — 여러 번 그려도 겹치지 않는다).
 * 색은 CSS 가 칠한다(31 의 `.ym-emblem` 구역): `.ym-e-line` 먹선, `.ym-e-fill` 갈래 색 면, `.ym-e-paper` 종이 면, `.ym-e-ink` 먹 면,
 * `.ym-e-accent` 갈래 색 선.
 */

/** 카드 갈래 → 클래스 꼬리(`ym-card-g-*`). 갈래는 색 띠 + 문양 + 글자로 가른다(색만으로 가르지 않는다). */
export const GROUP_KEY: Record<CardInfo['group'], string> = {
  던지기: 'throw',
  움직임: 'move',
  방해: 'block',
  지키기: 'guard',
  역전: 'turn',
};

const RAYS = [0, 60, 120, 180, 240, 300].map((deg) => {
  const r = (deg * Math.PI) / 180;
  const p = (d: number) => `${(13 + d * Math.cos(r)).toFixed(1)} ${(13 + d * Math.sin(r)).toFixed(1)}`;
  return `M${p(7.2)}L${p(10)}`;
}).join('');

const RING = [0, 1, 2, 3, 4, 5].map((i) => {
  const r = ((i * 60 - 90) * Math.PI) / 180;
  return [16 + 10 * Math.cos(r), 16 + 10 * Math.sin(r)] as const;
});

const EMBLEMS: Record<YutCard, ReactNode> = {
  // 오곡밥 — 고봉으로 담은 밥그릇.
  OGOKBAP: (
    <>
      <path className="ym-e-fill ym-e-line" d="M8 16c1-6 4.5-9 8-9s7 3 8 9z" />
      <path className="ym-e-paper ym-e-line" d="M5 16h22c0 6-4.5 10-11 10S5 22 5 16z" />
      <path className="ym-e-line" d="M12 28h8" />
      <circle className="ym-e-ink" cx="13.5" cy="12.5" r="0.9" />
      <circle className="ym-e-ink" cx="17" cy="10.5" r="0.9" />
      <circle className="ym-e-ink" cx="19.5" cy="13.5" r="0.9" />
    </>
  ),
  // 쥐불놀이 — 줄 끝의 깡통 불이 그리는 불 동그라미.
  JWIBULNORI: (
    <>
      <circle className="ym-e-accent ym-e-dash" cx="16" cy="16" r="11" />
      <path className="ym-e-line" d="M16 16L24 21.5" />
      <circle className="ym-e-ink" cx="16" cy="16" r="1.4" />
      <circle className="ym-e-fill ym-e-line" cx="25" cy="22.3" r="3.6" />
      <path className="ym-e-accent" d="M27.5 17.5l1.5-2.5M29.5 21l2-1" />
    </>
  ),
  // 더위팔기 — 해를 옆 사람에게 넘긴다.
  DEOWIPALGI: (
    <>
      <circle className="ym-e-fill ym-e-line" cx="13" cy="13" r="5" />
      <path className="ym-e-accent" d={RAYS} />
      <path className="ym-e-line" d="M15 25h13M24 21l4 4-4 4" />
    </>
  ),
  // 연날리기 — 방패연과 꼬리.
  YEONNALLIGI: (
    <>
      <path className="ym-e-fill ym-e-line" d="M16 3l9 10-9 13-9-13z" />
      <path className="ym-e-line ym-e-thin" d="M16 3v23M7 13h18" />
      <path className="ym-e-line" d="M16 26c-3 2 3 3 0 5" />
    </>
  ),
  // 널뛰기 — 널 위에서 한 사람은 뛰어오르고 한 사람은 내려앉는다.
  NEOLTTWIGI: (
    <>
      <path className="ym-e-fill ym-e-line" d="M12 28l4-8 4 8z" />
      <path className="ym-e-line ym-e-thick" d="M4 24L28 15" />
      <circle className="ym-e-ink" cx="7" cy="19" r="2.8" />
      <circle className="ym-e-fill ym-e-line" cx="25" cy="6.5" r="2.8" />
      <path className="ym-e-accent" d="M25 11v2.5" />
    </>
  ),
  // 강강술래 — 달 아래 손잡고 도는 원.
  GANGGANGSULLAE: (
    <>
      <circle className="ym-e-line ym-e-thin" cx="16" cy="16" r="10" />
      <circle className="ym-e-paper ym-e-line" cx="16" cy="16" r="3.4" />
      {RING.map(([x, y], i) => (
        <circle key={i} className={i % 2 === 0 ? 'ym-e-fill ym-e-line' : 'ym-e-ink'} cx={x} cy={y} r="2.7" />
      ))}
    </>
  ),
  // 지름길 열쇠.
  JIREUMGIL: (
    <>
      <path className="ym-e-line ym-e-thick" d="M14.5 14.5L27 27M21.5 21.5l3-3M25 25l3-3" />
      <circle className="ym-e-fill ym-e-line" cx="11" cy="11" r="5.5" />
      <circle className="ym-e-paper" cx="11" cy="11" r="1.8" />
    </>
  ),
  // 줄다리기 — 가운데 깃발을 단 밧줄.
  JULDARIGI: (
    <>
      <path className="ym-e-line ym-e-thick" d="M3 19q3.25-4 6.5 0t6.5 0 6.5 0 6.5 0" />
      <path className="ym-e-line" d="M16 8v11" />
      <path className="ym-e-fill ym-e-line" d="M16 8l6 2.5-6 2.5z" />
      <path className="ym-e-accent" d="M6 26l-3-1.5 3-1.5M26 26l3-1.5-3-1.5" />
    </>
  ),
  // 장승.
  JANGSEUNG: <Totem />,
  // 까치 소식.
  KKACHI: (
    <>
      <path className="ym-e-line ym-e-thick" d="M9 15L3 9" />
      <ellipse className="ym-e-ink" cx="15" cy="17" rx="7.5" ry="5.5" />
      <ellipse className="ym-e-paper" cx="15" cy="19.2" rx="4.6" ry="2.6" />
      <circle className="ym-e-ink" cx="22" cy="11.5" r="3.8" />
      <path className="ym-e-fill ym-e-line ym-e-thin" d="M25.5 10.5l4.5 1.2-4.5 1.8z" />
      <circle className="ym-e-paper" cx="23" cy="11" r="0.9" />
      <path className="ym-e-line" d="M13.5 22.5v4.5M17 22.5v4.5" />
    </>
  ),
  // 부적 — 붉은 글씨를 쓴 종이.
  BUJEOK: (
    <>
      <rect className="ym-e-paper ym-e-line" x="9" y="3.5" width="14" height="25" rx="1.5" />
      <path className="ym-e-accent" d="M13 8.5h6M16 8.5v4.5M12.5 13h7l-7 5.5h7M16 18.5v5.5" />
    </>
  ),
  // 숨바꼭질 — 장독 뒤에서 내다보는 얼굴.
  SUMBAKKOKJIL: (
    <>
      <path className="ym-e-paper ym-e-line" d="M10.5 14a5.5 5.5 0 0 1 11 0z" />
      <circle className="ym-e-ink" cx="14" cy="11.5" r="1" />
      <circle className="ym-e-ink" cx="18" cy="11.5" r="1" />
      <path className="ym-e-fill ym-e-line" d="M8 14h16c2.5 4 2.5 9-1 14H9c-3.5-5-3.5-10-1-14z" />
      <path className="ym-e-line ym-e-thin" d="M8.5 18h15" />
    </>
  ),
  // 액막이 — 막아 주는 방패.
  AENGMAGI: (
    <>
      <path className="ym-e-fill ym-e-line" d="M16 3.5l10 3.5v8c0 6-4 10.5-10 13-6-2.5-10-7-10-13V7z" />
      <path className="ym-e-check" d="M11.5 15.5l3.5 3.5 6-6.5" />
    </>
  ),
  // 복주머니.
  BOKJUMEONI: (
    <>
      <path className="ym-e-fill ym-e-line" d="M10 12c-5 4-6 10-3 14 2 2 16 2 18 0 3-4 2-10-3-14z" />
      <path className="ym-e-paper ym-e-line" d="M10 12c2-1.5 2-4 1-6.5 2 1 3 1 5 0 2 1 3 1 5 0-1 2.5-1 5 1 6.5z" />
      <circle className="ym-e-paper" cx="16" cy="20" r="2.4" />
    </>
  ),
  // 참먹이 — 나는 곳의 깃발.
  CHAMMEOGI: (
    <>
      <path className="ym-e-fill ym-e-line" d="M10 5h14l-4 4 4 4H10z" />
      <path className="ym-e-line ym-e-thick" d="M10 28V4" />
      <path className="ym-e-line" d="M5 28h13" />
    </>
  ),
  // 고싸움 — 맞부딪는 두 고.
  GOSSAUM: (
    <>
      <path className="ym-e-line ym-e-thick" d="M4 27c2-9 5-15 9-18M28 27c-2-9-5-15-9-18" />
      <circle className="ym-e-fill ym-e-line" cx="12.5" cy="8.5" r="3.2" />
      <circle className="ym-e-ink" cx="19.5" cy="8.5" r="3.2" />
      <path className="ym-e-accent" d="M16 1.5v3M12 3l1 1.5M20 3l-1 1.5" />
    </>
  ),
};

/** 장승 한 기(32 그리드) — 카드 문양과 윷판 위 표시가 같이 쓴다. */
export function Totem() {
  return (
    <>
      <rect className="ym-e-fill ym-e-line" x="10.5" y="9" width="11" height="20" rx="3" />
      <path className="ym-e-ink ym-e-line" d="M8.5 9h15l-2.5-5h-10z" />
      <circle className="ym-e-ink" cx="14" cy="14.5" r="1.3" />
      <circle className="ym-e-ink" cx="18" cy="14.5" r="1.3" />
      <path className="ym-e-line" d="M13.5 20h5M16 16.5v1.5" />
      <path className="ym-e-line ym-e-thin" d="M13.5 24h5" />
    </>
  );
}

/** 카드 문양 — 작은 정사각 그림(장식이라 보조기기에는 숨긴다 — 이름은 카드 글자가 말한다). */
export function CardEmblem({ card }: { card: YutCard }) {
  return (
    <svg className="ym-emblem" viewBox="0 0 32 32" aria-hidden="true">
      {EMBLEMS[card]}
    </svg>
  );
}

/** 값의 정체가 바뀔 때마다 1 씩 오르는 번호 — 새 던지기·새 이동에만 연출을 다시 걸려고 `key` 에 쓴다(`fxSeq` 는 다른 이벤트에도 오른다). */
export function useIdentitySeq(value: unknown): number {
  const ref = useRef({ value, n: 0 });
  if (ref.current.value !== value) ref.current = { value, n: ref.current.n + 1 };
  return ref.current.n;
}
