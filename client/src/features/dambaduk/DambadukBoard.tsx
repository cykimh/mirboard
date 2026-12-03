import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  BOARD_SIZE,
  FACE_COUNT,
  type DambadukCell,
  type DambadukDir,
  type DambadukMoveOption,
  type DambadukStone,
  type DambadukStoneKind,
  type DambadukRegion,
  type DambadukTerritory,
} from '@/types/dambaduk';
import { motionReduced } from '@/features/theme/cardAnimStore';
import { COLOR_KEY, COLOR_NAME } from './dambadukTheme';
import { DIR_LABEL, cellIndex, cellName, faceOf, pathWaypoints, segmentOf } from './dambadukGeometry';
import { StoneArt, WallArt, WallImpactArt } from './dambadukArt';

/** D-338 — 돌이 미끄러지는 시간(ms) — CSS `--db-slide` 와 같은 값(꺾은 길 두 토막도 같은 시간 안에). */
export const SLIDE_MS = 220;

/** 판 그림 좌표 — 칸 하나가 100. */
const U = 100;
const SIZE = BOARD_SIZE * U;

export const KIND_NAME: Record<DambadukStoneKind, string> = { STRAIGHT: '곧은돌', BENT: '꺾은돌' };

/** 도착 칸 하나와 그 칸으로 가는 수들. */
export interface Destination {
  cell: DambadukCell;
  options: DambadukMoveOption[];
}

export interface DambadukBoardProps {
  stones: DambadukStone[];
  walls: number[];
  territory: DambadukTerritory;
  seatColors: number[];
  /** 내 좌석(관전자·튜토리얼은 −1). */
  mySeat?: number;
  /** 지금 누를 수 있는 것 — 배치: 빈 칸 / 옮김: 내 돌·도착 칸·담 / 없음. */
  mode?: 'none' | 'place' | 'move';
  /** 배치 — 고른 칸과 종류(흐린 돌). */
  placeCell?: DambadukCell | null;
  placeKind?: DambadukStoneKind | null;
  /** 옮김 — 고를 수 있는 내 돌. */
  movableStoneIds?: ReadonlySet<number>;
  selectedStoneId?: number | null;
  destinations?: Destination[];
  /** 고른 도착 — 그 칸의 담 자리를 보인다. */
  choice?: DambadukMoveOption | null;
  /** 보낸 수(응답 전) — 흐리게. */
  pendingPlace?: { x: number; y: number; kind: DambadukStoneKind; seat: number } | null;
  pendingMove?: { stoneId: number; toX: number; toY: number; wallFace: number } | null;
  /** 연출 — 마지막 옮김의 담·경로, 바뀔 때마다 오르는 열쇠. */
  lastWallFace?: number;
  lastTrail?: { from: DambadukCell; to: DambadukCell; jumpedFace: number } | null;
  fxSeq?: number;
  /** D-338 — 마지막으로 놓거나 옮긴 돌(다음 수까지 작은 표식). */
  lastStoneId?: number | null;
  /** D-338 — 방금 세운 담이 집을 닫았다 — 한 단계 큰 착지. */
  closing?: boolean;
  /** D-338 — 마지막 옮김을 받은 시각(ms) — 큰 착지가 늦게 붙어도 같은 박자에 닿게 그만큼 앞당긴다. */
  lastMoveAt?: number;
  /** D-338 — 지금 움직이는 돌의 길. 꺾은 길이면 두 토막으로 간다(`pending` = 보낸 내 수 — 받기 전에도 움직인다). */
  slide?: { stoneId: number; from: DambadukCell; path: DambadukDir[]; key: string; pending: boolean } | null;
  /** D-338 — 돌 길 연출(Web Animations)을 돌릴지 — 게임판이 연출 설정으로 정한다. */
  animateMoves?: boolean;
  /** D-338 — 손잡이를 한 번 눌러 흐리게 세워 본 담(한 번 더 누르면 확정). */
  wallPreview?: DambadukDir | null;
  onCell?: (cell: DambadukCell) => void;
  onWall?: (dir: DambadukDir) => void;
  /** 튜토리얼 그림처럼 작고 누를 수 없는 판. */
  mini?: boolean;
  /** 그림에 붙일 이름(접근성). */
  label?: string;
  /** 튜토리얼 그림 — 이 칸들에 표시(갈 수 있는 칸 등). */
  marks?: DambadukCell[];
}

