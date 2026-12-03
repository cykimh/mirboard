import type { YutResult } from '@/types/yutmadang';
import { RESULT_NAME } from './yutMadangData';

/**
 * 윷가락 넷 — 비트 i 가 서면 가락 i 가 젖혀짐(배가 위, X 무늬가 보임). 가락 0 은 빽도 가락(배에 붉은 띠 — 빽도가 나오면 "빽" 딱지도 붙는다). 서버가 보낸 모양을 그리기만 한다.
 *
 * <p>연출(D-350): 흔드는 동안 `.ym-sticks-shaking`(달그락 떨림), 결과가 있으면 `.ym-sticks-landed`(가락이 하나씩 튀어 떨어지고 결과 도장이
 * 찍힌다). `fxKey` 가 바뀌면 안쪽 줄을 새로 붙여 떨어지는 연출이 다시 돈다 — 새 던지기에만 바뀌는 값을 넘길 것.
 */
export function YutSticks({ sticks, result, shaking, fxKey }: { sticks: number | null; result: YutResult | null; shaking: boolean; fxKey: number }) {
  return (
    <div
      className={`ym-sticks${shaking ? ' ym-sticks-shaking' : ''}${sticks !== null ? ' ym-sticks-landed' : ''}`}
      aria-label={result ? `윷 결과 ${RESULT_NAME[result]}` : '윷가락'}
      role="img"
    >
      <span className="ym-sticks-row" key={fxKey}>
        {[0, 1, 2, 3].map((i) => {
          const flat = sticks !== null && (sticks & (1 << i)) !== 0;
          return (
            <span
              key={i}
              className={`ym-stick${flat ? ' ym-stick-flat' : ' ym-stick-round'}${i === 0 ? ' ym-stick-marked' : ''}`}
              style={{ ['--ym-i' as string]: i }}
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
        {result && <span className={`ym-sticks-result ym-sticks-result-${result.toLowerCase()}`}>{RESULT_NAME[result]}</span>}
      </span>
    </div>
  );
}
