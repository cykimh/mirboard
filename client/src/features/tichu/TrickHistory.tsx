import { shortComboLabel } from './handType';
import { viewPosOf } from './seatView';
import { trickTrail, type LastTrick, type SeatTrickMark, type TrickPlay } from './trickLog';

/** 앞서 나온 조합 줄에 한 번에 보이는 개수 — 넘치면 앞쪽을 "+N" 으로 접는다(휴대폰 가운데 쟁반 폭). */
export const TRAIL_SHOWN = 3;

/** 본인 시점 팀 — 나·파트너(아래·위)는 우리, 좌·우는 상대. 좌석 명패 색과 같은 규칙이다. */
function sideOf(seat: number, mySeat: number): 'us' | 'them' {
  const pos = viewPosOf(seat, mySeat);
  return pos === 's' || pos === 'n' ? 'us' : 'them';
}

interface TrailProps {
  plays: readonly TrickPlay[];
  mySeat: number;
  nameOf: (seat: number) => string;
}

/**
 * 가운데 쟁반 아래 줄 (D-387) — 이번 트릭에서 맨 위 조합보다 먼저 나온 조합들을 나온 순서대로. 맨 위 조합은 바로 위에
 * 카드로 보이므로 여기엔 넣지 않는다. 패스는 좌석 앞 표({@link SeatTrickTag})가 보여 준다.
 */
export function TrickTrail({ plays, mySeat, nameOf }: TrailProps) {
  const trail = trickTrail(plays);
  if (trail.length === 0) return null;
  const hidden = Math.max(0, trail.length - TRAIL_SHOWN);
  const shown = trail.slice(hidden);
  return (
    <ol className="tc-trail" aria-label="이번 트릭에서 앞서 나온 조합">
      {hidden > 0 && (
        <li className="tc-trail-more" aria-label={`앞선 조합 ${hidden}개 더`}>
          +{hidden}
        </li>
      )}
      {shown.map((p, i) => (
        <li key={`${hidden + i}:${p.seat}`} className={`tc-trail-item tc-${sideOf(p.seat, mySeat)}`}>
          <span className="tc-trail-who">{nameOf(p.seat)}</span>
          <span className="tc-trail-combo">{shortComboLabel(p.hand.type, p.hand.cards)}</span>
        </li>
      ))}
    </ol>
  );
}

/** 좌석 앞 표 (D-387) — 이번 트릭에서 그 좌석이 낸 조합(맨 위면 금빛, 눌렸으면 흐리게) 또는 "패스". */
export function SeatTrickTag({ mark }: { mark: SeatTrickMark | undefined }) {
  if (!mark) return null;
  if (mark.kind === 'pass') {
    return <div className="tc-seat-play tc-seat-play-pass">패스</div>;
  }
  const label = shortComboLabel(mark.hand.type, mark.hand.cards);
  return (
    <div
      className={`tc-seat-play tc-seat-play-${mark.kind}`}
      title={label}
      aria-label={mark.kind === 'top' ? `맨 위 조합 ${label}` : `앞서 낸 조합 ${label}`}
    >
      {label}
    </div>
  );
}

interface LastTrickProps {
  last: LastTrick | null;
  mySeat: number;
  nameOf: (seat: number) => string;
  /** 남은 시간 표시가 없을 때 — 그 자리(맨 위)로 올린다. */
  top?: boolean;
}

/** 직전 트릭 한 줄 (D-387) — 누가 가져갔고 몇 점이었는지. 개로 끝난 트릭은 선이 넘어간 것만 알린다. */
export function LastTrickNote({ last, mySeat, nameOf, top = false }: LastTrickProps) {
  if (!last) return null;
  const name = nameOf(last.takerSeat);
  const side = sideOf(last.takerSeat, mySeat);
  const points = last.points > 0 ? `+${last.points}` : String(last.points);
  return (
    <div
      className={`tc-last-trick${top ? ' tc-last-trick-top' : ''}`}
      role="status"
      aria-label={last.dog ? `직전 트릭: 개 — ${name} 선` : `직전 트릭: ${name} ${points}점`}
    >
      <small>직전</small>
      <b className={`tc-${side}`}>{name}</b>
      <span className="tc-last-points">{last.dog ? '개 → 선' : `${points}점`}</span>
    </div>
  );
}
