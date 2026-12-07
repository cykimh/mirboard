package com.mirboard.domain.game.yutmadang;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mirboard.domain.game.core.GameContext;
import com.mirboard.domain.game.core.GameEngine;
import com.mirboard.domain.game.core.GameEvent;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.event.YutMadangEvent;
import com.mirboard.domain.game.yutmadang.event.YutMadangMatchCompleted;
import com.mirboard.domain.game.yutmadang.persistence.YutMadangStateStore;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.Piece;
import com.mirboard.domain.game.yutmadang.state.YutMadangPrivateView;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Random;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

/** D-348 — 포트 어댑터: 봇 안전망·기록 한 번·차례 전체 마감 타이머·비공개 뷰·미리보기·탈주 결과. */
class YutMadangGameEngineTest {

    private final YutMadangStateStore store = mock(YutMadangStateStore.class);
    private final AtomicReference<YutMadangState> stored = new AtomicReference<>();
    private final List<Object> published = new ArrayList<>();

    private YutMadangGameEngine engine(int turnSeconds, long now) {
        when(store.load("r")).thenAnswer(i -> Optional.ofNullable(stored.get()));
        doAnswer(i -> {
            stored.set(i.getArgument(1));
            return null;
        }).when(store).save(eq("r"), any());
        GameContext ctx = new GameContext("r", List.of(1L, 2L), 0, 0, List.of(), Map.of(), turnSeconds);
        return new YutMadangGameEngine(ctx, store, Clock.fixed(Instant.ofEpochMilli(now), ZoneOffset.UTC), new Random(1),
                published::add);
    }

    @Test
    void a_policy_that_breaks_or_cheats_falls_back_to_a_legal_action() {
        YutMadangGameEngine e = engine(45, 0);
        YutMadangState s = YutMadangStates.solo2();
        assertThat(e.chooseBotAction(s, 0, (st, seat) -> {
            throw new IllegalStateException("boom");
        })).isEqualTo(YutMadangAction.Throw.plain());
        assertThat(e.chooseBotAction(s, 0, (st, seat) -> new YutMadangAction.Move(0, 0, null)))
                .isEqualTo(YutMadangAction.Throw.plain());
        assertThat(e.chooseBotAction(s, 1, (st, seat) -> YutMadangAction.Throw.plain())).isNull();
    }

    @Test
    void the_whole_turn_timer_counts_from_the_turn_start_and_expiry_plays_the_turn_out() {
        YutMadangState s = YutMadangStates.solo2();                       // 차례 시작 0
        assertThat(engine(45, 10_000).timer(s)).hasValue(java.time.Duration.ofMillis(35_000));
        assertThat(engine(0, 10_000).timer(s)).isEmpty();
        GameEngine e = engine(45, 50_000);
        assertThat(e.timer(s)).hasValue(java.time.Duration.ZERO);
        GameEngine.Result r = e.onTimer(s).orElseThrow();
        assertThat(((YutMadangState) r.newState()).turn().seat()).isEqualTo(1);
    }

    @Test
    void the_match_is_recorded_once_when_it_ends() {
        YutMadangGameEngine e = engine(45, 0);
        YutMadangState s = YutMadangStates.solo2();
        for (int i = 1; i < 4; i++) {
            s = YutMadangStates.piece(s, 0, i, Piece.DONE);
        }
        s = YutMadangStates.results(YutMadangStates.at(s, 0, 0, 19), YutResult.GAE);
        GameEngine.Result r = e.apply(s, 0, new YutMadangAction.Move(0, 0, null));
        List<GameEvent> out = new ArrayList<>(r.events());
        assertThat(e.advance(r.newState(), out).matchCompleted()).isTrue();
        assertThat(e.advance(r.newState(), List.of()).matchCompleted()).isFalse();
        assertThat(published).hasSize(1).first().isInstanceOf(YutMadangMatchCompleted.class);
    }

    @Test
    void private_view_carries_only_my_hand_and_the_public_view_hides_cards() throws Exception {
        YutMadangGameEngine e = engine(45, 0);
        YutMadangState s = YutMadangStates.hand(YutMadangStates.hand(YutMadangStates.solo2(), 0, Card.OGOKBAP), 1, Card.GOSSAUM);
        YutMadangPrivateView mine = (YutMadangPrivateView) e.privateView(s, 0).orElseThrow();
        assertThat(mine.hand()).containsExactly(Card.OGOKBAP);
        assertThat(mine.cardUses()).isNotEmpty();
        String pub = new ObjectMapper().writeValueAsString(e.publicView(s));
        assertThat(pub).doesNotContain("OGOKBAP").doesNotContain("GOSSAUM");
    }

    @Test
    void shaking_is_previewed_only_for_the_seat_that_can_throw() {
        YutMadangGameEngine e = engine(45, 0);
        YutMadangState s = YutMadangStates.solo2();
        assertThat(e.preview(s, 0, new YutMadangAction.Shake(true, 3))).hasValueSatisfying(ev -> {
            assertThat(ev).isEqualTo(new YutMadangEvent.YutShaking(0, true, 3));
            assertThat(ev.sequenced()).isFalse();
        });
        assertThat(e.preview(s, 1, new YutMadangAction.Shake(true, 3))).isEmpty();
        assertThat(e.preview(s, 1, new YutMadangAction.Shake(false, 4))).isPresent();
        assertThat(e.preview(YutMadangStates.results(s, YutResult.DO), 0, new YutMadangAction.Shake(true, 5))).isEmpty();
        assertThat(e.preview(s, 0, YutMadangAction.Throw.plain())).isEmpty();
    }

    @Test
    void desertion_outcomes_map_to_the_port() {
        stored.set(YutMadangStates.playing(Mode.SOLO, 3, 0));
        YutMadangGameEngine e = engine(45, 0);
        assertThat(e.desert(1, 2L, new ArrayList<>())).isEqualTo(GameEngine.DesertOutcome.MATCH_CONTINUES);
        assertThat(e.desert(1, 2L, new ArrayList<>())).isEqualTo(GameEngine.DesertOutcome.NOT_APPLICABLE);
        assertThat(e.desert(2, 3L, new ArrayList<>())).isEqualTo(GameEngine.DesertOutcome.MATCH_ENDED);
        assertThat(stored.get().phase()).isEqualTo(Phase.ENDED);
        assertThat(published).hasSize(1);
    }
}
