package com.mirboard.domain.game.yutmadang.state;

/** 장승 — 세운 좌석의 편이 아닌 말은 그 칸을 지나가지도 서지도 못한다(D-373). 세운 좌석의 차례가 시작될 때마다 1 줄고 0 이면 치운다. */
public record Totem(int node, int seat, int turnsLeft) {
}
