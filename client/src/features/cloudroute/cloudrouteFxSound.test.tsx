import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cloudrouteRoomSink } from './cloudrouteRoomSink';
import { setCloudRouteSfxSeat } from './cloudrouteSfx';
import { useCloudRouteStore } from './cloudrouteStore';
import { seatOf, snapshotOf, tableOf } from './testTables';
import { useCloudRouteFx } from './useCloudRouteFx';

/** D-397 — 소리는 화면에서 그 일이 일어나는 때에 난다. */
const heard: { cue: string; at: number }[] = [];
vi.mock('@/features/sound/tableSfx', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/sound/tableSfx')>()),
  playCues: (cues: { cue: string; delaySec?: number }[]) => {
    for (const c of cues) heard.push({ cue: c.cue, at: performance.now() + (c.delaySec ?? 0) * 1000 });
  },
}));

let seq = 0;
const apply = (type: string, payload: unknown) =>
  act(() => {
    cloudrouteRoomSink.applyEvent({ type, seq: ++seq, payload });
  });
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const at = (cue: string) => heard.find((h) => h.cue === cue)?.at ?? -1;

function mount() {
  const root = document.createElement('div');
  document.body.append(root);
  const ref = { current: root };
  return renderHook(() => useCloudRouteFx(ref, { enabled: true, hurry: false, mySeat: 0 }));
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'],
  });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  heard.length = 0;
  seq = 0;
  setCloudRouteSfxSeat(0);
  useCloudRouteStore.getState().reset('r-1');
  useCloudRouteStore.getState().applySnapshot(snapshotOf(tableOf({ seats: [seatOf(0), seatOf(1)], turnSeat: 0, pending: null })));
});
afterEach(() => {
  vi.useRealTimers();
  setCloudRouteSfxSeat(-1);
  document.body.replaceChildren();
});

describe('구름항로 소리 박자', () => {
  it('주사위 → 칸마다 → 통행료 순서로, 말이 도착한 뒤에 동전 소리가 난다. 질문이 온 때에도 아직 도는 중이다', async () => {
    const { result, unmount } = mount();
    const t0 = performance.now();
    apply('DICE_ROLLED', { seat: 0, die1: 2, die2: 3, doubles: false, doublesThisTurn: 0 });
    apply('TOKEN_MOVED', { seat: 0, from: 0, to: 5, kind: 'ROLL', salary: 0, cash: 1500 });
    apply('TOLL_PAID', { payer: 0, owner: 1, tile: 5, amount: 100, monopoly: false, festival: false, payerCash: 1400, ownerCash: 1600 });
    apply('DECISION_REQUIRED', { seat: 0, pending: { kind: 'TAKEOVER', tile: 5, owner: 1, price: 200 } });
    expect(result.current.isBusy()).toBe(true);
    await advance(6000);
    expect(result.current.isBusy()).toBe(false);
    expect(heard.map((h) => h.cue)).toEqual([
      'cloud.dice', 'stone.place',
      'cloud.hop', 'cloud.hop', 'cloud.hop', 'cloud.hop', 'cloud.hop',
      'coin.pay', 'coin.gain',
    ]);
    expect(at('cloud.dice') - t0).toBeLessThan(60);
    expect(at('stone.place') - t0).toBeGreaterThan(400);
    expect(at('coin.pay')).toBeGreaterThan(Math.max(...heard.filter((h) => h.cue === 'cloud.hop').map((h) => h.at)));
    unmount();
  });

  it('건너뛴 연출은 조용하되, 내 땅을 뺏긴 소리는 남는다', async () => {
    const { result, unmount } = mount();
    apply('DICE_ROLLED', { seat: 1, die1: 2, die2: 3, doubles: false, doublesThisTurn: 0 });
    apply('TOKEN_MOVED', { seat: 1, from: 0, to: 5, kind: 'ROLL', salary: 0, cash: 1500 });
    apply('TAKEN_OVER', { buyer: 1, seller: 0, tile: 5, price: 200, buyerCash: 1, sellerCash: 2 });
    await advance(20);
    heard.length = 0;
    act(() => result.current.skip());
    await advance(100);
    expect(heard.map((h) => h.cue)).toEqual(['race.caught']);
    unmount();
  });

  it('감독이 없으면(연출 끔) 이벤트가 온 때 대표 소리 하나, 스냅샷은 조용하다', () => {
    apply('DICE_ROLLED', { seat: 0, die1: 2, die2: 3, doubles: false, doublesThisTurn: 0 });
    expect(heard.map((h) => h.cue)).toEqual(['stone.place']);
    heard.length = 0;
    act(() => cloudrouteRoomSink.applySnapshot(snapshotOf(tableOf())));
    expect(heard).toEqual([]);
  });
});
