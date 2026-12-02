import type { YutResult } from '@/types/yutmadang';
import { RESULT_NAME } from './yutMadangData';

/**
 * 윷가락 넷 — 비트 i 가 서면 가락 i 가 젖혀짐(배가 위, 무늬가 보임). 가락 0 에 빽도 표시. 서버가 보낸 모양을 그리기만 한다.
 */
export function YutSticks({ sticks, result, shaking, fxKey }: { sticks: number | null; result: YutResult | null; shaking: boolean; fxKey: number }) {
  return (
    <div
      className={`ym-sticks${shaking ? ' ym-sticks-shaking' : ''}${sticks !== null ? ' ym-sticks-landed' : ''}`}
      key={fxKey}
      aria-label={result ? `윷 결과 ${RESULT_NAME[result]}` : '윷가락'}
      role="img"
    >
      {[0, 1, 2, 3].map((i) => {
        const flat = sticks !== null && (sticks & (1 << i)) !== 0;
        return (
          <span
            key={i}
            className={`ym-stick${flat ? ' ym-stick-flat' : ' ym-stick-round'}${i === 0 ? ' ym-stick-marked' : ''}`}
            style={{ ['--ym-i' as string]: i }}
            aria-hidden="true"
          >
            {flat && <span className="ym-stick-x" />}
            {i === 0 && flat && <span className="ym-stick-back">빽</span>}
          </span>
        );
      })}
      {result && <span className="ym-sticks-result">{RESULT_NAME[result]}</span>}
    </div>
  );
}
