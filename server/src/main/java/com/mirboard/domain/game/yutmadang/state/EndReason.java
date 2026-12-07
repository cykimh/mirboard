package com.mirboard.domain.game.yutmadang.state;

/** 끝 사유 (§13). */
public enum EndReason {
    /** 한 편의 말이 모두 났다. */
    FINISHED,
    /** 2인·2:2 에서 탈주. */
    DESERTED,
    /** 3~4인에서 한 사람만 남음. */
    LAST_STANDING
}
