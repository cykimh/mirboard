package com.mirboard.domain.game.yutmadang;

import static com.mirboard.domain.game.yutmadang.YutMadangStates.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.mirboard.domain.game.yutmadang.action.RejectionReason;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction.Move;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction.UseCard;
import com.mirboard.domain.game.yutmadang.action.YutMadangActionRejectedException;
import com.mirboard.domain.game.yutmadang.board.Route;
import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.event.YutMadangEvent;
import com.mirboard.domain.game.yutmadang.invariant.YutMadangInvariantChecker;
import com.mirboard.domain.game.yutmadang.state.EndReason;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.Piece;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

/** 룰 §5~§13 경계 사례 (`docs/rules-yutmadang.md` §17). */
class YutMadangEnginePlayTest {

    private final YutMadangEngine engine = new YutMadangEngine(45);

    private YutMadangEngine.Result apply(YutMadangState s, int seat, YutMadangAction a, int... sticks) {
        YutMadangEngine.Result r = engine.apply(s, seat, a, YutRandom.scripted(sticks), 0);
        YutMadangInvariantChecker.check(r.newState());
        return r;
    }

    private void rejected(YutMadangState s, int seat, YutMadangAction a, RejectionReason reason) {
        assertThatThrownBy(() -> engine.apply(s, seat, a, YutRandom.scripted(), 0))
                .isInstanceOf(YutMadangActionRejectedException.class)
                .extracting(e -> ((YutMadangActionRejectedException) e).reason()).isEqualTo(reason);
    }

    private static Piece p(YutMadangState s, int side, int id) {
        return s.side(side).get(id);
    }

    @Nested
    class Movement {

        @Test
        void back_do_from_do_stands_on_chammeogi_and_any_forward_step_finishes() {
            YutMadangState s = results(at(solo2(), 0, 0, 1), YutResult.BACK_DO, YutResult.DO);
            s = apply(s, 0, new Move(0, 0, null)).newState();
            assertThat(p(s, 0, 0).position()).satisfies(pos -> {
                assertThat(pos.node()).isZero();
                assertThat(pos.atEnd()).isTrue();
            });
            s = apply(s, 0, new Move(0, 0, null)).newState();
            assertThat(p(s, 0, 0).done()).isTrue();
        }

        @Test
        void landing_exactly_on_chammeogi_stays_on_board() {
            YutMadangState s = results(at(solo2(), 0, 0, 18), YutResult.GAE, YutResult.DO);
            s = apply(s, 0, new Move(0, 0, null)).newState();
            assertThat(p(s, 0, 0).onBoard()).isTrue();
            assertThat(p(s, 0, 0).node()).isZero();
        }

        @Test
        void stopping_on_mo_takes_the_shortcut_and_stopping_on_bang_turns_home() {
            YutMadangState s = noBok(results(solo2(), YutResult.MO, YutResult.GEOL, YutResult.DO));
            s = apply(s, 0, new Move(0, 0, null)).newState();
            assertThat(p(s, 0, 0).route()).isEqualTo(Route.MO);
            s = apply(s, 0, new Move(0, 0, null)).newState(); // 5 → 20 → 21 → 22(방)
            assertThat(p(s, 0, 0).node()).isEqualTo(22);
            assertThat(p(s, 0, 0).route()).isEqualTo(Route.BANG);
            s = apply(s, 0, new Move(0, 0, null)).newState();
            assertThat(p(s, 0, 0).node()).isEqualTo(27);
        }

        @Test
        void passing_bang_on_the_mo_shortcut_keeps_going_to_jjimo() {
            YutMadangState s = results(at(solo2(), 0, 0, Route.MO, 6), YutResult.GEOL);
            s = apply(s, 0, new Move(0, 0, null)).newState(); // 20 → 21, 22, 23
            assertThat(p(s, 0, 0).node()).isEqualTo(23);
        }

        @Test
        void passing_mo_without_stopping_stays_on_the_outer_road() {
            YutMadangState s = results(at(solo2(), 0, 0, 4), YutResult.GAE);
            s = apply(s, 0, new Move(0, 0, null)).newState();
            assertThat(p(s, 0, 0).node()).isEqualTo(6);
        }

        @Test
        void back_do_onto_mo_also_stands_on_the_shortcut() {
            YutMadangState s = noBok(results(at(solo2(), 0, 0, 6), YutResult.BACK_DO, YutResult.DO));
            s = apply(s, 0, new Move(0, 0, null)).newState();
            s = apply(s, 0, new Move(0, 0, null)).newState();
            assertThat(p(s, 0, 0).node()).isEqualTo(20);
        }

        @Test
        void own_pieces_stack_and_move_together() {
            YutMadangState s = results(at(solo2(), 0, 0, 3), YutResult.GEOL, YutResult.DO);
            s = apply(s, 0, new Move(1, 0, null)).newState();
            assertThat(p(s, 0, 1).node()).isEqualTo(3);
            s = apply(s, 0, new Move(0, 0, null)).newState();
            assertThat(p(s, 0, 0).node()).isEqualTo(4);
            assertThat(p(s, 0, 1).node()).isEqualTo(4);
        }

