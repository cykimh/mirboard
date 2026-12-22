import { describe, expect, it } from 'vitest';
import type { YutBoardView, YutPieceView } from '@/types/yutmadang';
import { YUT_LAND_FINISH_SEC } from '@/features/sound/tableSfx';
import { OTHERS_GAIN, RETHROW_DELAY_SEC, outcomeCue, yutMadangCues, yutMadangVoice } from './yutMadangSfx';
import { useYutMadangStore, type YutMadangRoomState } from './yutMadangStore';
import { movePlan } from './yutMadangMotion';

const piece = (n: number, node = -1): YutPieceView => ({
  piece: n,
  where: node >= 0 ? 'BOARD' : 'HOME',
  node,
  route: null,
  index: 0,
  charmed: false,
  hidden: false,
});

function state(board: YutBoardView): YutMadangRoomState {
  return {
    ...useYutMadangStore.getState(),
    mode: 'SOLO',
    seats: [0, 1].map((seat) => ({ seat, side: seat, bot: false, out: false, handCount: 0, choosing: false })),
    board,
  };
}

const EMPTY: YutBoardView = { sides: [[piece(0), piece(1)], [piece(0), piece(1)]], totems: [] };
const moved = (over: Record<string, unknown>) => ({
  type: 'PIECE_MOVED',
  payload: { seat: 0, side: 0, pieces: [0], result: 'GAE', card: null, path: [1, 2], to: 2, captured: [], warded: [], bok: false, throwsLeft: 0, results: [], board: EMPTY, ...over },
});
const names = (cues: ReturnType<typeof yutMadangCues>) => cues.map((c) => c.cue);

/** 이벤트 → 소리 표(`yutMadangSfx` 머리 주석)를 붙잡는다. */
describe('윷마당 효과음 표', () => {
  it('던지기는 결과마다 다른 가락(level 0~5)이고 남의 것은 작다', () => {
    const s = state(EMPTY);
    const thrown = (seat: number, result: string) =>
      yutMadangCues({ type: 'YUT_THROWN', payload: { seat, sticks: 0, result, forced: false, throwsLeft: 0, results: [] } }, s, s, 0);
    expect(thrown(0, 'BACK_DO')).toEqual([{ cue: 'yut.land', level: 0, gain: 1 }]);
    expect(thrown(0, 'MO')).toEqual([{ cue: 'yut.land', level: 5, gain: 1 }]);
    expect(thrown(1, 'GEOL')).toEqual([{ cue: 'yut.land', level: 3, gain: OTHERS_GAIN }]);
  });

  it('D-382 — 낙은 yut.nak 하나(외침 없음), 내 낙이면 주인공 소리·남의 낙은 작게', () => {
    const s = state(EMPTY);
    const nak = (seat: number) => ({ type: 'YUT_NAK', payload: { seat, power: 0.95, throwsLeft: 1, results: [] } });
    expect(yutMadangCues(nak(0), s, s, 0)).toEqual([{ cue: 'yut.nak', gain: 1, priority: true }]);
    expect(yutMadangCues(nak(1), s, s, 0)).toEqual([{ cue: 'yut.nak', gain: OTHERS_GAIN, priority: false }]);
    expect(yutMadangVoice(nak(0))).toBeNull();
  });

  it('말 놓기 — 그냥 놓기·업기·나기를 가른다', () => {
    const s = state(EMPTY);
    expect(names(yutMadangCues(moved({}), s, s, 0))).toEqual(['piece.step']);
    const mineThere = state({ sides: [[piece(0), piece(1, 2)], EMPTY.sides[1]], totems: [] });
    expect(names(yutMadangCues(moved({}), mineThere, s, 0))).toEqual(['piece.stack']);
    expect(names(yutMadangCues(moved({ to: -1 }), s, s, 0))).toEqual(['piece.finish']);
  });

  it('잡기 — 내가 잡으면 주인공 소리, 내 말이 잡히면 낮은 소리(주인공)로 바뀐다. 복 칸은 뒤에 붙는다', () => {
    const s = state(EMPTY);
    const iCapture = yutMadangCues(moved({ captured: [[1, 0]], bok: true }), s, s, 0);
    expect(names(iCapture)).toEqual(['piece.step', 'piece.capture', 'bok.open']);
    expect(iCapture[1].priority).toBe(true);
    const iAmCaught = yutMadangCues(moved({ captured: [[1, 0]] }), s, s, 1);
    expect(names(iAmCaught)).toEqual(['piece.step', 'piece.home']);
    expect(iAmCaught.filter((c) => c.priority)).toHaveLength(1);
    const watching = yutMadangCues(moved({ captured: [[1, 0]] }), s, s, -1);
    expect(watching[1]).toMatchObject({ cue: 'piece.capture', priority: false });
  });

  it('D-378 — 이동 연출이 켜져 있으면 이동 소리를 말이 뛰어 도착하는 시각으로 미룬다(꺼져 있으면 바로)', () => {
    const before = state({ sides: [[piece(0, 3), piece(1)], EMPTY.sides[1]], totems: [] });
    const ev = moved({ path: [4, 5], to: 5, captured: [[1, 0]] });
    const plain = yutMadangCues(ev, before, before, 0);
    const timed = yutMadangCues(ev, before, before, 0, true);
    const arrive = movePlan(ev.payload as never, 3)!.totalMs / 1000;
    expect(names(timed)).toEqual(names(plain));
    timed.forEach((c, i) => expect(c.delaySec).toBeCloseTo((plain[i].delaySec ?? 0) + arrive, 5));
    // 대기 말이었으면 참먹이에서 나와 뛴 만큼
    expect(yutMadangCues(ev, state(EMPTY), state(EMPTY), 0, true)[0].delaySec).toBeCloseTo(movePlan(ev.payload as never, 'HOME')!.totalMs / 1000, 5);
  });

  it('카드 — 쓰면 card.use, 안 받기는 조용하다', () => {
    const s = state(EMPTY);
    const used = { seat: 1, card: 'JULDARIGI', targetSeat: null, node: null, handover: null, rethrow: null, rethrowSticks: null, sentHome: [], warded: [], throwsLeft: 1, results: [], board: EMPTY };
    expect(names(yutMadangCues({ type: 'CARD_USED', payload: used }, s, s, 0))).toEqual(['card.use']);
    expect(names(yutMadangCues({ type: 'CARD_USED', payload: { ...used, card: 'GOSSAUM', sentHome: [[0, 1]] } }, s, s, 0))).toEqual(['card.use', 'piece.home']);
    expect(yutMadangCues({ type: 'CARD_GAINED', payload: { seat: 0, handCount: 0, took: false } }, s, s, 0)).toEqual([]);
    expect(names(yutMadangCues({ type: 'CARD_GAINED', payload: { seat: 0, handCount: 1, took: true } }, s, s, 0))).toEqual(['card.draw']);
  });

  it('D-371 — 외침은 윷·모·빽도에만(도·개·걸은 조용), 가락이 다 떨어진 뒤에. 누가 던졌든 같다', () => {
    const thrown = (seat: number, result: string) =>
      yutMadangVoice({ type: 'YUT_THROWN', payload: { seat, sticks: 0, result, forced: false, throwsLeft: 0, results: [] } });
    const finish = Math.round(YUT_LAND_FINISH_SEC * 1000);
    expect(thrown(0, 'YUT')).toEqual({ key: 'yutmadang.throw.YUT', delayMs: finish });
    expect(thrown(1, 'MO')).toEqual({ key: 'yutmadang.throw.MO', delayMs: finish });
    expect(thrown(1, 'BACK_DO')).toEqual({ key: 'yutmadang.throw.BACK_DO', delayMs: finish });
    expect(['DO', 'GAE', 'GEOL'].map((r) => thrown(0, r))).toEqual([null, null, null]);
    expect(yutMadangVoice(moved({}))).toBeNull();
  });

  it('D-371 — 두 번 던지기는 높은 쪽이 윷·모일 때만, 다시 던지기(더위팔기)는 카드 소리 뒤로 밀려 외친다', () => {
    const offered = (results: string[]) => yutMadangVoice({ type: 'THROWS_OFFERED', payload: { seat: 0, results } });
    expect(offered(['YUT', 'MO'])?.key).toBe('yutmadang.throw.MO');
    expect(offered(['DO', 'YUT'])?.key).toBe('yutmadang.throw.YUT');
    expect(offered(['BACK_DO', 'GAE'])).toBeNull();
    const used = (rethrow: string | null) => yutMadangVoice({ type: 'CARD_USED', payload: { seat: 1, card: 'DEOWI', rethrow, sentHome: [] } });
    expect(used('MO')).toEqual({ key: 'yutmadang.throw.MO', delayMs: Math.round((YUT_LAND_FINISH_SEC + RETHROW_DELAY_SEC) * 1000) });
    expect(used('GEOL')).toBeNull();
    expect(used(null)).toBeNull();
  });
});

