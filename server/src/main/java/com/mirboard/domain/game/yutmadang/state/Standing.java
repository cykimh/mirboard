package com.mirboard.domain.game.yutmadang.state;

/**
 * 끝난 판의 좌석 한 줄.
 *
 * @param rank      1부터 경쟁 순위(1, 2, 2, 4). 빠진 좌석은 맨 아래 같은 순위
 * @param finished  그 편의 난 말 수
 * @param remaining 그 편의 남은 걸음 합(대기 말 21)
 */
public record Standing(int seat, int side, int rank, int finished, int remaining, boolean out) {

    public boolean won() {
        return rank == 1 && !out;
    }
}
