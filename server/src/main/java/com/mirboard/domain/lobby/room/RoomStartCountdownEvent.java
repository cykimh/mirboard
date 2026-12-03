package com.mirboard.domain.lobby.room;

/**
 * D-333 — 방장이 대기실에서 [N명으로 시작]을 눌렀다: 방 안의 모두가 {@code seconds} 초 카운트다운을 본다. 상태는 없다 — 시작 자체는
 * 카운트다운이 끝나면 방장 화면이 보내는 {@code /start} 가 한다(그 사이 누가 나가면 그때의 인원·규칙으로 시작하거나 거절된다).
 * 로컬 발행만(D-116).
 */
public record RoomStartCountdownEvent(String roomId, int seconds) {
}
