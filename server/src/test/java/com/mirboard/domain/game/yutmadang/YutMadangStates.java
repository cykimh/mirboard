package com.mirboard.domain.game.yutmadang;

import com.mirboard.domain.game.yutmadang.board.Position;
import com.mirboard.domain.game.yutmadang.board.Route;
import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.Piece;
import com.mirboard.domain.game.yutmadang.state.SeatState;
import com.mirboard.domain.game.yutmadang.state.Totem;
import com.mirboard.domain.game.yutmadang.state.TurnState;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** 테스트용 판 만들기 — 손으로 짠 자리·손·차례. */
final class YutMadangStates {

    static final int DO = 0b0010;
    static final int GAE = 0b0011;
    static final int GEOL = 0b0111;
    static final int YUT = 0b1111;
    static final int MO = 0;
    static final int BACK = 0b0001;

    private YutMadangStates() {
    }

    /** 모든 말 대기, 손 비움, {@code seat} 의 차례 — 던지기 1번 남음. */
    static YutMadangState playing(Mode mode, int seats, int seat) {
        List<SeatState> ss = new ArrayList<>();
        for (int i = 0; i < seats; i++) {
            ss.add(new SeatState(mode.sideOf(i), false, false, List.of(), List.of()));
        }
        List<List<Piece>> sides = new ArrayList<>();
        for (int i = 0; i < mode.sideCount(seats); i++) {
            sides.add(Collections.nCopies(mode.piecesPerSide(seats), Piece.HOME));
        }
        return new YutMadangState(mode, ss, sides, List.of(), Phase.PLAYING, 0, seat, TurnState.fresh(seat, 1, 0), null, 1,
                0, null);
    }

    static YutMadangState solo2() {
        return playing(Mode.SOLO, 2, 0);
    }

    /** 던지기 없이 결과만 남은 옮기기 단계로. */
    static YutMadangState results(YutMadangState s, YutResult... rs) {
        TurnState t = s.turn();
        return withTurn(s, new TurnState(t.seat(), t.no(), t.startedAt(), 0, List.of(rs), 1, false, false, false, false,
                false, List.of(), List.of(), false));
    }

    /** 이 차례에 복 칸 카드를 이미 받은 것으로(걸음 테스트가 복 칸 고르기에 멈추지 않게). */
    static YutMadangState noBok(YutMadangState s) {
        TurnState t = s.turn();
        return withTurn(s, new TurnState(t.seat(), t.no(), t.startedAt(), t.throwsLeft(), t.results(), t.thrown(),
                t.movedSinceThrow(), t.cardUsed(), true, t.jwibul(), t.ogokbap(), t.throwChoice(), t.choiceSticks(),
                t.bokPending()));
    }

    static YutMadangState withTurn(YutMadangState s, TurnState t) {
        return new YutMadangState(s.mode(), s.seats(), s.sides(), s.totems(), s.phase(), s.phaseStartedAt(), s.firstSeat(), t,
                s.handover(), s.turnCount(), s.actionCount(), s.result());
    }

    static YutMadangState piece(YutMadangState s, int side, int id, Piece p) {
        List<List<Piece>> sides = new ArrayList<>(s.sides());
        List<Piece> one = new ArrayList<>(sides.get(side));
        one.set(id, p);
        sides.set(side, one);
        return new YutMadangState(s.mode(), s.seats(), sides, s.totems(), s.phase(), s.phaseStartedAt(), s.firstSeat(),
                s.turn(), s.handover(), s.turnCount(), s.actionCount(), s.result());
    }

    static YutMadangState at(YutMadangState s, int side, int id, Route route, int index) {
        return piece(s, side, id, Piece.at(new Position(route, index)));
    }

    /** 바깥길 index(1~19). */
    static YutMadangState at(YutMadangState s, int side, int id, int outerIndex) {
        return at(s, side, id, Route.OUTER, outerIndex);
    }

    static YutMadangState hand(YutMadangState s, int seat, Card... cards) {
        List<SeatState> ss = new ArrayList<>(s.seats());
        ss.set(seat, ss.get(seat).withHand(List.of(cards)));
        return new YutMadangState(s.mode(), ss, s.sides(), s.totems(), s.phase(), s.phaseStartedAt(), s.firstSeat(),
                s.turn(), s.handover(), s.turnCount(), s.actionCount(), s.result());
    }

    static YutMadangState totem(YutMadangState s, int node, int seat) {
        List<Totem> ts = new ArrayList<>(s.totems());
        ts.add(new Totem(node, seat, 2));
        return new YutMadangState(s.mode(), s.seats(), s.sides(), ts, s.phase(), s.phaseStartedAt(), s.firstSeat(),
                s.turn(), s.handover(), s.turnCount(), s.actionCount(), s.result());
    }

    static YutMadangState out(YutMadangState s, int seat) {
        List<SeatState> ss = new ArrayList<>(s.seats());
        ss.set(seat, ss.get(seat).asOut());
        return new YutMadangState(s.mode(), ss, s.sides(), s.totems(), s.phase(), s.phaseStartedAt(), s.firstSeat(),
                s.turn(), s.handover(), s.turnCount(), s.actionCount(), s.result());
    }
}