        @Test
        void back_do_with_nothing_on_board_is_discarded_and_the_turn_passes() {
            YutMadangState s = solo2();
            var r = apply(s, 0, YutMadangAction.Throw.plain(), BACK);
            assertThat(r.events()).anyMatch(e -> e instanceof YutMadangEvent.ResultDiscarded);
            assertThat(r.newState().turn().seat()).isEqualTo(1);
        }

        @Test
        void yut_and_mo_throw_again_and_moving_waits_for_the_last_throw() {
            YutMadangState s = solo2();
            s = apply(s, 0, YutMadangAction.Throw.plain(), YUT).newState();
            assertThat(s.turn().throwsLeft()).isEqualTo(1);
            rejected(s, 0, new Move(0, 0, null), RejectionReason.MUST_THROW);
            s = apply(s, 0, YutMadangAction.Throw.plain(), GAE).newState();
            assertThat(s.turn().results()).containsExactly(YutResult.YUT, YutResult.GAE);
        }
    }

    @Nested
    class Capture {

        @Test
        void capture_sends_home_and_grants_a_throw_before_more_moves() {
            YutMadangState s = results(at(at(solo2(), 1, 0, 6), 0, 0, 4), YutResult.GAE, YutResult.DO);
            s = apply(s, 0, new Move(0, 0, null)).newState();
            assertThat(p(s, 1, 0).home()).isTrue();
            assertThat(s.turn().throwsLeft()).isEqualTo(1);
            rejected(s, 0, new Move(0, 0, null), RejectionReason.MUST_THROW);
        }

        @Test
        void charmed_stacks_are_not_captured_and_stand_together() {
            YutMadangState c = results(piece(solo2(), 1, 0, Piece.at(new com.mirboard.domain.game.yutmadang.board.Position(Route.OUTER, 7)).withCharm(1)),
                    YutResult.DO);
            c = at(c, 0, 0, 6);
            c = apply(c, 0, new Move(0, 0, null)).newState();
            assertThat(p(c, 1, 0).node()).isEqualTo(7);
        }

        @Test
        void a_third_side_landing_on_a_shared_node_captures_both_for_one_extra_throw() {
            YutMadangState s = results(playing(Mode.SOLO, 3, 0), YutResult.DO);
            s = at(at(at(s, 1, 0, 7), 2, 0, 7), 0, 0, 6);
            var r = apply(s, 0, new Move(0, 0, null));
            assertThat(p(r.newState(), 1, 0).home()).isTrue();
            assertThat(p(r.newState(), 2, 0).home()).isTrue();
            assertThat(r.newState().turn().throwsLeft()).isEqualTo(1);
        }

        @Test
        void charm_spreads_to_a_stack_formed_by_stacking() {
            YutMadangState s = piece(solo2(), 0, 0, Piece.at(new com.mirboard.domain.game.yutmadang.board.Position(Route.OUTER, 3)).withCharm(0));
            s = results(s, YutResult.GEOL);
            s = apply(s, 0, new Move(1, 0, null)).newState(); // 새 말이 걸에 업힘 → 차례 넘어감(좌석 1)
            s = results(at(s, 1, 0, 1), YutResult.GAE);
            s = apply(s, 1, new Move(0, 0, null)).newState();
            assertThat(p(s, 0, 0).node()).isEqualTo(3);
            assertThat(p(s, 0, 1).node()).isEqualTo(3);
        }

        @Test
        void aengmagi_returns_the_captured_stack_to_do_and_is_revealed() {
            YutMadangState s = hand(results(at(at(solo2(), 1, 0, 5), 0, 0, 3), YutResult.GAE), 1, Card.AENGMAGI);
            var r = apply(s, 0, new Move(0, 0, null));
            assertThat(p(r.newState(), 1, 0).node()).isEqualTo(1);
            assertThat(r.newState().seat(1).hand()).isEmpty();
            assertThat(r.events()).anyMatch(e -> e instanceof YutMadangEvent.CardDiscarded d && d.card() == Card.AENGMAGI);
        }
    }

    @Nested
    class Cards {

        @Test
        void deowipalgi_hands_the_last_result_to_the_next_live_seat() {
            YutMadangState s = hand(results(out(playing(Mode.SOLO, 3, 0), 1), YutResult.DO), 0, Card.DEOWIPALGI);
            s = at(s, 0, 0, 2);
            s = apply(s, 0, UseCard.plain(Card.DEOWIPALGI), GAE).newState();
            assertThat(s.handover().toSeat()).isEqualTo(2);
            assertThat(s.handover().result()).isEqualTo(YutResult.DO);
            assertThat(s.turn().results()).containsExactly(YutResult.GAE);
            s = apply(s, 0, new Move(0, 0, null)).newState();
            assertThat(s.turn().seat()).isEqualTo(2);
            var r = apply(s, 2, YutMadangAction.Throw.plain(), MO);
            assertThat(r.events()).anyMatch(e -> e instanceof YutMadangEvent.YutThrown t && t.forced() && t.result() == YutResult.DO);
        }

