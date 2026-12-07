package com.mirboard.infra.bot;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.after;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import com.mirboard.domain.game.core.GameAction;
import com.mirboard.domain.game.core.GameActionRejectedException;
import com.mirboard.domain.game.core.GameEngine;
import com.mirboard.domain.game.core.GameState;
import com.mirboard.domain.lobby.auth.BotUserRegistry;
import com.mirboard.domain.lobby.room.Room;
import com.mirboard.domain.lobby.room.RoomService;
import com.mirboard.domain.lobby.room.RoomStatus;
import com.mirboard.domain.lobby.room.TeamPolicy;
import com.mirboard.infra.ws.GameEngineProvider;
import com.mirboard.infra.ws.GameEventBroadcaster;
import com.mirboard.infra.ws.MatchProgressService;
import com.mirboard.infra.ws.RoomActionLock;
import com.mirboard.testsupport.LogCapture;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

/**
 * D-130 — 봇 루프는 이 인스턴스에서 방마다 몇 개가 살아 있는지 센다. 진행 킥({@link GameProgressKick})은 resync·구독마다
 * 불리므로, 살아 있는 루프가 있는데도 하나 더 걸면 두 루프가 번갈아 락을 잡아 봇이 지연 없이 연달아 둔다. 그래서 킥은
 * {@link BotScheduler#scheduleBotsIfIdle} 로만 건다. 루프가 "봇이 기다리지 않음"으로 끝나는 것은 그런 겹친 루프·사람
 * 차례 인계마다 일어나는 정상 경로라 DEBUG 로 남긴다(예전 WARN 은 봇 방 사람 차례마다 Sentry breadcrumb 을 채웠다).
 */
class BotSchedulerTest {

    private static final String ROOM = "r1";

    private final RoomService roomService = mock(RoomService.class);
    private final GameEngineProvider engines = mock(GameEngineProvider.class);
    private final RoomActionLock lock = mock(RoomActionLock.class);
    private final GameEngine engine = mock(GameEngine.class);
    private final GameState state = mock(GameState.class);

    private BotScheduler scheduler(long botDelayMillis) {
        return new BotScheduler(roomService, engines, mock(GameEventBroadcaster.class), lock,
                mock(MatchProgressService.class), mock(BotUserRegistry.class), mock(TurnTimeoutScheduler.class),
                1L, botDelayMillis);
    }

    /** 봇(좌석 1)이 있는 진행 중 방인데 지금은 사람(좌석 0) 차례 — 루프는 지연 뒤 락을 잡고 할 일 없이 끝난다. */
    private void humanTurnInABotRoom() {
        when(roomService.getRoom(ROOM)).thenReturn(new Room(ROOM, "방", "ANY", 10L, RoomStatus.IN_GAME, 2, 2,
                List.of(10L, 20L), Set.of(), TeamPolicy.SEQUENTIAL, 0L, true, List.of(1), 1000, 0, 0, Set.of()));
        when(engines.forRoom(any())).thenReturn(engine);
        when(engine.loadState()).thenReturn(Optional.of(state));
        when(engine.pendingSeats(state)).thenReturn(List.of(0));
        when(engine.phaseName(state)).thenReturn("PLAYING");
    }

    @Test
    void the_idle_entry_starts_no_second_loop_while_one_is_alive() {
        humanTurnInABotRoom();
        when(lock.tryAcquire(ROOM)).thenReturn(true);
        BotScheduler bots = scheduler(300);

        bots.scheduleBots(ROOM); // 300ms 지연 중인 살아 있는 루프

        assertThat(bots.scheduleBotsIfIdle(ROOM)).as("살아 있는 루프 위에 겹쳐 걸지 않는다").isFalse();
        verify(lock, timeout(2_000)).release(ROOM);
        // 첫 루프가 끝나면 다시 걸 수 있고, 그렇게 건 루프도 살아 있는 루프로 센다.
        await().atMost(Duration.ofSeconds(2)).until(() -> bots.scheduleBotsIfIdle(ROOM));
        assertThat(bots.scheduleBotsIfIdle(ROOM)).isFalse();
    }

