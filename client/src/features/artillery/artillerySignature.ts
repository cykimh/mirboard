import type { MatchEndedPayload, ShotReport, UnitView } from '@/types/artillery';
import {
  firstPlaceSeats,
  matchWinnerMoment,
  momentId,
  type SignatureMoment,
  type MomentEnvelope,
} from '@/features/sound/signatureVoice';

/** 한 발 재생(`durationMs`)이 끝난 뒤 이만큼. 아주 긴 재생도 이보다 늦게 외치지 않는다. */
const AFTER_SHOT_MS = 200;
const MAX_SHOT_DELAY_MS = 8000;

/**
 * D-388 — 씨앗포의 "잘 된 순간"(순간 → 주인공 좌석은 이 파일 한 곳). sink 가 공개 이벤트를 적용한 뒤 부른다(스냅샷은 지나지 않는다).
 * 기본 음성 키가 없어 시그니처 사운드가 있을 때만 나오고 없으면 무음.
 * - 남을 탈락시킨 한 발(`SHOT_RESOLVED` 의 `eliminated` 에 쏜 사람이 아닌·다른 편 좌석, 탈주 제외) — 쏜 사람. 재생 연출이 끝난 뒤.
 * - 판 끝 1위(팀전은 이긴 편).
 *
 * `before` 는 이벤트를 적용하기 전 포대 목록(편 — 팀전 D-225)과 재생 중인 한 발 — 판 끝은 마지막 한 발과 함께 와서, 재생이 남았으면 그만큼
 * 미룬다(D-397 — 포탄이 떨어지기 전에 이긴 사람이 들리지 않게).
 */
export function artillerySignatureMoments(
  envelope: MomentEnvelope,
  before: { units: readonly Pick<UnitView, 'seat' | 'team'>[]; replay?: { report: { durationMs?: number } } | null },
): SignatureMoment[] {
  switch (envelope.type) {
    case 'SHOT_RESOLVED': {
      const report = (envelope.payload as { report?: ShotReport }).report;
      if (!report) return [];
      const teamOf = (seat: number) => before.units.find((u) => u.seat === seat)?.team ?? seat;
      const shooterTeam = teamOf(report.seat);
      const knocked = (report.eliminated ?? []).some(
        (e) => e.seat !== report.seat && e.cause !== 'DESERTED' && teamOf(e.seat) !== shooterTeam,
      );
      if (!knocked) return [];
      const delayMs = Math.min(Math.max(0, report.durationMs ?? 0) + AFTER_SHOT_MS, MAX_SHOT_DELAY_MS);
      return [{ id: momentId(envelope, 'knockout'), seats: [report.seat], delayMs }];
    }
    case 'MATCH_ENDED': {
      const p = envelope.payload as MatchEndedPayload;
      const wait = Math.min(Math.max(0, before.replay?.report.durationMs ?? 0), MAX_SHOT_DELAY_MS);
      return matchWinnerMoment(envelope, firstPlaceSeats(p.placements, (r) => r.deserted)).map((m) =>
        wait > 0 ? { ...m, delayMs: (m.delayMs ?? 0) + wait } : m,
      );
    }
    default:
      return [];
  }
}