        @Test
        void ogokbap_offers_two_results_including_a_received_one() {
            YutMadangState s = hand(solo2(), 0, Card.OGOKBAP);
            s = new YutMadangState(s.mode(), s.seats(), s.sides(), s.totems(), s.phase(), 0, 0, s.turn(),
                    new com.mirboard.domain.game.yutmadang.state.Handover(0, YutResult.BACK_DO), 1, 0, null);
            s = apply(s, 0, UseCard.plain(Card.OGOKBAP)).newState();
            s = apply(s, 0, YutMadangAction.Throw.plain(), GEOL).newState();
            assertThat(s.turn().throwChoice()).containsExactly(YutResult.BACK_DO, YutResult.GEOL);
            rejected(s, 0, YutMadangAction.Throw.plain(), RejectionReason.PENDING_CHOICE);
            s = apply(s, 0, new YutMadangAction.PickThrow(1)).newState();
            assertThat(s.turn().results()).containsExactly(YutResult.GEOL);
        }

        @Test
        void jwibulnori_makes_geol_throw_again() {
            YutMadangState s = hand(solo2(), 0, Card.JWIBULNORI);
            s = apply(s, 0, UseCard.plain(Card.JWIBULNORI)).newState();
            s = apply(s, 0, YutMadangAction.Throw.plain(), GEOL).newState();
            assertThat(s.turn().throwsLeft()).isEqualTo(1);
        }

        @Test
        void pre_cards_only_before_the_first_throw_and_one_card_per_turn() {
            YutMadangState s = hand(solo2(), 0, Card.OGOKBAP, Card.JWIBULNORI);
            YutMadangState used = apply(s, 0, UseCard.plain(Card.JWIBULNORI)).newState();
            rejected(used, 0, UseCard.plain(Card.OGOKBAP), RejectionReason.CARD_ALREADY_USED);
            YutMadangState thrown = apply(s, 0, YutMadangAction.Throw.plain(), YUT).newState();
            rejected(thrown, 0, UseCard.plain(Card.OGOKBAP), RejectionReason.CARD_TIMING);
        }

        @Test
        void yeonnalligi_flies_to_the_next_turn_point_without_capturing_but_takes_the_bok_card() {
            YutMadangState s = hand(results(at(solo2(), 1, 0, 5), YutResult.DO), 0, Card.YEONNALLIGI);
            var r = apply(s, 0, new Move(0, 0, Card.YEONNALLIGI));
            assertThat(p(r.newState(), 0, 0).node()).isEqualTo(5);
            assertThat(p(r.newState(), 0, 0).route()).isEqualTo(Route.MO);
            assertThat(p(r.newState(), 1, 0).node()).isEqualTo(5);
            // D-373 — 도착 칸(복 칸)의 카드를 받는다.
            assertThat(r.events()).anyMatch(e -> e instanceof YutMadangEvent.CardOffer);
            assertThat(r.newState().turn().bokPending()).isTrue();
            // 한 차례 1번 — 이미 받았으면 없다.
            var again = apply(noBok(s), 0, new Move(0, 0, Card.YEONNALLIGI));
            assertThat(again.events()).noneMatch(e -> e instanceof YutMadangEvent.CardOffer);
            YutMadangState far = hand(results(at(solo2(), 0, 0, 12), YutResult.DO), 0, Card.YEONNALLIGI);
            rejected(far, 0, new Move(0, 0, Card.YEONNALLIGI), RejectionReason.CARD_TARGET);
        }

        @Test
        void yeonnalligi_flies_over_a_totem_but_cannot_land_on_one() {
            YutMadangState over = hand(results(totem(at(solo2(), 0, 0, 3), 4, 1), YutResult.DO), 0, Card.YEONNALLIGI);
            assertThat(p(apply(noBok(over), 0, new Move(0, 0, Card.YEONNALLIGI)).newState(), 0, 0).node()).isEqualTo(5);
            YutMadangState onto = hand(results(totem(at(solo2(), 0, 0, 3), 5, 1), YutResult.DO), 0, Card.YEONNALLIGI);
            rejected(onto, 0, new Move(0, 0, Card.YEONNALLIGI), RejectionReason.CARD_TARGET);
        }

        @Test
        void jireumgil_turns_at_every_turn_point_it_passes() {
            YutMadangState s = hand(results(at(solo2(), 0, 0, 4), YutResult.MO), 0, Card.JIREUMGIL);
            s = apply(s, 0, new Move(0, 0, Card.JIREUMGIL)).newState(); // 5(꺾음) 20 21 22(꺾음) 27
            assertThat(p(s, 0, 0).node()).isEqualTo(27);
            YutMadangState none = hand(results(at(solo2(), 0, 0, 12), YutResult.GAE), 0, Card.JIREUMGIL);
            rejected(none, 0, new Move(0, 0, Card.JIREUMGIL), RejectionReason.CARD_TARGET);
        }

