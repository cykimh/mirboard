package com.mirboard.infra.ws;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mirboard.domain.game.core.GameContext;
import com.mirboard.domain.game.core.GameDefinition;
import com.mirboard.domain.game.core.GameEvent;
import com.mirboard.domain.game.core.GameRegistry;
import com.mirboard.domain.game.yutmadang.YutMadangGameEngine;
import com.mirboard.domain.game.yutmadang.board.Position;
import com.mirboard.domain.game.yutmadang.board.Route;
import com.mirboard.domain.game.yutmadang.event.YutMadangEvent;
import com.mirboard.domain.game.yutmadang.persistence.YutMadangStateStore;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.Piece;
import com.mirboard.domain.game.yutmadang.state.SeatState;
import com.mirboard.domain.game.yutmadang.state.TurnState;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.time.Clock;
import java.util.Random;
import com.mirboard.domain.lobby.auth.AuthPrincipal;
import com.mirboard.domain.lobby.room.Room;
import com.mirboard.domain.lobby.room.RoomService;
import com.mirboard.domain.lobby.room.RoomStatus;
import com.mirboard.domain.lobby.room.TeamPolicy;
import com.mirboard.infra.bot.BotScheduler;
import com.mirboard.infra.bot.TurnTimeoutScheduler;
import com.mirboard.infra.metrics.MirboardMetrics;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;

/**
 * 매치 기록기 계약 3 (D-130·D-131) — 윷마당 판을 끝내는 마지막 이동은 기록기(DB)가 실패해도 모두에게 나가고 방이 대기실로 돌아간다(D-348).
 * 실제 컨트롤러·진행 서비스·윷마당 어댑터를 묶고 저장소·브로커만 모의로 둔다.
 */
class YutMadangRecorderFailureTest {

    private static final String ROOM = "r1";

    private final RoomService roomService = mock(RoomService.class);
    private final GameEngineProvider engines = mock(GameEngineProvider.class);
    private final GameEventBroadcaster broadcaster = mock(GameEventBroadcaster.class);
    private final RoomActionLock lock = mock(RoomActionLock.class);
    private final YutMadangStateStore store = mock(YutMadangStateStore.class);
    private final GameRegistry games = mock(GameRegistry.class);
    private final AtomicReference<YutMadangState> stored = new AtomicReference<>();

    /** 좌석 0 의 말 셋은 났고 마지막 말이 날윷(19)에 — 개 하나가 남았다. */
    private static YutMadangState oneMoveFromTheEnd() {
        List<Piece> mine = List.of(Piece.at(new Position(Route.OUTER, 19)), Piece.DONE, Piece.DONE, Piece.DONE);
        List<Piece> theirs = List.of(Piece.HOME, Piece.HOME, Piece.HOME, Piece.HOME);
        TurnState turn = new TurnState(0, 9, 0, 0, List.of(YutResult.GAE), 1, false, false, false, false, false,
                List.of(), List.of(), false);
        return new YutMadangState(Mode.SOLO, List.of(new SeatState(0, false, false, List.of(), List.of()),
                new SeatState(1, false, false, List.of(), List.of())), List.of(mine, theirs), List.of(), Phase.PLAYING, 0,
                0, turn, null, 9, 0, null);
    }

    @Test
    void the_finishing_move_reaches_everyone_and_the_room_goes_back_to_waiting_even_if_recording_fails() {
        List<Long> players = List.of(10L, 30L);
        when(roomService.getRoom(ROOM)).thenReturn(new Room(ROOM, "방", "YUT_MADANG", 10L, RoomStatus.IN_GAME, 2, 2,
                players, Set.of(), TeamPolicy.SEQUENTIAL, 0L, false, List.of(), 1000, 0, Set.of()));
        when(engines.forRoom(any())).thenAnswer(i -> new YutMadangGameEngine(new GameContext(ROOM, players), store,
                Clock.systemUTC(), new Random(1), event -> {
                    throw new DataAccessResourceFailureException("simulated DB outage in YutMadangMatchRecorder");
                }));
        stored.set(oneMoveFromTheEnd());
        when(store.load(ROOM)).thenAnswer(i -> Optional.ofNullable(stored.get()));
        doAnswer(i -> {
            stored.set(i.getArgument(1));
            return null;
        }).when(store).save(eq(ROOM), any());
        when(lock.acquireForAction(ROOM)).thenReturn(true);
        when(games.require(anyString())).thenReturn(mock(GameDefinition.class));
        MirboardMetrics metrics = mock(MirboardMetrics.class);
        GameStompController controller = new GameStompController(roomService, engines, new ObjectMapper(),
                broadcaster, lock, new MatchProgressService(roomService, metrics, mock(RoomPresence.class),
                mock(WaitingLeaveGraceScheduler.class)),
                mock(BotScheduler.class), mock(TurnTimeoutScheduler.class), metrics);

        controller.onAction(ROOM, Map.of("@action", "MOVE", "piece", 0, "result", 0), new AuthPrincipal(10L, "u10"));

        assertThat(stored.get().ended()).isTrue();
        verify(broadcaster).broadcast(eq(ROOM), argThat((List<? extends GameEvent> events) ->
                events.stream().anyMatch(YutMadangEvent.PieceMoved.class::isInstance)
                        && events.getLast() instanceof YutMadangEvent.MatchEnded), eq(players));
        verify(roomService).returnToWaiting(ROOM);
    }
}
