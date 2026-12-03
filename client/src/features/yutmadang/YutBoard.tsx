import type { YutBoardView, YutPieceView } from '@/types/yutmadang';
import { BOARD_LINES, BOK_NODES, CORNER_NODES, NODE_NAME, NODE_XY, SIDE_KEY } from './yutMadangData';

/** 판 위 표시 — 도착 칸(이동)·대상 칸(장승)·대상 말뭉치(카드). */
export interface NodeMark {
  node: number;
  /** 표에 적는 글자(도·개·연날리기 등). */
  label: string;
  kind: 'move' | 'card' | 'target' | 'finish';
  onPick: () => void;
}

export interface StackRef {
  side: number;
  piece: number;
}

interface Props {
  board: YutBoardView;
  mySide: number;
  /** 누를 수 있는 말뭉치(대표 말 번호) — 편별. */
  pickable: ReadonlyArray<StackRef>;
  selected: StackRef | null;
  marks: NodeMark[];
  /** 마지막 이동(연출) — 지난 칸. */
  trail: number[];
  fxSeq: number;
  onStack: (ref: StackRef) => void;
}

interface Stack {
  side: number;
  node: number;
  pieces: YutPieceView[];
  hidden: boolean;
  charmed: boolean;
}

function stacksOf(board: YutBoardView): Stack[] {
  const out: Stack[] = [];
  board.sides.forEach((pieces, side) => {
    const byKey = new Map<string, Stack>();
    for (const p of pieces) {
      if (p.where !== 'BOARD') continue;
      const key = `${p.node}/${p.hidden}`;
      const st = byKey.get(key);
      if (st) {
        st.pieces.push(p);
        st.charmed ||= p.charmed;
      } else byKey.set(key, { side, node: p.node, pieces: [p], hidden: p.hidden, charmed: p.charmed });
    }
    out.push(...byKey.values());
  });
  return out;
}

const R = 4.2;

/**
 * 윷판 29칸(SVG, 0~100 정사각). 말뭉치는 편 색 + 모양(색약) + 업힌 수, 같은 칸에 같이 선 다른 편은 나란히. 갈 수 있는 곳·대상은 서버가
 * 보낸 값을 표시만 한다(클라는 길을 계산하지 않는다). 눌림은 칸 표시(`marks`)와 말뭉치(`pickable`)만 받는다.
 */
