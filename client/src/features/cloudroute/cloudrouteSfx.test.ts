import { describe, expect, it } from 'vitest';
import { cloudRouteCues, cloudRouteEndView, cloudRouteSummaryCues, OTHERS_GAIN } from './cloudrouteSfx';

/** D-397 — 구름항로 이벤트·박자 → 소리(순수). 언제 부르는지는 연출 감독·sink 테스트가 본다. */
const cues = (type: string, payload: unknown, beat: Parameters<typeof cloudRouteCues>[2], me = 0, step?: number) =>
  cloudRouteCues(type, payload, beat, me, step);
const names = (list: { cue: string }[]) => list.map((c) => c.cue);

describe('cloudRouteCues', () => {
  it('주사위 — 구르는 소리, 멈추는 소리, 더블이면 한 번 더 소리', () => {
    const p = { seat: 0, die1: 3, die2: 3, doubles: true, doublesThisTurn: 1 };
    expect(names(cues('DICE_ROLLED', p, 'start'))).toEqual(['cloud.dice']);
    expect(names(cues('DICE_ROLLED', p, 'hit'))).toEqual(['stone.place', 'card.again']);
    expect(names(cues('DICE_ROLLED', { ...p, doubles: false }, 'hit'))).toEqual(['stone.place']);
  });

  it('말 이동 — 칸마다 아주 작게 한 음씩 오르고, 남의 말은 더 작다. 비행은 휘파람 하나', () => {
    const p = { seat: 0, from: 0, to: 5, kind: 'ROLL', salary: 0, cash: 1500 };
    const [mine] = cues('TOKEN_MOVED', p, 'hop', 0, 3);
    expect(mine).toMatchObject({ cue: 'cloud.hop', level: 3 });
    expect(mine.gain!).toBeLessThan(1);
    expect(cues('TOKEN_MOVED', p, 'hop', 1, 3)[0].gain!).toBeLessThan(mine.gain!);
    expect(names(cues('TOKEN_MOVED', p, 'start'))).toEqual(['cloud.fly']);
    expect(names(cues('TOKEN_MOVED', { ...p, salary: 200 }, 'salary'))).toEqual(['coin.gain']);
  });

  it('통행료 — 내는 때 내려가는 동전, 받는 때 올라가는 동전. 내 돈이 움직인 쪽이 크다', () => {
    const p = { payer: 0, owner: 1, tile: 4, amount: 100, payerCash: 1400, ownerCash: 1600 };
    expect(cues('TOLL_PAID', p, 'start', 0)).toEqual([{ cue: 'coin.pay', gain: 1 }]);
    expect(cues('TOLL_PAID', p, 'end', 0)).toEqual([{ cue: 'coin.gain', gain: OTHERS_GAIN }]);
    expect(cues('TOLL_PAID', p, 'start', 1)).toEqual([{ cue: 'coin.pay', gain: OTHERS_GAIN }]);
    expect(cues('TOLL_PAID', p, 'end', 1)).toEqual([{ cue: 'coin.gain', gain: 1 }]);
  });

  it('땅 사기·독점·건물·축제·편지·소용돌이', () => {
    expect(names(cues('LAND_BOUGHT', { seat: 0 }, 'hit'))).toEqual(['score.commit']);
    expect(names(cues('LAND_BOUGHT', { seat: 0 }, 'bonus'))).toEqual(['score.bonus']);
    expect(names(cues('BUILT', { seat: 0 }, 'hit'))).toEqual(['wall.build']);
    expect(names(cues('FESTIVAL_HOSTED', { seat: 0 }, 'hit'))).toEqual(['bok.open']);
    expect(names(cues('LETTER_DRAWN', { seat: 0 }, 'start'))).toEqual(['card.draw']);
    expect(names(cues('LETTER_DRAWN', { seat: 0 }, 'hit'))).toEqual(['card.use']);
    expect(names(cues('WHIRLPOOL_ENTERED', { seat: 0 }, 'start'))).toEqual(['card.reverse']);
    expect(names(cues('ESCAPE_FAILED', { seat: 0 }, 'start'))).toEqual(['move.rejected']);
    expect(names(cues('WHIRLPOOL_LEFT', { seat: 0 }, 'start'))).toEqual(['card.skip']);
  });

  it('인수 — 내 땅을 뺏기면 다른 소리(주인공 소리)', () => {
    const p = { buyer: 1, seller: 0, tile: 4, price: 300 };
    expect(names(cues('TAKEN_OVER', p, 'start', 1))).toEqual(['coin.pay']);
    expect(cues('TAKEN_OVER', p, 'hit', 1)).toEqual([{ cue: 'race.called', gain: 1 }]);
    expect(cues('TAKEN_OVER', p, 'hit', 0)).toEqual([{ cue: 'race.caught', gain: 1, priority: true }]);
    expect(cues('TAKEN_OVER', p, 'hit', 2)).toEqual([{ cue: 'race.called', gain: OTHERS_GAIN }]);
  });

  it('돈이 오르내림 — 부호를 따르고 0 이면 조용하다', () => {
    expect(names(cues('MONEY_CHANGED', { seat: 0, delta: 50 }, 'start'))).toEqual(['coin.gain']);
    expect(names(cues('MONEY_CHANGED', { seat: 0, delta: -50 }, 'start'))).toEqual(['coin.pay']);
    expect(cues('MONEY_CHANGED', { seat: 0, delta: 0 }, 'start')).toEqual([]);
  });

  it('탈락 — 내가 빠지면 주인공 소리', () => {
    expect(cues('PLAYER_ELIMINATED', { seat: 0, returnedTiles: [] }, 'start', 0)).toEqual([{ cue: 'seat.out', gain: 1, priority: true }]);
    expect(cues('PLAYER_ELIMINATED', { seat: 1, returnedTiles: [] }, 'start', 0)).toEqual([{ cue: 'seat.out', gain: 0.8 }]);
  });

  it('차례·결정·판 끝 이벤트는 조용하다(승패음은 결과 카드가 뜰 때)', () => {
    for (const t of ['TURN_CHANGED', 'DECISION_REQUIRED', 'MATCH_ENDED', 'FESTIVAL_CLEARED', 'PLAYER_DISCONNECTED']) {
      for (const b of ['start', 'hit', 'end'] as const) expect(cues(t, {}, b)).toEqual([]);
      expect(cloudRouteSummaryCues(t, {}, 0)).toEqual([]);
    }
  });
});

