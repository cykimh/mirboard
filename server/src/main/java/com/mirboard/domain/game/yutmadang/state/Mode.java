package com.mirboard.domain.game.yutmadang.state;

/** 개인전 / 2:2 팀전(편이 말 한 벌) — 방 설정 {@code TEAM_MODE}(`docs/rules-yutmadang.md` §3). */
public enum Mode {
    SOLO,
    TEAMS_2V2;

    public int sideOf(int seat) {
        return this == TEAMS_2V2 ? seat % 2 : seat;
    }

    public int sideCount(int seatCount) {
        return this == TEAMS_2V2 ? 2 : seatCount;
    }

    /** 편마다 말 수 — 2인 4 · 3~4인 3 · 2:2 편당 4 (사용자 결정, D-345). */
    public int piecesPerSide(int seatCount) {
        return this == TEAMS_2V2 || seatCount == 2 ? 4 : 3;
    }
}
