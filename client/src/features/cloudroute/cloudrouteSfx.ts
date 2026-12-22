import type { TableCueCall } from '@/features/sound/tableSfx';
import type { MatchEndView } from '@/components/game/matchEnd';
import type {
  CloudRouteMatchResult,
  DiceRolled,
  MoneyChanged,
  MoneyTransferred,
  SeatOnly,
  TakenOver,
  TokenMoved,
  TollPaid,
} from '@/types/cloudroute';

/** 남의 동작은 작게. */
export const OTHERS_GAIN = 0.55;
/** 말이 한 칸 가는 소리는 자주 나니 내 것도 작게. */
const HOP_GAIN = 0.75;

// 듣는 사람의 좌석 — 게임판이 방의 playerIds 로 정해 알려 준다(관전자 −1).
let listenerSeat = -1;
export function setCloudRouteSfxSeat(seat: number) {
  listenerSeat = seat;
}
export function cloudRouteSfxSeat(): number {
  return listenerSeat;
}

/**
 * 연출 안의 박자 — `start` 시작, `hop` 한 칸 닿음, `hit` 그 일이 화면에서 일어나는 순간(주사위 멈춤·깃발·건물·편지 뒤집힘),
 * `bonus` 섬 독점, `salary` 출발 칸 급여, `sale` 판 땅 하나, `end` 받는 쪽에 돈이 닿음.
 */
export type CloudRouteBeat = 'start' | 'hop' | 'hit' | 'bonus' | 'salary' | 'sale' | 'end';

/**
 * 구름항로 이벤트 + 연출 박자 → 효과음(순수 함수, D-397). 소리는 이벤트가 온 때가 아니라 화면에서 그 일이 일어나는 때에 난다 —
 * 부르는 것은 연출 감독(`useCloudRouteFx`)이고, 감독이 없으면(연출 끔) sink 가 {@link cloudRouteSummaryCues} 로 하나만 낸다.
 *
 * <pre>
 * DICE_ROLLED        start cloud.dice(달그락) · hit stone.place(멈춤) + 더블이면 card.again
 * TOKEN_MOVED        hop cloud.hop(칸마다 한 음씩 오름) · 날아가면 start cloud.fly · 급여 salary coin.gain
 * LAND_BOUGHT        hit score.commit · 섬을 다 가지면 bonus score.bonus
 * BUILT              hit wall.build
 * TOLL_PAID          start coin.pay · end coin.gain
 * TAKEN_OVER         start coin.pay · hit race.called(내 땅을 뺏겼으면 race.caught — 주인공 소리)
 * LETTER_DRAWN       start card.draw · hit card.use
 * MONEY_CHANGED      start coin.gain / coin.pay
 * MONEY_TRANSFERRED  start coin.pay · end coin.gain
 * WHIRLPOOL_ENTERED  start card.reverse · ESCAPE_FAILED move.rejected · WHIRLPOOL_LEFT card.skip
 * FESTIVAL_HOSTED    hit bok.open
 * ASSETS_LIQUIDATED  sale coin.gain(판 것마다)
 * PLAYER_ELIMINATED  start seat.out(내가 빠지면 주인공 소리)
 * </pre>
 * 내 차례 알림은 게임판의 `playChime`, 승패음은 결과 카드가 뜰 때 게임판이 낸다(D-336). 남의 동작은 {@link OTHERS_GAIN}.
 */
export function cloudRouteCues(type: string, payload: unknown, beat: CloudRouteBeat, mySeat: number, step = 1): TableCueCall[] {
  const gainOf = (seat: number) => (seat === mySeat ? 1 : OTHERS_GAIN);
  const seat = (payload as SeatOnly).seat;
  const one = (cue: TableCueCall['cue'], of = seat): TableCueCall[] => [{ cue, gain: gainOf(of) }];
  switch (`${type}:${beat}`) {
    case 'DICE_ROLLED:start':
      return one('cloud.dice');
    case 'DICE_ROLLED:hit':
      return (payload as DiceRolled).doubles
        ? [...one('stone.place'), { cue: 'card.again', gain: gainOf(seat), delaySec: 0.08 }]
        : one('stone.place');
    case 'TOKEN_MOVED:hop':
      return [{ cue: 'cloud.hop', level: step, gain: HOP_GAIN * gainOf(seat) }];
    case 'TOKEN_MOVED:start':
      return one('cloud.fly');
    case 'TOKEN_MOVED:salary':
    case 'ASSETS_LIQUIDATED:sale':
      return one('coin.gain');
    case 'LAND_BOUGHT:hit':
      return one('score.commit');
    case 'LAND_BOUGHT:bonus':
      return one('score.bonus');
    case 'BUILT:hit':
      return one('wall.build');
    case 'TOLL_PAID:start':
      return one('coin.pay', (payload as TollPaid).payer);
    case 'TOLL_PAID:end':
      return one('coin.gain', (payload as TollPaid).owner);
    case 'TAKEN_OVER:start':
      return one('coin.pay', (payload as TakenOver).buyer);
    case 'TAKEN_OVER:hit': {
      const p = payload as TakenOver;
      return p.seller === mySeat ? [{ cue: 'race.caught', gain: 1, priority: true }] : one('race.called', p.buyer);
    }
    case 'LETTER_DRAWN:start':
      return one('card.draw');
    case 'LETTER_DRAWN:hit':
      return one('card.use');
    case 'MONEY_CHANGED:start': {
      const { delta } = payload as MoneyChanged;
      return delta === 0 ? [] : one(delta > 0 ? 'coin.gain' : 'coin.pay');
    }
    case 'MONEY_TRANSFERRED:start':
      return one('coin.pay', (payload as MoneyTransferred).from);
    case 'MONEY_TRANSFERRED:end':
      return one('coin.gain', (payload as MoneyTransferred).to);
    case 'WHIRLPOOL_ENTERED:start':
      return one('card.reverse');
    case 'ESCAPE_FAILED:start':
      return one('move.rejected');
    case 'WHIRLPOOL_LEFT:start':
      return one('card.skip');
    case 'FESTIVAL_HOSTED:hit':
      return one('bok.open');
    case 'PLAYER_ELIMINATED:start':
      return seat === mySeat ? [{ cue: 'seat.out', gain: 1, priority: true }] : [{ cue: 'seat.out', gain: 0.8 }];
    default:
      return [];
  }
}

