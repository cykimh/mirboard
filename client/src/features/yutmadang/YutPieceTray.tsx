import { MARK_PATH, PIECE_R } from './YutBoard';
import { SIDE_KEY } from './yutMadangData';

interface Props {
  /** 그릴 편(내 편, 관전자는 차례인 편). −1 이면 비운다. */
  side: number;
  /** 대기 말(HOME) 수 — 다 난 말은 그리지 않는다(좌석 띠의 "난 말 n/N" 이 말한다). */
  count: number;
  /** 내 편이면 판의 내 말처럼 테두리가 굵다. */
  mine: boolean;
  /** 지금 대기 말을 고를 수 있다(새 말 내기·카드 대상) — 판의 고를 수 있는 말처럼 빛나고 누를 수 있다. */
  pickable: boolean;
  /** 대기 말을 골라 둔 상태(판에 갈 곳이 떠 있다). */
  selected: boolean;
  onPick: () => void;
  /** 누르면 하는 일(보조기기 이름 뒤쪽) — 기본 "새 말 내기", 카드 대상이면 "○○ 대상". */
  action?: string;
}

/** 말 사이 간격(판 좌표) — 조금 겹쳐 줄 세운다(네 개여도 멍석 구석에 들어가게). */
const GAP = 7.2;
const PAD = 6;

/**
 * 멍석 오른쪽 위 구석의 대기 말(D-378) — 판의 말 그림(편 색 + 모양 무늬)을 개수만큼 줄 세운다. 예전의 [새 말 내기] 버튼 대신이다.
 * 고를 수 있을 때만 버튼(누르면 판에 갈 곳이 뜬다, 다시 누르면 풀린다), 그 밖(남의 차례·관전)에는 그림만. 멍석 흐름 밖(절대 위치)이라
 * 개수·버튼 여부가 멍석 높이를 바꾸지 않는다(D-370). 2:2 는 편의 말 한 벌을 함께 쓰므로 내 편 대기 말이다.
 */
export function YutPieceTray({ side, count, mine, pickable, selected, onPick, action = '새 말 내기' }: Props) {
  const n = side >= 0 ? count : 0;
  const width = PAD * 2 + Math.max(0, n - 1) * GAP;
  const art =
    n > 0 ? (
      <svg className="ym-tray-pieces" viewBox={`0 0 ${width} 13`} style={{ width: `${(width / 13) * 1.75}rem` }} aria-hidden="true">
        <g className={`ym-side-${SIDE_KEY[side] ?? 'red'}${mine ? ' ym-stack-mine' : ''}`}>
          {Array.from({ length: n }, (_, i) => (
            <g key={i} transform={`translate(${PAD + i * GAP} 6.5)`}>
              {pickable && <circle className={`ym-pick-ring${selected ? ' ym-tray-ring-on' : ''}`} r={PIECE_R + 1.3} />}
              <circle className="ym-piece" r={PIECE_R} />
              <circle className="ym-piece-rim" r={PIECE_R - 1.05} />
              <path className="ym-piece-mark" d={MARK_PATH[side % MARK_PATH.length]} />
            </g>
          ))}
        </g>
      </svg>
    ) : null;
  return (
    <div className="ym-tray">
      {n > 0 &&
        (pickable ? (
          <button
            type="button"
            className={`ym-tray-btn ym-tray-pickable${selected ? ' ym-tray-selected' : ''}`}
            aria-label={`대기 말 ${n}개 — ${action}`}
            aria-pressed={selected}
            onClick={onPick}
          >
            {art}
          </button>
        ) : (
          <div className="ym-tray-btn" role="img" aria-label={`대기 말 ${n}개`}>
            {art}
          </div>
        ))}
    </div>
  );
}
