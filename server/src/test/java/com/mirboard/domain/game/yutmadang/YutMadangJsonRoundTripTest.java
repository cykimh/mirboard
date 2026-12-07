package com.mirboard.domain.game.yutmadang;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.bot.BotLevel;
import com.mirboard.domain.game.yutmadang.bot.YutMadangBotPolicy;
import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.event.YutMadangEvent;
import com.mirboard.domain.game.yutmadang.rules.Table;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.Test;

/** S2 가 상태를 Redis JSON 으로 저장하고 액션을 클라 JSON 에서 읽는다 — 파생 메서드가 프로퍼티로 새는 회귀를 막는다. */
class YutMadangJsonRoundTripTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final YutMadangEngine engine = new YutMadangEngine(45);

    private static Set<String> keys(JsonNode n) {
        Set<String> out = new TreeSet<>();
        n.fieldNames().forEachRemaining(out::add);
        return out;
    }

    @Test
    void states_through_a_whole_match_round_trip() throws Exception {
        YutMadangBotPolicy bot = new YutMadangBotPolicy(engine, BotLevel.NORMAL);
        Random rnd = new Random(3);
        YutRandom yr = YutRandom.from(rnd);
        YutMadangState s = engine.start(Mode.TEAMS_2V2, 4, Set.of(0, 1, 2, 3), 0, yr, 0).newState();
        while (!s.ended()) {
            assertThat(mapper.readValue(mapper.writeValueAsString(s), YutMadangState.class)).isEqualTo(s);
            if (s.phase() == Phase.DRAFT) {
                s = engine.expire(s, yr, Table.BOT_DRAFT_MILLIS).newState();
                continue;
            }
            int seat = s.turn().seat();
            s = engine.apply(s, seat, bot.decide(s, seat), yr, 0).newState();
        }
        String json = mapper.writeValueAsString(s);
        assertThat(mapper.readValue(json, YutMadangState.class)).isEqualTo(s);
        assertThat(keys(mapper.readTree(json))).containsExactly("actionCount", "firstSeat", "handover", "mode",
                "phase", "phaseStartedAt", "result", "seats", "sides", "totems", "turn", "turnCount");
        assertThat(keys(mapper.readTree(json).get("sides").get(0).get(0)))
                .containsExactly("charmSeat", "hiddenSeat", "index", "route", "where");
    }

    @Test
    void client_actions_parse_and_events_carry_their_type_without_private_flags() throws Exception {
        assertThat(mapper.readValue("{\"@action\":\"THROW\"}", YutMadangAction.class)).isInstanceOf(YutMadangAction.Throw.class);
        assertThat(mapper.readValue("{\"@action\":\"MOVE\",\"piece\":1,\"result\":0,\"card\":\"CHAMMEOGI\"}", YutMadangAction.class))
                .isEqualTo(new YutMadangAction.Move(1, 0, Card.CHAMMEOGI));
        assertThat(mapper.readValue("{\"@action\":\"USE_CARD\",\"card\":\"JANGSEUNG\",\"node\":7}", YutMadangAction.class))
                .isEqualTo(new YutMadangAction.UseCard(Card.JANGSEUNG, null, null, null, null, 7, null));
        String ev = mapper.writeValueAsString(new YutMadangEvent.HandUpdated(1, java.util.List.of(Card.BUJEOK)));
        assertThat(keys(mapper.readTree(ev))).containsExactly("@event", "hand", "seat");
        YutMadangEvent offer = new YutMadangEvent.CardOffer(2, java.util.List.of(Card.OGOKBAP));
        assertThat(offer.isPrivate()).isTrue();
        assertThat(offer.sequenced()).isFalse();
        assertThat(new YutMadangEvent.YutShaking(0, true, 1).sequenced()).isFalse();
        assertThat(new YutMadangEvent.DraftPicked(0, List.of()).sequenced()).isTrue();
    }
}
