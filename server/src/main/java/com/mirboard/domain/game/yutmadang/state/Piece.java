package com.mirboard.domain.game.yutmadang.state;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.mirboard.domain.game.yutmadang.board.Position;
import com.mirboard.domain.game.yutmadang.board.Route;

/**
 * 말 하나. 판 위가 아니면 길·index 는 null·0.
 *
 * @param charmSeat  부적을 붙인 좌석(없으면 −1)
 * @param hiddenSeat 숨긴 좌석(없으면 −1)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record Piece(Where where, Route route, int index, int charmSeat, int hiddenSeat) {

    public enum Where {
        HOME, BOARD, DONE
    }

    public static final Piece HOME = new Piece(Where.HOME, null, 0, -1, -1);
    public static final Piece DONE = new Piece(Where.DONE, null, 0, -1, -1);

    public Piece {
        if (where != Where.BOARD) {
            route = null;
            index = 0;
            charmSeat = -1;
            hiddenSeat = -1;
        }
    }

    public static Piece at(Position p) {
        return new Piece(Where.BOARD, p.route(), p.index(), -1, -1);
    }

    public boolean onBoard() {
        return where == Where.BOARD;
    }

    public boolean home() {
        return where == Where.HOME;
    }

    public boolean done() {
        return where == Where.DONE;
    }

    public boolean hidden() {
        return hiddenSeat >= 0;
    }

    public boolean charmed() {
        return charmSeat >= 0;
    }

    /** 판 위에 보이는 말. */
    public boolean visible() {
        return onBoard() && !hidden();
    }

    public Position position() {
        return onBoard() ? new Position(route, index) : null;
    }

    public int node() {
        return onBoard() ? route.node(index) : -1;
    }

    public Piece moveTo(Position p) {
        return new Piece(Where.BOARD, p.route(), p.index(), charmSeat, hiddenSeat);
    }

    public Piece withCharm(int seat) {
        return new Piece(where, route, index, seat, hiddenSeat);
    }

    public Piece withHidden(int seat) {
        return new Piece(where, route, index, charmSeat, seat);
    }
}
