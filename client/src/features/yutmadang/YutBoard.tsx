import type { PieceMovedPayload, YutBoardView, YutPieceView } from '@/types/yutmadang';
import { Totem, useIdentitySeq } from './yutMadangArt';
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
  /** 마지막 이동(연출) — 이 세션이 받은 이벤트에만 선다. 도착한 말뭉치가 내려앉고, 잡힌 말이 튕겨 나간다. */
  lastMove?: PieceMovedPayload | null;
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
/** 눌림 넓이(반지름) — 휴대폰 390px 에서 지름 약 44px. 이웃 칸(16.8 간격)과 겹치지 않는다. */
const HIT_R = 6.1;
/** 업힌 말을 몇 겹까지 그리나(그 위는 숫자 배지가 말한다). */
const MAX_LAYERS = 3;
const LAYER_DY = 1.25;

/** 편마다 다른 표식(색만으로 가르지 않는다) — 동그라미·세모·네모·별 모양 무늬. */
const MARK_PATH = [
  'M0 -1.8a1.8 1.8 0 1 0 0.01 0z',
  'M0 -2.2L2 1.4H-2z',
  'M-1.7 -1.7h3.4v3.4h-3.4z',
  'M0 -2.3L0.7 -0.7L2.3 -0.6L1.1 0.5L1.5 2.2L0 1.3L-1.5 2.2L-1.1 0.5L-2.3 -0.6L-0.7 -0.7z',
];

/** 복 칸의 복 무늬 — 네 잎 꽃(작은 동그라미 넷 + 가운데 점). */
function BokMark({ x, y, big }: { x: number; y: number; big: boolean }) {
  const d = big ? 1.75 : 1.35;
  const r = big ? 1.15 : 0.9;
  return (
    <g className="ym-bok-mark" transform={`translate(${x} ${y})`} aria-hidden="true">
      <circle cx={0} cy={-d} r={r} />
      <circle cx={d} cy={0} r={r} />
      <circle cx={0} cy={d} r={r} />
      <circle cx={-d} cy={0} r={r} />
      <circle className="ym-bok-core" r={r * 0.62} />
    </g>
  );
}

/** 표시 글자 수 → 알약 너비(짧으면 동그라미). */
function markWidth(label: string): number {
  return Math.max(11.2, label.length * 3.05 + 3.4);
}

/**
 * 윷판 29칸(SVG, 0~100 정사각 + 아래 나기 띠 7). "대보름 마당" — 한지 판에 먹선, 방(가운데)은 보름달, 복 칸 4곳은 금빛 복 무늬.
 * 말뭉치는 편 색 + 모양(색약) + 업힌 겹·숫자, 같은 칸에 같이 선 다른 편은 나란히. 갈 수 있는 곳·대상은 서버가 보낸 값을 표시만 한다
 * (클라는 길을 계산하지 않는다). 눌림은 칸 표시(`marks`)와 말뭉치(`pickable`)만 받는다.
 */
