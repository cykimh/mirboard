package com.mirboard.domain.game.yutmadang.board;

import java.util.List;

/**
 * 윷판의 네 길 (`docs/rules-yutmadang.md` §1). 길은 참먹이(0)에서 시작해 참먹이로 끝나는 칸 번호 목록이다 — index 0 과 끝 index 가
 * 모두 칸 0 이다. 말의 자리는 {@link Position}(길, index).
 */
public enum Route {
    /** 바깥길 — 20걸음. */
    OUTER(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 0),
    /** 모 지름길 — 모(5) → 방(22) → 찌모(15) → 바깥길, 16걸음. */
    MO(0, 1, 2, 3, 4, 5, 20, 21, 22, 23, 24, 15, 16, 17, 18, 19, 0),
    /** 뒷모 지름길 — 뒷모(10) → 방(22) → 참먹이, 16걸음. */
    DWIMO(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 25, 26, 22, 27, 28, 0),
    /** 모 → 방 → 참먹이, 11걸음(가장 짧다). */
    BANG(0, 1, 2, 3, 4, 5, 20, 21, 22, 27, 28, 0);

    private final List<Integer> nodes;

    Route(Integer... nodes) {
        this.nodes = List.of(nodes);
    }

    public List<Integer> nodes() {
        return nodes;
    }

    /** 끝 index — 참먹이를 다시 밟는 칸. 이 index 를 넘으면 났음. */
    public int end() {
        return nodes.size() - 1;
    }

    public int node(int index) {
        return nodes.get(index);
    }

    /**
     * 바깥길과 같은 칸을 지나는 앞부분의 마지막 index — 이 index 까지는 바깥길과 같은 자리다(모·방 길은 모 5, 뒷모 길은 뒷모 10,
     * 바깥길은 끝).
     */
    public int sharedPrefixEnd() {
        return switch (this) {
            case OUTER -> end();
            case MO, BANG -> 5;
            case DWIMO -> 10;
        };
    }
}
