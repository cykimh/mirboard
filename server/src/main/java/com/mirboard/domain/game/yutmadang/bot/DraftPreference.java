package com.mirboard.domain.game.yutmadang.bot;

import com.mirboard.domain.game.yutmadang.card.Card;
import java.util.Comparator;
import java.util.List;

/** 봇이 카드를 고르는 순서(시작 고르기·복 칸) — 앞일수록 좋다고 본다. 시뮬레이션 뒤 다듬는다. */
public final class DraftPreference {

    public static final List<Card> ORDER = List.of(
            Card.BOKJUMEONI, Card.CHAMMEOGI, Card.GANGGANGSULLAE, Card.OGOKBAP, Card.GOSSAUM, Card.JULDARIGI,
            Card.YEONNALLIGI, Card.AENGMAGI, Card.JIREUMGIL, Card.BUJEOK, Card.JWIBULNORI, Card.DEOWIPALGI,
            Card.KKACHI, Card.NEOLTTWIGI, Card.SUMBAKKOKJIL, Card.JANGSEUNG);

    private DraftPreference() {
    }

    public static int rank(Card c) {
        return ORDER.indexOf(c);
    }

    public static Card pick(List<Card> offer) {
        return offer.stream().min(Comparator.comparingInt(DraftPreference::rank)).orElseThrow();
    }
}
