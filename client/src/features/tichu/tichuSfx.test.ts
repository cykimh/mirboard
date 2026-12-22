import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TableCueCall } from '@/features/sound/tableSfx';
import type { Card, Hand, HandType, TableView } from '@/types/tichu';
import { tichuRoomSink } from './tichuRoomSink';
import { TICHU_ROUND_HOLD_MS, TICHU_ROUND_SWEEP_MS } from './tichuRoundTail';

/** D-394 — 티츄 판 안 효과음. sink 에 이벤트를 넣고 어떤 소리를 청했는지 본다(재생 규칙은 `tableSfx.test`). */
const played: TableCueCall[] = [];
vi.mock('@/features/sound/tableSfx', () => ({
  playCues: (cues: TableCueCall[]) => {
    played.push(...cues);
  },
}));

const card = (rank: number): Card => ({ suit: 'JADE', rank, special: null });
const sp = (special: Card['special']): Card => ({ suit: null, rank: 0, special });
const hand = (type: HandType, cards: Card[]): Hand => ({ type, cards, rank: 9, length: cards.length });

const TABLE: TableView = {
  phase: 'PLAYING',
  dealingCardCount: 14,
  readySeats: [],
  passingSubmittedSeats: [],
  currentTurnSeat: 0,
  handCounts: { 0: 9, 1: 9, 2: 9, 3: 9 },
  currentTop: null,
  currentTopSeat: -1,
  declarations: { 0: 'NONE', 1: 'NONE', 2: 'NONE', 3: 'NONE' },
  roundScores: {},
  matchScores: {},
  roundNumber: 1,
  finishingOrder: [],
  activeWishRank: null,
  completedRounds: [{ teamAScore: 1, teamBScore: 0, firstFinisherSeat: 0, doubleVictory: false }],
};

let seq = 10;
const send = (type: string, payload: unknown) => tichuRoomSink.applyEvent({ type, seq: ++seq, payload });
const snap = (over: Partial<TableView> = {}, mySeat: number | null = 0) =>
  tichuRoomSink.applySnapshot({
    roomId: 'r-1',
    phase: 'PLAYING',
    eventSeq: seq,
    tableView: { ...TABLE, ...over },
    privateHand: mySeat === null ? null : { seat: mySeat, cards: [card(3)] },
    disconnectedSeats: [],
  });
const cues = () => played.map((c) => c.cue);
const only = () => {
  expect(played).toHaveLength(1);
  return played[0];
};

beforeEach(() => {
  tichuRoomSink.reset('r-1');
  snap();
  played.length = 0;
});

