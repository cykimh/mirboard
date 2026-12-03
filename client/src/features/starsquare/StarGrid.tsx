import type { Grid } from '@/types/starsquare';
import type { BoardMove } from './starSquareStore';
import { lineSums, looksComplete, usesOf, type LineState, type LineSum } from './starSquareMath';

const STATE_MARK: Record<LineState, string> = {
  empty: '',
  partial: '',
  under: '▽',
  over: '△',
  ok: '✦',
};

const STATE_LABEL: Record<LineState, string> = {
  empty: '비었음',
  partial: '채우는 중',
  under: '모자람',
  over: '넘침',
  ok: '맞음',
};

interface Props {
  n: number;
  board: Grid;
  clues: Grid;
  /** 고른 칸(−1 = 없음). */
  selected: number;
  /** 내 판을 고칠 수 있는가 — 아니면 칸을 누를 수 없다(관전·완성·결과 보기). */
  editable: boolean;
  onSelect?: (cell: number) => void;
  /** 판 이름(접근성). */
  label?: string;
  /** 작게 — 결과 비교용 미니 판(합 칩·별자리 선 없이). */
  mini?: boolean;
  /** D-339 — 목표 합. 있으면 합 행의 오른쪽 아래 빈 모서리에 "합 N" 으로 늘 보인다. */
  magicSum?: number;
  /** D-339 — 방금 옮긴 숫자(별이 원래 칸에서 새 칸으로 날아가고, 비운 칸이 잠깐 깜빡인다). 화면 전용·`.sq-anim` 일 때만 움직인다. */
  move?: BoardMove | null;
}

/** 줄 합 칩의 읽는 글자 — "1행 합 12, 모자람"(빈 줄은 합 없이). */
export function chipText(s: LineSum, where: string): string {
  const name =
    where === 'row' ? `${s.line.index + 1}행` : where === 'col' ? `${s.line.index + 1}열` : where === 'diag' ? '↘ 대각선' : '↙ 대각선';
  return s.state === 'empty' ? `${name} 비었음` : `${name} 합 ${s.sum}, ${STATE_LABEL[s.state]}`;
}

/** 줄의 첫 칸 중심 → 끝 칸 중심(판 좌표 0~N). 별자리 선을 긋는다. */
function lineEnds(sum: LineSum, n: number) {
  const first = sum.line.cells[0];
  const last = sum.line.cells[sum.line.cells.length - 1];
  const cx = (c: number) => (c % n) + 0.5;
  const cy = (c: number) => Math.floor(c / n) + 0.5;
  return { x1: cx(first), y1: cy(first), x2: cx(last), y2: cy(last) };
}

/**
 * 별자리 수판의 판(§13). 칸은 별, 숫자는 별의 밝기. 줄 합 칩은 <b>작은 달</b>로 가로 줄 끝(오른쪽)·세로 줄 끝(아래)에 놓고, 두 대각선 합은
 * 그 대각선이 <b>끝나는 모서리</b>(↘ 오른쪽 아래 · ↙ 왼쪽 아래)에 작은 알약으로 붙인다(D-294). 맞은 줄은 판 위 SVG 층에 <b>별자리 선</b>으로
 * 잇는다(§3.2). 합은 그 판에서 더하기만 한다 — 판정은 서버(§5).
 */