        @Test
        void chammeogi_finishes_when_two_steps_short_at_most() {
            YutMadangState s = hand(results(at(solo2(), 0, 0, 16), YutResult.DO), 0, Card.CHAMMEOGI); // 나기까지 5
            rejected(s, 0, new Move(0, 0, Card.CHAMMEOGI), RejectionReason.CARD_TARGET);
            YutMadangState ok = hand(results(at(solo2(), 0, 0, 17), YutResult.DO), 0, Card.CHAMMEOGI); // 나기까지 4 ≤ 1+2? 아니
            rejected(ok, 0, new Move(0, 0, Card.CHAMMEOGI), RejectionReason.CARD_TARGET);
            YutMadangState yes = hand(results(at(solo2(), 0, 0, 18), YutResult.DO), 0, Card.CHAMMEOGI); // 나기까지 3 ≤ 3
            YutMadangState after = apply(yes, 0, new Move(0, 0, Card.CHAMMEOGI)).newState();
            assertThat(p(after, 0, 0).done()).isTrue();
        }

        @Test
        void juldarigi_pulls_two_back_but_never_behind_do() {
            YutMadangState s = hand(at(solo2(), 1, 0, 2), 0, Card.JULDARIGI);
            s = apply(s, 0, new UseCard(Card.JULDARIGI, null, null, 1, 0, null, null)).newState();
            assertThat(p(s, 1, 0).node()).isEqualTo(1);
            YutMadangState atDo = hand(at(solo2(), 1, 0, 1), 0, Card.JULDARIGI);
            rejected(atDo, 0, new UseCard(Card.JULDARIGI, null, null, 1, 0, null, null), RejectionReason.CARD_TARGET);
        }

        @Test
        void ganggangsullae_moves_every_stack_and_multiple_captures_give_one_throw() {
            YutMadangState s = hand(playing(Mode.SOLO, 3, 0), 0, Card.GANGGANGSULLAE);
            s = at(at(at(at(s, 0, 0, 3), 0, 1, 8), 1, 0, 4), 2, 0, 9);
            var r = apply(s, 0, UseCard.plain(Card.GANGGANGSULLAE));
            assertThat(p(r.newState(), 1, 0).home()).isTrue();
            assertThat(p(r.newState(), 2, 0).home()).isTrue();
            assertThat(r.newState().turn().throwsLeft()).isEqualTo(2);
        }

        @Test
        void gossaum_bigger_stack_stays_tie_does_nothing_protected_survives() {
            YutMadangState s = hand(at(at(at(solo2(), 0, 0, 3), 0, 1, 3), 1, 0, 9), 0, Card.GOSSAUM);
            s = apply(s, 0, new UseCard(Card.GOSSAUM, 0, null, null, null, null, null)).newState();
            assertThat(p(s, 1, 0).home()).isTrue();

            YutMadangState tie = hand(at(at(solo2(), 0, 0, 3), 1, 0, 9), 0, Card.GOSSAUM);
            tie = apply(tie, 0, new UseCard(Card.GOSSAUM, 0, null, null, null, null, null)).newState();
            assertThat(p(tie, 1, 0).node()).isEqualTo(9);
            assertThat(p(tie, 0, 0).node()).isEqualTo(3);

            YutMadangState lose = hand(at(at(at(solo2(), 0, 0, 3), 1, 0, 9), 1, 1, 9), 0, Card.GOSSAUM);
            lose = apply(lose, 0, new UseCard(Card.GOSSAUM, 0, null, null, null, null, null)).newState();
            assertThat(p(lose, 0, 0).home()).isTrue();
        }

        @Test
        void sumbakkokjil_hides_until_the_owner_turn_then_reappears_and_stacks() {
            YutMadangState s = hand(at(at(solo2(), 0, 0, 4), 1, 0, 2), 0, Card.SUMBAKKOKJIL);
            s = apply(s, 0, new UseCard(Card.SUMBAKKOKJIL, 0, null, null, null, null, null)).newState();
            assertThat(p(s, 0, 0).hidden()).isTrue();
            rejected(YutMadangStates.results(s, YutResult.DO), 0, new Move(0, 0, null), RejectionReason.BAD_PIECE);
            s = apply(s, 0, YutMadangAction.Throw.plain(), DO).newState(); // 숨은 말은 못 움직임 — 새 말 → 도(1)
            s = apply(s, 0, new Move(1, 0, null)).newState();
            // 좌석 1: 개(2)로 4 에 — 숨은 말은 잡히지 않는다
            s = apply(s, 1, YutMadangAction.Throw.plain(), GAE).newState();
            s = apply(s, 1, new Move(0, 0, null)).newState();
            assertThat(p(s, 0, 0).onBoard()).isTrue();
            assertThat(s.turn().seat()).isZero();
            assertThat(p(s, 0, 0).hidden()).isFalse();
        }