    /**
     * 락 경합으로 잠시 뒤 다시 도는 토막도 같은 루프다 — 그 사이에 킥이 하나 더 걸면 안 된다. 재시도 토막이 락에 들어온
     * 시점(첫 토막은 50ms + 지연 전에 이미 끝났다)에 붙잡고 단언해야 재시도 토막을 세는지 가려진다 — 첫 토막이 살아 있는
     * 동안 단언하면 계수를 지워도 통과한다(사전 리뷰 M-1).
     */
    @Test
    void only_the_retry_segment_is_alive_and_still_blocks_a_second_loop() throws Exception {
        humanTurnInABotRoom();
        CountDownLatch retrying = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger attempts = new AtomicInteger();
        when(lock.tryAcquire(ROOM)).thenAnswer(i -> {
            if (attempts.incrementAndGet() == 1) {
                return false; // 첫 토막 → 재시도 토막을 걸고 끝난다
            }
            retrying.countDown(); // 재시도 토막이 50ms + 지연 뒤 여기 왔다 — 첫 토막은 끝난 지 오래다
            release.await(5, TimeUnit.SECONDS);
            return true;
        });
        BotScheduler bots = scheduler(20);

        bots.scheduleBots(ROOM);
        assertThat(retrying.await(2, TimeUnit.SECONDS)).isTrue();
        try {
            assertThat(bots.scheduleBotsIfIdle(ROOM)).as("재시도 토막만 살아 있어도 겹쳐 걸지 않는다").isFalse();
        } finally {
            release.countDown();
        }
        verify(lock, timeout(2_000)).release(ROOM);
    }

    /**
     * 토막이 예외로 끝나도(예: 방을 읽는 순간 Redis 가 순단했다) 센 몫을 돌려줘야 한다. 정상 종료 때만 덜면 그 방의
     * {@link BotScheduler#scheduleBotsIfIdle} 가 재기동 전까지 늘 false 라 진행 킥이 다시 죽는다 — C-I1 이 돌아온다.
     */
    @Test
    void a_segment_that_ends_with_an_exception_still_returns_its_share() {
        humanTurnInABotRoom();
        Room room = roomService.getRoom(ROOM);
        // 첫 방 조회만 순단한다 — 그 뒤 걸리는 루프(아래 await)는 정상으로 끝난다.
        when(roomService.getRoom(ROOM)).thenThrow(new IllegalStateException("simulated redis blip")).thenReturn(room);
        when(lock.tryAcquire(ROOM)).thenReturn(true);
        BotScheduler bots = scheduler(0);

        bots.scheduleBots(ROOM);

        // 루프 스레드에서 새는 예외가 이 시나리오의 전제다 — Awaitility 가 기본으로 다른 스레드의 미처리 예외를 테스트 실패로 올리지 않게.
        await().dontCatchUncaughtExceptions().atMost(Duration.ofSeconds(2)).until(() -> bots.scheduleBotsIfIdle(ROOM));
    }

    /**
     * D-131 — 봇 수 뒤의 재무장도 컨트롤러·탈주 계속과 같은 규칙이다: 던져도(Redis 순간 장애) 잡아 ERROR 로 남기고 루프를
     * 이어 간다. 봇 수는 이미 저장·방송됐다 — 예외가 바깥 catch 로 빠지면 재귀가 돌지 않아, 다음 차례가 봇인 방이 다음
     * resync·구독 킥까지 멈췄다(최종 리뷰 F-server-1).
     */
    @Test
    void a_failed_rearm_after_a_bot_move_keeps_the_loop_going() {
        GameAction action = mock(GameAction.class);
        TurnTimeoutScheduler turnTimeout = mock(TurnTimeoutScheduler.class);
        doThrow(new IllegalStateException("simulated blip on ZADD deadlines:turn"))
                .when(turnTimeout).onTurnAdvanced(ROOM);
        humanTurnInABotRoom();
        // 첫 토막은 봇(좌석 1) 차례 — 수를 둔다. 이어지는 토막은 사람 차례라 할 일 없이 끝난다.
        when(engine.pendingSeats(state)).thenReturn(List.of(1), List.of(0));
        when(engine.botAction(eq(state), eq(1), any())).thenReturn(action);
        when(engine.apply(state, 1, action)).thenReturn(new GameEngine.Result(state, List.of()));
        when(lock.tryAcquire(ROOM)).thenReturn(true);
        BotScheduler bots = new BotScheduler(roomService, engines, mock(GameEventBroadcaster.class), lock,
                mock(MatchProgressService.class), mock(BotUserRegistry.class), turnTimeout, 1L, 0);

        try (LogCapture logs = LogCapture.of(BotScheduler.class)) {
            bots.scheduleBots(ROOM);

            // 재귀가 이어졌다 — 다음 토막이 상태를 다시 읽고 락을 다시 잡았다 풀었다.
            verify(engine, timeout(2_000).times(2)).loadState();
            verify(lock, timeout(2_000).times(2)).release(ROOM);
            verify(engine, times(1)).apply(state, 1, action);
            assertThat(logs.messages(Level.ERROR)).anyMatch(m -> m.contains("Turn rearm after bot action failed"));
            assertThat(logs.messages(Level.ERROR)).noneMatch(m -> m.contains("BotScheduler error in room"));
        }
    }

