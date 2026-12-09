import { useEffect } from 'react';
import type { Card } from '@/types/tichu';
import { CardChip } from './CardChip';
import { VIEW_POS_LABEL, viewPosOf } from './seatView';

interface PassReceivedModalProps {
  received: { card: Card; fromSeat: number }[];
  playerIds: number[];
  usernames: Record<number, string>;
  /** D-387 — 준 사람의 방향(왼쪽·파트너·오른쪽)을 화면 좌석 자리대로 보여 준다. */
  mySeat?: number;
  onClose: () => void;
}

/**
 * P4(5) — 패스 직후 "누구한테 무슨 카드 받았는지" 짧은 모달. 4.5초 후/클릭 시 닫힘.
 * 데이터는 본인 큐 CARDS_RECEIVED 에서만 와서 상태은닉 유지(본인이 받은 것만).
 */
export function PassReceivedModal({
  received,
  playerIds,
  usernames,
  mySeat = 0,
  onClose,
}: PassReceivedModalProps) {
  useEffect(() => {
    const id = window.setTimeout(onClose, 4500);
    return () => window.clearTimeout(id);
  }, [onClose]);

  return (
    <div className="pass-received-backdrop" onClick={onClose}>
      <div className="pass-received-modal" onClick={(e) => e.stopPropagation()}>
        <h3>받은 카드</h3>
        <div className="pass-received-list">
          {/* D-387 — 화면 좌석 자리 순서(왼쪽·파트너·오른쪽)로 놓고 방향을 단다. */}
          {[...received]
            .sort((a, b) => ((a.fromSeat - mySeat + 4) % 4) - ((b.fromSeat - mySeat + 4) % 4))
            .map((r, i) => {
              const giver =
                usernames[playerIds[r.fromSeat]] ?? `#${playerIds[r.fromSeat] ?? r.fromSeat}`;
              const pos = viewPosOf(r.fromSeat, mySeat);
              return (
                <div key={i} className={`pass-received-item tc-${pos === 'n' ? 'us' : 'them'}`}>
                  <span className="tc-pass-head">
                    <span className="tc-pass-dir">{VIEW_POS_LABEL[pos].label}</span>
                  </span>
                  <CardChip card={r.card} />
                  <span className="pass-received-from">{giver}</span>
                </div>
              );
            })}
        </div>
        <button type="button" className="pass-received-close tc-btn tc-btn-gold" onClick={onClose}>
          확인
        </button>
      </div>
    </div>
  );
}