        @Test
        void bokjumeoni_places_on_mo_without_a_bok_card_and_throws_again() {
            YutMadangState s = hand(at(solo2(), 1, 0, 5), 0, Card.BOKJUMEONI);
            var r = apply(s, 0, UseCard.plain(Card.BOKJUMEONI));
            s = r.newState();
            assertThat(p(s, 0, 0).node()).isEqualTo(5);
            assertThat(p(s, 0, 0).route()).isEqualTo(Route.MO);
            assertThat(p(s, 1, 0).node()).isEqualTo(5); // 잡지 않고 같이 선다
            assertThat(s.turn().throwsLeft()).isEqualTo(2);
            assertThat(s.turn().bokPending()).isFalse();
            assertThat(r.events()).noneMatch(e -> e instanceof YutMadangEvent.CardOffer);
            YutMadangState blocked = hand(totem(solo2(), 5, 1), 0, Card.BOKJUMEONI);
            rejected(blocked, 0, UseCard.plain(Card.BOKJUMEONI), RejectionReason.CARD_TARGET);
        }

        @Test
        void kkachi_discards_one_random_opponent_card() {
            YutMadangState s = hand(hand(solo2(), 0, Card.KKACHI), 1, Card.BUJEOK, Card.OGOKBAP);
            var r = apply(s, 0, new UseCard(Card.KKACHI, null, null, null, null, null, 1), 1);
            assertThat(r.newState().seat(1).hand()).containsExactly(Card.BUJEOK);
            assertThat(r.events()).anyMatch(e -> e instanceof YutMadangEvent.CardDiscarded d && d.card() == Card.OGOKBAP);
        }

        @Test
        void neolttwigi_swaps_my_stack_with_an_opponent_stack_without_capturing() {
            // 내 말 2 ↔ 상대 말뭉치(둘) 지름길 위 22 — 길·index 까지 바뀐다. 내 다른 말(3)은 그대로.
            YutMadangState s = hand(at(at(at(at(solo2(), 0, 0, 2), 1, 0, Route.BANG, 8), 1, 1, Route.BANG, 8), 0, 1, 3), 0,
                    Card.NEOLTTWIGI);
            var r = apply(s, 0, new UseCard(Card.NEOLTTWIGI, 0, null, 1, 0, null, null));
            s = r.newState();
            assertThat(p(s, 0, 0).position()).isEqualTo(new com.mirboard.domain.game.yutmadang.board.Position(Route.BANG, 8));
            assertThat(p(s, 1, 0).node()).isEqualTo(2);
            assertThat(p(s, 1, 1).node()).isEqualTo(2);
            assertThat(p(s, 0, 1).node()).isEqualTo(3);
            assertThat(s.turn().throwsLeft()).isEqualTo(1); // 잡기·한 번 더 없음
            assertThat(r.events()).noneMatch(e -> e instanceof YutMadangEvent.CardOffer);
        }

        @Test
        void neolttwigi_refuses_hidden_charmed_totem_and_same_node_targets() {
            YutMadangState base = hand(at(solo2(), 0, 0, 2), 0, Card.NEOLTTWIGI);
            UseCard swap = new UseCard(Card.NEOLTTWIGI, 0, null, 1, 0, null, null);
            rejected(at(base, 1, 0, 2), 0, swap, RejectionReason.CARD_TARGET); // 같은 칸
            rejected(piece(base, 1, 0, Piece.at(new com.mirboard.domain.game.yutmadang.board.Position(Route.OUTER, 9)).withCharm(1)),
                    0, swap, RejectionReason.CARD_TARGET); // 부적
            rejected(piece(base, 1, 0, Piece.at(new com.mirboard.domain.game.yutmadang.board.Position(Route.OUTER, 9)).withHidden(1)),
                    0, swap, RejectionReason.CARD_TARGET); // 숨음
            rejected(totem(at(base, 1, 0, 9), 9, 1), 0, swap, RejectionReason.CARD_TARGET); // 상대가 제 장승 칸 위
            rejected(base, 0, swap, RejectionReason.CARD_TARGET); // 상대 말뭉치 없음
            rejected(at(base, 1, 0, 9), 0, new UseCard(Card.NEOLTTWIGI, 0, null, 0, 0, null, null), RejectionReason.CARD_TARGET);
        }

