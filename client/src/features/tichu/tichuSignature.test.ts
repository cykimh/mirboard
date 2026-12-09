import { describe, expect, it } from 'vitest';
import type { TableView } from '@/types/tichu';
import type { TichuRoomState } from './tichuStore';
import { tichuSignatureMoments } from './tichuSignature';

const state = (table: Partial<TableView> | null, firstFinisherSeat = -1) =>
  ({
    tableView: table
      ? ({ finishingOrder: [], declarations: { '0': 'NONE', '1': 'TICHU', '2': 'NONE', '3': 'GRAND_TICHU' }, ...table } as TableView)
      : null,
    roundEnded: firstFinisherSeat >= 0 ? { teamAScore: 0, teamBScore: 0, firstFinisherSeat } : null,
  }) as unknown as TichuRoomState;

describe('티츄 시그니처 사운드 순간 (D-388)', () => {
  it('폭탄은 낸 사람(기본 음성 없음), 그 밖의 패는 아니다', () => {
    const bomb = { type: 'PLAYED', seq: 3, payload: { seat: 2, hand: { type: 'BOMB', cards: [], rank: 5, length: 4 } } };
    expect(tichuSignatureMoments(bomb, state({}))).toEqual([{ id: '3:bomb', seats: [2], delayMs: 350 }]);
    const sfb = { ...bomb, payload: { seat: 1, hand: { type: 'STRAIGHT_FLUSH_BOMB', cards: [], rank: 9, length: 5 } } };
    expect(tichuSignatureMoments(sfb, state({}))[0]).toMatchObject({ seats: [1] });
    const pair = { ...bomb, payload: { seat: 1, hand: { type: 'PAIR', cards: [], rank: 9, length: 2 } } };
    expect(tichuSignatureMoments(pair, state({}))).toEqual([]);
  });

  it('티츄를 부른 사람이 1등으로 나가면 성공 — 2등이거나 선언이 없으면 아니다', () => {
    const finished = (seat: number) => ({ type: 'PLAYER_FINISHED', seq: 8, payload: { seat, order: 1 } });
    expect(tichuSignatureMoments(finished(1), state({}))).toEqual([{ id: '8:tichu', seats: [1], delayMs: 300 }]);
    expect(tichuSignatureMoments(finished(3), state({}))[0]).toMatchObject({ seats: [3] });
    expect(tichuSignatureMoments(finished(0), state({}))).toEqual([]);
    expect(tichuSignatureMoments(finished(1), state({ finishingOrder: [0] }))).toEqual([]);
  });

  it('판 끝 — 이긴 팀, MVP 먼저, 마지막 라운드 1등이 좌석 순 앞', () => {
    const ended = { type: 'MATCH_ENDED', seq: 50, payload: { winningTeam: 'B', finalScores: {}, roundsPlayed: 3, mvpUserId: 77 } };
    expect(tichuSignatureMoments(ended, state({}, 3))[0]).toMatchObject({ id: '50:end', seats: [3, 1], userIds: [77] });
    const noMvp = { ...ended, payload: { winningTeam: 'A', finalScores: {}, roundsPlayed: 3 } };
    expect(tichuSignatureMoments(noMvp, state({}))[0]).toMatchObject({ seats: [0, 2], userIds: undefined });
  });
});
