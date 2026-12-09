import type { Hand } from '@/types/tichu';
import { matchWinnerMoment, momentId, type SignatureMoment, type MomentEnvelope } from '@/features/sound/signatureVoice';
import type { TichuRoomState } from './tichuStore';

/** 폭탄 화면 연출(`effectStore` BOMB)이 터지는 박자 뒤. */
const BOMB_DELAY_MS = 350;
const FINISH_DELAY_MS = 300;

/**
 * D-388 — 티츄의 "잘 된 순간"(순간 → 주인공 좌석은 이 파일 한 곳). sink 가 공개 이벤트를 적용한 뒤 부른다(스냅샷은 지나지 않는다).
 * 티츄에는 기본 음성 키가 없어 시그니처 사운드가 있을 때만 나오고 없으면 무음(효과음은 그대로).
 * - 폭탄(`PLAYED` BOMB·STRAIGHT_FLUSH_BOMB) — 낸 사람.
 * - 티츄·그랜드 티츄를 선언한 사람이 1등으로 나감(`PLAYER_FINISHED` 첫째) — 선언 성공.
 * - 판 끝 — 이긴 팀(서버가 고른 승리팀 MVP 먼저, 그다음 마지막 라운드 1등, 좌석 순).
 *
 * `before` 는 이벤트를 적용하기 전 스토어(나간 순서·선언·마지막 라운드).
 */
export function tichuSignatureMoments(envelope: MomentEnvelope, before: TichuRoomState): SignatureMoment[] {
  switch (envelope.type) {
    case 'PLAYED': {
      const p = envelope.payload as { seat: number; hand: Hand };
      if (p.hand?.type !== 'BOMB' && p.hand?.type !== 'STRAIGHT_FLUSH_BOMB') return [];
      return [{ id: momentId(envelope, 'bomb'), seats: [p.seat], delayMs: BOMB_DELAY_MS }];
    }
    case 'PLAYER_FINISHED': {
      const p = envelope.payload as { seat: number; order: number };
      const table = before.tableView;
      if (!table || table.finishingOrder.length > 0) return [];
      const declared = table.declarations[String(p.seat)];
      if (declared !== 'TICHU' && declared !== 'GRAND_TICHU') return [];
      return [{ id: momentId(envelope, 'tichu'), seats: [p.seat], delayMs: FINISH_DELAY_MS }];
    }
    case 'MATCH_ENDED': {
      const p = envelope.payload as { winningTeam: 'A' | 'B'; mvpUserId?: number | null };
      const parity = p.winningTeam === 'A' ? 0 : 1;
      const first = before.roundEnded?.firstFinisherSeat ?? -1;
      const seats = [0, 1, 2, 3]
        .filter((seat) => seat % 2 === parity)
        .sort((a, b) => Number(b === first) - Number(a === first));
      return matchWinnerMoment(envelope, seats, p.mvpUserId != null ? [p.mvpUserId] : undefined);
    }
    default:
      return [];
  }
}
