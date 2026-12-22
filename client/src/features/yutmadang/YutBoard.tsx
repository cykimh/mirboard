import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import type { CardUsedPayload, PieceMovedPayload, YutBoardView, YutPieceView } from '@/types/yutmadang';
import { Totem, useIdentitySeq } from './yutMadangArt';
import { BOARD_LINES, BOK_NODES, CORNER_NODES, NODE_NAME, NODE_XY, SIDE_KEY } from './yutMadangData';
import { cardSlides, moveFromOf, movePlan, pointOf, SLIDE_MS, START_NODE, type MovePlan } from './yutMadangMotion';

/** 판 위 표시 — 도착 칸(이동)·대상 칸(장승)·대상 말뭉치(카드). */
export interface NodeMark {
  node: number;
  /** 표에 적는 글자(도·개·연날리기 등). */
  label: string;
  kind: 'move' | 'card' | 'target' | 'finish';
  onPick: () => void;
}

/** 잡은 자리의 표시(D-397) — "잡았다!"(내 편이 잡혔으면 "잡혔다!") + 누구 말 몇 개. */
export interface CaptureNote {
  /** 잡기마다 다른 번호(연출을 새로 건다). */
  id: number;
  node: number;
  lost: boolean;
  title: string;
  text: string;
}

export interface StackRef {
  side: number;
  piece: number;
}

