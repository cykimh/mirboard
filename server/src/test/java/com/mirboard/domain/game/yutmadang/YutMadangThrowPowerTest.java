package com.mirboard.domain.game.yutmadang;

import static com.mirboard.domain.game.yutmadang.YutMadangStates.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.within;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mirboard.domain.game.yutmadang.action.RejectionReason;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction.Throw;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction.UseCard;
import com.mirboard.domain.game.yutmadang.action.YutMadangActionRejectedException;
import com.mirboard.domain.game.yutmadang.bot.BotLevel;
import com.mirboard.domain.game.yutmadang.bot.YutMadangBotPolicy;
import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.event.YutMadangEvent;
import com.mirboard.domain.game.yutmadang.invariant.YutMadangInvariantChecker;
import com.mirboard.domain.game.yutmadang.rules.Table;
import com.mirboard.domain.game.yutmadang.state.Handover;
import com.mirboard.domain.game.yutmadang.state.TurnState;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.Test;

/**
 * D-381 — 던지기 힘(맞춤)과 낙. 난수는 {@link YutRandom#scripted} 로 정한다: 실수 굴림은 백만분의 일 눈금
 * (500_000 = 0.5), 순서는 낙 → 맞춤 → (맞춤이면) 윷·모 반반 → (아니면) 가락. 확률이 0 이면 굴리지 않는다.
 */
class YutMadangThrowPowerTest {

    private static final int NO = 999_999; // 0.999999 — 어떤 확률에도 걸리지 않는다

    private final YutMadangEngine engine = new YutMadangEngine(45);
    private final ObjectMapper mapper = new ObjectMapper();

    private YutMadangEngine.Result apply(YutMadangState s, int seat, YutMadangAction a, int... script) {
        YutMadangEngine.Result r = engine.apply(s, seat, a, YutRandom.scripted(script), 0);
        YutMadangInvariantChecker.check(r.newState());
        return r;
    }

    private static <T extends YutMadangEvent> T only(YutMadangEngine.Result r, Class<T> type) {
        List<T> found = r.events().stream().filter(type::isInstance).map(type::cast).toList();
        assertThat(found).as(type.getSimpleName()).hasSize(1);
        return found.get(0);
    }

    // ---------------------------------------------------------------- 힘·확률

    @Test
    void power_is_normalized_to_zero_one() {
        assertThat(Throw.plain().normalizedPower()).isZero();
        assertThat(new Throw(Double.NaN).normalizedPower()).isZero();
        assertThat(new Throw(-0.3).normalizedPower()).isZero();
        assertThat(new Throw(1.7).normalizedPower()).isEqualTo(1.0);
        assertThat(new Throw(Double.POSITIVE_INFINITY).normalizedPower()).isEqualTo(1.0);
        assertThat(new Throw(0.42).normalizedPower()).isEqualTo(0.42);
    }

    @Test
    void match_and_nak_chances_follow_the_rule() {
        assertThat(Table.matchChance(0)).isZero();
        assertThat(Table.matchChance(0.8)).isCloseTo(0.08, within(1e-9));
        assertThat(Table.matchChance(1)).isCloseTo(0.10, within(1e-9));
        assertThat(Table.nakChance(0)).isZero();
        assertThat(Table.nakChance(0.8)).isZero();
        assertThat(Table.nakChance(0.9)).isCloseTo(0.05, within(1e-9));
        assertThat(Table.nakChance(1)).isCloseTo(0.20, within(1e-9));
    }

    // ---------------------------------------------------------------- 맞춤

    @Test
    void a_strong_throw_can_line_all_four_sticks_up_into_yut_or_mo() {
        var yut = apply(solo2(), 0, Throw.withPower(1.0), 500_000, 50_000, 0);  // 낙 아님(0.5 ≥ 0.2) → 맞춤(0.05 < 0.1) → 윷
        YutMadangEvent.YutThrown t = only(yut, YutMadangEvent.YutThrown.class);
        assertThat(t.result()).isEqualTo(YutResult.YUT);
        assertThat(t.sticks()).isEqualTo(YutResult.YUT.representativeSticks());
        assertThat(t.power()).isEqualTo(1.0);
        assertThat(yut.newState().turn().throwsLeft()).isEqualTo(1);

        var mo = apply(solo2(), 0, Throw.withPower(1.0), 500_000, 50_000, 1);
        assertThat(only(mo, YutMadangEvent.YutThrown.class).result()).isEqualTo(YutResult.MO);
    }

    @Test
    void without_the_match_roll_the_sticks_stay_fair() {
        var r = apply(solo2(), 0, Throw.withPower(1.0), 500_000, 100_000, GAE); // 0.1 은 0.1 미만이 아니다 → 공평한 가락
        assertThat(only(r, YutMadangEvent.YutThrown.class).result()).isEqualTo(YutResult.GAE);
    }

