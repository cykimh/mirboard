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
 * 가락마다 다른 몸짓 — 멈춘 기울기·높이(tilt·rise), 흩어짐(dx), 솟는 높이(peak), 공중에서 도는 양(spin, 0 쪽으로만 줄어든다).
 * 흩어짐은 작게 둔다(도장 자리를 넘보지 않게).
 */
const STICK_POSE = [
  { tilt: -9, rise: 2, dx: -5, peak: -150, spin: -540 },
  { tilt: 5, rise: -3, dx: 2, peak: -178, spin: 420 },
  { tilt: -4, rise: 3, dx: -2, peak: -162, spin: -400 },
  { tilt: 10, rise: -1, dx: 6, peak: -140, spin: 560 },
] as const;

function poseVars(i: number): CSSProperties {
  const p = STICK_POSE[i];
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
}: {
  sticks: number | null;
  result: YutResult | null;
  shaking: boolean;
  fxKey: number;
  waiting?: boolean;
  compact?: boolean;
}) {
  const big = result === 'YUT' || result === 'MO';
  const cls = [
    'ym-sticks',
    compact && 'ym-sticks-compact',
    shaking && 'ym-sticks-shaking',
    waiting && !shaking && 'ym-sticks-waiting',
    sticks !== null && 'ym-sticks-landed',
    big && 'ym-sticks-big',
    result && `ym-sticks-is-${result.toLowerCase()}`,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={cls} style={TIMING_VARS} aria-label={result ? `윷 결과 ${RESULT_NAME[result]}` : '윷가락'} role="img">
      <span className="ym-sticks-row" key={fxKey}>
        <span className="ym-sticks-sticks">
          {sticks !== null && !compact && <span className="ym-sticks-impact" aria-hidden="true" />}
          {[0, 1, 2, 3].map((i) => {
            const flat = sticks !== null && (sticks & (1 << i)) !== 0;
            return (
              <span
                key={i}
                className={`ym-stick${flat ? ' ym-stick-flat' : ' ym-stick-round'}${i === 0 ? ' ym-stick-marked' : ''}`}
                style={poseVars(i)}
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