export function YutBoard({ board, mySide, pickable, selected, marks, trail, lastMove = null, onStack }: Props) {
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
  const moveId = useIdentitySeq(lastMove);
  const capturedSides = lastMove && lastMove.to >= 0 ? [...new Set(lastMove.captured.map(([side]) => side))] : [];

  return (
    <svg className="ym-board" viewBox="0 0 100 107" role="group" aria-label="윷판">
      <rect className="ym-board-bg" x="1" y="1" width="98" height="98" rx="5" />
      <rect className="ym-board-inner" x="3.2" y="3.2" width="93.6" height="93.6" rx="3.4" />
      <circle className="ym-board-moonglow" cx="50" cy="50" r="19" />
      <circle className="ym-board-moonglow" cx="50" cy="50" r="11.5" />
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
      {NODE_XY.map(([x, y], node) => {
        const corner = CORNER_NODES.has(node);
        const bok = BOK_NODES.has(node);
        const room = node === 22;
        return (
          <g key={node} className="ym-node-g">
            {trailSet.has(node) && <circle className="ym-node-trail-ring" cx={x} cy={y} r={(corner ? 4.5 : 2.7) + 1.3} />}
            <circle
              className={`ym-node${corner ? ' ym-node-corner' : ''}${bok ? ' ym-node-bok' : ''}${room ? ' ym-node-room' : ''}${
                node === 0 ? ' ym-node-start' : ''
              }${trailSet.has(node) ? ' ym-node-trail' : ''}`}
              cx={x}
              cy={y}
              r={room ? 5.2 : corner ? 4.5 : 2.7}
            >
              <title>{NODE_NAME[node]}</title>
            </circle>
            {bok && <BokMark x={x} y={y} big={room} />}
            {node === 0 && <path className="ym-start-arrow" d={`M${x} ${y + 2.2}V${y - 1.6}M${x - 1.9} ${y}L${x} ${y - 2.2}L${x + 1.9} ${y}`} />}
          </g>
        );
      })}
      {/* 모서리 이름 — 칸 옆, 길 바깥쪽 여백에(칸·말에 가리지 않게) */}
      <text className="ym-node-label" x={84} y={96.2} textAnchor="middle">
        출발
      </text>
      <text className="ym-node-label" x={84} y={5.9} textAnchor="middle">
        모
      </text>
      <text className="ym-node-label" x={16.4} y={5.9} textAnchor="middle">
        뒷모
      </text>
      <text className="ym-node-label" x={16.4} y={96.2} textAnchor="middle">
        찌모
      </text>
      <text className="ym-node-label" x={50} y={58.6} textAnchor="middle">
        방
      </text>

      {board.totems.map((t) => {
        if (!totems.has(t.node)) return null;
        const [x, y] = NODE_XY[t.node];
        return (
          <g key={`totem-${t.node}`} className="ym-totem" transform={`translate(${x - 8.4} ${y - 7.4}) scale(0.26)`} aria-label={`${NODE_NAME[t.node]} 장승`}>
            <Totem />
          </g>
        );
      })}

      {[...byNode.entries()].map(([node, list]) =>
        list.map((st, i) => {
          const [nx, ny] = NODE_XY[node];
          // 같이 선 편은 나란히 — 가장자리 칸에서는 판 안쪽으로 당긴다.
          const half = ((list.length - 1) / 2) * (R * 1.9);
          const cx = Math.min(94.4 - half, Math.max(5.6 + half, nx)) + (i - (list.length - 1) / 2) * (R * 1.9);
          const cy = ny;
          const pick = isPickable(st);
          const rep = Math.min(...st.pieces.map((p) => p.piece));
          const layers = Math.min(st.pieces.length, MAX_LAYERS);
          const top = -(layers - 1) * LAYER_DY;
          const landed = lastMove !== null && lastMove.to === node && lastMove.side === st.side;
          return (
            <g
              key={`${st.side}-${node}-${st.hidden}`}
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
              {pick && <circle className="ym-hit" r={HIT_R} />}
              <g className={`ym-stack-body${landed ? ' ym-stack-landed' : ''}`} key={landed ? moveId : 'still'}>
                <ellipse className="ym-piece-shadow" cx={0.5} cy={R * 0.78} rx={R * 0.98} ry={R * 0.36} />
                {(pick || isSelected(st)) && <circle className="ym-pick-ring" cy={top / 2} r={R + 1.7} />}
                {st.charmed && <circle className="ym-charm-ring" cy={top / 2} r={R + 1.5} />}
                {Array.from({ length: layers }, (_, k) => (
                  <circle key={k} className={`ym-piece${k < layers - 1 ? ' ym-piece-under' : ''}`} cy={-k * LAYER_DY} r={R} />
                ))}
                <circle className="ym-piece-rim" cy={top} r={R - 1.05} />
                <path className="ym-piece-mark" d={MARK_PATH[st.side % MARK_PATH.length]} transform={`translate(0 ${top})`} />
                {st.charmed && (
                  <g className="ym-charm-tag" transform={`translate(${-R * 0.95} ${top - R * 0.95})`}>
                    <rect x="-1.3" y="-1.9" width="2.6" height="3.8" rx="0.4" />
                    <path d="M-0.6 -0.9h1.2l-1.2 1.4h1.2" />
                  </g>
                )}
                {st.pieces.length > 1 && (
                  <g className="ym-stack-badge" transform={`translate(${R * 0.95} ${top - R * 0.8})`}>
                    <circle r="2.25" />
                    <text className="ym-stack-count" y="1.15" textAnchor="middle">
                      {st.pieces.length}
                    </text>
                  </g>
                )}
              </g>
            </g>
          );
        }),
      )}

      {lastMove !== null &&
        capturedSides.map((side, i) => {
          // 잡힌 말은 판 바깥쪽으로 튕겨 나간다(연출만 — 판 상태는 이미 서버 값).
          const [x, y] = NODE_XY[lastMove.to];
          const out = Math.hypot(x - 50, y - 50) || 1;
          const spread = (i - (capturedSides.length - 1) / 2) * 9;
          const gx = ((x - 50) / out) * 16 + spread + (out < 2 ? 14 : 0);
          const gy = ((y - 50) / out) * 16 - 9;
          return (
            <g key={`ghost-${moveId}-${side}`} className={`ym-ghost ym-side-${SIDE_KEY[side] ?? 'red'}`} transform={`translate(${x} ${y})`} aria-hidden="true">
              <g className="ym-ghost-body" style={{ ['--ym-gx' as string]: `${gx.toFixed(1)}px`, ['--ym-gy' as string]: `${gy.toFixed(1)}px` }}>
                <circle className="ym-piece" r={R} />
                <path className="ym-piece-mark" d={MARK_PATH[side % MARK_PATH.length]} />
              </g>
            </g>
          );
        })}

      {marks.map((m, i) => {
        // 나기는 판 밖 — 참먹이 아래 띠(viewBox 를 7 늘린 자리)에 둔다. 긴 글자(카드 이름)는 알약으로 늘리고 판 안으로 당긴다.
        // 대상 칸(장승)은 판을 가득 채울 수 있어 작게 그린다.
        const compact = m.kind === 'target';
        const w = compact ? Math.max(8.6, m.label.length * 2.7 + 3) : markWidth(m.label);
        const [nx, ny] = m.node >= 0 ? NODE_XY[m.node] : [98.5 - w / 2, 102.9];
        const x = Math.min(99 - w / 2, Math.max(1 + w / 2, nx));
        const h = m.node < 0 ? 7 : compact ? 8.6 : 11.2;
        return (
          <g
            key={`${m.node}-${m.label}-${i}`}
            className={`ym-mark ym-mark-${m.kind}`}
            transform={`translate(${x} ${ny})`}
            role="button"
            tabIndex={0}
            aria-label={`${m.node >= 0 ? NODE_NAME[m.node] : '나기'} — ${m.label}`}
            onClick={m.onPick}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') m.onPick();
            }}
          >
            <rect className="ym-mark-halo" x={-w / 2 - 1.6} y={-h / 2 - 1.6} width={w + 3.2} height={h + 3.2} rx={h / 2 + 1.6} />
            <rect className="ym-mark-dot" x={-w / 2} y={-h / 2} width={w} height={h} rx={h / 2} />
            <text y="1.1" textAnchor="middle">
              {m.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
