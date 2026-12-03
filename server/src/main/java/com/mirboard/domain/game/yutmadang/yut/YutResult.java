package com.mirboard.domain.game.yutmadang.yut;

/** 윷 결과 여섯 (`docs/rules-yutmadang.md` §2). */
public enum YutResult {
    BACK_DO(-1),
    DO(1),
    GAE(2),
    GEOL(3),
    YUT(4),
    MO(5);

    private final int steps;

    YutResult(int steps) {
        this.steps = steps;
    }

    /** 걸음 — 빽도는 −1. */
    public int steps() {
        return steps;
    }

    /** 윷·모 — 한 번 더. */
    public boolean bonus() {
        return this == YUT || this == MO;
    }

    public boolean forward() {
        return steps > 0;
    }

    /** 가락 모양 → 결과. 비트 i = 가락 i 가 젖혀짐(배가 위). 가락 0 이 빽도 표시. */
    public static YutResult ofSticks(int mask) {
        if (mask < 0 || mask > 15) {
            throw new IllegalArgumentException("sticks " + mask);
        }
        int flat = Integer.bitCount(mask);
        return switch (flat) {
            case 0 -> MO;
            case 1 -> (mask & 1) != 0 ? BACK_DO : DO;
            case 2 -> GAE;
            case 3 -> GEOL;
            default -> YUT;
        };
    }

    /** 이 결과의 대표 가락 모양(떠넘긴 결과·화면용). */
    public int representativeSticks() {
        return switch (this) {
            case BACK_DO -> 0b0001;
            case DO -> 0b0010;
            case GAE -> 0b0011;
            case GEOL -> 0b0111;
            case YUT -> 0b1111;
            case MO -> 0;
        };
    }
}