describe('티츄 효과음 (D-394)', () => {
  it('스냅샷·순번 없는 이벤트·차례 넘김은 조용하다(내 차례 알림은 게임판 몫)', () => {
    snap({ phase: 'DEALING' });
    tichuRoomSink.applyEvent({ type: 'PASSED', payload: { seat: 1 } });
    send('TURN_CHANGED', { currentTurnSeat: 1 });
    expect(played).toEqual([]);
  });

  it('카드 내기 — 작게, 남의 것은 더 작게. 패스는 그보다 작은 "톡"', () => {
    send('PLAYED', { seat: 0, hand: hand('PAIR', [card(9), card(9)]) });
    const mine = only();
    expect(mine.cue).toBe('card.play');
    expect(mine.gain!).toBeLessThan(1);
    played.length = 0;
    send('PLAYED', { seat: 1, hand: hand('PAIR', [card(10), card(10)]) });
    expect(only().cue).toBe('card.play');
    expect(played[0].gain!).toBeLessThan(mine.gain!);
    played.length = 0;
    send('PASSED', { seat: 2 });
    expect(only()).toMatchObject({ cue: 'temp.flip', count: 1 });
  });

  it('용·봉황·개는 혼자 냈을 때 저마다 다른 소리', () => {
    const cueOf = (c: Card) => {
      played.length = 0;
      send('PLAYED', { seat: 1, hand: hand('SINGLE', [c]) });
      return only().cue;
    };
    expect(cueOf(sp('DRAGON'))).toBe('card.attack');
    expect(cueOf(sp('PHOENIX'))).toBe('card.suit');
    expect(cueOf(sp('DOG'))).toBe('card.skip');
    expect(cueOf(sp('MAHJONG'))).toBe('card.play');
  });

  it('폭탄은 합성 폭발음 — 누가 내도 같은 크기, 놓치지 않는다', () => {
    send('PLAYED', { seat: 1, hand: hand('BOMB', [card(9), card(9), card(9), card(9)]) });
    expect(only()).toEqual({ cue: 'bomb', priority: true });
    played.length = 0;
    send('PLAYED', { seat: 0, hand: hand('STRAIGHT_FLUSH_BOMB', [card(3), card(4), card(5), card(6), card(7)]) });
    expect(only()).toEqual({ cue: 'straight-flush', priority: true });
  });

  it('선언은 인장 소리, 그랜드는 더 크게. 소원·용 넘기기도 울린다', () => {
    send('TICHU_DECLARED', { seat: 1, kind: 'TICHU' });
    expect(only()).toMatchObject({ cue: 'declare.stamp', level: 1 });
    played.length = 0;
    send('TICHU_DECLARED', { seat: 1, kind: 'GRAND_TICHU' });
    expect(only()).toMatchObject({ cue: 'declare.stamp', level: 2 });
    played.length = 0;
    send('WISH_MADE', { rank: 8 });
    expect(only().cue).toBe('card.use');
    played.length = 0;
    send('DRAGON_GIVEN', { fromSeat: 0, toSeat: 1 });
    expect(only().cue).toBe('card.reverse');
  });

  it('트릭 가져감 — 스르륵, 우리 팀이 점수를 땄으면 "딩-동"', () => {
    send('PLAYED', { seat: 1, hand: hand('SINGLE', [card(10)]) });
    played.length = 0;
    send('TRICK_TAKEN', { takerSeat: 1, trickPoints: 10 });
    expect(cues()).toEqual(['stone.slide']);
    played.length = 0;
    send('TRICK_TAKEN', { takerSeat: 2, trickPoints: 0 });
    expect(cues()).toEqual(['stone.slide']);
    played.length = 0;
    send('TRICK_TAKEN', { takerSeat: 2, trickPoints: 15 });
    expect(cues()).toEqual(['stone.slide', 'score.commit']);
  });

  it('1등으로 나감 — 티츄 성공은 반짝, 남이 먼저 나가 선언이 깨지면 처지는 소리', () => {
    snap({ declarations: { 0: 'TICHU', 1: 'NONE', 2: 'NONE', 3: 'NONE' } });
    send('PLAYER_FINISHED', { seat: 0, order: 1 });
    expect(only()).toMatchObject({ cue: 'score.bonus', priority: true });
    snap({ declarations: { 0: 'TICHU', 1: 'NONE', 2: 'NONE', 3: 'NONE' } });
    played.length = 0;
    send('PLAYER_FINISHED', { seat: 1, order: 1 });
    expect(cues()).toEqual(['race.called', 'race.caught']);
    // 2등부터는 내가 나갔을 때만
    played.length = 0;
    send('PLAYER_FINISHED', { seat: 3, order: 2 });
    expect(played).toEqual([]);
    send('PLAYER_FINISHED', { seat: 0, order: 3 });
    expect(only().cue).toBe('race.called');
  });

  const endRound = (a: number, b: number) => {
    snap({ finishingOrder: [0, 1] });
    send('PLAYED', { seat: 2, hand: hand('SINGLE', [card(10)]) });
    send('PLAYER_FINISHED', { seat: 2, order: 3 });
    played.length = 0;
    send('TRICK_TAKEN', { takerSeat: 2, trickPoints: 10 });
    expect(played[0]).toMatchObject({ cue: 'stone.slide', delaySec: TICHU_ROUND_SWEEP_MS / 1000 }); // 쓸어 가는 박자에
    played.length = 0;
    send('ROUND_ENDED', { score: { teamAScore: a, teamBScore: b, firstFinisherSeat: 0 } });
    expect(played).toEqual([]);
    expect(send('ROUND_STARTED', { roundNumber: 2 })).toBe('unhandled'); // 상태는 resync 가 맡지만 소리는 여기서
  };

  it('라운드 끝 — 마지막 패를 보여 준 뒤 우리 팀 결과 한 번', () => {
    endRound(120, -20);
    expect(only()).toMatchObject({ cue: 'temp.round', priority: true, delaySec: TICHU_ROUND_HOLD_MS / 1000 });
    endRound(20, 80);
    expect(only()).toMatchObject({ cue: 'temp.wrong', priority: true });
  });

  it('첫 라운드 시작과 판 끝은 여기서 조용하다(승패음은 게임판이 결과 카드와 같이)', () => {
    send('ROUND_STARTED', { roundNumber: 1 });
    send('MATCH_ENDED', { winningTeam: 'A', finalScores: { A: 1000, B: 0 }, roundsPlayed: 3 });
    expect(played).toEqual([]);
  });
});
