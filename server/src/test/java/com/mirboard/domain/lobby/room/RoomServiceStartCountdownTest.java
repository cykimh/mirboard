package com.mirboard.domain.lobby.room;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.mirboard.domain.game.core.GameDefinition;
import com.mirboard.domain.game.core.GameRegistry;
import com.mirboard.domain.lobby.auth.BotUserRegistry;
import com.mirboard.infra.metrics.MirboardMetrics;
import java.time.Clock;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;

/** D-333 — 대기실 시작 카운트다운: 확인만 하고 알린다(상태 무변경, 저장소는 모의 — Docker 불필요). */
class RoomServiceStartCountdownTest {

    private static final String ROOM_ID = "r1";
    private static final long HOST = 1L;

    private final RoomRepository repository = mock(RoomRepository.class);
    private final GameRegistry games = mock(GameRegistry.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private final RoomService service = new RoomService(repository, games, Clock.systemUTC(), events,
            mock(MirboardMetrics.class), mock(BotUserRegistry.class));

    private static Room room(RoomStatus status, Long... players) {
        List<Long> ids = List.of(players);
        return new Room(ROOM_ID, "방", "ONE_CARD", HOST, status, 4, ids.size(), ids, Set.of(),
                TeamPolicy.SEQUENTIAL, 0L, false, List.of(), 1000, 0, 0, Set.of());
    }

    @BeforeEach
    void oneCardNeedsTwo() {
        GameDefinition def = mock(GameDefinition.class);
        when(def.minPlayers()).thenReturn(2);
        when(def.playersToStart(any())).thenCallRealMethod();
        when(games.require("ONE_CARD")).thenReturn(def);
    }

    @Test
    void the_host_of_a_waiting_room_with_enough_players_announces_three_seconds() {
        when(repository.findById(ROOM_ID)).thenReturn(Optional.of(room(RoomStatus.WAITING, HOST, 10L)));

        service.announceStartCountdown(ROOM_ID, HOST);

        verify(events).publishEvent(new RoomStartCountdownEvent(ROOM_ID, RoomService.START_COUNTDOWN_SECONDS));
        assertThat(RoomService.START_COUNTDOWN_SECONDS).isEqualTo(3);
        verify(repository, never()).startNow(anyString(), anyLong(), anyInt());
    }

    @Test
    void the_same_refusals_as_start() {
        when(repository.findById(ROOM_ID)).thenReturn(Optional.of(room(RoomStatus.WAITING, HOST, 10L)));
        assertThatThrownBy(() -> service.announceStartCountdown(ROOM_ID, 10L)).isInstanceOf(NotHostException.class);

        when(repository.findById(ROOM_ID)).thenReturn(Optional.of(room(RoomStatus.WAITING, HOST)));
        assertThatThrownBy(() -> service.announceStartCountdown(ROOM_ID, HOST))
                .isInstanceOf(NotEnoughPlayersException.class);

        when(repository.findById(ROOM_ID)).thenReturn(Optional.of(room(RoomStatus.IN_GAME, HOST, 10L)));
        assertThatThrownBy(() -> service.announceStartCountdown(ROOM_ID, HOST))
                .isInstanceOf(GameAlreadyStartedException.class);

        verify(events, never()).publishEvent(any(Object.class));
    }
}