function stoneLabel(st: DambadukStone, seatColors: number[]): string {
  return `${COLOR_NAME[seatColors[st.seat] ?? 0] ?? ''} ${KIND_NAME[st.kind]}`;
}

/** 집 칸 → 주인 좌석. */
function homeOwners(territory: DambadukTerritory): Map<number, number> {
  const out = new Map<number, number>();
  for (const r of territory.regions) {
    if (r.kind === 'HOME') for (const c of r.cells) out.set(c, r.owner);
  }
  return out;
}

/** 새로 생긴 집 둘레의 고리 하나(D-307) — 주인 좌석과 판 그림 좌표의 네모. */
interface HomeRing {
  owner: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 방금 새로 집이 된 칸들을 주인별로 묶어 둘레 네모로. 판정이 아니다 — 서버가 보낸 터의 앞뒤만 견준다. */
function newHomeRings(prev: Map<number, number>, now: Map<number, number>): HomeRing[] {
  const box = new Map<number, { x0: number; y0: number; x1: number; y1: number }>();
  for (const [idx, owner] of now) {
    if (prev.get(idx) === owner) continue;
    const x = idx % BOARD_SIZE;
    const y = Math.floor(idx / BOARD_SIZE);
    const b = box.get(owner);
    if (!b) box.set(owner, { x0: x, y0: y, x1: x, y1: y });
    else {
      b.x0 = Math.min(b.x0, x);
      b.y0 = Math.min(b.y0, y);
      b.x1 = Math.max(b.x1, x);
      b.y1 = Math.max(b.y1, y);
    }
  }
  return Array.from(box.entries()).map(([owner, b]) => ({
    owner,
    x: b.x0 * U + 6,
    y: b.y0 * U + 6,
    width: (b.x1 - b.x0 + 1) * U - 12,
    height: (b.y1 - b.y0 + 1) * U - 12,
  }));
}

/** D-338 — 집 안쪽 테두리(주인 색) — 담에서 이만큼 들어와 이 두께로(칸 = 100). */
const EDGE_INSET = 7;
const EDGE_TH = 6;

type Side = 'top' | 'right' | 'bottom' | 'left';
const SIDE_STEP: Record<Side, DambadukCell> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };

/**
 * D-338 — 집 둘레의 안쪽 테두리 조각들(판 그림 좌표의 네모). 판정이 아니다 — 서버가 보낸 집 칸 묶음의 바깥 변을 따라 그린다. 변 끝은
 * 이웃 변에 맞춰 줄이거나(볼록 모서리) 늘인다(오목 모서리) — 모서리가 비거나 삐져나오지 않게.
 */
function homeEdges(region: DambadukRegion): { key: string; x: number; y: number; width: number; height: number }[] {
  const cells = new Set(region.cells);
  const has = (x: number, y: number) => x >= 0 && y >= 0 && x < BOARD_SIZE && y < BOARD_SIZE && cells.has(y * BOARD_SIZE + x);
  const out: { key: string; x: number; y: number; width: number; height: number }[] = [];
  for (const idx of region.cells) {
    const cx = idx % BOARD_SIZE;
    const cy = Math.floor(idx / BOARD_SIZE);
    for (const side of ['top', 'right', 'bottom', 'left'] as Side[]) {
      const n = SIDE_STEP[side];
      if (has(cx + n.x, cy + n.y)) continue; // 안쪽 변
      const horizontal = side === 'top' || side === 'bottom';
      // 변을 따라 앞(−)·뒤(+) 끝: 이웃 칸이 집 밖이면 줄이고, 집이고 그 칸도 같은 쪽이 변이면 이어 붙이고, 아니면(오목) 늘인다.
      const end = (dir: -1 | 1) => {
        const ax = horizontal ? cx + dir : cx;
        const ay = horizontal ? cy : cy + dir;
        if (!has(ax, ay)) return EDGE_INSET;
        return has(ax + n.x, ay + n.y) ? -(EDGE_INSET + EDGE_TH) : 0;
      };
      const a0 = end(-1);
      const a1 = end(1);
      const x0 = cx * U;
      const y0 = cy * U;
      const along = U - a0 - a1;
      const off = side === 'top' || side === 'left' ? EDGE_INSET : U - EDGE_INSET - EDGE_TH;
      out.push(
        horizontal
          ? { key: `${idx}${side}`, x: x0 + a0, y: y0 + off, width: along, height: EDGE_TH }
          : { key: `${idx}${side}`, x: x0 + off, y: y0 + a0, width: EDGE_TH, height: along },
      );
    }
  }
  return out;
}

