package com.mirboard.infra.ws;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.mirboard.domain.game.core.GameDefinition;
import com.mirboard.domain.game.core.RoomOption;
import com.mirboard.domain.game.tichu.TichuGameDefinition;
import com.mirboard.domain.lobby.auth.BotUserRegistry;
import com.mirboard.domain.lobby.room.RoomChipStore;
import com.mirboard.domain.lobby.room.RoomService;
import com.mirboard.infra.messaging.StompPublisher;
import java.time.Clock;
import java.util.EnumSet;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * D-82·D-360 — 판돈({@link RoomOption#BETTING})은 티츄만 선언할 수 있다. 칩 정산이 티츄 매치 종료(팀 승패)에만 묶여 있어 다른 게임이
 * 선언하면 판돈을 걸고도 정산되지 않는다. 티츄를 아는 곳이 {@link RoomChipService} 뿐이라 검사도 거기서 기동 때 한다(게임 중립
 * {@code GameRegistry} 에 게임 이름을 두지 않는다).
 */
class RoomChipServiceBettingGuardTest {

    @Test
    void another_game_declaring_betting_stops_startup() {
        GameDefinition chips = game("CHIPS", EnumSet.of(RoomOption.BETTING));

        assertThatThrownBy(() -> chipService(List.of(new TichuGameDefinition(null, null, null, null), chips)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("CHIPS")
                .hasMessageContaining("BETTING");
    }

    @Test
    void tichu_with_betting_and_other_games_without_it_start() {
        GameDefinition plain = game("PLAIN", EnumSet.of(RoomOption.TEAM_MODE));

        assertThat(chipService(List.of(new TichuGameDefinition(null, null, null, null), plain))).isNotNull();
    }

    private static RoomChipService chipService(List<GameDefinition> games) {
        return new RoomChipService(mock(RoomChipStore.class), mock(RoomService.class), mock(BotUserRegistry.class),
                mock(StompPublisher.class), Clock.systemUTC(), games);
    }

    private static GameDefinition game(String id, EnumSet<RoomOption> options) {
        GameDefinition d = mock(GameDefinition.class);
        when(d.id()).thenReturn(id);
        when(d.supportedRoomOptions()).thenReturn(options);
        return d;
    }
}
