package com.mirboard.domain.lobby.room;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.mirboard.domain.game.core.FakeGameDefinition;
import com.mirboard.domain.game.core.GameNotFoundException;
import com.mirboard.domain.game.core.GameRegistry;
import com.mirboard.domain.game.core.GameStatus;
import com.mirboard.domain.lobby.auth.BotUserRegistry;
import com.mirboard.infra.metrics.MirboardMetrics;
import java.time.Clock;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;

/**
 * D-364 — DISABLED 는 카탈로그에서 빼고 <b>새 방 만들기·시작만</b> 막는다. 시작 길(전원 준비·방장 시작·시작 카운트다운)은 Lua 전에
 * 거절하고, 이미 있는 방의 나머지 길(준비 풀기·대기실 설정·판 끝 대기실 복귀)은 그대로 둔다. 저장소는 모의, 게임 목록은 실제
 * {@link GameRegistry}(Docker 불필요).
 */
class RoomServiceDisabledGameTest {

    private static final String ROOM_ID = "r1";
    private static final long HOST = 1L;
    private static final String OFF = "OFF";

    private final RoomRepository repository = mock(RoomRepository.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private final RoomService service = new RoomService(repository,
            new GameRegistry(List.of(new FakeGameDefinition(OFF, "꺼진 게임", GameStatus.DISABLED))),
            Clock.systemUTC(), events, mock(MirboardMetrics.class), mock(BotUserRegistry.class));

    private void roomIs(RoomStatus status, Long... players) {
        List<Long> ids = List.of(players);
        when(repository.findById(ROOM_ID)).thenReturn(Optional.of(new Room(ROOM_ID, "방", OFF, HOST, status, 4,
                ids.size(), ids, Set.of(), TeamPolicy.SEQUENTIAL, 0L, false, List.of(), 1000, 0, 0, Set.of())));
    }

    @Test
    @DisplayName("준비(ready=true)는 Lua 전에 GAME_NOT_AVAILABLE — 마지막 준비가 판을 시작하지 못하게")
    void ready_is_refused_before_lua() {
        roomIs(RoomStatus.WAITING, HOST, 10L);

        assertThatThrownBy(() -> service.setReady(ROOM_ID, 10L, true)).isInstanceOf(GameNotFoundException.class);
        verify(repository, never()).setReady(anyString(), anyLong(), anyBoolean());
    }

    @Test
    @DisplayName("준비 풀기(ready=false — 대기실 끊김 D-134 도 이 길)는 막지 않는다")
    void unready_still_works() {
        roomIs(RoomStatus.WAITING, HOST, 10L);
        when(repository.setReady(ROOM_ID, 10L, false)).thenReturn(0);

        service.setReady(ROOM_ID, 10L, false);

        verify(repository).setReady(ROOM_ID, 10L, false);
    }

    @Test
    @DisplayName("방장 시작·시작 카운트다운도 Lua·알림 전에 거절")
    void start_paths_are_refused() {
        roomIs(RoomStatus.WAITING, HOST, 10L);

        assertThatThrownBy(() -> service.startNow(ROOM_ID, HOST)).isInstanceOf(GameNotFoundException.class);
        assertThatThrownBy(() -> service.announceStartCountdown(ROOM_ID, HOST)).isInstanceOf(GameNotFoundException.class);
        verify(repository, never()).startNow(anyString(), anyLong(), anyInt());
        verify(events, never()).publishEvent(any());
    }

    @Test
    @DisplayName("새 방도 만들 수 없다")
    void create_is_refused() {
        assertThatThrownBy(() -> service.createRoom(HOST, "방", OFF)).isInstanceOf(GameNotFoundException.class);
    }

    @Test
    @DisplayName("진행 중이던 판이 끝나면 대기실로 돌아간다(정원 = 게임 최대) — 예전엔 여기서 던져 방이 IN_GAME 으로 남았다")
    void finished_match_returns_to_waiting() {
        roomIs(RoomStatus.IN_GAME, HOST, 10L);
        when(repository.returnToWaiting(eq(ROOM_ID), anyInt(), anyLong())).thenReturn(0);

        service.returnToWaiting(ROOM_ID);

        verify(repository).returnToWaiting(eq(ROOM_ID), eq(4), anyLong());
    }

    @Test
    @DisplayName("대기실 설정은 막지 않는다(새 방·시작이 아니다)")
    void waiting_room_settings_still_work() {
        roomIs(RoomStatus.WAITING, HOST, 10L);
        when(repository.updateSettings(eq(ROOM_ID), anyMap())).thenReturn(1);

        Room after = service.updateSettings(ROOM_ID, HOST, new RoomSettingsUpdate(30, null, null, null, null, null, null));

        assertThat(after.roomId()).isEqualTo(ROOM_ID);
        verify(repository).updateSettings(eq(ROOM_ID), anyMap());
    }
}
