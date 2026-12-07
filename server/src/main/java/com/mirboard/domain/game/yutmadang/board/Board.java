package com.mirboard.domain.game.yutmadang.board;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;

/**
 * 윷판의 걸음 계산 (`docs/rules-yutmadang.md` §1·§5.3·§7). 상태 없는 순수 함수만.
 *
 * <p><b>서 있는 자리는 늘 정규형이다</b>({@link #settle}): 바깥길과 겹치는 앞부분이면 바깥길로 적고, 꺾이는 칸(모 5·뒷모 10·방 22)에
 * 서 있으면 지름길로 적는다 — 어떤 까닭(윷·빽도·카드)으로 섰든 같다. 그래서 다음 이동은 그 자리만 보고 길을 안다.
 */
public final class Board {

    /** 대기 말의 걸음 수(나기까지) — 바깥길 21. */
    public static final int HOME_STEPS = Route.OUTER.end() + 1;

    /** 복 칸 — 모·뒷모·찌모·방. */
    public static final Set<Integer> BOK_NODES = Set.of(5, 10, 15, 22);

    /** 꺾이는 칸 — 모·뒷모·방. */
    public static final Set<Integer> TURN_NODES = Set.of(5, 10, 22);

    /** 도 칸 — 바깥길 index 1. */
    public static final Position DO = new Position(Route.OUTER, 1);

    /** 모 칸 — 바깥길 index 5, 서 있으면 모 지름길(정규형). 복주머니가 대기 말을 놓는 곳(D-373). */
    public static final Position MO_SPOT = settle(Route.OUTER, 5);

    private Board() {
    }

    /**
     * 앞 걸음 결과.
     *
     * @param path     지난 칸(도착 칸 포함, 나면 마지막 칸은 참먹이 0 이 아니라 그 앞까지)
     * @param end      도착 자리(정규형), 났으면 null
     * @param turned   지름길 열쇠로 지나면서 꺾은 횟수
     */
    public record Walk(List<Integer> path, Position end, int turned) {

        public Walk {
            path = List.copyOf(path);
        }

        public boolean finished() {
            return end == null;
        }
    }

    /** 대기 말이나 판 위 말의 앞 n 걸음. {@code from} 이 null 이면 대기 말(바깥길 0 에서). {@code key} = 지름길 열쇠(지나도 꺾음). */
    public static Walk forward(Position from, int n, boolean key) {
        if (n < 1) {
            throw new IllegalArgumentException("steps " + n);
        }
        Route route = from == null ? Route.OUTER : from.route();
        int index = from == null ? 0 : from.index();
        List<Integer> path = new ArrayList<>();
        int turned = 0;
        for (int step = 1; step <= n; step++) {
            index++;
            if (index > route.end()) {
                return new Walk(path, null, turned);
            }
            path.add(route.node(index));
            if (key && step < n) {
                Route turnedTo = turnAt(route, index);
                if (turnedTo != route) {
                    route = turnedTo;
                    turned++;
                }
            }
        }
        return new Walk(path, settle(route, index), turned);
    }

    /** 빽도 한 걸음. 도(index 1)에서면 참먹이(바깥길 끝)에 선다. */
    public static Position back(Position from) {
        if (from.index() == 1) {
            return new Position(Route.OUTER, Route.OUTER.end());
        }
        return settle(from.route(), from.index() - 1);
    }

    /** 줄다리기 — 두 걸음 뒤, 도(index 1)보다 뒤로는 가지 않는다. 이미 도면 empty. */
    public static Optional<Position> pullBack(Position from) {
        if (from.index() <= 1) {
            return Optional.empty();
        }
        return Optional.of(settle(from.route(), Math.max(1, from.index() - 2)));
    }

    /** 앞쪽의 가장 가까운 꺾이는 칸(연날리기). 대기 말이면 모. 없으면 empty. */
    public static Optional<Position> nextTurnPoint(Position from) {
        Route route = from == null ? Route.OUTER : from.route();
        int start = from == null ? 0 : from.index();
        for (int i = start + 1; i < route.end(); i++) {
            if (TURN_NODES.contains(route.node(i))) {
                return Optional.of(settle(route, i));
            }
        }
        return Optional.empty();
    }

    /** 정규형 자리 — 바깥길과 겹치는 앞부분이면 바깥길, 그다음 꺾이는 칸이면 지름길. */
    public static Position settle(Route route, int index) {
        Route r = index <= route.sharedPrefixEnd() ? Route.OUTER : route;
        return new Position(turnAt(r, index), index);
    }

    /** (길, index) 가 꺾이는 칸이고 아직 꺾지 않았으면 꺾은 길, 아니면 그대로. index 는 같다. */
    public static Route turnAt(Route route, int index) {
        if (route == Route.OUTER && index == 5) {
            return Route.MO;
        }
        if (route == Route.OUTER && index == 10) {
            return Route.DWIMO;
        }
        if (route == Route.MO && index == 8) {
            return Route.BANG;
        }
        return route;
    }

    /** 대기 말 포함 나기까지 걸음. */
    public static int stepsToFinish(Position p) {
        return p == null ? HOME_STEPS : p.stepsToFinish();
    }
}
