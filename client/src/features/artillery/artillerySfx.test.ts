import { describe, expect, it } from 'vitest';
import { artilleryCues, artilleryEndView, artilleryShotCues, artilleryShotSummaryCues, OTHERS_GAIN } from './artillerySfx';
import { replayLengthMs, timeline, TICK_MS } from './replay';
import { hitReport, hitShot, hitStage, unit } from './testFixtures';
import type { ShotReport } from '@/types/artillery';

/** D-397 — 발사 대본 → 소리(순수). 시각은 탄 재생 시계 그대로다. */
const before = [unit(0, 100), unit(1, 500)];
const of = (r: ShotReport, me = 0) => artilleryShotCues(r, before, me);
const at = (r: ShotReport, cue: string, me = 0) => of(r, me).find((c) => c.cue === cue)?.atMs;

describe('artilleryShotCues', () => {
  it('쏜 순간 발사, 떨어진 순간 터짐, 피해가 뜨는 순간 명중 — 시각 순서로', () => {
    const r = hitReport();
    const tl = timeline(r).stages[0];
    expect(at(r, 'seed.fire')).toBeCloseTo(tl.start * TICK_MS);
    expect(at(r, 'seed.boom')).toBeCloseTo((tl.start + 8) * TICK_MS);
    expect(at(r, 'seed.hit')).toBeCloseTo(tl.flightEnd * TICK_MS);
    const times = of(r).map((c) => c.atMs);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    for (const t of times) expect(t).toBeLessThanOrEqual(replayLengthMs(r));
  });

  it('구멍이 클수록 크게 터지고, 덩굴탄 둔덕은 흙 쌓는 소리다', () => {
    const boom = (radius: number) =>
      of(hitReport({ stages: [hitStage({ shots: [hitShot({ crater: { x: 500, y: 294, r: radius } })] })] })).find((c) => c.cue === 'seed.boom')?.level;
    expect(boom(8)).toBe(1);
    expect(boom(14)!).toBeGreaterThan(boom(8)!);
    expect(boom(30)).toBe(3);
    const fill = of(hitReport({ stages: [hitStage({ shots: [hitShot({ crater: { x: 500, y: 294, r: 12, fill: true } })], damages: [] })] }));
    expect(fill.map((c) => c.cue)).toEqual(['seed.fire', 'wall.build']);
  });

  it('맞은 사람이 나면 주인공 소리, 남의 싸움은 작게. 같은 순간의 같은 소리는 하나로 합친다', () => {
    const hit = (me: number) => of(hitReport(), me).filter((c) => c.cue === 'seed.hit');
    expect(hit(1)).toEqual([expect.objectContaining({ gain: 1, priority: true })]);
    expect(hit(2)[0].gain).toBe(OTHERS_GAIN);
    expect(hit(2)[0].priority).toBeUndefined();
    const both = hitReport({
      stages: [hitStage({ damages: [{ seat: 0, amount: 5, hpAfter: 95, direct: false }, { seat: 1, amount: 30, hpAfter: 70, direct: true }], falls: [] })],
    });
    expect(of(both, 1).filter((c) => c.cue === 'seed.hit')).toEqual([expect.objectContaining({ gain: 1, priority: true })]);
  });

  it('시듦은 화분이 화면에서 사라질 때, 추락은 구름에 빠질 때', () => {
    const wilt = hitReport({
      stages: [hitStage({ damages: [{ seat: 1, amount: 100, hpAfter: 0, direct: true }], falls: [] })],
      eliminated: [{ seat: 1, cause: 'KNOCKED_OUT' }],
    });
    expect(at(wilt, 'seat.out')).toBeCloseTo(timeline(wilt).stages[0].fallEnd * TICK_MS);
    const fall = hitReport({
      stages: [hitStage({ falls: [{ seat: 1, x: 500, fromY: 299, toY: 359, damage: 0, hpAfter: 0, intoCloud: true }] })],
      eliminated: [{ seat: 1, cause: 'CLOUD_SEA' }],
    });
    const tl = timeline(fall).stages[0];
    expect(at(fall, 'seat.out')).toBeCloseTo((tl.explosionEnd + 60) * TICK_MS);
  });

  it('물뿌리개는 회복 소리', () => {
    expect(of(hitReport({ item: 'WATERING_CAN', heal: { amount: 25, hpAfter: 100 } }))[0].cue).toBe('home.made');
  });

  it('재생하지 않을 때(동작 줄이기) — 발사는 빼고 결과 소리만 한 번에', () => {
    const list = artilleryShotSummaryCues(hitReport({ eliminated: [{ seat: 1, cause: 'KNOCKED_OUT' }] }), before, 0);
    expect(list.map((c) => c.cue)).toEqual(['seed.boom', 'seed.hit', 'seat.out']);
    for (const c of list) expect(c.delaySec ?? 0).toBeLessThan(0.6);
    expect(artilleryShotSummaryCues(hitReport({ stages: [hitStage({ shots: [hitShot({ crater: null, end: 'OUT' })], damages: [], falls: [] })] }), before, 0).map((c) => c.cue)).toEqual(['seed.fire']);
  });
});

