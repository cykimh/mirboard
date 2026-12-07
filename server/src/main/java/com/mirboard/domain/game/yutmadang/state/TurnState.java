package com.mirboard.domain.game.yutmadang.state;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.util.List;

/**
 * 지금 차례 (`docs/rules-yutmadang.md` §5.1).
 *
 * @param startedAt     차례 시작 시각(ms) — 차례 전체 마감의 기준
 * @param throwsLeft    지금 던질 수 있는 횟수
 * @param results       아직 안 쓴 결과(나온 순서)
 * @param thrown        이 차례에 던진 횟수(오곡밥의 두 결과는 1, 낙도 1 — D-381)
 * @param movedSinceThrow 마지막 던지기 뒤로 말을 옮겼는가("던진 뒤" 카드 창)
 * @param cardUsed      이 차례에 카드를 썼는가
 * @param bokTaken      이 차례에 복 칸 카드를 받았는가(받지 않아도 제시됐으면 true)
 * @param jwibul        쥐불놀이 — 걸도 한 번 더
 * @param ogokbap       오곡밥 — 첫 던지기를 두 결과 중 고르기
 * @param throwChoice   오곡밥으로 나온 두 결과(고르는 중), 아니면 빈 목록
 * @param choiceSticks  그 두 결과의 가락 모양
 * @param bokPending    복 칸 카드 고르는 중(제시는 좌석의 offer)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record TurnState(int seat,
                        int no,
                        long startedAt,
                        int throwsLeft,
                        List<YutResult> results,
                        int thrown,
                        boolean movedSinceThrow,
                        boolean cardUsed,
                        boolean bokTaken,
                        boolean jwibul,
                        boolean ogokbap,
                        List<YutResult> throwChoice,
                        List<Integer> choiceSticks,
                        boolean bokPending) {

    public TurnState {
        results = results == null ? List.of() : List.copyOf(results);
        throwChoice = throwChoice == null ? List.of() : List.copyOf(throwChoice);
        choiceSticks = choiceSticks == null ? List.of() : List.copyOf(choiceSticks);
    }

    public static TurnState fresh(int seat, int no, long now) {
        return new TurnState(seat, no, now, 1, List.of(), 0, false, false, false, false, false, List.of(), List.of(), false);
    }

    public boolean pending() {
        return bokPending || !throwChoice.isEmpty();
    }
}