        @Test
        void jangseung_stops_opponents_just_before_it_and_lets_the_owner_side_pass() {
            // 좌석 1 의 장승이 8 — 좌석 0 의 걸(6 → 9)은 7 에서 멈춘다.
            YutMadangState s = noBok(results(totem(at(solo2(), 0, 0, 6), 8, 1), YutResult.GEOL));
            var r = apply(s, 0, new Move(0, 0, null));
            assertThat(p(r.newState(), 0, 0).node()).isEqualTo(7);
            assertThat(r.events()).anyMatch(e -> e instanceof YutMadangEvent.PieceMoved m && m.path().equals(List.of(7)));
            // 세운 편은 지나가고 설 수 있다.
            YutMadangState own = noBok(results(totem(at(playing(Mode.SOLO, 2, 1), 1, 0, 6), 8, 1), YutResult.GEOL));
            assertThat(p(apply(own, 1, new Move(0, 0, null)).newState(), 1, 0).node()).isEqualTo(9);
            YutMadangState stand = noBok(results(totem(at(playing(Mode.SOLO, 2, 1), 1, 0, 6), 8, 1), YutResult.GAE));
            assertThat(p(apply(stand, 1, new Move(0, 0, null)).newState(), 1, 0).node()).isEqualTo(8);
        }

        @Test
        void jangseung_blocks_a_stack_right_behind_it_and_a_back_do_onto_it() {
            YutMadangState front = results(totem(at(solo2(), 0, 0, 7), 8, 1), YutResult.DO, YutResult.DO);
            rejected(front, 0, new Move(0, 0, null), RejectionReason.BAD_PIECE);
            YutMadangState back = results(totem(at(solo2(), 0, 0, 9), 8, 1), YutResult.BACK_DO, YutResult.DO);
            rejected(back, 0, new Move(0, 0, null), RejectionReason.BAD_PIECE);
            // 대기 말도 장승(2)을 넘지 못해 도(1)에 선다.
            YutMadangState enter = results(totem(solo2(), 2, 1), YutResult.MO);
            assertThat(p(apply(enter, 0, new Move(0, 0, null)).newState(), 0, 0).node()).isEqualTo(1);
        }

        @Test
        void a_result_no_piece_can_use_because_of_a_totem_is_discarded() {
            YutMadangState s = solo2();
            for (int i = 1; i < 4; i++) {
                s = piece(s, 0, i, Piece.DONE);
            }
            s = totem(at(s, 0, 0, 7), 8, 1);
            var r = apply(s, 0, YutMadangAction.Throw.plain(), DO);
            assertThat(r.events()).anyMatch(e -> e instanceof YutMadangEvent.ResultDiscarded);
            assertThat(r.newState().turn().seat()).isEqualTo(1);
            // 차례 마감 자동 진행도 막힌 말을 고르지 않는다.
            YutMadangState two = totem(at(at(solo2(), 0, 0, 7), 0, 1, 3), 8, 1);
            var expired = engine.expire(two, YutRandom.scripted(DO), 60_000);
            assertThat(p(expired.newState(), 0, 0).node()).isEqualTo(7);
            assertThat(p(expired.newState(), 0, 1).node()).isEqualTo(4);
        }

        @Test
        void jangseung_needs_an_empty_node_other_than_do_and_chammeogi() {
            YutMadangState s = hand(at(solo2(), 1, 0, 6), 0, Card.JANGSEUNG);
            rejected(s, 0, new UseCard(Card.JANGSEUNG, null, null, null, null, 1, null), RejectionReason.CARD_TARGET);
            rejected(s, 0, new UseCard(Card.JANGSEUNG, null, null, null, null, 0, null), RejectionReason.CARD_TARGET);
            rejected(s, 0, new UseCard(Card.JANGSEUNG, null, null, null, null, 6, null), RejectionReason.CARD_TARGET);
            YutMadangState after = apply(s, 0, new UseCard(Card.JANGSEUNG, null, null, null, null, 7, null)).newState();
            assertThat(after.totems()).singleElement().satisfies(t -> assertThat(t.node()).isEqualTo(7));
        }

