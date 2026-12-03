package com.mirboard.domain.game.yutmadang.action;

/** 액션 거절 사유 (`docs/rules-yutmadang.md` §5.6). 이름이 그대로 STOMP {@code ERROR} 의 {@code code}. */
public enum RejectionReason {
    MATCH_OVER,
    NOT_YOUR_TURN,
    WRONG_PHASE,
    PENDING_CHOICE,
    NO_CHOICE,
    MUST_THROW,
    NO_THROW_LEFT,
    BAD_RESULT,
    BAD_PIECE,
    BAD_PICK,
    CARD_NOT_IN_HAND,
    CARD_TIMING,
    CARD_ALREADY_USED,
    CARD_TARGET,
    INVALID_ACTION
}
