package com.mirboard.domain.game.wordtemp.rules;

import java.util.List;

/**
 * 정답 점수(`docs/rules-wordtemp.md` §3.4, D-367) — 그 차수에 정답을 낸 추리자가 각자 받는 점수(라운드 배수 전). 4·4·3·3·2 —
 * 일찍 맞힐수록 더 받는다. 예전(D-320~D-334)에는 몇 차에 맞혀도 1점이라 추리 몫이 작고(시뮬레이션 출제 몫 62%) 1차에 맞히나 5차에
 * 맞히나 같았다. 판의 차수가 5보다 적으면 {@link SetterPoints} 와 <b>같은 방식</b>으로 앞에서부터 쓴다(3차 판이면 4·4·3).
 */
public final class GuessPoints {

    /** 차수 1~5 의 점수. */
    public static final List<Integer> BY_ATTEMPT = List.of(4, 4, 3, 3, 2);

    private GuessPoints() {
    }

    /** 차수(1 부터)의 점수 — 라운드 배수 전. */
    public static int of(int attempt) {
        if (attempt < 1 || attempt > BY_ATTEMPT.size()) {
            throw new IllegalArgumentException("attempt out of range: " + attempt);
        }
        return BY_ATTEMPT.get(attempt - 1);
    }

    /**
     * 끝난 차수 하나에서 맞힌 사람마다 받는 점수 — 라운드 배수 포함, 아무도 못 맞혔으면 0. 엔진(지급·{@code GUESSES_REVEALED})과 공개 뷰
     * (스냅샷의 차수 결과)가 이 한 곳으로 계산한다.
     */
    public static int gain(int attempt, boolean solved, int round) {
        return solved ? of(attempt) * round : 0;
    }

    /**
     * 차수가 {@code attempts} 번인 판에서 한 출제 차례에 추리자 한 사람이 받을 수 있는 최대 점수 — 라운드 배수 전. 누가 맞히면 그 차례가
     * 끝나므로 차수 점수의 합이 아니라 가장 큰 값이다(1차 4).
     */
    public static int maxPerTurn(int attempts) {
        int max = 0;
        for (int a = 1; a <= attempts; a++) {
            max = Math.max(max, of(a));
        }
        return max;
    }
}
