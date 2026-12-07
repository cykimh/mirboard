import { useEffect, useId, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { YutResult } from '@/types/yutmadang';
import { motionReduced, useCardAnimStore } from '@/features/theme/cardAnimStore';
import { RESULT_NAME } from './yutMadangData';

/**
 * 던지기 연출 박자(D-370) — CSS 는 이 값을 `.ym-sticks` 의 CSS 변수로 받는다(31 의 윷가락 구역이 숫자를 따로 쓰지 않는다).
 * 소리(`tableSfx` 의 `yut.land`)가 박자를 맞출 때도 이 값을 볼 것.
 *
 * <ul>
 *   <li>{@link YUT_TOSS_MS} — 가락 하나가 솟았다 떨어져 튕기고 멈출 때까지.</li>
 *   <li>{@link YUT_STICK_STEP_MS} — 가락 사이 간격(가락 i 는 i × 이 값 뒤에 출발).</li>
 *   <li>{@link YUT_LAND_MS} — 첫 가락이 멍석에 처음 닿는 때(`ym-stick-toss` 의 {@link YUT_LAND_FRACTION} 지점).
 *       가락 i 는 `YUT_LAND_MS + i × YUT_STICK_STEP_MS`.</li>
 *   <li>{@link YUT_RESULT_MS} — 결과 도장이 찍히기 시작하는 때(마지막 가락이 닿은 뒤).</li>
 * </ul>
 */
export const YUT_TOSS_MS = 760;
export const YUT_STICK_STEP_MS = 60;
/** `ym-stick-toss` 키프레임에서 가락이 처음 닿는 지점(31 의 `60%` 단계와 같은 값). */
export const YUT_LAND_FRACTION = 0.6;
export const YUT_LAND_MS = Math.round(YUT_TOSS_MS * YUT_LAND_FRACTION);
export const YUT_RESULT_MS = YUT_LAND_MS + 3 * YUT_STICK_STEP_MS + 90;

const TIMING_VARS = {
  '--ym-toss-ms': `${YUT_TOSS_MS}ms`,
  '--ym-step-ms': `${YUT_STICK_STEP_MS}ms`,
  '--ym-land-ms': `${YUT_LAND_MS}ms`,
  '--ym-result-ms': `${YUT_RESULT_MS}ms`,
} as CSSProperties;

/**
 * 던지기 패턴(D-377) — 던지기마다 하나를 고른다. 키프레임은 31 의 D-377 구역(`ym-toss-<이름>`, `spin` 은 D-370 의 `ym-stick-toss`).
 * 패턴이 달라도 첫 닿음(60% = {@link YUT_LAND_FRACTION})·두 번째 닿음(84%)·도장 시각은 같다 — 소리(`yut.land`) 박자가 그대로다.
 *
 * <ul>
 *   <li>`spin` — 높이 던져 빙글 돌다 떨어져 한 번 튄다.</li>
 *   <li>`slide` — 낮게 흩뿌려 닿은 뒤 바깥으로 미끄러진다.</li>
 *   <li>`clash` — 공중에서 가운데로 모여 부딪혀 흩어지고 크게 튄다.</li>
 *   <li>`topple` — 끝으로 서서 닿았다가 휘청 넘어진다.</li>
 *   <li>`cascade` — 손에 들린 채 흔들리다 하나씩 뚝 떨어진다.</li>
 *   <li>`pour` — 한쪽에서 몰려 쏟아져 그쪽으로 조금 밀린다.</li>
 *   <li>`roll` — 낮게 굴러 뒤집히며(좌우로 납작해졌다 펴짐) 멈춘다.</li>
 * </ul>
 */
export const YUT_TOSS_PATTERNS = ['spin', 'slide', 'clash', 'topple', 'cascade', 'pour', 'roll'] as const;
export type YutTossPattern = (typeof YUT_TOSS_PATTERNS)[number];

/** 멈춘 자리의 범위(D-377) — 흩어짐은 도장 자리·멍석을 넘보지 않게 좁게. 오른쪽 끝 가락(3)은 도장 쪽이라 더 좁다. */
export const YUT_TOSS_LIMITS = { dx: 8, lastDx: 5, rise: 3, tilt: 13, toppleTilt: 8 } as const;

/**
 * 힘(D-382)이 연출을 키우는 배율 — 힘 1 이면 솟는 높이 ×(1 + peak), 도는 양 ×(1 + spin), 공중에서 한쪽으로 쏠리는 거리 far(px).
 * 멈춘 자리(기울기·흩어짐·높이 어긋남)와 박자(닿는 때·도장)는 힘과 무관하다.
 */
export const YUT_POWER_BOOST = { peak: 0.45, spin: 0.9, far: 26 } as const;

/** 패턴마다 솟는 높이(px, 음수 = 위)·공중에서 도는 양(deg, 크기만 — 방향은 시드). */
const TOSS_RANGE: Record<YutTossPattern, { peak: readonly [number, number]; spin: readonly [number, number] }> = {
  spin: { peak: [-185, -140], spin: [380, 600] },
  slide: { peak: [-58, -34], spin: [60, 200] },
  clash: { peak: [-160, -120], spin: [200, 420] },
  topple: { peak: [-150, -110], spin: [300, 480] },
  cascade: { peak: [-100, -80], spin: [20, 80] },
  pour: { peak: [-90, -50], spin: [120, 300] },
  roll: { peak: [-110, -70], spin: [0, 60] },
};

/** 쏟아지는 쪽의 출발 거리(px) — `pour` 만 쓴다. */
const POUR_SIDE_PX = 64;

export interface YutStickPose {
  /** 멈춘 기울기(deg). */
  tilt: number;
  /** 멈춘 높이 어긋남(px). */
  rise: number;
  /** 멈춘 가로 흩어짐(px). */
  dx: number;
  /** 솟는 높이(px). */
  peak: number;
  /** 공중에서 도는 양(deg, 0 쪽으로만 줄어든다). */
  spin: number;
}

export interface YutTossPlan {
  pattern: YutTossPattern;
  /** 쏟아지는 쪽(−1 왼쪽, 1 오른쪽) — `pour` 의 출발 쪽, 다른 패턴은 도는 방향의 치우침. */
  side: -1 | 1;
  /** 공중에서 가락 줄 전체가 쏠리는 거리(px, D-382 — 힘에 비례, 닿기 전에 0 으로 돌아온다). */
  far: number;
  poses: YutStickPose[];
}

/** 32비트 시드 → [0, 1) 수열(mulberry32). 같은 시드는 늘 같은 수열 — `Math.random` 을 쓰지 않는다(D-377). */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * 던지기 하나의 장면(D-377) — 패턴과 가락마다의 몸짓. 결정적이다: 같은 `seed`·`sticks`·`power` 는 모든 화면·다시 그리기에서 같은 장면.
 * `seed` 는 그 던지기를 가리키는 값(이벤트 서버 순번 + 좌석)을 넘길 것. `power`(0~1, D-382)는 이벤트가 실어 온 던진 힘 — 패턴·멈춘 자리는
 * 그대로 두고 솟는 높이·도는 양·공중 쏠림만 {@link YUT_POWER_BOOST} 만큼 키운다.
 */
export function tossPlan(seed: number, sticks: number, power = 0): YutTossPlan {
  const mixed = Math.imul((seed | 0) ^ 0x5bd1e995, 0x9e3779b1) ^ Math.imul((sticks & 0xf) + 1, 0x85ebca6b);
  const rand = seededRandom(mixed);
  const pick = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const p = clamp(Number.isFinite(power) ? power : 0, 0, 1);
  const pattern = YUT_TOSS_PATTERNS[Math.floor(rand() * YUT_TOSS_PATTERNS.length) % YUT_TOSS_PATTERNS.length];
  const side: -1 | 1 = rand() < 0.5 ? -1 : 1;
  const range = TOSS_RANGE[pattern];
  const maxTilt = pattern === 'topple' ? YUT_TOSS_LIMITS.toppleTilt : YUT_TOSS_LIMITS.tilt;
  const poses = [0, 1, 2, 3].map((i): YutStickPose => {
    const tiltSign = rand() < 0.5 ? -1 : 1;
    const tilt = tiltSign * pick(3, maxTilt);
    const rise = pick(-YUT_TOSS_LIMITS.rise, YUT_TOSS_LIMITS.rise);
    // 쏟아지면 흘러가는 쪽(출발 쪽의 반대)으로 조금 밀려 멈춘다(범위 안에서)
    const lean = pattern === 'pour' ? -side * 3 : 0;
    const hi = i === 3 ? YUT_TOSS_LIMITS.lastDx : YUT_TOSS_LIMITS.dx;
    const dx = clamp(pick(-7, 7) + lean, -YUT_TOSS_LIMITS.dx, hi);
    const peak = pick(range.peak[0], range.peak[1]) * (1 + YUT_POWER_BOOST.peak * p);
    // 쏟아질 때는 모두 같은 쪽으로 돈다, 다른 패턴은 가락마다 제멋대로
    const spinSign = pattern === 'pour' ? side : rand() < 0.5 ? -1 : 1;
    const spin = spinSign * pick(range.spin[0], range.spin[1]) * (1 + YUT_POWER_BOOST.spin * p);
    return { tilt: round1(tilt), rise: round1(rise), dx: round1(dx), peak: Math.round(peak), spin: Math.round(spin) };
  });
  return { pattern, side, far: Math.round(side * YUT_POWER_BOOST.far * p) || 0, poses };
}

/** 낙(D-382)에 멍석 밖으로 튕겨 나가는 가락 — 던지기 시드로 결정적으로 고른다(모든 화면에서 같은 가락). */
export function nakStickOf(seed: number): number {
  return (Math.imul((seed | 0) ^ 0x27d4eb2f, 0x165667b1) >>> 30) & 3;
}

// ── 흔들기(D-382) — 손안에서 달그락거리는 가락. 프레임마다 값을 넣는다(CSS 한 박자처럼 일정하지 않게). ──

/** 가락마다 다른 흔들림 — 주기(Hz)·진폭(px·deg)·위상. 넷이 맞춰 움직이지 않게 서로 어긋난 값. */
const SHAKE_STICKS = [
  { fx: 7.3, fy: 11.1, fr: 5.9, ax: 3.4, ay: 5.0, ar: 13, ph: 0.4 },
  { fx: 8.9, fy: 9.4, fr: 7.7, ax: 4.2, ay: 6.2, ar: 10, ph: 2.1 },
  { fx: 6.1, fy: 12.6, fr: 6.6, ax: 3.0, ay: 4.4, ar: 16, ph: 4.0 },
  { fx: 9.7, fy: 10.2, fr: 8.4, ax: 4.7, ay: 5.6, ar: 11, ph: 5.3 },
] as const;
/** 부딪히는 "툭"을 고르는 칸(ms) — 칸마다 확률로 한 번, 칸 안에서 빠르게 꺼진다. */
export const SHAKE_KNOCK_MS = 150;
/** 툭이 꺼지는 빠르기(ms, 지수 감쇠의 시간 상수). */
const KNOCK_DECAY_MS = 45;

/** 두 정수 → [0, 1) (결정적 — `Math.random` 없음). */
function hash01(a: number, b: number): number {
  let h = Math.imul((a | 0) ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

export interface ShakeOffset {
  x: number;
  y: number;
  r: number;
}

/**
 * 가락 i 의 흔들림(px·deg) — 시각 `t`(ms)와 힘 `power`(0~1)의 결정적 함수. 느린 흔들림 + 빠른 떨림(힘이 클수록 떨림 몫이 커진다)
 * 위에 가끔 부딪히는 툭(힘이 클수록 잦고 세다)이 얹힌다. 주기는 힘과 무관하다(힘이 바뀌어도 위상이 튀지 않게 진폭만 바꾼다).
 */
export function shakeOffset(i: number, t: number, power: number): ShakeOffset {
  const s = SHAKE_STICKS[i & 3];
  const p = clamp(Number.isFinite(power) ? power : 0, 0, 1);
  const amp = 0.55 + 0.75 * p;
  const fast = 0.25 + 0.6 * p;
  const sec = t / 1000;
  const w = (f: number, ph: number) => Math.sin(2 * Math.PI * f * sec + ph);
  let x = s.ax * amp * (0.75 * w(s.fx, s.ph) + fast * 0.5 * w(s.fx * 2.7, s.ph * 1.7));
  let y = s.ay * amp * (0.7 * w(s.fy, s.ph + 1) + fast * 0.45 * w(s.fy * 2.3, s.ph * 0.6));
  let r = s.ar * amp * (0.8 * w(s.fr, s.ph + 2) + fast * 0.4 * w(s.fr * 3.1, s.ph * 1.3));
  const slotF = t / SHAKE_KNOCK_MS + i * 0.37;
  const slot = Math.floor(slotF);
  if (hash01(slot, i) < 0.12 + 0.3 * p) {
    const k = Math.exp(-((slotF - slot) * SHAKE_KNOCK_MS) / KNOCK_DECAY_MS);
    const dir = hash01(slot, i + 11) < 0.5 ? -1 : 1;
    x += dir * (3 + 5 * p) * k;
    y -= (4 + 6 * p) * k;
    r += dir * (8 + 14 * p) * k;
  }
  return { x: round1(x), y: round1(y), r: round1(r) };
}

/** 가락을 쥔 손 전체의 흔들림(px) — 가락마다의 흔들림 밑에 깔린다. */
export function handOffset(t: number, power: number): { x: number; y: number } {
  const p = clamp(Number.isFinite(power) ? power : 0, 0, 1);
  const amp = 0.6 + 0.8 * p;
  const sec = t / 1000;
  return {
    x: round1(3 * amp * Math.sin(2 * Math.PI * 2.1 * sec) + 1.2 * p * Math.sin(2 * Math.PI * 5.3 * sec + 1)),
    y: round1(2.5 * amp * Math.sin(2 * Math.PI * 3.3 * sec + 1)),
  };
}

/** 남의 흔들기의 힘(D-382) — 미리보기에 힘이 없으니 시각만으로 출렁이는 값(0.35~0.75). */
export function remoteShakePower(t: number): number {
  const sec = t / 1000;
  return round1(0.55 + 0.14 * Math.sin(sec * 1.3) + 0.06 * Math.sin(sec * 3.7 + 0.5));
}

/**
 * 흔드는 동안 프레임마다 가락·손의 흔들림 변수를 넣는다(D-382). 연출이 꺼졌거나 동작 줄이기면 돌지 않는다(가락은 들린 채 멈춤).
 * 돌고 있는 동안 `live` 가 참 — 31 은 그때만 CSS 흔들기 대신 이 변수를 쓴다.
 */
function useNaturalShake(
  active: boolean,
  rowRef: RefObject<HTMLSpanElement>,
  power: (() => number) | undefined,
  restartKey: number,
): boolean {
  const [live, setLive] = useState(false);
  const powerRef = useRef(power);
  powerRef.current = power;
  useEffect(() => {
    if (!active) return;
    if (!useCardAnimStore.getState().enabled || motionReduced()) return;
    const row = rowRef.current;
    const raf = typeof window !== 'undefined' ? window.requestAnimationFrame : undefined;
    if (!row || !raf) return;
    const group = row.querySelector<HTMLElement>('.ym-sticks-sticks');
    const sticks = [...row.querySelectorAll<HTMLElement>('.ym-stick')];
    const t0 = performance.now();
    let id = 0;
    const step = (now: number) => {
      const t = now - t0;
      const p = powerRef.current ? powerRef.current() : remoteShakePower(t);
      sticks.forEach((el, i) => {
        const o = shakeOffset(i, t, p);
        el.style.setProperty('--ym-jx', `${o.x}px`);
        el.style.setProperty('--ym-jy', `${o.y}px`);
        el.style.setProperty('--ym-jr', `${o.r}deg`);
      });
      if (group) {
        const h = handOffset(t, p);
        group.style.setProperty('--ym-hx', `${h.x}px`);
        group.style.setProperty('--ym-hy', `${h.y}px`);
      }
      id = raf(step);
    };
    id = raf(step);
    setLive(true);
    return () => {
      window.cancelAnimationFrame?.(id);
      for (const el of sticks) ['--ym-jx', '--ym-jy', '--ym-jr'].forEach((v) => el.style.removeProperty(v));
      group?.style.removeProperty('--ym-hx');
      group?.style.removeProperty('--ym-hy');
      setLive(false);
    };
  }, [active, rowRef, restartKey]);
  return active && live;
}

function poseVars(i: number, p: YutStickPose): CSSProperties {
  return {
    ['--ym-i' as string]: i,
    ['--ym-tilt' as string]: `${p.tilt}deg`,
    ['--ym-rise' as string]: `${p.rise}px`,
    ['--ym-dx' as string]: `${p.dx}px`,
    ['--ym-peak' as string]: `${p.peak}px`,
    ['--ym-spin' as string]: `${p.spin}deg`,
  } as CSSProperties;
}

/** 윷·모 도장 둘레에 튀는 불티 수(각도는 고르게). */
const SPARKS = 10;

/**
 * 윷가락 하나의 그림(D-382 — 입체). 등(둥근 면)은 원통 음영(가장자리 어둡고 왼쪽 가운데 밝은 빛줄기), 배(평평한 면)는 나뭇결 + X 무늬,
 * 양 끝은 두께가 보이는 단면(나이테), 아래로 두께 한 겹. 날아가며 기울 때는 옆면 층(`.ym-stick-side`)이 잠깐 비친다(31 의 연출).
 * 그라데이션 id 는 가락마다 `useId` 로 따로 — 한 문서에 가락이 여럿이어도 겹치지 않는다. 색은 31 의 판 토큰(라이트/다크)을 `stop-color` 로 받는다.
 */
function StickArt({ flat, marked }: { flat: boolean; marked: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const face = `ym-stk-${uid}-face`;
  const len = `ym-stk-${uid}-len`;
  const end = `ym-stk-${uid}-end`;
  const side = `ym-stk-${uid}-side`;
  return (
    <svg className="ym-stick-svg" viewBox="0 0 16 60">
      <defs>
        {flat ? (
          <linearGradient id={face} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" className="ym-stick-st-belly-edge" />
            <stop offset="0.35" className="ym-stick-st-belly-hi" />
            <stop offset="0.7" className="ym-stick-st-belly" />
            <stop offset="1" className="ym-stick-st-belly-edge" />
          </linearGradient>
        ) : (
          <linearGradient id={face} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" className="ym-stick-st-back-dark" />
            <stop offset="0.26" className="ym-stick-st-back-hi" />
            <stop offset="0.52" className="ym-stick-st-back" />
            <stop offset="1" className="ym-stick-st-back-deep" />
          </linearGradient>
        )}
        <linearGradient id={len} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="ym-stick-st-shade" />
          <stop offset="0.16" className="ym-stick-st-clear" />
          <stop offset="0.84" className="ym-stick-st-clear" />
          <stop offset="1" className="ym-stick-st-shade" />
        </linearGradient>
        <radialGradient id={end} cx="0.42" cy="0.45" r="0.62">
          <stop offset="0" className="ym-stick-st-end-hi" />
          <stop offset="1" className="ym-stick-st-end" />
        </radialGradient>
        <linearGradient id={side} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" className="ym-stick-st-side-dark" />
          <stop offset="0.5" className="ym-stick-st-side" />
          <stop offset="1" className="ym-stick-st-side-dark" />
        </linearGradient>
      </defs>
      {/* 두께 — 몸통 아래로 비치는 한 겹(멍석에 놓인 나무 토막의 옆) */}
      <rect className="ym-stick-depth" x="1.6" y="2.4" width="14" height="58" rx="6" ry="3.6" />
      <rect className="ym-stick-body" x="1" y="1" width="14" height="58" rx="6" ry="3.6" fill={`url(#${face})`} />
      {flat ? (
        <>
          <path
            className="ym-stick-wood"
            d="M4.6 7c-.7 8 .8 14 0 22s.6 15-.1 24M7.4 6.5c.6 7-.7 12 .1 19s-.4 13 .2 20 0 8-.2 8M10.6 7c-.5 6 .9 13 .1 21s.5 14-.2 25M12.4 9c.4 9-.5 18 .2 27s-.3 11 0 15"
          />
          <ellipse className="ym-stick-knot" cx="9.6" cy="33.5" rx="1.3" ry="2.4" />
          <path className="ym-stick-x" d="M5 10l6 5M11 10l-6 5M5 27.5l6 5M11 27.5l-6 5M5 45l6 5M11 45l-6 5" />
          {marked && <rect className="ym-stick-band" x="1.6" y="19.5" width="12.8" height="4" rx="1" />}
          {marked && <rect className="ym-stick-band" x="1.6" y="37" width="12.8" height="4" rx="1" />}
        </>
      ) : (
        <>
          <path className="ym-stick-grain" d="M10.5 12v9M10.5 30v14M12.6 18v20" />
          <path className="ym-stick-shine" d="M5.2 8.5v43" />
          <path className="ym-stick-glint" d="M5.4 12v7" />
        </>
      )}
      {/* 길이 방향 음영 — 양 끝이 살짝 어둡다(둥근 끝으로 굽어 내려가는 면) */}
      <rect className="ym-stick-len" x="1" y="1" width="14" height="58" rx="6" ry="3.6" fill={`url(#${len})`} />
      {/* 양 끝 단면 — 나이테가 보이는 잘린 면 */}
      <ellipse className="ym-stick-end" cx="8" cy="4.2" rx="5.4" ry="2.3" fill={`url(#${end})`} />
      <ellipse className="ym-stick-end" cx="8" cy="55.8" rx="5.4" ry="2.3" fill={`url(#${end})`} />
      <ellipse className="ym-stick-ring" cx="8" cy="4.2" rx="2.6" ry="1" />
      <ellipse className="ym-stick-ring" cx="8" cy="55.8" rx="2.6" ry="1" />
      {/* 옆면 — 날아가며 모로 설 때만 비친다(31 의 `ym-stick-side` 연출, 멈추면 투명) */}
      <rect className="ym-stick-side" x="1" y="1" width="14" height="58" rx="6" ry="3.6" fill={`url(#${side})`} />
      <path className="ym-stick-side-line" d="M5.5 6v48M10.5 6v48" />
    </svg>
  );
}

/**
 * 윷가락 넷 — 비트 i 가 서면 가락 i 가 젖혀짐(배가 위, X 무늬가 보임). 가락 0 은 빽도 가락(배에 붉은 띠 — 빽도가 나오면 "빽" 딱지도 붙는다). 서버가 보낸 모양을 그리기만 한다.
 *
 * <p>연출(D-350·D-370): 흔드는 동안 `.ym-sticks-shaking`(손에 쥔 듯 들려 달그락 — D-382 부터는 {@link shakeOffset} 을 프레임마다 넣는다:
 * 가락마다 다른 진폭·주기, 가끔 툭 부딪힘, `shakePower` 가 클수록 세게. 남의 흔들기는 {@link remoteShakePower}), 던지고 서버 답을 기다리는 동안
 * `.ym-sticks-waiting`(들린 채 천천히 흔들림), 결과가 있으면 `.ym-sticks-landed`(가락이 높이 솟아 돌며 떨어지고 멍석에 튕겨 흩어진 뒤
 * 결과 도장이 쾅 찍힌다 — 윷·모는 빛 번짐과 불티). `fxKey` 가 바뀌면 안쪽 줄을 새로 붙여 연출이 다시 돈다 — 새 던지기에만 바뀌는 값을 넘길 것.
 *
 * <p>패턴(D-377): 결과가 있으면 {@link tossPlan} 이 `seed`(없으면 `fxKey`)와 가락 모양으로 패턴 하나와 가락마다의 몸짓을 고른다 —
 * 루트에 `ym-toss-<패턴>`·`data-toss`. 같은 던지기는 모든 화면에서 같은 장면이다(서버 순번을 시드로 넘길 것). `power`(D-382)가 클수록
 * 높이·멀리·많이 돌며 날아간다(박자 불변).
 *
 * <p>낙(D-382): `nak` 이면 시드로 고른 가락 하나({@link nakStickOf})가 멍석 밖으로 튕겨 나가고 도장 자리에 빨간 "낙!".
 *
 * <p>자리(D-370): 가락 줄과 도장 자리는 늘 같은 크기다(도장이 없어도 자리를 비워 둔다). 솟고 튀는 움직임은 transform·opacity 만 —
 * 멍석·판을 밀지 않는다. `compact` 는 오곡밥 고르기 창의 작은 가락(짧게 떨어지기만).
 */
export function YutSticks({
  sticks,
  result,
  shaking,
  fxKey,
  waiting = false,
  compact = false,
  seed,
  power = 0,
  nak = false,
  shakePower,
}: {
  sticks: number | null;
  result: YutResult | null;
  shaking: boolean;
  fxKey: number;
  waiting?: boolean;
  compact?: boolean;
  /** 던지기를 가리키는 값(D-377 — 패턴의 시드). 없으면 `fxKey`. */
  seed?: number;
  /** 던진 힘 0~1(D-382 — 이벤트 값). */
  power?: number;
  /** 낙(D-382) — 결과 없이 사라진 던지기. */
  nak?: boolean;
  /** 흔드는 동안 지금의 힘(D-382 — 내 누름의 게이지 값). 없으면 남의 흔들기처럼 출렁인다. */
  shakePower?: () => number;
}) {
  const big = result === 'YUT' || result === 'MO';
  const plan = tossPlan(seed ?? fxKey, sticks ?? 0, power);
  const rowRef = useRef<HTMLSpanElement>(null);
  const live = useNaturalShake(shaking && !compact, rowRef, shakePower, fxKey);
  // 흔드는·기다리는 동안은 패턴 클래스를 붙이지 않는다(패턴의 animation-name 이 흔들기 연출을 덮지 않게).
  const tossing = sticks !== null && !compact && !shaking && !waiting;
  // 낙 가락도 던지는 장면에만(다음 흔들기에는 넷 다 손에 쥔다).
  const nakIndex = nak && tossing ? nakStickOf(seed ?? fxKey) : -1;
  const cls = [
    'ym-sticks',
    compact && 'ym-sticks-compact',
    shaking && 'ym-sticks-shaking',
    live && 'ym-sticks-live',
    waiting && !shaking && 'ym-sticks-waiting',
    sticks !== null && 'ym-sticks-landed',
    tossing && 'ym-sticks-fly',
    tossing && `ym-toss-${plan.pattern}`,
    nakIndex >= 0 && 'ym-sticks-nak',
    big && 'ym-sticks-big',
    result && `ym-sticks-is-${result.toLowerCase()}`,
  ]
    .filter(Boolean)
    .join(' ');
  const label = nak ? '윷 결과 낙' : result ? `윷 결과 ${RESULT_NAME[result]}` : '윷가락';
  return (
    <div
      className={cls}
      style={
        {
          ...TIMING_VARS,
          ['--ym-side' as string]: `${plan.side * POUR_SIDE_PX}px`,
          ['--ym-far' as string]: `${plan.far}px`,
        } as CSSProperties
      }
      data-toss={tossing ? plan.pattern : undefined}
      aria-label={label} role="img">
      <span className="ym-sticks-row" key={fxKey} ref={rowRef}>
        <span className="ym-sticks-sticks">
          {sticks !== null && !compact && <span className="ym-sticks-impact" aria-hidden="true" />}
          {[0, 1, 2, 3].map((i) => {
            const flat = sticks !== null && (sticks & (1 << i)) !== 0;
            const isNak = i === nakIndex;
            return (
              <span
                key={i}
                className={`ym-stick${flat ? ' ym-stick-flat' : ' ym-stick-round'}${i === 0 ? ' ym-stick-marked' : ''}${isNak ? ' ym-stick-nak' : ''}`}
                style={{ ...poseVars(i, plan.poses[i]), ...(isNak ? { ['--ym-nak-dir' as string]: i < 2 ? -1 : 1 } : {}) } as CSSProperties}
                aria-hidden="true"
              >
                <StickArt flat={flat} marked={i === 0} />
                {i === 0 && result === 'BACK_DO' && <span className="ym-stick-back">빽</span>}
              </span>
            );
          })}
        </span>
        <span className="ym-sticks-stamp-slot">
          {big && !compact && (
            <span className="ym-sticks-burst" aria-hidden="true">
              <span className="ym-sticks-flare" />
              {Array.from({ length: SPARKS }, (_, i) => (
                <span key={i} className="ym-spark" style={{ ['--ym-a' as string]: `${(360 / SPARKS) * i + 9}deg`, ['--ym-k' as string]: i % 3 }} />
              ))}
            </span>
          )}
          {result && <span className={`ym-sticks-result ym-sticks-result-${result.toLowerCase()}`}>{RESULT_NAME[result]}</span>}
          {nak && !result && <span className="ym-sticks-result ym-sticks-result-nak">낙!</span>}
        </span>
      </span>
    </div>
  );
}
