package com.mirboard.domain.game.yutmadang;

import static org.assertj.core.api.Assertions.assertThat;

import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.event.YutMadangEvent;
import com.mirboard.domain.game.yutmadang.state.Piece;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.util.List;
import org.junit.jupiter.api.Test;

/** D-350 — 진행 중 전이 끝마다 갈 곳(공개 TURN_OPTIONS)·쓸 수 있는 카드(비공개 CARD_OPTIONS)를 싣고, 복 칸 안 받기도 알린다. */
class YutMadangOptionsEventsTest {

    private final YutMadangEngine engine = new YutMadangEngine(45);

    @Test
    void a_throw_ends_with_the_movers_options_public_and_card_options_private() {
        YutMadangState s = YutMadangStates.hand(YutMadangStates.solo2(), 0, Card.JIREUMGIL);
        List<YutMadangEvent> events = engine.apply(s, 0, YutMadangAction.Throw.plain(), YutRandom.scripted(YutMadangStates.GAE), 0)
                .events();
        YutMadangEvent.TurnOptions opts = (YutMadangEvent.TurnOptions) events.get(events.size() - 2);
        assertThat(opts.sequenced()).isTrue();
        assertThat(opts.moves()).singleElement().satisfies(m -> {
            assertThat(m.to()).isEqualTo(2);
            assertThat(m.card()).isNull();
        });
        YutMadangEvent.CardOptions cards = (YutMadangEvent.CardOptions) events.getLast();
        assertThat(cards.isPrivate()).isTrue();
        assertThat(cards.sequenced()).isFalse();
        assertThat(cards.seat()).isZero();
    }

    @Test
    void an_ended_match_carries_no_options_and_declining_a_bok_card_is_announced() {
        YutMadangState s = YutMadangStates.solo2();
        for (int i = 1; i < 4; i++) {
            s = YutMadangStates.piece(s, 0, i, Piece.DONE);
        }
        s = YutMadangStates.results(YutMadangStates.at(s, 0, 0, 19), YutResult.GAE);
        List<YutMadangEvent> ended = engine.apply(s, 0, new YutMadangAction.Move(0, 0, null), YutRandom.scripted(), 0).events();
        assertThat(ended.getLast()).isInstanceOf(YutMadangEvent.MatchEnded.class);

        YutMadangState bok = YutMadangStates.results(YutMadangStates.at(YutMadangStates.solo2(), 0, 0, 3), YutResult.GAE, YutResult.DO);
        bok = engine.apply(bok, 0, new YutMadangAction.Move(0, 0, null), YutRandom.scripted(), 0).newState();
        List<YutMadangEvent> declined = engine.apply(bok, 0, new YutMadangAction.PickCard(null, null), YutRandom.scripted(), 0)
                .events();
        assertThat(declined.getFirst()).isEqualTo(new YutMadangEvent.CardGained(0, 0, false, List.of()));
    }
}