describe('artilleryCues — 재생이 아닌 이벤트', () => {
  const state = { wind: 3, turnSeat: 0 };
  const turn = (wind: number) => ({ type: 'TURN_CHANGED', payload: { seat: 1, turnNo: 3, wind, cloudLevel: 360 } });
  it('바람이 바뀌면 스치는 소리 — 알림음 뒤에 작게. 그대로면 조용', () => {
    expect(artilleryCues(turn(-2), state, 0)).toEqual([{ cue: 'stone.slide', gain: 0.8, delaySec: 0.35 }]);
    expect(artilleryCues(turn(3), state, 0)).toEqual([]);
  });
  it('넘김·걷다 떨어짐·구름에 잠김', () => {
    expect(artilleryCues({ type: 'TURN_SKIPPED', payload: { seat: 1, reason: 'SKIP' } }, state, 0)).toEqual([{ cue: 'card.skip', gain: OTHERS_GAIN }]);
    const moved = (eliminated: string | null) => ({ type: 'UNIT_MOVED', payload: { seat: 0, eliminated } });
    expect(artilleryCues(moved(null), state, 0)).toEqual([]);
    expect(artilleryCues(moved('CLOUD_SEA'), state, 0)).toMatchObject([{ cue: 'seat.out', priority: true }]);
    expect(artilleryCues({ type: 'UNIT_ELIMINATED', payload: { seat: 1, cause: 'DESERTED', cloudLevel: 1 } }, state, 0)).toMatchObject([{ cue: 'seat.out' }]);
  });
  it('발사·판 끝은 여기서 내지 않는다(재생 시계·결과 카드가 낸다)', () => {
    expect(artilleryCues({ type: 'SHOT_RESOLVED', payload: { report: hitReport() } }, state, 0)).toEqual([]);
    expect(artilleryCues({ type: 'MATCH_ENDED', payload: {} }, state, 0)).toEqual([]);
  });
});

describe('artilleryEndView', () => {
  it('팀전은 내 팀 승패, 개인전 3인 이상은 순위', () => {
    const p = (seat: number, rank: number, deserted = false) => ({ seat, rank, hp: 1, deserted });
    const solo = { reason: 'LAST_STANDING' as const, placements: [p(0, 1), p(1, 2), p(2, 3)] };
    expect(artilleryEndView(solo, 1)).toMatchObject({ ranked: true, rank: 2 });
    const team = { ...solo, teams: true, winnerTeam: 1, placements: [p(0, 3), p(1, 1), p(2, 3), p(3, 1)] };
    expect(artilleryEndView(team, 3)).toMatchObject({ ranked: false, won: true, draw: false });
    expect(artilleryEndView({ ...team, winnerTeam: null }, 0)).toMatchObject({ draw: true });
    expect(artilleryEndView(solo, -1).spectator).toBe(true);
  });
});
