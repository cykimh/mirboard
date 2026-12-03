package com.mirboard.domain.game.wordtemp.rules;

import java.util.List;

/**
 * 출제자 차수 점수(`docs/rules-wordtemp.md` §3.4, D-334) — 그 차수에 기준을 넘기고 아무도 못 맞혔을 때 출제자가 받는 점수(라운드 배수 전).
 * 1·1·2·2·3, 한 차례 최대 9. 예전(D-320) 차수 번호 그대로 1·2·3·4·5(최대 15)는 "기준 바로 위" 힌트만 내는 출제가 판을 가져가
 * (시뮬레이션 출제 몫 85%) 뒤 차수의 몫을 줄였다. 판의 차수가 5보다 적으면(설정 기준 온도 1~4개) 앞에서부터 쓴다 — 정답 점수
 * {@link GuessPoints}(D-367)도 같은 방식이다.
 */
public final class SetterPoints {

    /** 차수 1~5 의 점수. */
    public static final List<Integer> BY_ATTEMPT = List.of(1, 1, 2, 2, 3);

    private SetterPoints() {
    }

    /** 차수(1 부터)의 점수 — 라운드 배수 전. */
    public static int of(int attempt) {
        if (attempt < 1 || attempt > BY_ATTEMPT.size()) {
            throw new IllegalArgumentException("attempt out of range: " + attempt);
        }
        return BY_ATTEMPT.get(attempt - 1);
    }

    /** 차수가 {@code attempts} 번인 판에서 한 출제 차례의 최대 점수 — 라운드 배수 전(5차면 9). */
    public static int maxPerTurn(int attempts) {
        int sum = 0;
        for (int a = 1; a <= attempts; a++) {
            sum += of(a);
        }
        return sum;
    }
}
