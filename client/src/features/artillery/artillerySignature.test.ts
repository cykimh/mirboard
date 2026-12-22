import { describe, expect, it } from 'vitest';
import { artillerySignatureMoments } from './artillerySignature';

const shot = (seat: number, eliminated: { seat: number; cause: string }[], durationMs = 2400) => ({
  type: 'SHOT_RESOLVED',
  seq: 17,
  payload: { report: { seat, eliminated, durationMs, stages: [], units: [] } },
});
const units = [
  { seat: 0, team: 0 },
  { seat: 1, team: 1 },
  { seat: 2, team: 0 },
  { seat: 3, team: 1 },
];

describe('씨앗포 시그니처 사운드 순간 (D-388)', () => {
  it('다른 편을 탈락시킨 한 발은 쏜 사람 — 재생이 끝난 뒤', () => {
    expect(artillerySignatureMoments(shot(0, [{ seat: 1, cause: 'KNOCKED_OUT' }]), { units })).toEqual([
      { id: '17:knockout', seats: [0], delayMs: 2600 },
    ]);
    // 구름바다로 떨어뜨려도 탈락이다.
    expect(artillerySignatureMoments(shot(0, [{ seat: 3, cause: 'CLOUD_SEA' }]), { units })).toHaveLength(1);
  });

  it('제 편·저 자신·탈주는 아니다, 아주 긴 재생은 상한까지만 기다린다', () => {
    expect(artillerySignatureMoments(shot(0, [{ seat: 2, cause: 'KNOCKED_OUT' }]), { units })).toEqual([]);
    expect(artillerySignatureMoments(shot(0, [{ seat: 0, cause: 'CLOUD_SEA' }]), { units })).toEqual([]);
    expect(artillerySignatureMoments(shot(0, [{ seat: 1, cause: 'DESERTED' }]), { units })).toEqual([]);
    expect(artillerySignatureMoments(shot(0, [{ seat: 1, cause: 'KNOCKED_OUT' }], 60_000), { units })[0].delayMs).toBe(8000);
  });

  it('판 끝 1위(탈주 제외)', () => {
    const moments = artillerySignatureMoments(
      {
        type: 'MATCH_ENDED',
        seq: 70,
        payload: {
          reason: 'LAST_STANDING',
          placements: [
            { seat: 0, rank: 1, hp: 40, deserted: false },
            { seat: 2, rank: 1, hp: 0, deserted: true },
            { seat: 1, rank: 3, hp: 0, deserted: false },
          ],
        },
      },
      { units },
    );
    expect(moments[0]).toMatchObject({ id: '70:end', seats: [0] });
  });

  it('D-397 — 마지막 한 발이 아직 재생 중이면 이긴 사람 소리를 그만큼 미룬다', () => {
    const ended = { type: 'MATCH_ENDED', seq: 71, payload: { reason: 'LAST_STANDING', placements: [{ seat: 0, rank: 1, hp: 40, deserted: false }] } };
    const [plain] = artillerySignatureMoments(ended, { units });
    const [late] = artillerySignatureMoments(ended, { units, replay: { report: { durationMs: 4200 } } });
    expect(late.delayMs! - plain.delayMs!).toBe(4200);
  });
});
