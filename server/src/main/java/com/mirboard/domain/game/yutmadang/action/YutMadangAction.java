package com.mirboard.domain.game.yutmadang.action;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import com.mirboard.domain.game.core.GameAction;
import com.mirboard.domain.game.yutmadang.card.Card;

/**
 * 윷마당 액션 sealed 계층 — 클라가 보낼 수 있는 것 전부(`docs/rules-yutmadang.md` §12.2).
 *
 * <p>차례 마감 자동 진행은 여기 없다 — 엔진의 {@code expire} 가 이 액션들을 서버 안에서 만들어 쓴다(포트 ⑦).
 */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "@action")
@JsonSubTypes({
        @JsonSubTypes.Type(value = YutMadangAction.PickCard.class, name = "PICK_CARD"),
        @JsonSubTypes.Type(value = YutMadangAction.Throw.class, name = "THROW"),
        @JsonSubTypes.Type(value = YutMadangAction.PickThrow.class, name = "PICK_THROW"),
        @JsonSubTypes.Type(value = YutMadangAction.Move.class, name = "MOVE"),
        @JsonSubTypes.Type(value = YutMadangAction.UseCard.class, name = "USE_CARD"),
        @JsonSubTypes.Type(value = YutMadangAction.Shake.class, name = "SHAKE")
})
public sealed interface YutMadangAction extends GameAction
        permits YutMadangAction.PickCard, YutMadangAction.Throw, YutMadangAction.PickThrow, YutMadangAction.Move,
        YutMadangAction.UseCard, YutMadangAction.Shake {

    /**
     * 제시된 카드 고르기 — 시작 고르기(3장 중 1, null 불가)·복 칸(2장 중 1, null = 안 받기).
     *
     * @param discard 손이 찼을 때 버릴 카드(복 칸만)
     */
    record PickCard(Card card, Card discard) implements YutMadangAction {
    }

    /**
     * 던지기(D-381 — 힘 게이지).
     *
     * @param power 뗄 때의 힘 0~1. 클라가 고른 값이라 서버는 진짜인지 확인하지 않고 {@link #normalizedPower()} 로 범위만 맞춘다
     */
    record Throw(Double power) implements YutMadangAction {

        /** 봇이 던지는 힘 — 맞춤 8%, 낙 없음. */
        public static final double BOT_POWER = 0.8;

        /** 힘 없는 던지기(차례 마감 자동 던지기·폴백·예전 클라) — 지금까지의 공평한 가락. */
        public static Throw plain() {
            return new Throw(null);
        }

        public static Throw withPower(double power) {
            return new Throw(power);
        }

        /** 없음·NaN → 0, [0,1] 로 자른다. */
        public double normalizedPower() {
            return normalize(power);
        }

        public static double normalize(Double power) {
            if (power == null || power.isNaN()) {
                return 0;
            }
            return Math.max(0, Math.min(1, power));
        }
    }

    /** 오곡밥 두 결과 중 하나(0·1). */
    record PickThrow(int index) implements YutMadangAction {
    }

    /**
     * 결과 하나를 말 하나에 쓰기.
     *
     * @param piece  내 편 말 번호 — 대기 말이면 그 말 하나, 판 위 말이면 그 칸의 말뭉치 전체
     * @param result 쓸 결과의 자리(지금 남은 결과 목록의 index)
     * @param card   이 이동에 붙이는 카드(연날리기·지름길 열쇠·참먹이), 없으면 null
     */
    record Move(int piece, int result, Card card) implements YutMadangAction {
    }

    /**
     * 카드 쓰기(이동에 붙이지 않는 카드). 대상은 카드마다(§9):
     * 널뛰기 {@code piece}(내 말뭉치)+{@code targetSide}+{@code targetPiece}(상대 말뭉치, D-373) · 부적·숨바꼭질·고싸움 {@code piece} ·
     * 줄다리기 {@code targetSide}+{@code targetPiece} · 장승 {@code node} · 까치 소식 {@code targetSeat}. 나머지는 대상 없음.
     * {@code piece2} 는 지금 쓰는 카드가 없다(예전 널뛰기 — 프로토콜 호환으로 남겨 둔 칸, 보내도 무시).
     */
    record UseCard(Card card, Integer piece, Integer piece2, Integer targetSide, Integer targetPiece, Integer node,
                   Integer targetSeat) implements YutMadangAction {

        public static UseCard plain(Card card) {
            return new UseCard(card, null, null, null, null, null, null);
        }
    }

    /**
     * 윷 흔들기 미리보기 입력(포트 ⑧) — <b>액션이 아니다</b>. {@code /preview} 로만 오고 {@code /action} 으로 오면 거절한다.
     *
     * @param n 보낸 쪽이 프레임마다 올리는 번호(1 ~ 2^53−1). 서버는 그대로 실어 보내고 받는 쪽이 낡은 프레임을 버린다
     */
    record Shake(boolean shaking, long n) implements YutMadangAction {

        public static final long MAX_N = 9_007_199_254_740_991L;

        public boolean validNumber() {
            return n >= 1 && n <= MAX_N;
        }
    }
}