/** 말이 한 칸씩 걸어가는 이동인지, 걸어가면 몇 칸인지(날아가면 0) — 연출 감독과 같은 기준. */
export function walkSteps(p: Pick<TokenMoved, 'from' | 'to' | 'kind'>): { dir: 1 | -1 | 0; steps: number } {
  const fwd = (p.to - p.from + 24) % 24;
  const back = (p.from - p.to + 24) % 24;
  if (p.kind === 'ROLL') return { dir: 1, steps: fwd };
  if (p.kind === 'LETTER' && fwd <= 3) return { dir: 1, steps: fwd };
  if (p.kind === 'LETTER' && back <= 3) return { dir: -1, steps: back };
  return { dir: 0, steps: 0 };
}

/** 같은 순간에 함께 온 이벤트의 대표 소리가 한 덩어리로 뭉치지 않게 두는 간격(초). */
const SUMMARY_MOVE_SEC = 0.14;
const SUMMARY_AFTER_SEC = 0.3;

/** 연출이 없을 때(연출 끔·가려진 탭) 이벤트 하나의 대표 소리 하나 — 화면 값이 바로 바뀌므로 소리도 바로. */
export function cloudRouteSummaryCues(type: string, payload: unknown, mySeat: number): TableCueCall[] {
  const first = (beat: CloudRouteBeat, delaySec = 0, step = 1): TableCueCall[] =>
    cloudRouteCues(type, payload, beat, mySeat, step)
      .slice(0, 1)
      .map((c) => (delaySec > 0 ? { ...c, delaySec } : c));
  switch (type) {
    case 'DICE_ROLLED':
    case 'FESTIVAL_HOSTED':
    case 'LAND_BOUGHT':
    case 'BUILT':
      return first('hit');
    case 'TOKEN_MOVED': {
      const p = payload as TokenMoved;
      if (p.from === p.to) return [];
      const { dir, steps } = walkSteps(p);
      return dir === 0 ? first('start', SUMMARY_MOVE_SEC) : first('hop', SUMMARY_MOVE_SEC, steps);
    }
    case 'TOLL_PAID':
      return first((payload as TollPaid).owner === mySeat ? 'end' : 'start', SUMMARY_AFTER_SEC);
    case 'MONEY_TRANSFERRED':
      return first((payload as MoneyTransferred).to === mySeat ? 'end' : 'start', SUMMARY_AFTER_SEC);
    case 'TAKEN_OVER':
      return first('hit');
    case 'LETTER_DRAWN':
      return first('hit', SUMMARY_AFTER_SEC);
    case 'ASSETS_LIQUIDATED':
      return first('sale', SUMMARY_AFTER_SEC);
    case 'MONEY_CHANGED':
    case 'WHIRLPOOL_ENTERED':
      return first('start', SUMMARY_AFTER_SEC);
    case 'ESCAPE_FAILED':
    case 'WHIRLPOOL_LEFT':
    case 'PLAYER_ELIMINATED':
      return first('start');
    default:
      return [];
  }
}

/** 끝난 판의 내 결과 → 공용 표(D-336) 입력. 제목과 승패음이 같은 값을 본다. */
export function cloudRouteEndView(result: CloudRouteMatchResult, mySeat: number): MatchEndView {
  const mine = result.standings.find((x) => x.seat === mySeat);
  return {
    spectator: mine === undefined,
    draw: result.standings.length > 0 && result.standings.every((x) => x.rank === 1),
    ranked: result.standings.length >= 3,
    won: mine?.rank === 1,
    rank: mine?.rank ?? null,
  };
}
