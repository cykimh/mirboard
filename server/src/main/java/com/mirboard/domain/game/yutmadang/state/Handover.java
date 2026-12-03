package com.mirboard.domain.game.yutmadang.state;

import com.mirboard.domain.game.yutmadang.yut.YutResult;

/** 더위팔기 떠넘김 — {@code toSeat} 의 다음 차례 첫 던지기 결과가 {@code result} 로 정해진다. */
public record Handover(int toSeat, YutResult result) {
}
