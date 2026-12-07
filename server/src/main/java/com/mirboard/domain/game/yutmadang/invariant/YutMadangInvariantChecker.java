package com.mirboard.domain.game.yutmadang.invariant;

import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.Piece;
import com.mirboard.domain.game.yutmadang.state.SeatState;
import com.mirboard.domain.game.yutmadang.state.Totem;
import com.mirboard.domain.game.yutmadang.state.TurnState;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 룰 §17 불변식 — 시뮬레이션·테스트가 모든 전이 뒤에 부른다. 어기면 {@link IllegalStateException}. */
public final class YutMadangInvariantChecker {

    private YutMadangInvariantChecker() {
    }

    public static void check(YutMadangState s) {
        int pps = s.mode().piecesPerSide(s.seatCount());
        require(s.sides().size() == s.mode().sideCount(s.seatCount()), "side count");
        for (int side = 0; side < s.sides().size(); side++) {
            List<Piece> ps = s.side(side);
            require(ps.size() == pps, "pieces per side");
            Map<String, String> at = new HashMap<>();
            for (Piece p : ps) {
                if (!p.onBoard()) {
                    continue;
                }
                require(p.charmSeat() < s.seatCount() && p.hiddenSeat() < s.seatCount(), "flag seat");
                String key = p.node() + "/" + p.hidden();
                String pos = p.route() + ":" + p.index();
                String prev = at.putIfAbsent(key, pos);
                require(prev == null || prev.equals(pos), "same-side pieces on one node must be one stack " + key);
            }
        }
        for (int i = 0; i < s.seatCount(); i++) {
            SeatState st = s.seat(i);
            require(st.hand().size() <= SeatState.HAND_LIMIT, "hand limit");
            require(st.side() == s.mode().sideOf(i), "seat side");
            if (st.out()) {
                require(st.hand().isEmpty() && st.offer().isEmpty(), "out seat holds cards");
                if (s.mode() == Mode.SOLO && s.phase() != Phase.ENDED) {
                    require(s.side(st.side()).stream().allMatch(Piece::home), "out seat pieces");
                }
            }
        }
        Set<Integer> totemNodes = new HashSet<>();
        for (Totem t : s.totems()) {
            require(t.node() >= 2 && t.node() <= 28 && totemNodes.add(t.node()), "totem node");
            require(t.turnsLeft() >= 1 && t.turnsLeft() <= 2, "totem turns");
            // 장승 칸에는 세운 편 말만 설 수 있다(§9 장승, D-373) — 숨은 말 포함.
            int owner = s.mode().sideOf(t.seat());
            for (int side = 0; side < s.sides().size(); side++) {
                if (side == owner) {
                    continue;
                }
                for (Piece p : s.side(side)) {
                    require(!(p.onBoard() && p.node() == t.node()), "other side on a totem node " + t.node());
                }
            }
        }
        TurnState t = s.turn();
        switch (s.phase()) {
            case DRAFT -> require(t == null, "draft has no turn");
            case ENDED -> {
                require(t == null && s.result() != null, "ended");
                require(s.seats().stream().allMatch(x -> x.offer().isEmpty()), "ended offers");
            }
            case PLAYING -> {
                require(t != null && !s.seat(t.seat()).out(), "turn seat");
                require(t.throwsLeft() >= 0, "throws");
                require(t.throwChoice().isEmpty() || t.throwChoice().size() == 2, "throw choice");
                require(!(t.bokPending() && !t.throwChoice().isEmpty()), "two pendings");
                for (int i = 0; i < s.seatCount(); i++) {
                    boolean offered = !s.seat(i).offer().isEmpty();
                    require(offered == (i == t.seat() && t.bokPending()), "offer only while bok pending");
                }
                require(t.pending() || t.throwsLeft() > 0 || !t.results().isEmpty(), "idle turn");
                require(s.side(s.sideOf(t.seat())).stream().anyMatch(p -> !p.done()), "turn of finished side");
            }
        }
    }

    private static void require(boolean ok, String what) {
        if (!ok) {
            throw new IllegalStateException("yutmadang invariant: " + what);
        }
    }
}
