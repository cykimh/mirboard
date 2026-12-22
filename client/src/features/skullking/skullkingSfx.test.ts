import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TableCueCall } from '@/features/sound/tableSfx';
import type { PlayedCardView, SeatView, SkullCard, SkullKingTableView } from '@/types/skullking';
import { skullkingRoomSink } from './skullkingRoomSink';
import { SKULL_ROUND_HOLD_MS } from './skullFx';

/** D-394 — 스컬킹 판 안 효과음. sink 에 이벤트를 넣고 어떤 소리를 청했는지 본다(재생 규칙은 `tableSfx.test`). */
const played: TableCueCall[] = [];
vi.mock('@/features/sound/tableSfx', () => ({
  playCues: (cues: TableCueCall[]) => {
    played.push(...cues);
  },
}));

const suit = (rank: number): SkullCard => ({ suit: 'GREEN', rank, special: null });
const special = (k: SkullCard['special']): SkullCard => ({ suit: null, rank: 0, special: k });
const seat = (n: number): SeatView => ({ seat: n, handCount: 3, hasBid: true, bid: 1, tricksWon: 0 });

const TABLE: SkullKingTableView = {
  phase: 'PLAYING',
  roundNumber: 3,
  handSize: 3,
  startSeat: 0,
  currentTurnSeat: 0,
  seats: [seat(0), seat(1), seat(2)],
  trick: [],
  cumulativeScores: {},
  desertedSeats: [],
  roundScores: {},
};

let seq = 10;
const send = (type: string, payload: unknown) => skullkingRoomSink.applyEvent({ type, seq: ++seq, payload });
const snap = (over: Partial<SkullKingTableView> = {}, mySeat: number | null = 1) =>
  skullkingRoomSink.applySnapshot({
    roomId: 'r-1',
    phase: 'PLAYING',
    eventSeq: seq,
    tableView: { ...TABLE, ...over },
    privateHand: mySeat === null ? null : { seat: mySeat, hand: [suit(1), suit(2), suit(3)], myBid: null },
    disconnectedSeats: [],
  });
const card = (s: number, c: SkullCard, declaredAs: PlayedCardView['declaredAs'] = null) => ({ seat: s, card: c, declaredAs });
const cues = () => played.map((c) => c.cue);
const only = () => {
  expect(played).toHaveLength(1);
  return played[0];
};

beforeEach(() => {
  skullkingRoomSink.reset('r-1');
  snap();
  played.length = 0;
});

