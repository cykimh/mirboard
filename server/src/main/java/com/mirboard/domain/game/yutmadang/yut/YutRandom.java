package com.mirboard.domain.game.yutmadang.yut;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Random;

/**
 * 순수 엔진이 받는 난수 — 가락·카드 제시·까치 소식 버리기. 테스트는 정해 둔 수열({@link #scripted}), 어댑터는 {@link Random}.
 * 상태에 씨앗을 두지 않는다(얏추 D-182 와 같다 — 미래 결과를 상태에서 읽을 수 없게).
 */
@FunctionalInterface
public interface YutRandom {

    /** 0 이상 bound 미만. */
    int nextInt(int bound);

    /** 가락 넷 모양(0~15). */
    default int sticks() {
        return nextInt(16);
    }

    static YutRandom from(Random random) {
        return random::nextInt;
    }

    /** 정해 둔 값을 차례로 돌려준다(bound 로 나눈 나머지). 다 쓰면 0. */
    static YutRandom scripted(int... values) {
        Deque<Integer> queue = new ArrayDeque<>();
        for (int v : values) {
            queue.add(v);
        }
        return bound -> queue.isEmpty() ? 0 : Math.floorMod(queue.poll(), bound);
    }
}
