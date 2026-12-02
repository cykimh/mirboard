package com.mirboard.domain.game.yutmadang.board;

/** 판 위 말의 자리 — 길과 그 길의 index(1 ~ 끝). 같은 칸이 여러 (길, index) 로 표현될 수 있다 — 칸 비교는 {@link #node()} 로. */
public record Position(Route route, int index) {

    public Position {
        if (route == null || index < 1 || index > route.end()) {
            throw new IllegalArgumentException("bad position " + route + " " + index);
        }
    }

    public int node() {
        return route.node(index);
    }

    /** 참먹이에 서 있다(다음 앞 걸음에 난다). */
    public boolean atEnd() {
        return index == route.end();
    }

    /** 나기까지 걸음 — 끝 칸까지 + 1. */
    public int stepsToFinish() {
        return route.end() - index + 1;
    }
}
