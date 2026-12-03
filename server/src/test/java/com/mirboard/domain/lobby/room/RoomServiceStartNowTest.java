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
import com.mirboard.domain.game.core.GameStartingEvent;
import com.mirboard.domain.lobby.auth.BotUserRegistry;
import com.mirboard.infra.metrics.MirboardMetrics;
import java.time.Clock;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

/**
 * D-136·D-143 — 친구와 하기 대기실의 방장 시작(준비·정원 미만 조건 없음)(저장소는 모의 — Docker 불필요). 정원을 현재 인원으로 줄이고 시작하는 것은
 * {@code room_start_now.lua} 한 번이고(통합 테스트가 본다), 서비스는 방장 확인·게임 최소 인원 전달·결과 코드 해석·기존 시작 절차
 * ({@code onGameStart} — 좌석 섞기·{@link GameStartingEvent})를 맡는다.
 */
class RoomServiceStartNowTest {

    private static final String ROOM_ID = "r1";
    private static final long HOST = 1L;

    private final RoomRepository repository = mock(RoomRepository.class);
    private final GameRegistry games = mock(GameRegistry.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private final RoomService service = new RoomService(repository, games, Clock.systemUTC(), events,
            mock(MirboardMetrics.class), mock(BotUserRegistry.class));

    private static Room room(RoomStatus status, int capacity, Long... players) {
        List<Long> ids = List.of(players);
        return new Room(ROOM_ID, "방", "ONE_CARD", HOST, status, capacity, ids.size(), ids, Set.of(),
                TeamPolicy.SEQUENTIAL, 0L, false, List.of(), 1000, 0, 0, Set.of());
    }

    @BeforeEach
    void oneCardNeedsTwo() {
        GameDefinition def = mock(GameDefinition.class);
        when(def.minPlayers()).thenReturn(2);
        when(def.playersToStart(org.mockito.ArgumentMatchers.any())).thenCallRealMethod(); // D-176 기본 = minPlayers
        when(games.require("ONE_CARD")).thenReturn(def);
        when(games.find("ONE_CARD")).thenReturn(Optional.of(def)); // D-364 — 시작 뒤 옵션 계산은 find(공개 상태는 Lua 전에 봤다)
    }

    @Test
    @DisplayName("성공하면 줄어든 정원의 방으로 기존 시작 절차를 밟는다 — 메타 갱신과 GameStartingEvent(지금 인원)")
    void starts_with_current_players() {
        when(repository.findById(ROOM_ID)).thenReturn(
                Optional.of(room(RoomStatus.WAITING, 4, HOST, 10L, 11L)),
                Optional.of(room(RoomStatus.IN_GAME, 3, HOST, 10L, 11L)));
        when(repository.startNow(ROOM_ID, HOST, 2)).thenReturn(1);

        Room started = service.startNow(ROOM_ID, HOST);

        assertThat(started.status()).isEqualTo(RoomStatus.IN_GAME);
        assertThat(started.capacity()).isEqualTo(3);
        ArgumentCaptor<Object> published = ArgumentCaptor.forClass(Object.class);
        verify(events, org.mockito.Mockito.atLeast(2)).publishEvent(published.capture());
        assertThat(published.getAllValues()).anySatisfy(e -> assertThat(e).isInstanceOf(RoomChangedEvent.class));
        assertThat(published.getAllValues())
                .filteredOn(GameStartingEvent.class::isInstance)
                .singleElement()
                .satisfies(e -> assertThat(((GameStartingEvent) e).playerIds()).containsExactly(HOST, 10L, 11L));
    }

    /** 발행된 이벤트를 순서대로 — 시작 알림(RoomChangedEvent)이 GameStartingEvent 뒤에 오는지 본다(D-329). */
    private List<Object> publishedInOrder() {
        ArgumentCaptor<Object> published = ArgumentCaptor.forClass(Object.class);
        verify(events, org.mockito.Mockito.atLeastOnce()).publishEvent(published.capture());
        return published.getAllValues();
    }

    @Test
    @DisplayName("D-329 — IN_GAME 알림(RoomChangedEvent)은 GameStartingEvent(판 상태 저장) 뒤에 한 번만 — 알림을 보고 부른 resync 가 404 가 되지 않게")
    void start_now_announces_in_game_after_state_is_created() {
        when(repository.findById(ROOM_ID)).thenReturn(
                Optional.of(room(RoomStatus.WAITING, 4, HOST, 10L, 11L)),
                Optional.of(room(RoomStatus.IN_GAME, 3, HOST, 10L, 11L)));
        when(repository.startNow(ROOM_ID, HOST, 2)).thenReturn(1);

        service.startNow(ROOM_ID, HOST);

        List<Object> published = publishedInOrder();
        assertThat(published).filteredOn(RoomChangedEvent.class::isInstance).hasSize(1);
        int starting = indexOf(published, GameStartingEvent.class);
        int announced = indexOf(published, RoomChangedEvent.class);
        assertThat(starting).isNotNegative();
        assertThat(announced).isGreaterThan(starting);
        assertThat(((RoomChangedEvent) published.get(announced)).currentState().status()).isEqualTo(RoomStatus.IN_GAME);
    }

    @Test
    @DisplayName("D-329 — 전원 준비로 시작하는 길(room_ready.lua)도 IN_GAME 알림은 GameStartingEvent 뒤에")
    void ready_start_announces_in_game_after_state_is_created() {
        when(repository.findById(ROOM_ID)).thenReturn(
                Optional.of(room(RoomStatus.WAITING, 3, HOST, 10L, 11L)),
                Optional.of(room(RoomStatus.IN_GAME, 3, HOST, 10L, 11L)));
        when(repository.setReady(ROOM_ID, HOST, true)).thenReturn(1);

        service.setReady(ROOM_ID, HOST, true);

        List<Object> published = publishedInOrder();
        assertThat(published).filteredOn(RoomChangedEvent.class::isInstance).hasSize(1);
        assertThat(indexOf(published, RoomChangedEvent.class)).isGreaterThan(indexOf(published, GameStartingEvent.class));
    }

    @Test
    @DisplayName("D-329 — 시작하지 않은 준비 토글은 예전처럼 메타 갱신만")
    void ready_toggle_without_start_only_announces() {
        when(repository.findById(ROOM_ID)).thenReturn(Optional.of(room(RoomStatus.WAITING, 3, HOST, 10L)));
        when(repository.setReady(ROOM_ID, HOST, true)).thenReturn(0);

        service.setReady(ROOM_ID, HOST, true);

        assertThat(publishedInOrder()).singleElement().isInstanceOf(RoomChangedEvent.class);
    }

    @Test
    @DisplayName("D-364 — 라운드 시작기가 던지면 방을 FINISHED 로 돌리고(room_finish) 그 상태로 한 번 알린 뒤 예외를 다시 던진다")
    void listener_failure_finishes_the_room() {
        when(repository.findById(ROOM_ID)).thenReturn(
                Optional.of(room(RoomStatus.WAITING, 4, HOST, 10L)),
                Optional.of(room(RoomStatus.IN_GAME, 2, HOST, 10L)),
                Optional.of(room(RoomStatus.FINISHED, 2, HOST, 10L)));
        when(repository.startNow(ROOM_ID, HOST, 2)).thenReturn(1);
        org.mockito.Mockito.doThrow(new IllegalStateException("starter failed"))
                .when(events).publishEvent(any(GameStartingEvent.class));

        assertThatThrownBy(() -> service.startNow(ROOM_ID, HOST)).hasMessage("starter failed");

        verify(repository).markFinished(org.mockito.ArgumentMatchers.eq(ROOM_ID), anyLong());
        assertThat(publishedInOrder()).filteredOn(RoomChangedEvent.class::isInstance).singleElement()
                .satisfies(e -> assertThat(((RoomChangedEvent) e).currentState().status()).isEqualTo(RoomStatus.FINISHED));
    }

    @Test
    @DisplayName("D-364 — 전원 준비로 시작하는 길(room_ready.lua)도 시작기가 던지면 FINISHED 로 정리한다")
    void ready_start_listener_failure_finishes_the_room() {
        when(repository.findById(ROOM_ID)).thenReturn(
                Optional.of(room(RoomStatus.WAITING, 3, HOST, 10L, 11L)),
                Optional.of(room(RoomStatus.IN_GAME, 3, HOST, 10L, 11L)),
                Optional.of(room(RoomStatus.FINISHED, 3, HOST, 10L, 11L)));
        when(repository.setReady(ROOM_ID, HOST, true)).thenReturn(1);
        org.mockito.Mockito.doThrow(new IllegalStateException("starter failed"))
                .when(events).publishEvent(any(GameStartingEvent.class));

        assertThatThrownBy(() -> service.setReady(ROOM_ID, HOST, true)).hasMessage("starter failed");

        verify(repository).markFinished(org.mockito.ArgumentMatchers.eq(ROOM_ID), anyLong());
        assertThat(publishedInOrder()).filteredOn(RoomChangedEvent.class::isInstance).singleElement()
                .satisfies(e -> assertThat(((RoomChangedEvent) e).currentState().status()).isEqualTo(RoomStatus.FINISHED));
    }

    @Test
    @DisplayName("D-364 — 정리(room_finish)마저 실패해도 시작기의 예외가 올라가고 알림은 한 번 낸다")
    void finish_failure_keeps_the_original_exception() {
        when(repository.findById(ROOM_ID)).thenReturn(
                Optional.of(room(RoomStatus.WAITING, 4, HOST, 10L)),
                Optional.of(room(RoomStatus.IN_GAME, 2, HOST, 10L)));
        when(repository.startNow(ROOM_ID, HOST, 2)).thenReturn(1);
        org.mockito.Mockito.doThrow(new IllegalStateException("starter failed"))
                .when(events).publishEvent(any(GameStartingEvent.class));
        org.mockito.Mockito.doThrow(new IllegalStateException("redis down"))
                .when(repository).markFinished(anyString(), anyLong());

        assertThatThrownBy(() -> service.startNow(ROOM_ID, HOST))
                .hasMessage("starter failed")
                .satisfies(e -> assertThat(e.getSuppressed()).extracting(Throwable::getMessage).containsExactly("redis down"));
        assertThat(publishedInOrder()).filteredOn(RoomChangedEvent.class::isInstance).hasSize(1);
    }

    @Test
    @DisplayName("D-364 — 판 상태를 저장한 뒤 뒷단(봇 예약·턴 재무장·칩 방송)이 던지면 판을 살린다 — FINISHED 로 돌리지 않고 IN_GAME 으로 알린다")
    void failure_after_state_saved_keeps_the_match() {
        when(repository.findById(ROOM_ID)).thenReturn(
                Optional.of(room(RoomStatus.WAITING, 4, HOST, 10L)),
                Optional.of(room(RoomStatus.IN_GAME, 2, HOST, 10L)));
        when(repository.startNow(ROOM_ID, HOST, 2)).thenReturn(1);
        com.mirboard.domain.game.core.GameEngine engine = mock(com.mirboard.domain.game.core.GameEngine.class);
        when(engine.loadState()).thenReturn(Optional.of(mock(com.mirboard.domain.game.core.GameState.class)));
        when(games.find("ONE_CARD").orElseThrow().newEngine(any())).thenReturn(engine);
        org.mockito.Mockito.doThrow(new IllegalStateException("rearm failed"))
                .when(events).publishEvent(any(GameStartingEvent.class));

        Room started = service.startNow(ROOM_ID, HOST);

        assertThat(started.status()).isEqualTo(RoomStatus.IN_GAME);
        verify(repository, never()).markFinished(anyString(), anyLong());
        assertThat(publishedInOrder()).filteredOn(RoomChangedEvent.class::isInstance).singleElement()
                .satisfies(e -> assertThat(((RoomChangedEvent) e).currentState().status()).isEqualTo(RoomStatus.IN_GAME));
    }

    private static int indexOf(List<Object> published, Class<?> type) {
        for (int i = 0; i < published.size(); i++) {
            if (type.isInstance(published.get(i))) {
                return i;
            }
        }
        return -1;
    }

    @Test
    @DisplayName("방장이 아니면 NOT_HOST — 저장소를 건드리지 않는다")
    void non_host_is_refused() {
        when(repository.findById(ROOM_ID)).thenReturn(Optional.of(room(RoomStatus.WAITING, 4, HOST, 10L)));

        assertThatThrownBy(() -> service.startNow(ROOM_ID, 10L)).isInstanceOf(NotHostException.class);
        verify(repository, never()).startNow(anyString(), anyLong(), anyInt());
    }

    @Test
    @DisplayName("최소 인원 미만(-4)이면 NOT_ENOUGH_PLAYERS — 최소 인원을 싣는다")
    void below_minimum() {
        when(repository.findById(ROOM_ID)).thenReturn(Optional.of(room(RoomStatus.WAITING, 4, HOST)));
        when(repository.startNow(ROOM_ID, HOST, 2)).thenReturn(-4);

        assertThatThrownBy(() -> service.startNow(ROOM_ID, HOST))
                .isInstanceOfSatisfying(NotEnoughPlayersException.class, e -> assertThat(e.minPlayers()).isEqualTo(2));
        verify(events, never()).publishEvent(any(GameStartingEvent.class));
    }

    @Test
    @DisplayName("이미 시작했으면(-2) GAME_ALREADY_STARTED")
    void already_started() {
        when(repository.findById(ROOM_ID)).thenReturn(Optional.of(room(RoomStatus.WAITING, 4, HOST, 10L)));
        when(repository.startNow(ROOM_ID, HOST, 2)).thenReturn(-2);

        assertThatThrownBy(() -> service.startNow(ROOM_ID, HOST)).isInstanceOf(GameAlreadyStartedException.class);
    }
}
