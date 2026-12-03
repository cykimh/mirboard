package com.mirboard.domain.game.yutmadang;

import static org.assertj.core.api.Assertions.assertThat;

import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.card.CardDealer;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import org.junit.jupiter.api.Test;

/** 룰 §8.1 — 가중치 뽑기·서로 다른 종류·꼴찌 카드. */
class CardDealerTest {

    @Test
    void offers_are_distinct_and_the_underdog_card_needs_an_underdog() {
        CardDealer dealer = new CardDealer();
        YutRandom r = YutRandom.from(new Random(1));
        Map<Card, Integer> seen = new EnumMap<>(Card.class);
        for (int i = 0; i < 20_000; i++) {
            List<Card> offer = dealer.offer(r, 3, false);
            assertThat(offer).hasSize(3).doesNotHaveDuplicates().doesNotContain(Card.BOKJUMEONI);
            offer.forEach(c -> seen.merge(c, 1, Integer::sum));
        }
        assertThat(seen).hasSize(15);
        assertThat(seen.get(Card.OGOKBAP)).isGreaterThan(seen.get(Card.GOSSAUM) * 2);
        boolean pouch = false;
        for (int i = 0; i < 2_000 && !pouch; i++) {
            pouch = dealer.offer(r, 2, true).contains(Card.BOKJUMEONI);
        }
        assertThat(pouch).isTrue();
    }
}
