package com.mirboard.domain.game.yutmadang.event;

import com.fasterxml.jackson.annotation.JsonAutoDetect;
import com.fasterxml.jackson.annotation.JsonAutoDetect.Visibility;
import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import com.mirboard.domain.game.core.GameEvent;
import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.state.Handover;
import com.mirboard.domain.game.yutmadang.state.MatchResult;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.util.List;

/**
 * 윷마당 엔진 이벤트 sealed 계층 (`docs/rules-yutmadang.md` §12.3).
 *
 * <p>공개 이벤트는 순번을 쓰고 payload 는 결과값이다(판 스냅샷 {@link BoardView}, 남은 결과 목록 등) — 두 번 적용해도 같고 하나가
 * 빠져도 다음 이벤트가 맞춘다. 비공개({@link CardOffer}·{@link HandUpdated})와 미리보기({@link YutShaking})는 순번을 쓰지 않는다(D-126).
 *
 * <p>{@code isGetterVisibility=NONE}: core {@code GameEvent.isPrivate()} 가 JSON 에 새지 않게.
 */
@JsonAutoDetect(isGetterVisibility = Visibility.NONE)
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "@event")
@JsonSubTypes({
        @JsonSubTypes.Type(value = YutMadangEvent.DraftPicked.class, name = "DRAFT_PICKED"),
        @JsonSubTypes.Type(value = YutMadangEvent.TurnStarted.class, name = "TURN_STARTED"),
        @JsonSubTypes.Type(value = YutMadangEvent.YutThrown.class, name = "YUT_THROWN"),
        @JsonSubTypes.Type(value = YutMadangEvent.YutNak.class, name = "YUT_NAK"),
        @JsonSubTypes.Type(value = YutMadangEvent.ThrowsOffered.class, name = "THROWS_OFFERED"),
        @JsonSubTypes.Type(value = YutMadangEvent.ThrowChosen.class, name = "THROW_CHOSEN"),
        @JsonSubTypes.Type(value = YutMadangEvent.PieceMoved.class, name = "PIECE_MOVED"),
        @JsonSubTypes.Type(value = YutMadangEvent.ResultDiscarded.class, name = "RESULT_DISCARDED"),
        @JsonSubTypes.Type(value = YutMadangEvent.CardUsed.class, name = "CARD_USED"),
        @JsonSubTypes.Type(value = YutMadangEvent.CardGained.class, name = "CARD_GAINED"),
        @JsonSubTypes.Type(value = YutMadangEvent.CardDiscarded.class, name = "CARD_DISCARDED"),
        @JsonSubTypes.Type(value = YutMadangEvent.SeatOut.class, name = "SEAT_OUT"),
        @JsonSubTypes.Type(value = YutMadangEvent.MatchEnded.class, name = "MATCH_ENDED"),
        @JsonSubTypes.Type(value = YutMadangEvent.CardOffer.class, name = "CARD_OFFER"),
        @JsonSubTypes.Type(value = YutMadangEvent.HandUpdated.class, name = "HAND_UPDATED"),
        @JsonSubTypes.Type(value = YutMadangEvent.YutShaking.class, name = "YUT_SHAKING"),
        @JsonSubTypes.Type(value = YutMadangEvent.TurnOptions.class, name = "TURN_OPTIONS"),
        @JsonSubTypes.Type(value = YutMadangEvent.CardOptions.class, name = "CARD_OPTIONS")
})
public sealed interface YutMadangEvent extends GameEvent
        permits YutMadangEvent.DraftPicked, YutMadangEvent.TurnStarted, YutMadangEvent.YutThrown, YutMadangEvent.YutNak,
        YutMadangEvent.ThrowsOffered, YutMadangEvent.ThrowChosen, YutMadangEvent.PieceMoved,
        YutMadangEvent.ResultDiscarded, YutMadangEvent.CardUsed, YutMadangEvent.CardGained,
        YutMadangEvent.CardDiscarded, YutMadangEvent.SeatOut, YutMadangEvent.MatchEnded,
        YutMadangEvent.CardOffer, YutMadangEvent.HandUpdated, YutMadangEvent.YutShaking, YutMadangEvent.TurnOptions,
        YutMadangEvent.CardOptions {

    @Override
    default String envelopeType() {
        return switch (this) {
            case DraftPicked __ -> "DRAFT_PICKED";
            case TurnStarted __ -> "TURN_STARTED";
            case YutThrown __ -> "YUT_THROWN";
            case YutNak __ -> "YUT_NAK";
            case ThrowsOffered __ -> "THROWS_OFFERED";
            case ThrowChosen __ -> "THROW_CHOSEN";
            case PieceMoved __ -> "PIECE_MOVED";
            case ResultDiscarded __ -> "RESULT_DISCARDED";
            case CardUsed __ -> "CARD_USED";
            case CardGained __ -> "CARD_GAINED";
            case CardDiscarded __ -> "CARD_DISCARDED";
            case SeatOut __ -> "SEAT_OUT";
            case MatchEnded __ -> "MATCH_ENDED";
            case CardOffer __ -> "CARD_OFFER";
            case HandUpdated __ -> "HAND_UPDATED";
            case YutShaking __ -> "YUT_SHAKING";
            case TurnOptions __ -> "TURN_OPTIONS";
            case CardOptions __ -> "CARD_OPTIONS";
        };
    }

    @Override
    default int privateSeat() {
        return switch (this) {
            case CardOffer e -> e.seat();
            case HandUpdated e -> e.seat();
            case CardOptions e -> e.seat();
            default -> -1;
        };
    }

    @Override
    default boolean sequenced() {
        return !isPrivate() && !(this instanceof YutShaking);
    }

    /**
     * 시작 카드를 골랐다(무엇인지는 비공개).
     *
     * @param handGroups 그 좌석 손의 갈래(D-379 — 이름은 비공개, 갈래 순서로 정렬)
     */
    record DraftPicked(int seat, List<Card.Group> handGroups) implements YutMadangEvent {
        public DraftPicked {
            handGroups = handGroups == null ? List.of() : List.copyOf(handGroups);
        }
    }

    /**
     * 차례 시작 — 그 좌석의 부적·숨김·장승 만료가 반영된 판.
     *
     * @param turnSeconds 차례 전체 제한(초), 0 = 끔
     * @param handover    이 좌석이 받을 떠넘김(있으면)
     */
    record TurnStarted(int seat, int turnNo, int turnSeconds, BoardView board, Handover handover) implements YutMadangEvent {
    }

    /**
     * 던짐.
     *
     * @param sticks     가락 모양(비트 i = 가락 i 젖혀짐, 가락 0 이 빽도 표시)
     * @param forced     떠넘겨 받은 결과
     * @param throwsLeft 던진 뒤 남은 던지기
     * @param results    던진 뒤 남은 결과 목록
     * @param power      정규화한 던지기 힘 0~1(D-381 — 화면 연출용. 떠넘겨 받은 결과에도 보낸 힘 그대로, 자동 던지기는 0)
     */
    record YutThrown(int seat, int sticks, YutResult result, boolean forced, int throwsLeft, List<YutResult> results,
                     double power) implements YutMadangEvent {
    }

    /**
     * 낙(D-381) — 가락이 멍석 밖으로 나가 이 던지기는 없던 것. 결과 없이 던지기 하나를 잃는다.
     *
     * @param power      정규화한 던지기 힘(낙은 0.8 넘게만 난다)
     * @param throwsLeft 낙 뒤 남은 던지기
     * @param results    남은 결과 목록(그대로 — 비었고 던질 것도 없으면 바로 뒤에 다음 {@link TurnStarted})
     */
    record YutNak(int seat, double power, int throwsLeft, List<YutResult> results) implements YutMadangEvent {
    }

    /**
     * 오곡밥 — 두 결과가 나왔다(고르는 중).
     *
     * @param power 정규화한 던지기 힘(D-381 — 맞춤은 두 결과 각각에, 낙은 없다)
     */
    record ThrowsOffered(int seat, List<Integer> sticks, List<YutResult> results, double power) implements YutMadangEvent {
    }

    /** 오곡밥 고르기 끝. */
    record ThrowChosen(int seat, int index, YutResult result, int throwsLeft, List<YutResult> results)
            implements YutMadangEvent {
    }

    /**
     * 말이 움직였다(윷 결과로 — 붙인 카드 포함).
     *
     * @param pieces   함께 움직인 말 번호
     * @param path     지난 칸(도착 포함). 났으면 마지막은 참먹이 앞까지
     * @param to       도착 칸, 났으면 −1
     * @param captured 잡은 편 → 말 번호 쌍 목록 {@code [side, piece]}
     * @param warded   잡혔지만 액막이로 도 칸으로 간 편
     * @param bok      복 칸 카드가 제시됐다(고르는 중)
     * @param handCount  옮긴 좌석의 손 장수(붙인 카드가 빠진 뒤, D-379)
     * @param handGroups 옮긴 좌석 손의 갈래(D-379 — 정렬)
     */
    record PieceMoved(int seat, int side, List<Integer> pieces, YutResult result, Card card, List<Integer> path, int to,
                      List<List<Integer>> captured, List<Integer> warded, boolean bok, int throwsLeft,
                      List<YutResult> results, BoardView board, int handCount, List<Card.Group> handGroups)
            implements YutMadangEvent {
        public PieceMoved {
            handGroups = handGroups == null ? List.of() : List.copyOf(handGroups);
        }
    }

    /** 쓸 말이 없는 결과를 버렸다(§5.5). */
    record ResultDiscarded(int seat, YutResult result, List<YutResult> results) implements YutMadangEvent {
    }

    /**
     * 카드를 썼다(이동에 붙이지 않는 카드). 효과별 칸은 쓰인 것만 채운다.
     *
     * @param targetSeat 까치 소식 대상
     * @param node       장승 칸
     * @param handover   더위팔기 떠넘김
     * @param rethrow    더위팔기로 다시 던진 결과·가락
     * @param sentHome   고싸움·잡기로 대기로 간 편 → 말 {@code [side, piece]}
     * @param seatHandGroups 좌석마다 손의 갈래({@code handCounts} 와 같은 자리, D-379 — 정렬)
     */
    record CardUsed(int seat, Card card, Integer targetSeat, Integer node, Handover handover, YutResult rethrow,
                    Integer rethrowSticks, List<List<Integer>> sentHome, List<Integer> warded, int throwsLeft,
                    List<YutResult> results, BoardView board, List<Integer> handCounts,
                    List<List<Card.Group>> seatHandGroups) implements YutMadangEvent {
        public CardUsed {
            seatHandGroups = seatHandGroups == null ? List.of() : List.copyOf(seatHandGroups);
        }
    }

    /**
     * 복 칸 고르기 끝 — {@code took} 이면 한 장 받았다(이름은 비공개, 갈래는 {@code handGroups} 로 공개 — D-379), 아니면 안 받았다.
     */
    record CardGained(int seat, int handCount, boolean took, List<Card.Group> handGroups) implements YutMadangEvent {
        public CardGained {
            handGroups = handGroups == null ? List.of() : List.copyOf(handGroups);
        }
    }

    /** 카드가 버려졌다 — 공개. {@code handGroups} = 버린 뒤 그 좌석 손의 갈래(D-379 — 정렬). */
    record CardDiscarded(int seat, Card card, Reason reason, int handCount, List<Card.Group> handGroups)
            implements YutMadangEvent {

        public CardDiscarded {
            handGroups = handGroups == null ? List.of() : List.copyOf(handGroups);
        }

        public enum Reason {
            /** 손이 차서 바꿈. */
            FULL_HAND,
            /** 까치 소식. */
            MAGPIE,
            /** 액막이가 저절로 쓰임. */
            WARD
        }
    }

    /** 좌석이 빠졌다(탈주). */
    record SeatOut(int seat, BoardView board) implements YutMadangEvent {
    }

    record MatchEnded(MatchResult result) implements YutMadangEvent {
    }

    /** 비공개 — 제시된 카드. */
    record CardOffer(int seat, List<Card> options) implements YutMadangEvent {
    }

    /** 비공개 — 내 손 전체. */
    record HandUpdated(int seat, List<Card> hand) implements YutMadangEvent {
    }

    /**
     * D-350 — 차례인 사람이 지금 할 수 있는 이동(카드 없이, 서버 계산 — 클라는 길을 계산하지 않는다). 차례 중 상태가 바뀌는 전이마다 맨 끝에 낸다.
     * 공개 뷰의 {@code moves} 와 같은 값.
     */
    record TurnOptions(int seat, int turnNo, List<com.mirboard.domain.game.yutmadang.state.MoveOption> moves)
            implements YutMadangEvent {
    }

    /** D-350 — 비공개: 차례인 사람이 지금 쓸 수 있는 카드(붙이는 이동·대상). 비공개 뷰의 {@code cardMoves}·{@code cardUses} 와 같은 값. */
    record CardOptions(int seat, List<com.mirboard.domain.game.yutmadang.state.MoveOption> cardMoves,
                       List<com.mirboard.domain.game.yutmadang.action.YutMadangAction.UseCard> cardUses)
            implements YutMadangEvent {
    }

    /** 미리보기 — 흔드는 중(공개·순번 없음). */
    record YutShaking(int seat, boolean shaking, long n) implements YutMadangEvent {
    }
}