describe('cloudRouteSummaryCues — 연출이 꺼졌을 때 이벤트마다 대표 소리 하나', () => {
  it('같은 순간에 온 이벤트가 겹치지 않게 주사위 → 이동 → 돈 순서로 살짝 미룬다', () => {
    const dice = cloudRouteSummaryCues('DICE_ROLLED', { seat: 0, die1: 1, die2: 2, doubles: false }, 0);
    const move = cloudRouteSummaryCues('TOKEN_MOVED', { seat: 0, from: 0, to: 3, kind: 'ROLL', salary: 0 }, 0);
    const toll = cloudRouteSummaryCues('TOLL_PAID', { payer: 0, owner: 1, amount: 10 }, 0);
    expect([names(dice), names(move), names(toll)]).toEqual([['stone.place'], ['cloud.hop'], ['coin.pay']]);
    const at = [dice, move, toll].map((x) => x[0].delaySec ?? 0);
    expect(at[0]).toBeLessThan(at[1]);
    expect(at[1]).toBeLessThan(at[2]);
  });

  it('통행료는 받은 사람에게는 받는 소리, 비행·인수·탈락도 하나씩', () => {
    expect(names(cloudRouteSummaryCues('TOLL_PAID', { payer: 1, owner: 0, amount: 10 }, 0))).toEqual(['coin.gain']);
    expect(names(cloudRouteSummaryCues('TOKEN_MOVED', { seat: 0, from: 0, to: 12, kind: 'FLY', salary: 0 }, 0))).toEqual(['cloud.fly']);
    expect(names(cloudRouteSummaryCues('TAKEN_OVER', { buyer: 1, seller: 0 }, 0))).toEqual(['race.caught']);
    expect(names(cloudRouteSummaryCues('PLAYER_ELIMINATED', { seat: 1 }, 0))).toEqual(['seat.out']);
  });
});

describe('cloudRouteEndView', () => {
  const standing = (seat: number, rank: number) => ({ seat, rank, totalAssets: 1, cash: 1, status: 'ALIVE' as const });
  it('2인은 승패, 3인 이상은 순위, 관전자는 관전', () => {
    const two = { reason: 'ROUND_LIMIT' as const, rounds: 3, standings: [standing(0, 2), standing(1, 1)] };
    expect(cloudRouteEndView(two, 0)).toEqual({ spectator: false, draw: false, ranked: false, won: false, rank: 2 });
    const three = { ...two, standings: [...two.standings, standing(2, 3)] };
    expect(cloudRouteEndView(three, 1)).toMatchObject({ ranked: true, won: true, rank: 1 });
    expect(cloudRouteEndView(two, -1).spectator).toBe(true);
  });
});
