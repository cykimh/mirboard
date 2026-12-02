package com.mirboard.domain.game.yutmadang.board;

import static org.assertj.core.api.Assertions.assertThat;

import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.util.EnumMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** 룰 §1·§2 — 길 표·걸음 수·꺾기·윷 결과 표. */
class BoardTest {

    @Test
    void the_four_routes_have_the_rule_step_counts() {
        assertThat(Route.OUTER.end()).isEqualTo(20);
        assertThat(Route.MO.end()).isEqualTo(16);
        assertThat(Route.DWIMO.end()).isEqualTo(16);
        assertThat(Route.BANG.end()).isEqualTo(11);
        for (Route r : Route.values()) {
            assertThat(r.node(0)).isZero();
            assertThat(r.node(r.end())).isZero();
        }
    }

    @Test
    void every_one_of_29_nodes_is_on_some_route() {
        java.util.Set<Integer> nodes = new java.util.HashSet<>();
        for (Route r : Route.values()) {
            nodes.addAll(r.nodes());
        }
        assertThat(nodes).hasSize(29);
    }

    @Test
    void standing_on_a_turn_point_is_on_the_shortcut_whatever_brought_it_there() {
        assertThat(Board.settle(Route.OUTER, 5).route()).isEqualTo(Route.MO);
        assertThat(Board.settle(Route.OUTER, 10).route()).isEqualTo(Route.DWIMO);
        assertThat(Board.settle(Route.MO, 8).route()).isEqualTo(Route.BANG);
        assertThat(Board.settle(Route.MO, 3).route()).isEqualTo(Route.OUTER);
        assertThat(Board.settle(Route.DWIMO, 13).route()).isEqualTo(Route.DWIMO);
    }

    @Test
    void the_key_turns_while_passing_and_steps_to_finish_follow_the_route() {
        Board.Walk w = Board.forward(null, 5, false);
        assertThat(w.end().route()).isEqualTo(Route.MO);
        assertThat(Board.stepsToFinish(w.end())).isEqualTo(12);
        assertThat(Board.stepsToFinish(Board.settle(Route.MO, 8))).isEqualTo(4);
        assertThat(Board.stepsToFinish(null)).isEqualTo(21);
        Board.Walk key = Board.forward(new Position(Route.OUTER, 4), 5, true);
        assertThat(key.turned()).isEqualTo(2);
        assertThat(key.path()).containsExactly(5, 20, 21, 22, 27);
    }

    @Test
    void back_from_do_stands_on_chammeogi_and_pull_back_stops_at_do() {
        assertThat(Board.back(new Position(Route.OUTER, 1))).isEqualTo(new Position(Route.OUTER, 20));
        assertThat(Board.back(new Position(Route.MO, 6)).node()).isEqualTo(5);
        assertThat(Board.pullBack(new Position(Route.OUTER, 2))).hasValue(new Position(Route.OUTER, 1));
        assertThat(Board.pullBack(new Position(Route.OUTER, 1))).isEmpty();
        assertThat(Board.nextTurnPoint(null)).hasValueSatisfying(p -> assertThat(p.node()).isEqualTo(5));
        assertThat(Board.nextTurnPoint(new Position(Route.DWIMO, 11))).hasValueSatisfying(p -> assertThat(p.node()).isEqualTo(22));
        assertThat(Board.nextTurnPoint(new Position(Route.BANG, 8))).isEmpty();
    }

    @Test
    void sixteen_stick_patterns_give_the_rule_probabilities() {
        Map<YutResult, Integer> count = new EnumMap<>(YutResult.class);
        for (int m = 0; m < 16; m++) {
            count.merge(YutResult.ofSticks(m), 1, Integer::sum);
        }
        assertThat(count).containsEntry(YutResult.BACK_DO, 1).containsEntry(YutResult.DO, 3).containsEntry(YutResult.GAE, 6)
                .containsEntry(YutResult.GEOL, 4).containsEntry(YutResult.YUT, 1).containsEntry(YutResult.MO, 1);
        for (YutResult r : YutResult.values()) {
            assertThat(YutResult.ofSticks(r.representativeSticks())).isEqualTo(r);
        }
    }
}