export function StarGrid({ n, board, clues, selected, editable, onSelect, label = '내 판', mini = false, magicSum = 0, move = null }: Props) {
  const sums = lineSums(board, n);
  const uses = usesOf(board);
  const rows = sums.slice(0, n);
  const cols = sums.slice(n, 2 * n);
  const diag = sums[2 * n];
  const anti = sums[2 * n + 1];
  const ok = sums.filter((s) => s.state === 'ok');
  // 화면 전용 — 별자리 선에 이어진 별(칸)과 판 전체가 별자리가 된 모습. 판정이 아니다(판정은 서버).
  const linked = new Set<number>();
  for (const s of ok) for (const c of s.line.cells) linked.add(c);
  const complete = looksComplete(board, n);
  // 옮긴 숫자가 아직 그 자리에 있을 때만(되돌렸거나 다시 바뀌었으면 그리지 않는다)
  const flight =
    !mini && move && move.to < board.length && board[move.to] === move.value && board[move.from] === 0 ? move : null;

  // 줄 합 칩 — 역할 없는 span 의 aria-label 은 읽히지 않는다. 보이는 숫자·모양은 가리고 읽을 글자(줄·합·상태)를 sr-only 로 둔다.
  // 가로 줄 칩은 grid 의 row 안이라 gridcell 이어야 한다(row 의 자식 규칙).
  const chip = (s: LineSum, where: string) => (
    <span
      key={`${s.line.kind}-${s.line.index}`}
      className={`sq-sum sq-sum-${s.state} sq-sum-${where}`}
      data-state={s.state}
      role={where === 'row' || where === 'col' ? 'gridcell' : undefined}
    >
      {(where === 'diag' || where === 'anti') && (
        <span className="sq-diag-label" aria-hidden="true">
          {where === 'diag' ? '↘' : '↙'}
        </span>
      )}
      <span className="sq-sum-value" aria-hidden="true">
        {s.sum || ''}
      </span>
      <span className="sq-sum-mark" aria-hidden="true">
        {STATE_MARK[s.state]}
      </span>
      <span className="sr-only">{chipText(s, where)}</span>
    </span>
  );

  return (
    <div
      className={`sq-grid-wrap${mini ? ' sq-grid-mini' : ''}${editable ? ' sq-grid-editable' : ''}${complete ? ' sq-grid-complete' : ''}`}
      style={{ ['--sq-n' as string]: n }}
      data-n={n}
    >
      <div className="sq-grid-frame">
        <div className="sq-grid" role="grid" aria-label={label}>
          {Array.from({ length: n }, (_, r) => (
            <div key={r} className="sq-row" role="row">
              {Array.from({ length: n }, (_, c) => {
                const i = r * n + c;
                const v = board[i] ?? 0;
                const isClue = clues[i] !== 0;
                const dup = v !== 0 && (uses.get(v) ?? 0) > 1;
                const cls = ['sq-cell'];
                if (isClue) cls.push('sq-cell-clue');
                if (v !== 0) cls.push('sq-cell-lit');
                if (dup) cls.push('sq-cell-dup');
                if (linked.has(i)) cls.push('sq-cell-linked');
                if (!mini && i === selected && editable) cls.push('sq-cell-selected');
                if (flight && flight.to === i) cls.push('sq-cell-arrive');
                return (
                  <button
                    key={c}
                    type="button"
                    role="gridcell"
                    className={cls.join(' ')}
                    tabIndex={mini ? -1 : i === selected ? 0 : -1}
                    disabled={mini || !editable || isClue}
                    aria-selected={!mini && i === selected && editable}
                    aria-label={`${r + 1}행 ${c + 1}열 ${v ? v : '빈 칸'}${isClue ? ' (단서)' : ''}${dup ? ' (겹침)' : ''}`}
                    data-cell={i}
                    onClick={() => onSelect?.(i)}
                  >
                    <span className="sq-cell-value">{v || ''}</span>
                    {flight && flight.from === i && <span key={flight.seq} className="sq-cell-vacate" aria-hidden="true" />}
                  </button>
                );
              })}
              {!mini && chip(rows[r], 'row')}
            </div>
          ))}
          {!mini && (
            <div className="sq-row sq-row-sums" role="row">
              {cols.map((s) => chip(s, 'col'))}
              {/* 목표 합 — 마감 중에도 사라지지 않게 판에 붙여 둔다(상태 줄은 바뀐다). 읽는 글자는 판 이름 옆이 아니라 여기 하나 */}
              <span
                className={`sq-sum-corner${magicSum > 0 ? ' sq-sum-target' : ''}`}
                role={magicSum > 0 ? 'gridcell' : undefined}
                aria-hidden={magicSum > 0 ? undefined : true}
              >
                {magicSum > 0 && (
                  <>
                    <span className="sq-sum-target-label" aria-hidden="true">
                      합
                    </span>
                    <span className="sq-sum-target-value" aria-hidden="true">
                      {magicSum}
                    </span>
                    <span className="sr-only">목표 합 {magicSum}</span>
                  </>
                )}
              </span>
            </div>
          )}
        </div>
        {/* 옮긴 숫자 — 별이 원래 칸에서 새 칸으로 날아간다(판 좌표, 눌림 통과). 끝나면 투명하게 남는다(다음 옮기기가 열쇠를 바꾼다) */}
        {flight && (
          <span
            key={flight.seq}
            className="sq-fly-star"
            aria-hidden="true"
            style={{
              ['--sq-fr' as string]: Math.floor(flight.from / n),
              ['--sq-fc' as string]: flight.from % n,
              ['--sq-tr' as string]: Math.floor(flight.to / n),
              ['--sq-tc' as string]: flight.to % n,
            }}
          >
            {flight.value}
          </span>
        )}
        {/* 맞은 줄은 별자리 선으로 잇는다 — 판 좌표(0~N) 위의 SVG 층, 눌림 통과 */}
        {ok.length > 0 && (
          <svg className="sq-constellation" viewBox={`0 0 ${n} ${n}`} aria-hidden="true" preserveAspectRatio="none">
            {ok.map((s) => {
              const e = lineEnds(s, n);
              return (
                <line
                  key={`${s.line.kind}-${s.line.index}`}
                  className={`sq-constellation-line sq-constellation-${s.line.kind}`}
                  x1={e.x1}
                  y1={e.y1}
                  x2={e.x2}
                  y2={e.y2}
                />
              );
            })}
          </svg>
        )}
      </div>
      {/* 두 대각선 합 — 대각선이 끝나는 아래 모서리에(↙ 왼쪽 아래, ↘ 오른쪽 아래). 읽는 순서는 ↘ 먼저 */}
      {!mini && chip(diag, 'diag')}
      {!mini && chip(anti, 'anti')}
    </div>
  );
}