    @Test
    void a_loop_ending_on_a_human_turn_is_a_debug_line_not_a_warning() {
        humanTurnInABotRoom();
        when(lock.tryAcquire(ROOM)).thenReturn(true);

        try (LogCapture logs = LogCapture.of(BotScheduler.class)) {
            scheduler(0).scheduleBots(ROOM);
            verify(lock, timeout(2_000)).release(ROOM);

            await().atMost(Duration.ofSeconds(2)).until(() -> logs.events().stream()
                    .anyMatch(e -> e.getFormattedMessage().contains("no pending bot action")));
            assertThat(logs.events())
                    .filteredOn(e -> e.getFormattedMessage().contains("no pending bot action"))
                    .extracting(ILoggingEvent::getLevel)
                    .containsOnly(Level.DEBUG);
            assertThat(logs.messages(Level.WARN)).isEmpty();
        }
    }

    // ---------- D-365 — 봇 수가 예외·거절이면 포트 폴백을 한 번 ----------

    private final GameAction botMove = mock(GameAction.class);
    private final GameAction fallback = mock(GameAction.class);

    /** 첫 토막은 봇(좌석 1) 차례, 그 뒤는 사람 차례 — 폴백 수 뒤 재귀가 이어지는지 본다. */
    private void botTurnThenHumanTurn() {
        humanTurnInABotRoom();
        when(engine.pendingSeats(state)).thenReturn(List.of(1), List.of(0));
        when(lock.tryAcquire(ROOM)).thenReturn(true);
    }

    /** 봇 차례가 끝나지 않는 방 — 폴백까지 실패하면 루프가 멈추는지(다시 돌지 않는지) 본다. */
    private void botTurnForever() {
        humanTurnInABotRoom();
        when(engine.pendingSeats(state)).thenReturn(List.of(1));
        when(lock.tryAcquire(ROOM)).thenReturn(true);
    }

    private static GameActionRejectedException rejected() {
        return new GameActionRejectedException("NOT_ALLOWED", "simulated rejection");
    }

    @Test
    void a_throwing_bot_policy_gets_one_fallback_move_and_the_loop_goes_on() {
        botTurnThenHumanTurn();
        when(engine.botAction(eq(state), eq(1), any())).thenThrow(new IllegalStateException("policy bug"));
        when(engine.botFallbackAction(state, 1)).thenReturn(fallback);
        when(engine.apply(state, 1, fallback)).thenReturn(new GameEngine.Result(state, List.of()));

        try (LogCapture logs = LogCapture.of(BotScheduler.class)) {
            scheduler(0).scheduleBots(ROOM);

            // 폴백 수가 저장·진행된 뒤 재귀가 이어졌다 — 다음 토막이 상태를 다시 읽고 락을 다시 잡았다 풀었다.
            verify(engine, timeout(2_000).times(2)).loadState();
            verify(lock, timeout(2_000).times(2)).release(ROOM);
            verify(engine, times(1)).apply(state, 1, fallback);
            verify(engine, times(1)).saveState(state);
            assertThat(logs.messages(Level.ERROR)).anyMatch(m -> m.contains("trying the fallback once"));
            assertThat(logs.messages(Level.ERROR)).noneMatch(m -> m.contains("BotScheduler error in room"));
        }
    }