/** D-338 — 집 크기 패를 둘 칸: 집 가운데에 가장 가까운, 돌이 없는 칸(모두 돌이면 가운데 칸 — 패가 돌 아래쪽에 붙는다). */
function labelCell(region: DambadukRegion, occupied: ReadonlySet<number>): { cell: DambadukCell; onStone: boolean } {
  const pts = region.cells.map((i) => ({ x: i % BOARD_SIZE, y: Math.floor(i / BOARD_SIZE), i }));
  const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const byNear = [...pts].sort((a, b) => (a.x - mx) ** 2 + (a.y - my) ** 2 - ((b.x - mx) ** 2 + (b.y - my) ** 2) || a.i - b.i);
  const free = byNear.find((p) => !occupied.has(p.i));
  const pick = free ?? byNear[0];
  return { cell: { x: pick.x, y: pick.y }, onStone: !free };
}

/** D-338 — 빈 터 빗금: 칸 하나에 45° 선 넷(주기 50 — 이웃 칸과 이어진다). */
const HATCH = [25, 75, 125, 175].map((c) =>
  c <= U ? { x1: c, y1: 0, x2: 0, y2: c } : { x1: U, y1: c - U, x2: c - U, y2: U },
);

const cellPos = (c: DambadukCell): CSSProperties =>
  ({ '--db-x': c.x, '--db-y': c.y }) as CSSProperties;

/**
 * 담바둑 판 (D-279). 세 겹: 그림(`svg.db-board-art` — 나무판·먹선·집 번짐·담), 돌(`.db-stones` — 좌표 CSS 변수라 옮기면 미끄러진다),
 * 누르는 칸(`.db-cells` — 49개 버튼, 이름이 곧 칸 이름·내용)과 담 고르기 손잡이. 판정은 하지 않는다 — 갈 수 있는 칸·담 자리·집은
 * 서버가 보낸 값을 그린다.
 */
