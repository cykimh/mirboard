package com.mirboard.domain.game.yutmadang.state;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 끝난 판의 결과.
 *
 * @param winnerSide 이긴 편
 * @param standings  좌석마다 한 줄, 순위 → 좌석 오름차순
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record MatchResult(EndReason reason, int winnerSide, List<Standing> standings) {

    public MatchResult {
        standings = List.copyOf(standings);
    }
}