        @Test
        void jangseung_shortens_key_and_pull_and_blocks_chammeogi_and_ganggang() {
            // 지름길 열쇠: 4 → 모(꺾음) 20 — 21 장승 앞에서 멈춤.
            YutMadangState key = noBok(hand(results(totem(at(solo2(), 0, 0, 4), 21, 1), YutResult.MO), 0, Card.JIREUMGIL));
            YutMadangState k = apply(key, 0, new Move(0, 0, Card.JIREUMGIL)).newState();
            assertThat(p(k, 0, 0).node()).isEqualTo(20);
            assertThat(p(k, 0, 0).route()).isEqualTo(Route.MO);
            // 줄다리기: 끌려가는 말도 장승을 넘지 못한다 — 9 에서 8 까지만, 바로 뒤가 장승이면 못 당긴다.
            YutMadangState pull = hand(totem(at(solo2(), 1, 0, 9), 7, 0), 0, Card.JULDARIGI);
            assertThat(p(apply(pull, 0, new UseCard(Card.JULDARIGI, null, null, 1, 0, null, null)).newState(), 1, 0).node())
                    .isEqualTo(8);
            YutMadangState stuck = hand(totem(at(solo2(), 1, 0, 9), 8, 0), 0, Card.JULDARIGI);
            rejected(stuck, 0, new UseCard(Card.JULDARIGI, null, null, 1, 0, null, null), RejectionReason.CARD_TARGET);
            // 참먹이: 나는 길에 장승이 있으면 못 쓴다.
            YutMadangState cham = hand(results(totem(at(solo2(), 0, 0, 18), 19, 1), YutResult.DO), 0, Card.CHAMMEOGI);
            rejected(cham, 0, new Move(0, 0, Card.CHAMMEOGI), RejectionReason.CARD_TARGET);
            // 강강술래: 앞 칸이 장승인 말뭉치는 제자리, 모두 막히면 못 쓴다.
            YutMadangState gang = hand(totem(at(at(solo2(), 0, 0, 3), 0, 1, 7), 8, 1), 0, Card.GANGGANGSULLAE);
            YutMadangState g = apply(gang, 0, UseCard.plain(Card.GANGGANGSULLAE)).newState();
            assertThat(p(g, 0, 0).node()).isEqualTo(4);
            assertThat(p(g, 0, 1).node()).isEqualTo(7);
            YutMadangState none = hand(totem(at(solo2(), 0, 1, 7), 8, 1), 0, Card.GANGGANGSULLAE);
            rejected(none, 0, UseCard.plain(Card.GANGGANGSULLAE), RejectionReason.CARD_TARGET);
        }

        @Test
        void jangseung_lasts_until_the_owner_next_next_turn() {
            YutMadangState s = hand(solo2(), 0, Card.JANGSEUNG);
            s = apply(s, 0, new UseCard(Card.JANGSEUNG, null, null, null, null, 12, null)).newState();
            s = apply(s, 0, YutMadangAction.Throw.plain(), DO).newState(); // 좌석 0: 도(1)
            s = apply(s, 0, new Move(0, 0, null)).newState();
            s = apply(s, 1, YutMadangAction.Throw.plain(), GAE).newState(); // 좌석 1: 개(2)
            s = apply(s, 1, new Move(0, 0, null)).newState(); // 좌석 0 의 다음 차례 — 1 남음
            assertThat(s.totems()).singleElement().satisfies(t -> assertThat(t.turnsLeft()).isEqualTo(1));
            s = apply(s, 0, YutMadangAction.Throw.plain(), GEOL).newState(); // 1 → 4
            s = apply(s, 0, new Move(0, 0, null)).newState();
            s = apply(s, 1, YutMadangAction.Throw.plain(), DO).newState(); // 2 → 3
            s = apply(s, 1, new Move(0, 0, null)).newState(); // 다음다음 차례 — 치운다
            assertThat(s.totems()).isEmpty();
        }
    }

    @Nested
    class Bok {

        @Test
        void only_the_first_bok_stop_in_a_turn_offers_cards() {
            YutMadangState s = results(at(solo2(), 0, 0, 3), YutResult.GAE, YutResult.MO);
            var r = apply(s, 0, new Move(0, 0, null), 0, 0);
            assertThat(r.newState().turn().bokPending()).isTrue();
            assertThat(r.newState().seat(0).offer()).hasSize(2);
            YutMadangState after = apply(r.newState(), 0, new YutMadangAction.PickCard(null, null)).newState();
            var second = apply(after, 0, new Move(1, 0, null)); // 새 말 모 → 5
            assertThat(second.newState().turn() == null || !second.newState().turn().bokPending()).isTrue();
            assertThat(second.events()).noneMatch(e -> e instanceof YutMadangEvent.CardOffer);
        }

        @Test
        void a_full_hand_must_discard_to_take() {
            YutMadangState s = hand(results(at(solo2(), 0, 0, 3), YutResult.GAE), 0, Card.BUJEOK, Card.JANGSEUNG);
            s = apply(s, 0, new Move(0, 0, null), 0, 0).newState();
            Card offered = s.seat(0).offer().get(0);
            rejected(s, 0, new YutMadangAction.PickCard(offered, null), RejectionReason.BAD_PICK);
            var r = apply(s, 0, new YutMadangAction.PickCard(offered, Card.JANGSEUNG));
            assertThat(r.newState().seat(0).hand()).containsExactly(Card.BUJEOK, offered);
        }
    }

    @Nested
    class Ending {

        @Test
        void the_last_piece_finishing_ends_the_match_and_drops_leftover_results() {
            YutMadangState s = solo2();
            for (int i = 1; i < 4; i++) {
                s = piece(s, 0, i, Piece.DONE);
            }
            s = results(at(s, 0, 0, 19), YutResult.GAE, YutResult.MO);
            var r = apply(s, 0, new Move(0, 0, null));
            assertThat(r.newState().phase()).isEqualTo(Phase.ENDED);
            assertThat(r.newState().result().reason()).isEqualTo(EndReason.FINISHED);
            assertThat(r.newState().result().standings().get(0).seat()).isZero();
        }

