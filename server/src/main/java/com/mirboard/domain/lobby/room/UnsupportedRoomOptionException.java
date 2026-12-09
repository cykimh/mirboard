package com.mirboard.domain.lobby.room;

import com.mirboard.domain.game.core.RoomOption;

/**
 * 게임이 쓰지 않는 방 설정에 기본값 아닌 값이 왔다 (D-106).
 *
 * <p>클라가 이 옵션을 안 보내게 고쳐도 서버는 검증한다 — 클라 입력은 검증 대상이지 신뢰
 * 대상이 아니다. 조용히 무시하지 않는 이유는 그 조용함이 결함을 만들었기 때문이다(예전 판돈
 * 옵션이 스컬킹 방에서 조용히 통과해 칩 없이 봇만 금지된 방이 남았다 — 판돈은 D-386 에서 걷었다).
 */
public final class UnsupportedRoomOptionException extends RuntimeException {

    private final String gameType;
    private final RoomOption option;

    public UnsupportedRoomOptionException(String gameType, RoomOption option) {
        super("Game " + gameType + " does not support room option " + option);
        this.gameType = gameType;
        this.option = option;
    }

    public String gameType() {
        return gameType;
    }

    public RoomOption option() {
        return option;
    }
}
