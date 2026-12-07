import { beforeEach, describe, expect, it } from 'vitest';
import type { ResyncEnvelope } from '@/types/stomp';
import type { YutBoardView, YutMadangPrivateView, YutMadangTableView } from '@/types/yutmadang';
import { useYutMadangStore } from './yutMadangStore';

const home = (n: number) => Array.from({ length: n }, (_, piece) => ({ piece, where: 'HOME' as const, node: -1, route: null, index: 0, charmed: false, hidden: false }));
const BOARD: YutBoardView = { sides: [home(4), home(4)], totems: [] };

function snap(over: Partial<YutMadangTableView> = {}, priv: Partial<YutMadangPrivateView> = {}): ResyncEnvelope<YutMadangTableView, YutMadangPrivateView> {
  return {
    roomId: 'r',
    phase: 'DRAFT',
    eventSeq: 1,
    tableView: {
      phase: 'DRAFT',
      mode: 'SOLO',
      piecesPerSide: 4,
      firstSeat: 0,
      seats: [
        { seat: 0, side: 0, bot: false, out: false, handCount: 0, choosing: true },
        { seat: 1, side: 1, bot: true, out: false, handCount: 0, choosing: true },
      ],
      board: BOARD,
      turn: null,
      handover: null,
      turnSeconds: 45,
      turnRemainingMs: null,
      draftRemainingMs: 20000,
      moves: [],
      result: null,
      ...over,
    },
    privateHand: { seat: 0, hand: [], offer: ['OGOKBAP', 'BUJEOK', 'KKACHI'], cardMoves: [], cardUses: [], ...priv },
  };
}

