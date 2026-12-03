package com.mirboard.domain.game.yutmadang.state;

/** 장승 — 그 칸에서는 아무도 잡히지 않는다. 세운 좌석의 차례가 시작될 때마다 1 줄고 0 이면 치운다. */
public record Totem(int node, int seat, int turnsLeft) {
}
