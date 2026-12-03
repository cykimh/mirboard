package com.mirboard.infra.ws;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import com.mirboard.domain.game.core.FakeGameDefinition;
import com.mirboard.domain.game.core.GameEngine;
import com.mirboard.domain.game.core.GameNotFoundException;
import com.mirboard.domain.game.core.GameRegistry;
import com.mirboard.domain.game.core.GameStatus;
import com.mirboard.domain.lobby.room.Room;
import com.mirboard.domain.lobby.room.RoomStatus;
import com.mirboard.domain.lobby.room.TeamPolicy;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * D-364 — 공개 상태는 새 방·시작만 막는다. 진행 중인 방의 엔진(액션·resync·봇·타이머·'나가기'가 모두 이 길)은 상태와 상관없이
 * 받아야 판이 끝까지 간다 — 예전엔 {@code require} 가 DISABLED 에서 던져 진행 중인 판이 방 해시 TTL(6시간)까지 얼었다.
 */
class GameEngineProviderStatusTest {

    private final GameEngine engine = mock(GameEngine.class);
    private final GameEngineProvider provider = new GameEngineProvider(new GameRegistry(List.of(
            new FakeGameDefinition("OPEN", "열린 게임", GameStatus.AVAILABLE, engine),
            new FakeGameDefinition("SOON", "준비 중 게임", GameStatus.COMING_SOON, engine),
            new FakeGameDefinition("OFF", "꺼진 게임", GameStatus.DISABLED, engine))));

    private static Room inGame(String gameType) {
        return new Room("r1", "방", gameType, 1L, RoomStatus.IN_GAME, 2, 2, List.of(1L, 2L), Set.of(),
                TeamPolicy.SEQUENTIAL, 0L, false, List.of(), 1000, 0, 0, Set.of());
    }

    @ParameterizedTest
    @ValueSource(strings = {"OPEN", "SOON", "OFF"})
    @DisplayName("등록된 게임이면 공개 상태와 상관없이(DISABLED 포함) 진행 중인 방이 엔진을 받는다")
    void registered_games_get_their_engine_whatever_the_status(String gameType) {
        assertThat(provider.forRoom(inGame(gameType))).isSameAs(engine);
    }

    @Test
    @DisplayName("등록되지 않은 게임은 GAME_NOT_AVAILABLE(GameNotFoundException)")
    void unknown_game_is_not_found() {
        assertThatThrownBy(() -> provider.forRoom(inGame("NOPE"))).isInstanceOf(GameNotFoundException.class);
    }
}