describe('윷마당 스토어', () => {
  beforeEach(() => useYutMadangStore.getState().reset('r'));

  it('스냅샷은 공개 판과 내 제시 카드를 따로 받는다', () => {
    useYutMadangStore.getState().applySnapshot(snap());
    const s = useYutMadangStore.getState();
    expect(s.phase).toBe('DRAFT');
    expect(s.offer).toEqual(['OGOKBAP', 'BUJEOK', 'KKACHI']);
    expect(s.draftClock?.remainingMs).toBe(20000);
  });

  it('시작 카드를 고르면 제시가 비고, 차례가 시작되면 판·차례를 결과값으로 바꾼다', () => {
    const st = useYutMadangStore.getState();
    st.applySnapshot(snap());
    st.applyPrivate('HAND_UPDATED', { seat: 0, hand: ['BUJEOK'] });
    expect(useYutMadangStore.getState().offer).toEqual([]);
    expect(useYutMadangStore.getState().hand).toEqual(['BUJEOK']);
    st.applyEvent({ type: 'DRAFT_PICKED', seq: 2, payload: { seat: 1 } });
    st.applyEvent({ type: 'TURN_STARTED', seq: 3, payload: { seat: 0, turnNo: 1, turnSeconds: 45, board: BOARD, handover: null } });
    const s = useYutMadangStore.getState();
    expect(s.phase).toBe('PLAYING');
    expect(s.turn?.throwsLeft).toBe(1);
    expect(s.seats.every((x) => !x.choosing)).toBe(true);
  });

  it('던지기·옮기기·갈 곳은 서버가 실어 온 값을 그대로 쓴다', () => {
    const st = useYutMadangStore.getState();
    st.applySnapshot(snap());
    st.applyEvent({ type: 'TURN_STARTED', seq: 2, payload: { seat: 0, turnNo: 1, turnSeconds: 45, board: BOARD, handover: null } });
    st.applyEvent({ type: 'YUT_THROWN', seq: 3, payload: { seat: 0, sticks: 3, result: 'GAE', forced: false, throwsLeft: 0, results: ['GAE'] } });
    st.applyEvent({ type: 'TURN_OPTIONS', seq: 4, payload: { seat: 0, turnNo: 1, moves: [{ piece: 0, result: 0, value: 'GAE', to: 2, card: null }] } });
    let s = useYutMadangStore.getState();
    expect(s.turn?.results).toEqual(['GAE']);
    expect(s.lastThrow?.sticks).toBe(3);
    expect(s.moves).toHaveLength(1);
    const moved: YutBoardView = { sides: [[{ ...home(1)[0], where: 'BOARD', node: 2, route: 'OUTER', index: 2 }, ...home(4).slice(1)], home(4)], totems: [] };
    st.applyEvent({
      type: 'PIECE_MOVED',
      seq: 5,
      payload: { seat: 0, side: 0, pieces: [0], result: 'GAE', card: null, path: [1, 2], to: 2, captured: [], warded: [], bok: false, throwsLeft: 0, results: [], board: moved },
    });
    s = useYutMadangStore.getState();
    expect(s.board.sides[0][0].node).toBe(2);
    expect(s.moves).toEqual([]);
    expect(s.lastMove?.path).toEqual([1, 2]);
  });

  it('복 칸 고르기가 끝나면(받든 안 받든) 제시를 비운다', () => {
    const st = useYutMadangStore.getState();
    st.applySnapshot(snap({ phase: 'PLAYING', turn: { seat: 0, no: 2, throwsLeft: 0, results: [], thrown: 1, cardUsed: false, bokTaken: true, jwibul: false, ogokbap: false, throwChoice: [], choiceSticks: [], bokPending: true, afterThrowWindow: false } }, { offer: ['GOSSAUM', 'JANGSEUNG'] }));
    st.applyEvent({ type: 'CARD_GAINED', seq: 2, payload: { seat: 0, handCount: 0, took: false } });
    const s = useYutMadangStore.getState();
    expect(s.offer).toEqual([]);
    expect(s.turn?.bokPending).toBe(false);
  });

  it('남의 손 갈래(D-379)는 스냅샷·공개 이벤트가 실어 온 값 그대로 — 고르기·받기·버리기·붙여 쓰기·쓰기·나감', () => {
    const st = useYutMadangStore.getState();
    st.applySnapshot(snap());
    const groupsOf = (seat: number) => useYutMadangStore.getState().seats.find((x) => x.seat === seat)?.handGroups;
    const countOf = (seat: number) => useYutMadangStore.getState().seats.find((x) => x.seat === seat)?.handCount;
    st.applyEvent({ type: 'DRAFT_PICKED', seq: 2, payload: { seat: 1, handGroups: ['BLOCK'] } });
    expect(groupsOf(1)).toEqual(['BLOCK']);
    expect(countOf(1)).toBe(1);
    st.applyEvent({ type: 'CARD_GAINED', seq: 3, payload: { seat: 1, handCount: 2, took: true, handGroups: ['THROW', 'BLOCK'] } });
    expect(groupsOf(1)).toEqual(['THROW', 'BLOCK']);
    st.applyEvent({ type: 'CARD_DISCARDED', seq: 4, payload: { seat: 1, card: 'KKACHI', reason: 'MAGPIE', handCount: 1, handGroups: ['THROW'] } });
    expect(groupsOf(1)).toEqual(['THROW']);
    st.applyEvent({
      type: 'PIECE_MOVED',
      seq: 5,
      payload: { seat: 1, side: 1, pieces: [0], result: 'GAE', card: 'JIREUMGIL', path: [1, 2], to: 2, captured: [], warded: [], bok: false, throwsLeft: 0, results: [], board: BOARD, handCount: 0, handGroups: [] },
    });
    expect(groupsOf(1)).toEqual([]);
    expect(countOf(1)).toBe(0);
    st.applyEvent({
      type: 'CARD_USED',
      seq: 6,
      payload: { seat: 0, card: 'BUJEOK', targetSeat: null, node: null, handover: null, rethrow: null, rethrowSticks: null, sentHome: [], warded: [], throwsLeft: 1, results: [], board: BOARD, handCounts: [0, 1], seatHandGroups: [[], ['GUARD']] },
    });
    expect(groupsOf(1)).toEqual(['GUARD']);
    st.applyEvent({ type: 'SEAT_OUT', seq: 7, payload: { seat: 1, board: BOARD } });
    expect(groupsOf(1)).toEqual([]);
  });

  it('갈래가 없는 구 서버 이벤트면 장수만 바꾸고 갈래는 지운다(어긋난 갈래를 보이지 않게)', () => {
    const st = useYutMadangStore.getState();
    st.applySnapshot(snap({ seats: [
      { seat: 0, side: 0, bot: false, out: false, handCount: 1, choosing: false, handGroups: ['GUARD'] },
      { seat: 1, side: 1, bot: true, out: false, handCount: 1, choosing: false, handGroups: ['MOVE'] },
    ] }));
    st.applyEvent({ type: 'CARD_GAINED', seq: 2, payload: { seat: 1, handCount: 2, took: true } });
    const seat = useYutMadangStore.getState().seats[1];
    expect(seat.handCount).toBe(2);
    expect(seat.handGroups).toBeUndefined();
  });

  it('남의 흔들기는 낡은 번호를 버린다', () => {
    const st = useYutMadangStore.getState();
    st.applyEvent({ type: 'YUT_SHAKING', payload: { seat: 1, shaking: true, n: 5 } });
    st.applyEvent({ type: 'YUT_SHAKING', payload: { seat: 1, shaking: false, n: 4 } });
    expect(useYutMadangStore.getState().shaking[1].shaking).toBe(true);
  });
});
