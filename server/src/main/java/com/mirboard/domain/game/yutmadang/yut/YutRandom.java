package com.mirboard.domain.game.yutmadang.yut;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Random;

/**
 * 순수 엔진이 받는 난수 — 가락·카드 제시·까치 소식 버리기·던지기 힘의 맞춤과 낙(D-381). 테스트는 정해 둔 수열({@link #scripted}),
 * 어댑터는 {@link Random}. 상태에 씨앗을 두지 않는다(얏추 D-182 와 같다 — 미래 결과를 상태에서 읽을 수 없게).
 */
@FunctionalInterface
public interface YutRandom {

    /** {@link #nextDouble} 기본 구현의 눈금 — 백만분의 일. */
    int DOUBLE_SCALE = 1_000_000;

    /** 0 이상 bound 미만. */
    int nextInt(int bound);

    /** 0 이상 1 미만 실수 — 맞춤·낙 굴림(D-381). 기본은 {@link #nextInt} 를 백만분의 일 눈금으로. */
    default double nextDouble() {
        return nextInt(DOUBLE_SCALE) / (double) DOUBLE_SCALE;
    }

    /** 가락 넷 모양(0~15). */
    default int sticks() {
        return nextInt(16);
    }

    static YutRandom from(Random random) {
        return new YutRandom() {
            @Override
            public int nextInt(int bound) {
                return random.nextInt(bound);
            }

            @Override
            public double nextDouble() {
                return random.nextDouble();
            }
        };
    }

    /**
     * 정해 둔 값을 차례로 돌려준다(bound 로 나눈 나머지). 다 쓰면 0.
     * {@link #nextDouble} 은 값을 백만분의 일 눈금으로 읽고(예: 50_000 = 0.05), <b>다 쓰면 1 에 가까운 값</b>이라
     * 맞춤·낙이 일어나지 않는다 — 힘을 실은 던지기가 수열 끝에서 우연히 낙·맞춤이 되지 않게.
     */
    static YutRandom scripted(int... values) {
        Deque<Integer> queue = new ArrayDeque<>();
        for (int v : values) {
            queue.add(v);
        }
        return new YutRandom() {
            @Override
            public int nextInt(int bound) {
                return queue.isEmpty() ? 0 : Math.floorMod(queue.poll(), bound);
            }

            @Override
            public double nextDouble() {
                return queue.isEmpty()
                        ? (DOUBLE_SCALE - 1) / (double) DOUBLE_SCALE
                        : Math.floorMod(queue.poll(), DOUBLE_SCALE) / (double) DOUBLE_SCALE;
            }
        };
    }
}