export function YutBoard({ board, mySide, pickable, selected, marks, trail, fxSeq, onStack }: Props) {
  const stacks = stacksOf(board);
  const byNode = new Map<number, Stack[]>();
  for (const st of stacks) {
    const list = byNode.get(st.node) ?? [];
    list.push(st);
    byNode.set(st.node, list);
  }
  const isPickable = (st: Stack) =>
    pickable.some((r) => r.side === st.side && st.pieces.some((p) => p.piece === r.piece));
  const isSelected = (st: Stack) =>
    selected !== null && selected.side === st.side && st.pieces.some((p) => p.piece === selected.piece);
  const totems = new Set(board.totems.map((t) => t.node));
  const trailSet = new Set(trail);

  return (
    <svg className="ym-board" viewBox="0 0 100 107" role="group" aria-label="윷판">
      <rect className="ym-board-bg" x="1" y="1" width="98" height="98" rx="4" />
      {BOARD_LINES.map(([a, b]) => (
        <line
          key={`${a}-${b}`}
          className="ym-board-line"
          x1={NODE_XY[a][0]}
          y1={NODE_XY[a][1]}
          x2={NODE_XY[b][0]}
          y2={NODE_XY[b][1]}
        />
      ))}
      {NODE_XY.map(([x, y], node) => (
        <g key={node} className="ym-node-g">
          <circle
            className={`ym-node${CORNER_NODES.has(node) ? ' ym-node-corner' : ''}${BOK_NODES.has(node) ? ' ym-node-bok' : ''}${
              trailSet.has(node) ? ' ym-node-trail' : ''
            }`}
            cx={x}
            cy={y}
            r={CORNER_NODES.has(node) ? 3.6 : 2.4}
          >
            <title>{NODE_NAME[node]}</title>
          </circle>
          {totems.has(node) && (
            <g className="ym-totem" transform={`translate(${x} ${y - 5.5})`} aria-label={`${NODE_NAME[node]} 장승`}>
              <rect x="-1.2" y="-3" width="2.4" height="6" rx="1" />
              <circle cx="0" cy="-3.2" r="1.6" />
            </g>
          )}
        </g>
      ))}
      <text className="ym-node-label" x={NODE_XY[0][0]} y={NODE_XY[0][1] + 6.5} textAnchor="end">
        참먹이(출발)
      </text>

      {[...byNode.entries()].map(([node, list]) =>
        list.map((st, i) => {
          const [nx, ny] = NODE_XY[node];
          const offset = (i - (list.length - 1) / 2) * (R * 1.9);
          const cx = nx + offset;
          const cy = ny;
          const pick = isPickable(st);
          const rep = Math.min(...st.pieces.map((p) => p.piece));
          return (
            <g
              key={`${st.side}-${node}-${st.hidden}-${fxSeq}`}
              className={`ym-stack ym-side-${SIDE_KEY[st.side] ?? 'red'}${st.side === mySide ? ' ym-stack-mine' : ''}${
                st.hidden ? ' ym-stack-hidden' : ''
              }${st.charmed ? ' ym-stack-charmed' : ''}${pick ? ' ym-stack-pickable' : ''}${
                isSelected(st) ? ' ym-stack-selected' : ''
              }`}
              transform={`translate(${cx} ${cy})`}
              role={pick ? 'button' : undefined}
              tabIndex={pick ? 0 : undefined}
              aria-label={`${NODE_NAME[node]}의 말 ${st.pieces.length}개${st.hidden ? '(숨음)' : ''}${st.charmed ? '(부적)' : ''}`}
              onClick={pick ? () => onStack({ side: st.side, piece: rep }) : undefined}
              onKeyDown={
                pick
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') onStack({ side: st.side, piece: rep });
                    }
                  : undefined
              }
            >
              {st.charmed && <circle className="ym-charm-ring" r={R + 1.4} />}
              <circle className="ym-piece" r={R} />
              <path className="ym-piece-mark" d={MARK_PATH[st.side % MARK_PATH.length]} />
              {st.pieces.length > 1 && (
                <text className="ym-stack-count" x={R * 0.85} y={-R * 0.6} textAnchor="middle">
                  {st.pieces.length}
                </text>
              )}
            </g>
          );
        }),
      )}

      {marks.map((m, i) => {
        // 나기는 판 밖 — 참먹이 바로 아래 띠(viewBox 를 7 늘린 자리)에 둔다.
        const [x, y] = m.node >= 0 ? NODE_XY[m.node] : [NODE_XY[0][0] - 8, 102];
        const dy = 0;
        return (
          <g
            key={`${m.node}-${m.label}-${i}`}
            className={`ym-mark ym-mark-${m.kind}`}
            transform={`translate(${x} ${y + dy})`}
            role="button"
            tabIndex={0}
            aria-label={`${m.node >= 0 ? NODE_NAME[m.node] : '나기'} — ${m.label}`}
            onClick={m.onPick}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') m.onPick();
            }}
          >
            <circle r={5.6} />
            <text y="1.4" textAnchor="middle">
              {m.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** 편마다 다른 표식(색만으로 가르지 않는다) — 동그라미·세모·네모·별 모양 무늬. */
const MARK_PATH = [
  'M0 -1.8a1.8 1.8 0 1 0 0.01 0z',
  'M0 -2.2L2 1.4H-2z',
  'M-1.7 -1.7h3.4v3.4h-3.4z',
  'M0 -2.3L0.7 -0.7L2.3 -0.6L1.1 0.5L1.5 2.2L0 1.3L-1.5 2.2L-1.1 0.5L-2.3 -0.6L-0.7 -0.7z',
];
