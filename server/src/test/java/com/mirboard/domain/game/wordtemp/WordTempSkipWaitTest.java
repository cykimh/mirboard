package com.mirboard.domain.game.wordtemp;

import static com.mirboard.domain.game.wordtemp.WordTempFixtures.game;
import static org.assertj.core.api.Assertions.assertThat;

import com.mirboard.domain.game.wordtemp.WordTempFixtures.Game;
import com.mirboard.domain.game.wordtemp.action.RejectionReason;
import com.mirboard.domain.game.wordtemp.action.WordTempAction;
import com.mirboard.domain.game.wordtemp.event.WordTempEvent;
import com.mirboard.domain.game.wordtemp.state.Phase;
import com.mirboard.domain.game.wordtemp.state.WordTempViews;
import java.util.Set;
import org.junit.jupiter.api.Test;

/**
 * [다음으로](D-330) — 차수 결과 보기·정답 공개 동안 판에 남은 사람이 모두 누르면 마감을 기다리지 않고 다음 단계로 간다.
 */
class WordTempSkipWaitTest {

    /** 1차 추리까지 끝낸 판 — 결과 보기. {@code solve} 면 1번 좌석이 맞혔다. */
    private static Game atResult(Set<Integer> bots, boolean solve) {
        Game g = game(4, bots, 1).selectAll(0);
        g.hint("갈매기"); // 71 ≥ 70 — 그 자리에서 추리로
        g.passAll();
        if (g.state.phase() == Phase.GUESS) {
            g.timer(); // 봇이 아직이면 마감
        }
        assertThat(g.state.phase()).isEqualTo(Phase.ATTEMPT_RESULT);
        return g;
    }

    private static WordTempAction.SkipWait skip(Game g) {
        return new WordTempAction.SkipWait(g.state.turnNo(), g.state.attempt(), g.state.phase());
    }

    @Test
    void everyone_pressing_next_on_the_result_starts_the_next_attempt_right_away() {
        Game g = atResult(Set.of(), false);
        long resultStarted = g.state.phaseStartedAt();

        g.act(0, skip(g));
        assertThat(g.events).containsExactly(new WordTempEvent.WaitSkipped(0, 1, 4));
        assertThat(g.events.get(0).sequenced()).as("공개 — 순번 있음").isTrue();
        g.act(2, skip(g)).act(1, skip(g));
        assertThat(g.state.phase()).isEqualTo(Phase.ATTEMPT_RESULT);
        assertThat(g.state.skips()).containsExactly(0, 2, 1);

        // 두 번 눌러도 아무것도 바뀌지 않는다(거절도 없다)
        var before = g.state;
        g.act(1, skip(g));
        assertThat(g.events).isEmpty();
        assertThat(g.state).isEqualTo(before);

        g.after(1_000).act(3, skip(g));
        assertThat(g.events.get(0)).isEqualTo(new WordTempEvent.WaitSkipped(3, 4, 4));
        assertThat(g.event(WordTempEvent.HintPhaseStarted.class)).isEqualTo(
                new WordTempEvent.HintPhaseStarted(1, 2, 90_000));
        assertThat(g.state.phase()).isEqualTo(Phase.HINT);
        assertThat(g.state.attempt()).isEqualTo(2);
        assertThat(g.state.phaseStartedAt()).isEqualTo(resultStarted + 1_000);
        assertThat(g.state.skips()).as("단계가 바뀌면 비운다").isEmpty();
    }

    @Test
    void bots_are_not_waited_for() {
        Game g = atResult(Set.of(3), false);
        g.act(0, skip(g)).act(1, skip(g));
        assertThat(g.event(WordTempEvent.WaitSkipped.class)).isEqualTo(new WordTempEvent.WaitSkipped(1, 2, 3));
        assertThat(g.state.phase()).isEqualTo(Phase.ATTEMPT_RESULT);
        assertThat(g.rejected(3, skip(g))).as("봇 좌석").isEqualTo(RejectionReason.NOT_YOUR_PHASE);
        g.act(2, skip(g));
        assertThat(g.state.phase()).isEqualTo(Phase.HINT);
    }

    @Test
    void the_answer_reveal_can_be_skipped_too_and_goes_to_the_next_setter() {
        Game g = game(3, Set.of(), 1).selectAll(0);
        g.hint("갈매기").guess(1, "바다").guess(2, "");
        assertThat(g.state.phase()).isEqualTo(Phase.ATTEMPT_RESULT);
        g.timer(); // 맞혔다 → 정답 공개
        assertThat(g.state.phase()).isEqualTo(Phase.TURN_END);
        int turn = g.state.turnNo();
        g.act(0, skip(g)).act(1, skip(g)).act(2, skip(g));
        assertThat(g.state.phase()).isEqualTo(Phase.HINT);
        assertThat(g.state.turnNo()).isEqualTo(turn + 1);
        assertThat(g.event(WordTempEvent.TurnStarted.class).setterSeat()).isEqualTo(1);
    }

    @Test
    void outside_the_waits_and_stale_or_spectator_presses_are_rejected() {
        Game g = game().selectAll(0);
        assertThat(g.rejected(1, new WordTempAction.SkipWait(1, 1, Phase.HINT)))
                .isEqualTo(RejectionReason.NOT_YOUR_PHASE);
        Game r = atResult(Set.of(), false);
        assertThat(r.rejected(-1, skip(r))).as("관전자").isEqualTo(RejectionReason.NOT_YOUR_PHASE);
        assertThat(r.rejected(0, new WordTempAction.SkipWait(r.state.turnNo(), r.state.attempt(), Phase.TURN_END)))
                .as("다른 단계로 보낸 늦은 프레임").isEqualTo(RejectionReason.NOT_YOUR_PHASE);
        assertThat(r.rejected(0, new WordTempAction.SkipWait(r.state.turnNo(), r.state.attempt() + 1,
                Phase.ATTEMPT_RESULT))).isEqualTo(RejectionReason.NOT_YOUR_PHASE);
    }

    @Test
    void when_the_last_one_who_had_not_pressed_leaves_the_wait_ends() {
        Game g = atResult(Set.of(), false);
        g.act(0, skip(g)).act(1, skip(g)).act(2, skip(g));
        g.desert(3);
        assertThat(g.has(WordTempEvent.SeatOut.class)).isTrue();
        assertThat(g.state.phase()).isEqualTo(Phase.HINT);
        assertThat(g.state.attempt()).isEqualTo(2);
    }

    @Test
    void a_leaver_who_had_pressed_is_taken_off_the_list() {
        Game g = atResult(Set.of(), false);
        g.act(0, skip(g)).act(3, skip(g));
        g.desert(3);
        assertThat(g.state.phase()).isEqualTo(Phase.ATTEMPT_RESULT);
        assertThat(g.state.skips()).containsExactly(0);
        g.act(1, skip(g)).act(2, skip(g));
        assertThat(g.state.phase()).isEqualTo(Phase.HINT);
    }

    @Test
    void the_public_view_carries_who_pressed_and_how_many_are_needed() {
        Game g = atResult(Set.of(3), false);
        g.act(1, skip(g));
        WordTempViews.PublicView view = WordTempViews.publicView(g.state, g.engine.config(), g.now);
        assertThat(view.skips()).containsExactly(1);
        assertThat(view.skipNeeded()).isEqualTo(3);
        assertThat(view.phaseRemainingMs()).isEqualTo(5_000); // D-330 — 결과 보기 5초
    }
}