    @Test
    void below_point_eight_there_is_no_nak_roll_and_power_zero_rolls_nothing_extra() {
        // 0.5 — 낙 확률 0 이라 첫 실수는 맞춤 굴림이다(0.04 < 0.05 → 맞춤).
        var half = apply(solo2(), 0, Throw.withPower(0.5), 40_000, 1);
        assertThat(only(half, YutMadangEvent.YutThrown.class).result()).isEqualTo(YutResult.MO);
        assertThat(only(half, YutMadangEvent.YutThrown.class).power()).isEqualTo(0.5);
        // 힘 0 — 실수를 굴리지 않으므로 첫 값이 곧 가락이다(예전 수열 그대로).
        var zero = apply(solo2(), 0, Throw.plain(), GAE);
        assertThat(only(zero, YutMadangEvent.YutThrown.class).result()).isEqualTo(YutResult.GAE);
        assertThat(only(zero, YutMadangEvent.YutThrown.class).power()).isZero();
    }

    // ---------------------------------------------------------------- 낙

    @Test
    void a_nak_on_the_only_throw_gives_no_result_and_ends_the_turn() {
        var r = apply(solo2(), 0, Throw.withPower(1.0), 100_000);           // 0.1 < 0.2 → 낙
        YutMadangEvent.YutNak nak = only(r, YutMadangEvent.YutNak.class);
        assertThat(nak).isEqualTo(new YutMadangEvent.YutNak(0, 1.0, 0, List.of()));
        assertThat(nak.sequenced()).isTrue();
        assertThat(r.events()).noneMatch(e -> e instanceof YutMadangEvent.YutThrown);
        assertThat(r.events()).anyMatch(e -> e instanceof YutMadangEvent.TurnStarted ts && ts.seat() == 1);
        assertThat(r.newState().turn().seat()).isEqualTo(1);
        assertThat(r.newState().side(0)).allMatch(p -> p.home());
    }

    @Test
    void a_nak_after_yut_keeps_the_earlier_result_to_move() {
        YutMadangState s = apply(solo2(), 0, Throw.plain(), YUT).newState();
        var r = apply(s, 0, Throw.withPower(0.95), 100_000);                // n(0.95) = 0.1125 → 낙
        assertThat(only(r, YutMadangEvent.YutNak.class)).isEqualTo(new YutMadangEvent.YutNak(0, 0.95, 0, List.of(YutResult.YUT)));
        TurnState t = r.newState().turn();
        assertThat(t.seat()).isZero();
        assertThat(t.throwsLeft()).isZero();
        assertThat(t.thrown()).isEqualTo(2);
        assertThat(t.results()).containsExactly(YutResult.YUT);
    }

    @Test
    void a_nak_counts_as_thrown_so_pre_throw_cards_close() {
        YutMadangState s = hand(solo2(), 0, Card.JWIBULNORI);
        s = withTurn(s, new TurnState(0, 1, 0, 2, List.of(), 0, false, false, false, false, false, List.of(), List.of(), false));
        YutMadangState after = apply(s, 0, Throw.withPower(1.0), 0).newState();
        assertThat(after.turn().throwsLeft()).isEqualTo(1);
        assertThat(after.turn().thrown()).isEqualTo(1);
        assertThat(after.turn().results()).isEmpty();
        assertThatThrownBy(() -> engine.apply(after, 0, UseCard.plain(Card.JWIBULNORI), YutRandom.scripted(), 0))
                .isInstanceOf(YutMadangActionRejectedException.class)
                .extracting(e -> ((YutMadangActionRejectedException) e).reason()).isEqualTo(RejectionReason.CARD_TIMING);
    }

    @Test
    void a_nak_leaving_only_unusable_results_discards_them_and_passes_the_turn() {
        YutMadangState s = withTurn(solo2(),
                new TurnState(0, 1, 0, 1, List.of(YutResult.BACK_DO), 1, false, false, false, false, false, List.of(), List.of(), false));
        var r = apply(s, 0, Throw.withPower(1.0), 0);
        assertThat(only(r, YutMadangEvent.YutNak.class).results()).containsExactly(YutResult.BACK_DO);
        assertThat(r.events()).anyMatch(e -> e instanceof YutMadangEvent.ResultDiscarded d && d.result() == YutResult.BACK_DO);
        assertThat(r.newState().turn().seat()).isEqualTo(1);
    }

    @Test
    void a_received_handover_throw_never_naks() {
        YutMadangState s = solo2();
        s = new YutMadangState(s.mode(), s.seats(), s.sides(), s.totems(), s.phase(), 0, 0, s.turn(),
                new Handover(0, YutResult.GAE), 1, 0, null);
        var r = apply(s, 0, Throw.withPower(1.0), 0);                       // 굴렸다면 0 < 0.2 로 낙이었다
        YutMadangEvent.YutThrown t = only(r, YutMadangEvent.YutThrown.class);
        assertThat(t.forced()).isTrue();
        assertThat(t.result()).isEqualTo(YutResult.GAE);
        assertThat(r.events()).noneMatch(e -> e instanceof YutMadangEvent.YutNak);
    }