describe('판 끝 (D-397)', () => {
  it('이벤트가 온 때는 조용하고, 승패음은 게임판이 결과 카드와 함께 낸다', () => {
    const row = (seat: number, rank: number) => ({ seat, side: seat, rank, finished: 0, steps: 0, out: false });
    const result = { reason: 'FINISHED' as const, winnerSide: 0, standings: [row(0, 1), row(1, 2)] } as unknown as Parameters<typeof outcomeCue>[0];
    const s = state(EMPTY);
    expect(yutMadangCues({ type: 'MATCH_ENDED', payload: { result } }, s, { ...s, result }, 0)).toEqual([]);
    expect(outcomeCue(result, 0, 'SOLO')).toEqual([{ cue: 'match.win', priority: true }]);
    expect(outcomeCue(result, 1, 'SOLO')).toEqual([{ cue: 'match.lose', priority: true }]);
  });
});

describe('던지기 소리 박자 = 던지기 연출 박자 (D-370·D-371)', () => {
  it('tableSfx 의 yut.land 박자가 YutSticks 의 연출 상수와 같다', async () => {
    const sfx = await import('@/features/sound/tableSfx');
    const fx = await import('./YutSticks');
    expect(sfx.YUT_LAND_STEP_SEC * 1000).toBeCloseTo(fx.YUT_STICK_STEP_MS, 3);
    expect(sfx.YUT_LAND_HIT_SEC * 1000).toBeCloseTo(fx.YUT_LAND_MS, 3);
    expect(sfx.YUT_LAND_BOUNCE_SEC * 1000).toBeCloseTo(fx.YUT_TOSS_MS * 0.84, 0);
    expect(sfx.YUT_LAND_RESULT_SEC * 1000).toBeCloseTo(fx.YUT_RESULT_MS, 3);
    expect(sfx.YUT_LAND_FINISH_SEC).toBeCloseTo(sfx.YUT_LAND_RESULT_SEC + 0.2, 3);
  });
});
