package com.mirboard.domain.game.yutmadang.event;

import com.mirboard.domain.game.yutmadang.board.Route;
import com.mirboard.domain.game.yutmadang.state.Piece;

/**
 * 공개 말 한 개 — 자리·보호·숨김. 숨긴 말의 자리도 공개다(§9 숨바꼭질).
 *
 * @param node 판 위면 칸 번호, 아니면 −1
 */
public record PieceView(int piece, Piece.Where where, int node, Route route, int index, boolean charmed, boolean hidden) {

    public static PieceView of(int id, Piece p) {
        return new PieceView(id, p.where(), p.node(), p.route(), p.index(), p.charmed(), p.hidden());
    }
}
