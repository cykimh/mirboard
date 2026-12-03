package com.mirboard.domain.game.yutmadang.action;

import com.mirboard.domain.game.core.GameActionRejectedException;

/** 포트 예외의 윷마당 구현 — 인프라는 {@code code()} 만 읽어 본인 큐로 {@code ERROR} 를 보낸다. */
public final class YutMadangActionRejectedException extends GameActionRejectedException {

    private final RejectionReason reason;

    public YutMadangActionRejectedException(RejectionReason reason) {
        super(reason.name(), "Yut Madang action rejected: " + reason);
        this.reason = reason;
    }

    public RejectionReason reason() {
        return reason;
    }
}
