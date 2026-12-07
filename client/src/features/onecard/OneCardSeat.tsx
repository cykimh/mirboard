import type { Tier } from '@/api/users';
import { TierBadge } from '@/components/TierBadge';
import type { SeatChatLine } from '@/features/chat/useSeatChatLines';
import { avatarSrc } from '@/api/avatar';
import { animalFor } from '@/components/avatarGlyph';
import type { TableSide } from '@/components/seatOrder';
import type { EliminationReason, OneCardSeatView } from '@/types/onecard';

const ACCENTS = [
  'var(--oc-accent-0)',
  'var(--oc-accent-1)',
  'var(--oc-accent-2)',
  'var(--oc-accent-3)',
  'var(--oc-accent-4)',
  'var(--oc-accent-5)',
];

/** 좌석별 accent 색 — 좌석 카드와 내 정보줄 테두리를 잇는다. */
export function seatAccent(seat: number): string {
  return ACCENTS[((seat % ACCENTS.length) + ACCENTS.length) % ACCENTS.length];
}

/** D-173 — 좌석에 쌓아 그리는 뒷면 최대 장수. 장수는 옆의 "×N" 으로 읽는다(좌석 폭이 장수와 무관하다). */
export const SEAT_HAND_STACK_MAX = 3;

export const ELIMINATED_LABEL: Record<EliminationReason, string> = {
  BANKRUPT: '파산',
  DESERTED: '탈주',
};

interface Props {
  seat: OneCardSeatView;
  userId?: number;
  username?: string;
  isBot?: boolean;
  isTurn?: boolean;
  /** D-132 — 일반 진행 기준 다음 차례. */
  isNext?: boolean;
  isDisconnected?: boolean;
  /** D-132 — 테이블 자리(관전자의 아래 좌석은 `bottom`). 자리는 게임판의 옆줄 래퍼가 잡고, 이 값은 표식이다. */
  side?: TableSide | 'bottom';
  /** 옆줄 안 순서(시계 방향, 0 부터). */
  slot?: number;
  /** D-154 — 이 좌석이 방금 보낸 이모지(잠깐 떠 있다). */
  reaction?: string;
  /** D-155 — 음성 대화 참여 중(on) / 나와의 연결 실패(failed). */
  voice?: 'on' | 'failed';
  /** D-162 — 방장만: 끊긴 사람을 내보낸다(바로 탈주 처리). */
  onKick?: () => void;
  /** D-163 — 이 사람의 최근 채팅 한 줄(5초). */
  chat?: SeatChatLine;
  /** D-166 — 이 사람의 계급(봇·게스트는 없음). */
  tier?: Tier;
  /**
   * D-262 — 내 자리(판 아래 가장자리). 다른 좌석과 같은 이름표에 표식 `.oc-me`(카드 비행·연출의 기준점)와 이름 뒤 "(나)"가 붙는다.
   * 내 차례는 경기장 테두리 빛(D-173)이 알리므로 부르는 쪽이 `isTurn` 을 주지 않는다.
   */
  me?: boolean;
}

/**
 * 좌석 하나(D-262 — 내 자리도 같은 이름표) — 이름과 남은 손패 **장수**만 보인다(State Hiding, D-173 — 뒷면 뭉치 + ×N). 1장 남으면 표시를 세우고, 탈락하면 사유를 단다.
 * 테이블(D-132)의 옆줄·윗줄에 놓인다 — 옆줄 칸은 좁아질 수 있어 이름은 말줄임하고 `title` 로 전체 이름을 보인다.
 */
export function OneCardSeat({
  seat,
  userId,
  username,
  isBot = false,
  isTurn = false,
  isNext = false,
  isDisconnected = false,
  side,
  slot,
  reaction,
  voice,
  onKick,
  chat,
  tier,
  me = false,
}: Props) {
  const glyph = isBot ? '🤖' : animalFor(userId, seat.seat);
  const baseName = username ?? (isBot ? '봇' : `#${userId ?? seat.seat}`);
  const name = me ? `${baseName} (나)` : baseName;
  const out = seat.eliminated !== null;
  const last = !out && seat.handCount === 1;

  const className = [
    'oc-seat',
    me ? 'oc-me' : '',
    isTurn ? 'oc-seat-turn' : '',
    out ? 'oc-seat-out' : '',
    isDisconnected ? 'oc-seat-offline' : '',
    last ? 'oc-seat-last' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={className}
      style={{ ['--oc-accent' as string]: seatAccent(seat.seat) }}
      data-seat={seat.seat}
      data-side={side}
      data-slot={slot}
    >
      {/* D-160 — 지금 차례가 확실히 보이게. 테두리 맥박과 함께. */}
      {isTurn && <span className="oc-badge oc-seat-now">차례</span>}
      {isNext && <span className="oc-badge oc-seat-next">다음</span>}
      {chat && (
        <span key={chat.id} className="oc-seat-chat" title={chat.text}>
          {chat.text}
        </span>
      )}
      {reaction && (
        <span className="oc-seat-reaction" aria-hidden="true">
          {reaction}
        </span>
      )}
      <div className="oc-seat-top">
        <span className="oc-seat-avatar" aria-hidden>
          {!isBot && userId != null ? (
            <img
              src={avatarSrc(userId)}
              alt=""
              draggable={false}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
          ) : null}
          <span className="oc-seat-glyph">{glyph}</span>
        </span>
        {/* D-340 — "1장!"은 이름 줄(아바타 바로 옆)에. 손패 줄에 두면 좁은 좌석에서 "×1" 을 덮고 두 줄로 깨졌다. */}
        {last && <span className="oc-seat-one">1장!</span>}
        {tier && <TierBadge tier={tier} size={16} />}
        <span className="oc-seat-name" title={name}>
          {name}
        </span>
        {voice && (
          <span
            className={`oc-seat-voice${voice === 'failed' ? ' oc-seat-voice-failed' : ''}`}
            title={voice === 'failed' ? '음성 연결 안 됨' : '음성 대화 참여 중'}
            aria-label={voice === 'failed' ? '음성 연결 안 됨' : '음성 대화 참여 중'}
          >
            {voice === 'failed' ? '🎧✕' : '🎧'}
          </span>
        )}
      </div>

      {/* D-173 — 뒷면 최대 3장 뭉치 + "×N"(가운데 이전 카드처럼 겹친다). 손패가 없으면(탈락) 그리지 않는다. */}
      <div className="oc-seat-count">
        {seat.handCount > 0 && (
          <span
            className="oc-seat-hand"
            role="img"
            aria-label={`남은 손패 ${seat.handCount}장`}
            title={`남은 손패 ${seat.handCount}장`}
          >
            <span className="oc-seat-hand-stack" aria-hidden="true">
              {Array.from({ length: Math.min(seat.handCount, SEAT_HAND_STACK_MAX) }, (_, i) => (
                <span key={i} className="oc-seat-hand-card" />
              ))}
            </span>
            <span className="oc-seat-hand-count" aria-hidden="true">
              ×{seat.handCount}
            </span>
          </span>
        )}
      </div>

      {(out || isDisconnected) && (
        <span className="status-tag oc-seat-tag">
          {out ? `${me ? '탈락 — ' : ''}${ELIMINATED_LABEL[seat.eliminated!]}` : '연결 끊김'}
        </span>
      )}
      {!out && isDisconnected && onKick && (
        <button type="button" className="oc-badge oc-seat-kick" onClick={onKick}>
          내보내기
        </button>
      )}
    </div>
  );
}