export function DambadukBoard({
  stones,
  walls,
  territory,
  seatColors,
  mySeat = -1,
  mode = 'none',
  placeCell = null,
  placeKind = null,
  movableStoneIds,
  selectedStoneId = null,
  destinations = [],
  choice = null,
  pendingPlace = null,
  pendingMove = null,
  lastWallFace = -1,
  lastTrail = null,
  fxSeq = 0,
  lastStoneId = null,
  closing = false,
  lastMoveAt = 0,
  slide = null,
  animateMoves = false,
  wallPreview = null,
  onCell,
  onWall,
  mini = false,
  label,
  marks = [],
}: DambadukBoardProps) {
  const wallSet = new Set(walls);
  const owners = homeOwners(territory);
  const homes = territory.regions.filter((r) => r.kind === 'HOME' && r.owner >= 0);
  const emptyCells = territory.regions.filter((r) => r.kind === 'EMPTY').flatMap((r) => r.cells);
  const stoneAt = new Map<number, DambadukStone>();
  for (const st of stones) stoneAt.set(cellIndex(st), st);
  const occupied = new Set(stoneAt.keys());
  const destAt = new Map<number, Destination>();
  for (const d of destinations) destAt.set(cellIndex(d.cell), d);
  const markSet = new Set(marks.map(cellIndex));
  const choiceCell = choice ? { x: choice.toX, y: choice.toY } : null;
  const candidateFaces = choice && choiceCell ? choice.walls.map((d) => ({ dir: d, face: faceOf(choiceCell, d) })) : [];
  const interactive = !mini && mode !== 'none';

  const faces = Array.from({ length: FACE_COUNT }, (_, f) => f);

  // D-307 — 큰 연출(담이 닿는 순간의 빛·돌가루·판 흔들림, 지운 담, 새 집 고리)은 이 화면이 **받은 수**에만 돈다. 처음 그릴 때의
  // `fxSeq` 를 기억해 두고, 판을 다시 그린 것(재입장·튜토리얼 작은 판)에는 돌지 않는다.
  const mountFx = useRef(fxSeq);
  const live = !mini && fxSeq !== mountFx.current;
  // D-338 — 집을 닫는 담의 큰 착지. 터는 옮김 바로 뒤 이벤트가 실어 와 몇 ms 늦게 붙으므로, 그만큼 앞당겨 같은 박자에 닿게 한다(한 번 정한
  // 값은 그 수 동안 고정 — 다시 그릴 때마다 바뀌면 도는 연출의 지연이 흔들린다).
  const bigLand = live && closing && lastWallFace >= 0 && wallSet.has(lastWallFace);
  const lateSec = useMemo(
    () => (bigLand && lastMoveAt > 0 ? Math.min(0.3, Math.max(0, (Date.now() - lastMoveAt) / 1000)) : 0),
    [bigLand, fxSeq, lastMoveAt],
  );

  // D-338 — 꺾은 길은 두 토막으로(대각선으로 미끄러지지 않게). 곧은 길은 CSS 미끄러짐(left·top 전환)이 그대로 한다.
  const stoneEls = useRef(new Map<number, HTMLSpanElement>());
  const bend = slide && (slide.pending || live) && pathWaypoints(slide.from, slide.path).length > 2 ? slide : null;
  const bendKey = bend ? `${bend.key}` : null;
  useLayoutEffect(() => {
    if (!bend || !animateMoves || motionReduced()) return;
    const el = stoneEls.current.get(bend.stoneId);
    if (!el || typeof el.animate !== 'function') return;
    const pts = pathWaypoints(bend.from, bend.path);
    const to = pts[pts.length - 1];
    const anim = el.animate(
      pts.map((p, i) => ({
        transform: `translate(${(p.x - to.x) * 100}%, ${(p.y - to.y) * 100}%)`,
        offset: i / (pts.length - 1),
      })),
      { duration: SLIDE_MS, easing: 'ease-in-out' },
    );
    return () => anim.cancel();
    // 같은 수(열쇠)면 다시 돌리지 않는다 — 보낸 수가 받은 수로 바뀌어도 열쇠가 같다.
  }, [bendKey, animateMoves]);
  const impactFace = live && lastWallFace >= 0 && wallSet.has(lastWallFace) ? lastWallFace : -1;
  const goneFace = live && lastTrail && lastTrail.jumpedFace >= 0 && !wallSet.has(lastTrail.jumpedFace) ? lastTrail.jumpedFace : -1;
  // 새 집 고리 — 터는 옮김 뒤의 TURN_CHANGED 가 싣는다. 앞선 터와 견줘 새로 집이 된 칸이 있을 때만 한 번.
  const prevHomes = useRef<Map<number, number> | null>(null);
  const [homeFx, setHomeFx] = useState<{ key: number; rings: HomeRing[] } | null>(null);
  useEffect(() => {
    const now = homeOwners(territory);
    const prev = prevHomes.current;
    prevHomes.current = now;
    if (!prev || mini) return;
    const rings = newHomeRings(prev, now);
    if (rings.length > 0) setHomeFx((was) => ({ key: (was?.key ?? 0) + 1, rings }));
  }, [territory, mini]);

  return (
    <div
      className={`db-board${mini ? ' db-board-mini' : ''}${interactive ? ' db-board-live' : ''}${
        impactFace >= 0 ? ` db-board-thud-${fxSeq % 2 === 0 ? 'a' : 'b'}` : ''
      }${bigLand ? ' db-board-thud-big' : ''}`}
      style={bigLand ? ({ '--db-fx-late': `${lateSec}s` } as CSSProperties) : undefined}
      role={mini ? 'img' : undefined}
      aria-label={mini ? label : undefined}
      data-fx={fxSeq}
    >
      <svg className="db-board-art" viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" focusable="false">
        <rect className="db-wood" x="0" y="0" width={SIZE} height={SIZE} rx="18" />
        {/* 집 — 그 사람 색이 먹물처럼 번진다. */}
        {Array.from(owners.entries()).map(([idx, owner]) => {
          const x = (idx % BOARD_SIZE) * U;
          const y = Math.floor(idx / BOARD_SIZE) * U;
          return (
            <rect
              key={`h${idx}`}
              className={`db-home db-c-${COLOR_KEY[seatColors[owner] ?? 0]}`}
              x={x}
              y={y}
              width={U}
              height={U}
            />
          );
        })}
        {/* D-338 — 빈 터(돌이 없는 터) 빗금: 아무의 땅도 아니다. */}
        {emptyCells.length > 0 && (
          <g className="db-empty-hatch">
            {emptyCells.map((idx) => {
              const x = (idx % BOARD_SIZE) * U;
              const y = Math.floor(idx / BOARD_SIZE) * U;
              return HATCH.map((h, k) => (
                <line key={`e${idx}-${k}`} x1={x + h.x1} y1={y + h.y1} x2={x + h.x2} y2={y + h.y2} />
              ));
            })}
          </g>
        )}
        {/* D-338 — 집 둘레의 주인 색 안쪽 테두리. */}
        {homes.map((r) => (
          <g key={`he${r.owner}-${r.cells[0]}`} className={`db-home-edge db-c-${COLOR_KEY[seatColors[r.owner] ?? 0]}`}>
            {homeEdges(r).map((e) => (
              <rect key={e.key} x={e.x} y={e.y} width={e.width} height={e.height} rx="2" />
            ))}
          </g>
        ))}
        {/* 먹선 — 담을 세울 수 있는 빈 면. */}
        {faces
          .filter((f) => !wallSet.has(f))
          .map((f) => {
            const sg = segmentOf(f);
            return (
              <line key={`l${f}`} className="db-line" x1={sg.x1 * U} y1={sg.y1 * U} x2={sg.x2 * U} y2={sg.y2 * U} />
            );
          })}
        {/* 지난 수의 발자국 — 출발에서 도착까지. */}
        {lastTrail && (
          <line
            key={`t${fxSeq}`}
            className="db-trail"
            x1={(lastTrail.from.x + 0.5) * U}
            y1={(lastTrail.from.y + 0.5) * U}
            x2={(lastTrail.to.x + 0.5) * U}
            y2={(lastTrail.to.y + 0.5) * U}
          />
        )}
        {/* 고른 도착의 담 자리 — 점선. */}
        {candidateFaces.map(({ dir, face }) => {
          const sg = segmentOf(face);
          return (
            <line
              key={`c${dir}`}
              className="db-wall-candidate"
              x1={sg.x1 * U}
              y1={sg.y1 * U}
              x2={sg.x2 * U}
              y2={sg.y2 * U}
            />
          );
        })}
        {/* D-307 — 새 담이 닿는 자리의 빛·먹 번짐·돌가루. 담 아래에 깐다(빛무리가 담을 가리지 않게). */}
        {impactFace >= 0 && <WallImpactArt key={`i${fxSeq}`} {...scaled(segmentOf(impactFace))} big={bigLand} />}
        {/* 담 — 돌담 결. 방금 세운 담은 위에서 떨어져 닿는 연출. */}
        {walls.map((f) => {
          const sg = segmentOf(f);
          return (
            <WallArt
              key={f === lastWallFace ? `w${f}-${fxSeq}` : `w${f}`}
              x1={sg.x1 * U}
              y1={sg.y1 * U}
              x2={sg.x2 * U}
              y2={sg.y2 * U}
              fresh={f === lastWallFace}
              closing={bigLand && f === lastWallFace}
            />
          );
        })}
        {pendingMove && pendingMove.wallFace >= 0 && !wallSet.has(pendingMove.wallFace) && (
          <WallArt {...scaled(segmentOf(pendingMove.wallFace))} pending />
        )}
        {/* D-338 — 손잡이를 한 번 누른 담 — 흐리게 세워 본다(한 번 더 누르면 확정). */}
        {choiceCell && wallPreview && choice?.walls.includes(wallPreview) && faceOf(choiceCell, wallPreview) >= 0 && (
          <WallArt {...scaled(segmentOf(faceOf(choiceCell, wallPreview)))} pending />
        )}
        {/* D-307 — 담 넘기로 지운 담이 흩어지고, 새 집 둘레에 주인 색 고리가 퍼진다. */}
        {goneFace >= 0 && <WallArt key={`g${fxSeq}`} {...scaled(segmentOf(goneFace))} gone />}
        {homeFx?.rings.map((r) => (
          <rect
            key={`r${homeFx.key}-${r.owner}`}
            className={`db-home-ring db-c-${COLOR_KEY[seatColors[r.owner] ?? 0]}`}
            x={r.x}
            y={r.y}
            width={r.width}
            height={r.height}
            rx="14"
          />
        ))}
        <rect className="db-frame" x="4" y="4" width={SIZE - 8} height={SIZE - 8} rx="16" />
        {/* 바깥담 장식 — 테 안쪽의 가는 그늘(테마 층에서만 보인다). 돌 테는 CSS(`.db-board::before`)가 판 밖에 두른다. */}
        <rect className="db-frame-lip" x="9.5" y="9.5" width={SIZE - 19} height={SIZE - 19} rx="11" />
      </svg>

      <div className="db-stones" aria-hidden="true">
        {stones.map((st) => {
          const moving = pendingMove?.stoneId === st.id;
          const at = moving ? { x: pendingMove!.toX, y: pendingMove!.toY } : st;
          return (
            <span
              key={st.id}
              className={`db-stone db-kind-${st.kind === 'STRAIGHT' ? 'straight' : 'bent'} db-c-${
                COLOR_KEY[seatColors[st.seat] ?? 0]
              }${st.seat === mySeat ? ' db-stone-mine' : ''}${st.id === selectedStoneId ? ' db-stone-selected' : ''}${
                movableStoneIds?.has(st.id) && selectedStoneId === null ? ' db-stone-movable' : ''
              }${moving ? ' db-stone-pending' : ''}${st.id === lastStoneId && !moving ? ' db-stone-last' : ''}${
                bend?.stoneId === st.id ? ' db-stone-bend' : ''
              }`}
              style={cellPos(at)}
              data-stone-id={st.id}
              ref={(el) => {
                if (el) stoneEls.current.set(st.id, el);
                else stoneEls.current.delete(st.id);
              }}
            >
              <StoneArt kind={st.kind} />
            </span>
          );
        })}
        {pendingPlace && (
          <span
            className={`db-stone db-stone-pending db-kind-${pendingPlace.kind === 'STRAIGHT' ? 'straight' : 'bent'} db-c-${
              COLOR_KEY[seatColors[pendingPlace.seat] ?? 0]
            }`}
            style={cellPos(pendingPlace)}
          >
            <StoneArt kind={pendingPlace.kind} />
          </span>
        )}
        {placeCell && placeKind && !stoneAt.has(cellIndex(placeCell)) && (
          <span
            className={`db-stone db-stone-ghost db-kind-${placeKind === 'STRAIGHT' ? 'straight' : 'bent'} db-c-${
              COLOR_KEY[seatColors[mySeat] ?? 0]
            }`}
            style={cellPos(placeCell)}
            data-testid="db-place-ghost"
          >
            <StoneArt kind={placeKind} />
          </span>
        )}
        {choice && selectedStoneId !== null && (
          <span
            className={`db-stone db-stone-ghost db-kind-${
              stones.find((st) => st.id === selectedStoneId)?.kind === 'BENT' ? 'bent' : 'straight'
            } db-c-${COLOR_KEY[seatColors[mySeat] ?? 0]}`}
            style={cellPos({ x: choice.toX, y: choice.toY })}
            data-testid="db-move-ghost"
          >
            <StoneArt kind={stones.find((st) => st.id === selectedStoneId)?.kind ?? 'STRAIGHT'} />
          </span>
        )}
        {Array.from(destAt.values()).map((d) => (
          <span
            key={`d${cellIndex(d.cell)}`}
            className={`db-dest${d.options.some((o) => o.jump) ? ' db-dest-jump' : ''}${
              choiceCell && choiceCell.x === d.cell.x && choiceCell.y === d.cell.y ? ' db-dest-chosen' : ''
            }`}
            style={cellPos(d.cell)}
          />
        ))}
        {marks.map((c) => (
          <span key={`m${cellIndex(c)}`} className="db-dest db-mark" style={cellPos(c)} />
        ))}
        {/* D-338 — 집마다 크기 패 "N칸"(주인 색). 돌 위 층이라 돌에 가리지 않는다 — 빈 칸이 있으면 그 칸 가운데, 없으면 돌 아래쪽에. */}
        {!mini &&
          homes.map((r) => {
            const { cell, onStone } = labelCell(r, occupied);
            return (
              <span
                key={`hl${r.owner}-${r.cells[0]}`}
                className={`db-home-size db-c-${COLOR_KEY[seatColors[r.owner] ?? 0]}${onStone ? ' db-home-size-low' : ''}`}
                style={cellPos(cell)}
              >
                <span className="db-home-size-pill">{r.cells.length}칸</span>
              </span>
            );
          })}
      </div>

      {!mini && (
        <div className="db-cells">
          {Array.from({ length: BOARD_SIZE * BOARD_SIZE }, (_, idx) => {
            const cell = { x: idx % BOARD_SIZE, y: Math.floor(idx / BOARD_SIZE) };
            const st = stoneAt.get(idx);
            const dest = destAt.get(idx);
            let enabled = false;
            let what: string;
            if (st) {
              what = `${st.seat === mySeat ? '내 ' : ''}${stoneLabel(st, seatColors)}${
                st.id === selectedStoneId ? ' (고름)' : movableStoneIds?.has(st.id) ? ' — 옮길 수 있음' : ''
              }`;
              enabled = mode === 'move' && (movableStoneIds?.has(st.id) ?? false);
            } else if (dest) {
              what = dest.options.some((o) => o.jump) ? '담 넘어 갈 수 있는 칸' : '갈 수 있는 칸';
              enabled = mode === 'move';
            } else {
              what = owners.has(idx) ? `${COLOR_NAME[seatColors[owners.get(idx)!] ?? 0]} 집` : '빈칸';
              enabled = mode === 'place' || (mode === 'move' && selectedStoneId !== null);
            }
            if (markSet.has(idx)) what += ' — 표시';
            return (
              <button
                key={idx}
                type="button"
                className={`db-cell${enabled ? ' db-cell-on' : ''}`}
                style={cellPos(cell)}
                aria-label={`${cellName(cell)} ${what}`}
                aria-disabled={enabled ? undefined : true}
                tabIndex={enabled ? 0 : -1}
                onClick={() => {
                  if (enabled) onCell?.(cell);
                }}
              />
            );
          })}
          {choice &&
            choiceCell &&
            choice.walls.map((d) => (
              <button
                key={`p${d}`}
                type="button"
                className={`db-wall-pick db-wall-pick-${d.toLowerCase()}${wallPreview === d ? ' db-wall-pick-armed' : ''}`}
                style={cellPos(choiceCell)}
                aria-label={`${cellName(choiceCell)} ${DIR_LABEL[d]}에 담 ${wallPreview === d ? '세우기(확정)' : '세워 보기'}`}
                aria-pressed={wallPreview === d}
                onClick={() => onWall?.(d)}
              />
            ))}
        </div>
      )}
    </div>
  );
}

function scaled(sg: { x1: number; y1: number; x2: number; y2: number }) {
  return { x1: sg.x1 * U, y1: sg.y1 * U, x2: sg.x2 * U, y2: sg.y2 * U };
}
