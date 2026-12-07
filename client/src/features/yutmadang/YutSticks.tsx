import type { CSSProperties } from 'react';
import type { YutResult } from '@/types/yutmadang';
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
 * 던지기 하나의 장면(D-377) — 패턴과 가락마다의 몸짓. 결정적이다: 같은 `seed`·`sticks` 는 모든 화면·다시 그리기에서 같은 장면.
 * `seed` 는 그 던지기를 가리키는 값(이벤트 서버 순번 + 좌석)을 넘길 것.
 */
export function tossPlan(seed: number, sticks: number): YutTossPlan {
  const mixed = Math.imul((seed | 0) ^ 0x5bd1e995, 0x9e3779b1) ^ Math.imul((sticks & 0xf) + 1, 0x85ebca6b);
  const rand = seededRandom(mixed);
  const pick = (lo: number, hi: number) => lo + (hi - lo) * rand();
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
    const peak = pick(range.peak[0], range.peak[1]);
    // 쏟아질 때는 모두 같은 쪽으로 돈다, 다른 패턴은 가락마다 제멋대로
    const spinSign = pattern === 'pour' ? side : rand() < 0.5 ? -1 : 1;
    const spin = spinSign * pick(range.spin[0], range.spin[1]);
    return { tilt: round1(tilt), rise: round1(rise), dx: round1(dx), peak: Math.round(peak), spin: Math.round(spin) };
  });
  return { pattern, side, poses };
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
 * 윷가락 넷 — 비트 i 가 서면 가락 i 가 젖혀짐(배가 위, X 무늬가 보임). 가락 0 은 빽도 가락(배에 붉은 띠 — 빽도가 나오면 "빽" 딱지도 붙는다). 서버가 보낸 모양을 그리기만 한다.
 *
 * <p>연출(D-350·D-370): 흔드는 동안 `.ym-sticks-shaking`(손에 쥔 듯 들려 크게 달그락), 던지고 서버 답을 기다리는 동안
 * `.ym-sticks-waiting`(들린 채 천천히 흔들림), 결과가 있으면 `.ym-sticks-landed`(가락이 높이 솟아 돌며 떨어지고 멍석에 튕겨 흩어진 뒤
 * 결과 도장이 쾅 찍힌다 — 윷·모는 빛 번짐과 불티). `fxKey` 가 바뀌면 안쪽 줄을 새로 붙여 연출이 다시 돈다 — 새 던지기에만 바뀌는 값을 넘길 것.
 *
 * <p>패턴(D-377): 결과가 있으면 {@link tossPlan} 이 `seed`(없으면 `fxKey`)와 가락 모양으로 패턴 하나와 가락마다의 몸짓을 고른다 —
 * 루트에 `ym-toss-<패턴>`·`data-toss`. 같은 던지기는 모든 화면에서 같은 장면이다(서버 순번을 시드로 넘길 것).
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
}: {
  sticks: number | null;
  result: YutResult | null;
  shaking: boolean;
  fxKey: number;
  waiting?: boolean;
  compact?: boolean;
  /** 던지기를 가리키는 값(D-377 — 패턴의 시드). 없으면 `fxKey`. */
  seed?: number;
}) {
  const big = result === 'YUT' || result === 'MO';
  const plan = tossPlan(seed ?? fxKey, sticks ?? 0);
  // 흔드는·기다리는 동안은 패턴 클래스를 붙이지 않는다(패턴의 animation-name 이 흔들기 연출을 덮지 않게).
  const tossing = sticks !== null && !compact && !shaking && !waiting;
  const cls = [
    'ym-sticks',
    compact && 'ym-sticks-compact',
    shaking && 'ym-sticks-shaking',
    waiting && !shaking && 'ym-sticks-waiting',
    sticks !== null && 'ym-sticks-landed',
    tossing && `ym-toss-${plan.pattern}`,
    big && 'ym-sticks-big',
    result && `ym-sticks-is-${result.toLowerCase()}`,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      className={cls}
      style={{ ...TIMING_VARS, ['--ym-side' as string]: `${plan.side * POUR_SIDE_PX}px` } as CSSProperties}
      data-toss={tossing ? plan.pattern : undefined}
      aria-label={result ? `윷 결과 ${RESULT_NAME[result]}` : '윷가락'} role="img">
      <span className="ym-sticks-row" key={fxKey}>
        <span className="ym-sticks-sticks">
          {sticks !== null && !compact && <span className="ym-sticks-impact" aria-hidden="true" />}
          {[0, 1, 2, 3].map((i) => {
            const flat = sticks !== null && (sticks & (1 << i)) !== 0;
            return (
              <span
                key={i}
                className={`ym-stick${flat ? ' ym-stick-flat' : ' ym-stick-round'}${i === 0 ? ' ym-stick-marked' : ''}`}
                style={poseVars(i, plan.poses[i])}
                aria-hidden="true"
              >
                <svg className="ym-stick-svg" viewBox="0 0 16 60">
                  <rect className="ym-stick-body" x="1" y="1" width="14" height="58" rx="7" />
                  {flat ? (
                    <>
                      <path className="ym-stick-x" d="M5 10l6 5M11 10l-6 5M5 27.5l6 5M11 27.5l-6 5M5 45l6 5M11 45l-6 5" />
                      {i === 0 && <rect className="ym-stick-band" x="1.6" y="19.5" width="12.8" height="4" rx="1" />}
                      {i === 0 && <rect className="ym-stick-band" x="1.6" y="37" width="12.8" height="4" rx="1" />}
                    </>
                  ) : (
                    <>
                      <path className="ym-stick-shine" d="M5 8v44" />
                      <path className="ym-stick-grain" d="M10.5 12v9M10.5 30v14" />
                    </>
                  )}
                </svg>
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
        </span>
      </span>
    </div>
  );
}