interface Props {
  board: YutBoardView;
  mySide: number;
  /** 누를 수 있는 말뭉치(대표 말 번호) — 편별. 대기 말은 판에 없으니 멍석의 트레이(`YutPieceTray`)가 받는다. */
  pickable: ReadonlyArray<StackRef>;
  selected: StackRef | null;
  marks: NodeMark[];
  /** 마지막 이동(연출) — 지난 칸. */
  trail: number[];
  /** 연출 이벤트 번호(던지기·이동·카드) — 이동·카드 연출은 다음 연출 이벤트가 오기 전까지만 산다. */
  fxSeq: number;
  /**
   * 마지막 이동(연출) — 이 세션이 받은 이벤트에만 선다. 말이 지난 칸을 한 칸씩 뛰어 도착한 뒤(D-378) 도착한 말뭉치가 내려앉고, 잡힌 말이
   * 튕겨 나간다. 연출이 꺼져 있으면 null(바로 그린다).
   */
  lastMove?: PieceMovedPayload | null;
  /** 마지막 카드(연출) — 카드로 자리가 바뀐 말이 짧게 미끄러진다(D-378). 연출이 꺼져 있으면 null. */
  lastCard?: CardUsedPayload | null;
  /** 잡은 자리의 "잡았다!"(D-397) — 언제 걷을지는 게임판이 정한다. 연출이 꺼져 있으면 움직임 없이 글자만. */
  capture?: CaptureNote | null;
  /** 닿는 시각·머무는 시간 CSS 변수(`--ym-arrive`·`--ym-show`) — 좌석 표식과 같은 값. */
  captureStyle?: CSSProperties;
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

/** 말 반지름(판 좌표). */
export const PIECE_R = 4.2;
const R = PIECE_R;
/** 눌림 넓이(반지름) — 휴대폰(판 한 변 308~404px)에서 지름 43~57px(D-395). 이웃 칸(16.8 간격)과 겹치지 않는다. */
const HIT_R = 7;
/** 업힌 말을 몇 겹까지 그리나(그 위는 숫자 배지가 말한다). */
const MAX_LAYERS = 3;
const LAYER_DY = 1.25;

/** 편마다 다른 표식(색만으로 가르지 않는다) — 동그라미·세모·네모·별 모양 무늬. 멍석의 대기 말 트레이도 같은 그림을 쓴다. */
export const MARK_PATH = [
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

/** 말뭉치 그림 한 벌(그림자·고리·겹·무늬·부적·숫자) — 판 위 말뭉치·뛰어가는 말·도착 전 자리 지킴이가 같이 쓴다. */
function StackGlyph({ side, count, charmed, ring }: { side: number; count: number; charmed: boolean; ring: boolean }) {
  const layers = Math.min(count, MAX_LAYERS);
  const top = -(layers - 1) * LAYER_DY;
  return (
    <>
      <ellipse className="ym-piece-shadow" cx={0.5} cy={R * 0.78} rx={R * 0.98} ry={R * 0.36} />
      {ring && <circle className="ym-pick-ring" cy={top / 2} r={R + 1.7} />}
      {charmed && <circle className="ym-charm-ring" cy={top / 2} r={R + 1.5} />}
      {Array.from({ length: layers }, (_, k) => (
        <circle key={k} className={`ym-piece${k < layers - 1 ? ' ym-piece-under' : ''}`} cy={-k * LAYER_DY} r={R} />
      ))}
      <circle className="ym-piece-rim" cy={top} r={R - 1.05} />
      <path className="ym-piece-mark" d={MARK_PATH[side % MARK_PATH.length]} transform={`translate(0 ${top})`} />
      {charmed && (
        <g className="ym-charm-tag" transform={`translate(${-R * 0.95} ${top - R * 0.95})`}>
          <rect x="-1.3" y="-1.9" width="2.6" height="3.8" rx="0.4" />
          <path d="M-0.6 -0.9h1.2l-1.2 1.4h1.2" />
        </g>
      )}
      {count > 1 && (
        <g className="ym-stack-badge" transform={`translate(${R * 0.95} ${top - R * 0.8})`}>
          <circle r="2.25" />
          <text className="ym-stack-count" y="1.15" textAnchor="middle">
            {count}
          </text>
        </g>
      )}
    </>
  );
}

const ms = (n: number) => `${Math.round(n)}ms`;
const px = (n: number) => `${n.toFixed(2)}px`;
const vars = (o: Record<string, string>) => o as CSSProperties;

/** 잡은 자리 표시(D-397) — 고리가 퍼지고 이름표가 튀어나온다. 판 안으로 당기고 눌림을 받지 않는다. */
function CaptureMark({ note, style }: { note: CaptureNote; style?: CSSProperties }) {
  const [nx, ny] = NODE_XY[note.node];
  const w = Math.min(94, Math.max(31, note.text.length * 4 + 5));
  const x = Math.min(98.5 - w / 2, Math.max(1.5 + w / 2, nx));
  const y = ny > 28 ? ny - 16 : ny + 16;
  return (
    <g className={`ym-capture${note.lost ? ' ym-capture-lost' : ''}`} style={style} aria-hidden="true">
      <g transform={`translate(${nx} ${ny})`}>
        <circle className="ym-capture-ring" r={R + 2.4} />
        <circle className="ym-capture-ring ym-capture-ring-late" r={R + 2.4} />
      </g>
      <g transform={`translate(${x} ${y})`}>
        <g className="ym-capture-note">
          <rect x={-w / 2} y={-8} width={w} height={16} rx={4.5} />
          <text className="ym-capture-title" y={-0.6} textAnchor="middle">
            {note.title}
          </text>
          <text className="ym-capture-text" y={5} textAnchor="middle">
            {note.text}
          </text>
        </g>
      </g>
    </g>
  );
}

/**
 * 뛰어가는 말(D-378) — 도착 자리에 두고, 구간마다 한 겹씩 `translate(이전 칸 − 이 칸)` → 0 으로 푸는 CSS 사슬로 그린다(구간 k 는 앞 구간이
 * 끝난 뒤 시작하고, 시작 전에는 시작 값을 붙잡는다 — 겹의 합이 늘 지금 구간의 자리). 타이머·상태 없음. 기본 투명도가 0 이고 연출 동안만
 * 보이므로 동작 줄이기(애니메이션 없음)면 그려지지 않는다 — 판의 말뭉치가 곧바로 도착해 있다.
 */
function Traveler({
  plan,
  end,
  side,
  count,
  charmed,
  mine,
}: {
  plan: MovePlan;
  end: readonly [number, number];
  side: number;
  count: number;
  charmed: boolean;
  mine: boolean;
}) {
  const pts = plan.points.map((p, i) => (i === plan.points.length - 1 ? end : p));
  let inner: ReactNode = (
    <g
      className={plan.kind === 'hop' ? 'ym-hop-arc' : undefined}
      style={vars({ '--ym-seg-ms': ms(plan.stepMs), '--ym-hops': String(pts.length - 1) })}
    >
      <StackGlyph side={side} count={count} charmed={charmed} ring={false} />
    </g>
  );
  for (let k = pts.length - 1; k >= 1; k--) {
    inner = (
      <g
        className={plan.kind === 'hop' ? 'ym-hop-seg' : 'ym-slide-seg'}
        data-node={plan.nodes[k]}
        style={vars({
          '--ym-dx': px(pts[k - 1][0] - pts[k][0]),
          '--ym-dy': px(pts[k - 1][1] - pts[k][1]),
          '--ym-seg-ms': ms(plan.stepMs),
          '--ym-seg-delay': ms((k - 1) * plan.stepMs),
        })}
      >
        {inner}
      </g>
    );
  }
  return (
    <g
      className={`ym-traveler ym-side-${SIDE_KEY[side] ?? 'red'}${mine ? ' ym-stack-mine' : ''}${plan.appear ? ' ym-traveler-appear' : ''}${
        plan.finish && !plan.appear ? ' ym-traveler-finish' : ''
      }`}
      transform={`translate(${end[0]} ${end[1]})`}
      style={vars({ '--ym-total': ms(plan.totalMs) })}
      data-path={plan.nodes.join(',')}
      aria-hidden="true"
    >
      {inner}
    </g>
  );
}

/**
 * 윷판 29칸(SVG, 0~100 정사각 + 아래 나기 띠 7). "대보름 마당" — 한지 판에 먹선, 방(가운데)은 보름달, 복 칸 4곳은 금빛 복 무늬.
 * 말뭉치는 편 색 + 모양(색약) + 업힌 겹·숫자, 같은 칸에 같이 선 다른 편은 나란히. 갈 수 있는 곳·대상은 서버가 보낸 값을 표시만 한다
 * (클라는 길을 계산하지 않는다). 눌림은 칸 표시(`marks`)와 말뭉치(`pickable`)만 받는다.
 *
 * <p>D-378 — 말은 서버가 보낸 지난 칸(`lastMove.path`)을 따라 한 칸씩 뛰어 도착한다(계획 `yutMadangMotion.movePlan`). 도착 말뭉치는 그동안
 * 숨어 있지만 제자리에서 누를 수 있고, 잡힌 말·내려앉기는 도착 시각(`--ym-total`)부터. 연출은 표시만이다 — 판 상태는 이미 서버 값.
 */
export function YutBoard({ board, mySide, pickable, selected, marks, trail, fxSeq, lastMove = null, lastCard = null, capture = null, captureStyle, onStack }: Props) {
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
  const cardId = useIdentitySeq(lastCard);

  // D-378 — 이동 전 판(마지막으로 그린 판). 연출 계획은 이벤트가 바뀐 그 그리기에서 한 번만 세운다 — 다시 붙은 판(늦게 들어옴·스냅샷)은
  // 이전 판이 곧 지금 판이라 계획이 서지 않는다(바로 그린다).
  const prevBoard = useRef(board);
  useEffect(() => {
    prevBoard.current = board;
  }, [board]);
  // 연출은 그 이벤트 뒤 다른 연출 이벤트(던지기·이동·카드 — fxSeq)가 오기 전까지만 산다. 다음 일이 일어나면 남은 연출 없이 제자리에.
  const moveFx = useMemo(
    () => ({
      seq: fxSeq,
      plan: lastMove ? movePlan(lastMove, moveFromOf(prevBoard.current, lastMove.side, lastMove.pieces)) : null,
    }),
    [lastMove], // eslint-disable-line react-hooks/exhaustive-deps -- 이벤트가 바뀐 그 때의 값만
  );
  const cardFx = useMemo(
    () => ({ seq: fxSeq, slides: lastCard ? cardSlides(prevBoard.current, lastCard.board) : null }),
    [lastCard], // eslint-disable-line react-hooks/exhaustive-deps -- 이벤트가 바뀐 그 때의 값만
  );
  const moveFresh = lastMove !== null && moveFx.seq === fxSeq;
  const plan = moveFresh ? moveFx.plan : null;
  const slides = lastCard && cardFx.seq === fxSeq ? cardFx.slides : null;
  const capturedSides = moveFresh && lastMove && lastMove.to >= 0 ? [...new Set(lastMove.captured.map(([side]) => side))] : [];

  // 뛰어가는 말의 끝 자리 — 나면 나기 자리, 아니면 아래에서 도착 말뭉치를 그릴 때 정한다.
  let travelEnd: readonly [number, number] | null = plan && plan.finish ? pointOf(-1) : null;
  let travelCharmed = false;
  let stayOver: ReactNode = null;

  const stackEls = [...byNode.entries()].map(([node, list]) =>
    list.map((st, i) => {
      const [nx, ny] = NODE_XY[node];
      // 같이 선 편은 나란히 — 가장자리 칸에서는 판 안쪽으로 당긴다.
      const half = ((list.length - 1) / 2) * (R * 1.9);
      const cx = Math.min(94.4 - half, Math.max(5.6 + half, nx)) + (i - (list.length - 1) / 2) * (R * 1.9);
      const cy = ny;
      const pick = isPickable(st);
      const rep = Math.min(...st.pieces.map((p) => p.piece));
      const landed = moveFresh && lastMove !== null && lastMove.to === node && lastMove.side === st.side;
      // D-378 — 뛰어오는 말이 닿을 때까지 도착 말뭉치는 보이지 않고(누를 수는 있다), 원래 서 있던 내 말은 자리 지킴이가 그린다.
      const arriving =
        plan !== null && lastMove !== null && landed && st.pieces.some((p) => lastMove.pieces.includes(p.piece));
      if (arriving) {
        travelEnd = [cx, cy];
        const movers = st.pieces.filter((p) => lastMove!.pieces.includes(p.piece));
        const stays = st.pieces.filter((p) => !lastMove!.pieces.includes(p.piece));
        travelCharmed = movers.some((p) => p.charmed);
        if (stays.length > 0) {
          stayOver = (
            <g
              key={`stay-${moveId}`}
              className={`ym-traveler ym-side-${SIDE_KEY[st.side] ?? 'red'}${st.side === mySide ? ' ym-stack-mine' : ''}`}
              transform={`translate(${cx} ${cy})`}
              style={vars({ '--ym-total': ms(plan!.totalMs) })}
              aria-hidden="true"
            >
              <StackGlyph side={st.side} count={stays.length} charmed={stays.some((p) => p.charmed)} ring={false} />
            </g>
          );
        }
      }
      // 카드로 자리가 바뀐 말뭉치 — 이전 자리에서 짧게 미끄러져 온다.
      const slide = !arriving && slides ? st.pieces.map((p) => slides.get(`${st.side}/${p.piece}`)).find((x) => x && x.to === node) : undefined;
      const [fx, fy] = slide ? pointOf(slide.from === 'HOME' ? START_NODE : slide.from) : [cx, cy];
      return (
        <g
          key={`${st.side}-${node}-${st.hidden}`}
          className={`ym-stack ym-side-${SIDE_KEY[st.side] ?? 'red'}${st.side === mySide ? ' ym-stack-mine' : ''}${
            st.hidden ? ' ym-stack-hidden' : ''
          }${st.charmed ? ' ym-stack-charmed' : ''}${pick ? ' ym-stack-pickable' : ''}${isSelected(st) ? ' ym-stack-selected' : ''}`}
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
          <g
            key={slide ? `slide-${cardId}` : 'fixed'}
            className={slide ? 'ym-slide-seg' : undefined}
            style={
              slide
                ? vars({ '--ym-dx': px(fx - cx), '--ym-dy': px(fy - cy), '--ym-seg-ms': ms(SLIDE_MS), '--ym-seg-delay': '0ms' })
                : undefined
            }
          >
            {pick && <circle className="ym-hit" r={HIT_R} />}
            <g
              key={arriving ? `gate-${moveId}` : 'open'}
              className={arriving ? 'ym-arrive-gate' : undefined}
              style={arriving ? vars({ '--ym-total': ms(plan!.totalMs) }) : undefined}
            >
              <g className={`ym-stack-body${landed ? ' ym-stack-landed' : ''}`} key={landed ? moveId : 'still'}>
                <StackGlyph side={st.side} count={st.pieces.length} charmed={st.charmed} ring={pick || isSelected(st)} />
              </g>
            </g>
          </g>
        </g>
      );
    }),
  );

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

      {stackEls}

      {stayOver}
      {plan !== null && lastMove !== null && travelEnd !== null && (
        <Traveler
          key={`travel-${moveId}`}
          plan={plan}
          end={travelEnd}
          side={lastMove.side}
          count={lastMove.pieces.length}
          charmed={travelCharmed}
          mine={lastMove.side === mySide}
        />
      )}

      {lastMove !== null &&
        capturedSides.map((side, i) => {
          // 잡힌 말은 판 바깥쪽으로 튕겨 나간다(연출만 — 판 상태는 이미 서버 값). 뛰어오는 말이 닿을 때까지는 제자리에 서 있다(D-378).
          const [x, y] = NODE_XY[lastMove.to];
          const out = Math.hypot(x - 50, y - 50) || 1;
          const spread = (i - (capturedSides.length - 1) / 2) * 9;
          const gx = ((x - 50) / out) * 24 + spread + (out < 2 ? 18 : 0);
          const gy = ((y - 50) / out) * 24 - 11;
          return (
            <g
              key={`ghost-${moveId}-${side}`}
              className={`ym-ghost ym-side-${SIDE_KEY[side] ?? 'red'}`}
              transform={`translate(${x} ${y})`}
              style={plan ? vars({ '--ym-total': ms(plan.totalMs) }) : undefined}
              aria-hidden="true"
            >
              <g className="ym-ghost-body" style={vars({ '--ym-gx': `${gx.toFixed(1)}px`, '--ym-gy': `${gy.toFixed(1)}px` })}>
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

      {capture && <CaptureMark key={`cap-${capture.id}`} note={capture} style={captureStyle} />}
    </svg>
  );
}