    @Test
    void a_rejected_bot_move_gets_one_fallback_move() {
        botTurnThenHumanTurn();
        when(engine.botAction(eq(state), eq(1), any())).thenReturn(botMove);
        when(engine.apply(state, 1, botMove)).thenThrow(rejected());
        when(engine.botFallbackAction(state, 1)).thenReturn(fallback);
        when(engine.apply(state, 1, fallback)).thenReturn(new GameEngine.Result(state, List.of()));

        try (LogCapture logs = LogCapture.of(BotScheduler.class)) {
            scheduler(0).scheduleBots(ROOM);

            verify(engine, timeout(2_000).times(2)).loadState();
            verify(engine, times(1)).apply(state, 1, botMove);
            verify(engine, times(1)).apply(state, 1, fallback);
            verify(engine, times(1)).saveState(state);
            assertThat(logs.messages(Level.ERROR)).anyMatch(m -> m.contains("trying the fallback once"));
        }
    }

    @Test
    void when_the_fallback_is_rejected_too_the_loop_stops_with_an_error() {
        botTurnForever();
        when(engine.botAction(eq(state), eq(1), any())).thenReturn(botMove);
        when(engine.apply(state, 1, botMove)).thenThrow(rejected());
        when(engine.botFallbackAction(state, 1)).thenReturn(fallback);
        when(engine.apply(state, 1, fallback)).thenThrow(rejected());

        try (LogCapture logs = LogCapture.of(BotScheduler.class)) {
            scheduler(0).scheduleBots(ROOM);

            verify(lock, timeout(2_000)).release(ROOM);
            // 멈춘다 — 같은 상태로 다시 돌지 않는다(예전엔 거절 뒤 재귀해 같은 거절을 루프 상한까지 되풀이했다).
            verify(engine, after(300).times(1)).loadState();
            verify(engine, times(1)).apply(state, 1, botMove);
            verify(engine, times(1)).apply(state, 1, fallback);
            verify(engine, never()).saveState(any());
            assertThat(logs.messages(Level.ERROR)).anyMatch(m -> m.contains("fallback failed too"));
        }
    }

    @Test
    void without_a_fallback_the_loop_stops_with_an_error() {
        botTurnForever();
        when(engine.botAction(eq(state), eq(1), any())).thenThrow(new IllegalStateException("policy bug"));
        when(engine.botFallbackAction(state, 1)).thenReturn(null);

        try (LogCapture logs = LogCapture.of(BotScheduler.class)) {
            scheduler(0).scheduleBots(ROOM);

            verify(lock, timeout(2_000)).release(ROOM);
            verify(engine, after(300).times(1)).loadState();
            verify(engine, never()).apply(any(), anyInt(), any());
            assertThat(logs.messages(Level.ERROR)).anyMatch(m -> m.contains("no fallback"));
        }
    }

    @Test
    void a_throwing_fallback_stops_the_loop_with_an_error() {
        botTurnForever();
        when(engine.botAction(eq(state), eq(1), any())).thenThrow(new IllegalStateException("policy bug"));
        when(engine.botFallbackAction(state, 1)).thenThrow(new IllegalStateException("fallback bug"));

        try (LogCapture logs = LogCapture.of(BotScheduler.class)) {
            scheduler(0).scheduleBots(ROOM);

            verify(lock, timeout(2_000)).release(ROOM);
            verify(engine, after(300).times(1)).loadState();
            verify(engine, never()).apply(any(), anyInt(), any());
            assertThat(logs.messages(Level.ERROR)).anyMatch(m -> m.contains("fallback failed too"));
        }
    }

    @Test
    void a_good_bot_move_never_asks_for_the_fallback() {
        botTurnThenHumanTurn();
        when(engine.botAction(eq(state), eq(1), any())).thenReturn(botMove);
        when(engine.apply(state, 1, botMove)).thenReturn(new GameEngine.Result(state, List.of()));

        try (LogCapture logs = LogCapture.of(BotScheduler.class)) {
            scheduler(0).scheduleBots(ROOM);

            verify(engine, timeout(2_000).times(2)).loadState();
            verify(lock, timeout(2_000).times(2)).release(ROOM);
            verify(engine, times(1)).apply(state, 1, botMove);
            verify(engine, never()).botFallbackAction(any(), anyInt());
            assertThat(logs.messages(Level.ERROR)).isEmpty();
        }
    }
}