    @Test
    void ogokbap_never_naks_but_each_of_its_two_results_can_line_up() {
        YutMadangState s = apply(hand(solo2(), 0, Card.OGOKBAP), 0, UseCard.plain(Card.OGOKBAP)).newState();
        // 낙을 굴렸다면 첫 0.05 로 낙이었다 — 대신 두 결과 모두 맞춤(윷·모).
        var r = apply(s, 0, Throw.withPower(1.0), 50_000, 0, 50_000, 1);
        YutMadangEvent.ThrowsOffered o = only(r, YutMadangEvent.ThrowsOffered.class);
        assertThat(o.results()).containsExactly(YutResult.YUT, YutResult.MO);
        assertThat(o.power()).isEqualTo(1.0);
        assertThat(r.events()).noneMatch(e -> e instanceof YutMadangEvent.YutNak);
    }

    @Test
    void deowipalgi_rethrow_has_no_power() {
        YutMadangState s = hand(results(at(solo2(), 0, 0, 2), YutResult.DO), 0, Card.DEOWIPALGI);
        var r = apply(s, 0, UseCard.plain(Card.DEOWIPALGI), GAE);           // 실수 굴림 없이 첫 값이 곧 가락
        assertThat(r.newState().turn().results()).containsExactly(YutResult.GAE);
    }

    // ---------------------------------------------------------------- 봇·마감

    @Test
    void bots_throw_at_point_eight_and_the_deadline_throws_without_power() {
        YutMadangBotPolicy bot = new YutMadangBotPolicy(engine, BotLevel.NORMAL);
        assertThat(bot.decide(solo2(), 0)).isEqualTo(Throw.withPower(Throw.BOT_POWER));
        assertThat(Table.nakChance(Throw.BOT_POWER)).isZero();

        var expired = engine.expire(solo2(), YutRandom.scripted(GAE), 45_000);
        assertThat(expired.events()).anyMatch(e -> e instanceof YutMadangEvent.YutThrown t
                && t.power() == 0 && t.result() == YutResult.GAE);
        assertThat(expired.events()).noneMatch(e -> e instanceof YutMadangEvent.YutNak);
    }

    // ---------------------------------------------------------------- 직렬화

    @Test
    void throw_parses_with_or_without_power() throws Exception {
        assertThat(mapper.readValue("{\"@action\":\"THROW\"}", YutMadangAction.class)).isEqualTo(Throw.plain());
        assertThat(mapper.readValue("{\"@action\":\"THROW\",\"power\":null}", YutMadangAction.class)).isEqualTo(Throw.plain());
        assertThat(mapper.readValue("{\"@action\":\"THROW\",\"power\":0.73}", YutMadangAction.class))
                .isEqualTo(Throw.withPower(0.73));
        assertThat(((Throw) mapper.readValue("{\"@action\":\"THROW\",\"power\":5}", YutMadangAction.class)).normalizedPower())
                .isEqualTo(1.0);
    }

    @Test
    void nak_and_power_fields_serialize() throws Exception {
        YutMadangEvent nak = new YutMadangEvent.YutNak(2, 0.9, 1, List.of(YutResult.YUT));
        assertThat(nak.envelopeType()).isEqualTo("YUT_NAK");
        assertThat(nak.isPrivate()).isFalse();
        assertThat(nak.sequenced()).isTrue();
        JsonNode n = mapper.readTree(mapper.writeValueAsString(nak));
        assertThat(keys(n)).containsExactly("@event", "power", "results", "seat", "throwsLeft");
        assertThat(n.get("results").get(0).asText()).isEqualTo("YUT");
        assertThat(mapper.readValue(mapper.writeValueAsString(nak), YutMadangEvent.class)).isEqualTo(nak);

        JsonNode thrown = mapper.readTree(mapper.writeValueAsString(
                new YutMadangEvent.YutThrown(0, YUT, YutResult.YUT, false, 1, List.of(YutResult.YUT), 0.6)));
        assertThat(keys(thrown)).contains("power", "sticks", "forced", "throwsLeft", "results");
        assertThat(thrown.get("power").asDouble()).isEqualTo(0.6);
        JsonNode offered = mapper.readTree(mapper.writeValueAsString(
                new YutMadangEvent.ThrowsOffered(0, List.of(GAE, DO), List.of(YutResult.GAE, YutResult.DO), 0.3)));
        assertThat(keys(offered)).containsExactly("@event", "power", "results", "seat", "sticks");
    }

    private static Set<String> keys(JsonNode n) {
        Set<String> out = new TreeSet<>();
        n.fieldNames().forEachRemaining(out::add);
        return out;
    }
}
