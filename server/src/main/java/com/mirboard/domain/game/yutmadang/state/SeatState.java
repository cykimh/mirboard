package com.mirboard.domain.game.yutmadang.state;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.mirboard.domain.game.yutmadang.card.Card;
import java.util.List;

/**
 * 좌석 하나. 손·제시는 비공개 — 공개 뷰에는 장수·고르는 중 여부만.
 *
 * @param offer 지금 제시된 카드(시작 3장·복 칸 2장), 없으면 빈 목록
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record SeatState(int side, boolean bot, boolean out, List<Card> hand, List<Card> offer) {

    public static final int HAND_LIMIT = 2;

    public SeatState {
        hand = hand == null ? List.of() : List.copyOf(hand);
        offer = offer == null ? List.of() : List.copyOf(offer);
    }

    public SeatState withHand(List<Card> h) {
        return new SeatState(side, bot, out, h, offer);
    }

    public SeatState withOffer(List<Card> o) {
        return new SeatState(side, bot, out, hand, o);
    }

    public SeatState asOut() {
        return new SeatState(side, bot, true, List.of(), List.of());
    }
}
