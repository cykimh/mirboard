package com.mirboard.domain.game.yutmadang.bot;

/** 봇 단계 — 방 옵션 {@code BOT_LEVEL}(쉬움·보통·어려움). */
public enum BotLevel {
    EASY, NORMAL, HARD;

    public static BotLevel parse(String v) {
        if (v == null) {
            return NORMAL;
        }
        try {
            return valueOf(v);
        } catch (IllegalArgumentException e) {
            return NORMAL;
        }
    }
}