        @Test
        void team_partners_move_the_same_set_of_pieces() {
            YutMadangState s = results(at(playing(Mode.TEAMS_2V2, 4, 2), 0, 0, 3), YutResult.DO);
            s = apply(s, 2, new Move(0, 0, null)).newState();
            assertThat(p(s, 0, 0).node()).isEqualTo(4);
            assertThat(s.turn().seat()).isEqualTo(3);
        }

        @Test
        void desertion_ends_two_player_and_team_matches_but_not_three_player() {
            var two = engine.desert(solo2(), 1, YutRandom.scripted(), 0);
            assertThat(two.newState().result().winnerSide()).isZero();
            var team = engine.desert(playing(Mode.TEAMS_2V2, 4, 0), 3, YutRandom.scripted(), 0);
            assertThat(team.newState().result().winnerSide()).isZero();
            var three = engine.desert(at(playing(Mode.SOLO, 3, 0), 1, 0, 5), 1, YutRandom.scripted(), 0);
            assertThat(three.newState().ended()).isFalse();
            assertThat(three.newState().side(1).get(0).home()).isTrue();
            YutMadangInvariantChecker.check(three.newState());
        }

        @Test
        void expiring_a_turn_plays_it_to_the_end() {
            YutMadangState s = solo2();
            var r = engine.expire(s, YutRandom.scripted(YUT, GAE), 60_000);
            assertThat(r.newState().turn().seat()).isEqualTo(1);
            assertThat(p(r.newState(), 0, 0).node()).isEqualTo(6);
        }
    }

    @Nested
    class Draft {

        @Test
        void everyone_picks_then_the_first_seat_starts_and_bots_wait_for_the_timer() {
            var start = engine.start(Mode.SOLO, 3, Set.of(2), 1, YutRandom.scripted(), 0);
            YutMadangState s = start.newState();
            assertThat(s.phase()).isEqualTo(Phase.DRAFT);
            assertThat(engine.pendingSeats(s)).containsExactly(0, 1);
            assertThat(engine.remainingMillis(s, 0)).hasValue(1_500);
            s = engine.apply(s, 0, new YutMadangAction.PickCard(s.seat(0).offer().get(1), null), YutRandom.scripted(), 0).newState();
            s = engine.expire(s, YutRandom.scripted(), 1_500).newState();
            assertThat(s.seat(2).hand()).hasSize(1);
            assertThat(engine.remainingMillis(s, 1_500)).hasValue(18_500);
            s = engine.expire(s, YutRandom.scripted(), 20_000).newState();
            assertThat(s.phase()).isEqualTo(Phase.PLAYING);
            assertThat(s.turn().seat()).isEqualTo(1);
            assertThat(s.seats()).allMatch(x -> x.hand().size() == 1 && x.offer().isEmpty());
        }

        @Test
        void the_public_view_shows_hand_counts_and_groups_only() throws Exception {
            YutMadangState s = hand(hand(solo2(), 0, Card.AENGMAGI), 1, Card.GOSSAUM);
            String json = new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(engine.publicView(s, 0));
            for (Card c : List.of(Card.AENGMAGI, Card.GOSSAUM)) {
                assertThat(json).doesNotContain(c.name());
            }
            // D-379 — 갈래는 공개(이름은 비공개)
            var seats = engine.publicView(s, 0).seats();
            assertThat(seats.get(0).handGroups()).containsExactly(Card.Group.GUARD);
            assertThat(seats.get(1).handGroups()).containsExactly(Card.Group.COMEBACK);
            assertThat(engine.privateView(s, 0).hand()).containsExactly(Card.AENGMAGI);
        }

        @Test
        void hand_groups_are_sorted_so_the_hand_order_does_not_leak() {
            assertThat(Card.groupsOf(List.of(Card.GOSSAUM, Card.OGOKBAP)))
                    .containsExactly(Card.Group.THROW, Card.Group.COMEBACK);
            assertThat(Card.groupsOf(List.of(Card.OGOKBAP, Card.GOSSAUM)))
                    .containsExactly(Card.Group.THROW, Card.Group.COMEBACK);
        }

        @Test
        void the_draft_pick_shows_the_group_but_not_the_card() throws Exception {
            var start = engine.start(Mode.SOLO, 2, Set.of(), 0, YutRandom.scripted(), 0);
            YutMadangState s = start.newState();
            Card picked = s.seat(0).offer().get(0);
            var r = engine.apply(s, 0, new YutMadangAction.PickCard(picked, null), YutRandom.scripted(), 0);
            var drafted = r.events().stream().filter(e -> e instanceof YutMadangEvent.DraftPicked).findFirst().orElseThrow();
            assertThat(((YutMadangEvent.DraftPicked) drafted).handGroups()).containsExactly(picked.group());
            String json = new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(drafted);
            for (Card c : Card.values()) {
                assertThat(json).doesNotContain(c.name());
            }
        }
    }
}
