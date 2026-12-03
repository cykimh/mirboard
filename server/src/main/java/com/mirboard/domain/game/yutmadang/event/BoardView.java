package com.mirboard.domain.game.yutmadang.event;

import com.mirboard.domain.game.yutmadang.state.Totem;
import java.util.List;

/** 판 전체 공개 스냅샷 — 편마다 말, 장승. 판을 바꾸는 이벤트는 결과값으로 이것을 싣는다(증감이 아니라). */
public record BoardView(List<List<PieceView>> sides, List<Totem> totems) {

    public BoardView {
        sides = sides.stream().map(List::copyOf).toList();
        totems = List.copyOf(totems);
    }
}
