package com.mirboard.domain.game.yutmadang.bot;

import com.mirboard.domain.game.yutmadang.card.Card;
import java.util.Comparator;
import java.util.List;

/** 봇이 카드를 고르는 순서(시작 고르기·복 칸) — 앞일수록 좋다고 본다. 시뮬레이션 뒤 다듬는다. */
public final class DraftPreference {

    /**
     * D-373 — 강화한 널뛰기·연날리기·장승을 올렸다(시작 카드 실험 기준). 맨 끝 카드는 봇이 고르지 않으므로 드묾(가중치 1)인
     * 더위팔기를 둔다 — 흔한 카드가 끝이면 판에서 한 번도 안 쓰인다(예전 장승).
     */
    public static final List<Card> ORDER = List.of(
            Card.BOKJUMEONI, Card.NEOLTTWIGI, Card.CHAMMEOGI, Card.GANGGANGSULLAE, Card.OGOKBAP, Card.YEONNALLIGI,
            Card.GOSSAUM, Card.JULDARIGI, Card.JANGSEUNG, Card.AENGMAGI, Card.JIREUMGIL, Card.BUJEOK, Card.JWIBULNORI,
            Card.KKACHI, Card.SUMBAKKOKJIL, Card.DEOWIPALGI);

    private DraftPreference() {
    }

    public static int rank(Card c) {
        return ORDER.indexOf(c);
    }

    public static Card pick(List<Card> offer) {
        return offer.stream().min(Comparator.comparingInt(DraftPreference::rank)).orElseThrow();
    }
}
