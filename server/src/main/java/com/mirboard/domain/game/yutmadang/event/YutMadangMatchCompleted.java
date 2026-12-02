package com.mirboard.domain.game.yutmadang.event;

import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import java.util.List;

/** 로컬 도메인 이벤트(D-116) — 끝난 판을 기록기에 넘긴다. */
public record YutMadangMatchCompleted(String roomId, List<Long> playerIds, YutMadangState state) {

    public YutMadangMatchCompleted {
        playerIds = List.copyOf(playerIds);
        if (state.result() == null) {
            throw new IllegalArgumentException("YutMadangMatchCompleted needs an ended state");
        }
    }
}