describe('스컬킹 효과음 (D-394)', () => {
  it('스냅샷·순번 없는 이벤트·차례 넘김은 조용하다', () => {
    snap({ phase: 'BIDDING' });
    skullkingRoomSink.applyEvent({ type: 'CARD_PLAYED', payload: card(0, suit(4)) });
    send('TURN_CHANGED', { currentTurnSeat: 1 });
    expect(played).toEqual([]);
  });

  it('카드 내기 — 작게, 남의 것은 더 작게', () => {
    send('CARD_PLAYED', card(1, suit(4)));
    const mine = only();
    expect(mine.cue).toBe('card.play');
    played.length = 0;
    send('CARD_PLAYED', card(0, suit(5)));
    expect(only().cue).toBe('card.play');
    expect(mine.gain!).toBeLessThan(1);
    expect(played[0].gain!).toBeLessThan(mine.gain!);
  });

  it('특수 카드는 저마다 다른 소리 — 티그리스는 선언한 정체로', () => {
    const cueOf = (c: SkullCard, as: PlayedCardView['declaredAs'] = null) => {
      played.length = 0;
      send('CARD_PLAYED', card(0, c, as));
      return [only().cue, played[0].level];
    };
    expect(cueOf(special('SKULL_KING'))).toEqual(['card.attack', 3]);
    expect(cueOf(special('PIRATE'))).toEqual(['card.attack', 1]);
    expect(cueOf(special('TIGRESS'), 'PIRATE')).toEqual(['card.attack', 1]);
    expect(cueOf(special('MERMAID'))[0]).toBe('card.suit');
    expect(cueOf(special('ESCAPE'))[0]).toBe('card.skip');
    expect(cueOf(special('TIGRESS'), 'ESCAPE')[0]).toBe('card.skip');
  });

  it('트릭 가져감 — 내가 따면 또렷하게, 남이 따면 스르륵, 포획 보너스면 반짝', () => {
    send('CARD_PLAYED', card(0, suit(4)));
    send('CARD_PLAYED', card(1, suit(9)));
    played.length = 0;
    send('TRICK_TAKEN', { winnerSeat: 1, winningCard: suit(9) });
    expect(only()).toMatchObject({ cue: 'score.commit' });
    expect(played[0].delaySec).toBeGreaterThan(0);

    send('CARD_PLAYED', card(0, suit(9)));
    played.length = 0;
    send('TRICK_TAKEN', { winnerSeat: 0, winningCard: suit(9) });
    expect(only().cue).toBe('stone.slide');

    send('CARD_PLAYED', card(0, special('PIRATE')));
    send('CARD_PLAYED', card(1, special('SKULL_KING')));
    played.length = 0;
    send('TRICK_TAKEN', { winnerSeat: 1, winningCard: special('SKULL_KING') });
    expect(only().cue).toBe('score.bonus');
  });

  it('예측 — 내가 냈을 때만 "뽁", 공개는 사람 수만큼 뒤집히고 맺음 한 번', () => {
    snap({ phase: 'BIDDING' });
    send('BID_SUBMITTED', { seat: 0 });
    expect(played).toEqual([]);
    send('BID_SUBMITTED', { seat: 1 });
    expect(only().cue).toBe('temp.send');
    played.length = 0;
    send('BIDS_REVEALED', { bids: { 0: 1, 1: 0, 2: 2 } });
    expect(cues()).toEqual(['temp.flip', 'star.line']);
    expect(played[0].count).toBe(3);
    expect(played[1].priority).toBe(true); // 내 예측 소리 + 지난 라운드 결과음이 남아 있으면 상한에 걸려 버려졌다(봇 판 10번 중 8번)
  });

  const endRound = (bid: number, won: number) => {
    send('ROUND_ENDED', {
      roundNumber: 3,
      scores: { 0: { bid: 0, won: 0, base: 30, bonus: 0 }, 1: { bid, won, base: 0, bonus: 0 }, 2: { bid: 0, won: 0, base: 0, bonus: 0 } },
      cumulativeScores: {},
    });
    expect(played).toEqual([]); // 마지막 트릭을 보여 주는 동안은 조용하다 — 결과음은 다음 라운드가 열릴 때
    send('BIDDING_STARTED', { roundNumber: 4, handSize: 4 });
  };

  it('라운드 끝 — 마지막 트릭을 보여 준 뒤 내 예측이 맞았는지 한 번', () => {
    endRound(2, 2);
    expect(only()).toMatchObject({ cue: 'temp.correct', priority: true, delaySec: SKULL_ROUND_HOLD_MS / 1000 });
    snap();
    played.length = 0;
    endRound(2, 0);
    expect(only()).toMatchObject({ cue: 'temp.wrong', priority: true });
  });

  it('관전자는 예측 성공·실패 소리가 없고, 첫 라운드 시작도 조용하다', () => {
    snap({}, null);
    endRound(2, 2);
    expect(played).toEqual([]);
    skullkingRoomSink.reset('r-1');
    snap({ phase: 'BIDDING', roundNumber: 1 });
    send('BIDDING_STARTED', { roundNumber: 1, handSize: 1 });
    expect(played).toEqual([]);
  });

  it('탈주는 처지는 소리, 판 끝 승패음은 여기서 내지 않는다(게임판이 결과 카드와 같이)', () => {
    send('SEAT_DESERTED', { seat: 2 });
    expect(only().cue).toBe('seat.out');
    played.length = 0;
    send('MATCH_ENDED', { winners: [1], finalScores: { 0: 1, 1: 9, 2: 0 }, roundsPlayed: 10 });
    expect(played).toEqual([]);
  });
});
