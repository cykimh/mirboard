package com.mirboard.infra.bot;

import com.mirboard.domain.game.core.GameAction;
import com.mirboard.domain.game.core.GameActionRejectedException;
import com.mirboard.domain.game.core.GameEngine;
import com.mirboard.domain.game.core.GameEvent;
import com.mirboard.domain.game.core.GameState;
import com.mirboard.domain.lobby.auth.BotUserRegistry;
import com.mirboard.domain.lobby.room.Room;
import com.mirboard.domain.lobby.room.RoomNotFoundException;
import com.mirboard.domain.lobby.room.RoomService;
import com.mirboard.domain.lobby.room.RoomStatus;
import com.mirboard.infra.ws.GameEngineProvider;
import com.mirboard.infra.ws.GameEventBroadcaster;
import com.mirboard.infra.ws.MatchProgressService;
import com.mirboard.infra.ws.RoomActionLock;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Component;

/**
 * Phase 9C — 서버 사이드 봇 액션 스케줄러.
 *
 * <p>호출 트리거:
 * <ul>
 *   <li>게임 도메인의 라운드 시작 직후 (티츄: {@code TichuRoundStarter})</li>
 *   <li>{@link com.mirboard.infra.ws.GameStompController} 가 인간 액션 처리 직후</li>
 *   <li>본인이 봇 액션을 처리한 후 재귀 — 다음 봇이 있으면 이어서</li>
 * </ul>
 *
 * <p>흐름:
 * <pre>
 *   scheduleBots(roomId)  // 비동기 실행 — 가상스레드
 *     ↓
 *   lock.tryAcquire(roomId)
 *     ↓
 *   engine = engines.forRoom(room);  state = engine.loadState()
 *     ↓
 *   bot seat = engine.pendingSeats(state) ∩ room.botSeats() 의 첫 좌석
 *     ↓
 *   engine.botAction(state, seat, random) → action
 *     ↓ (null 이면 종료)
 *   engine.apply(state, seat, action) → newState + events
 *     ↓ (예외·거절이면 engine.botFallbackAction 을 한 번 — 그것도 안 되면 ERROR 후 종료, D-365)
 *   engine.saveState + matchProgress.advance + broadcaster.broadcast
 *     ↓
 *   lock.release
 *     ↓
 *   self-recurse (남은 봇 액션 있을 때까지)
 * </pre>
 *
 * <p>D-98: 게임을 모른다. "이 좌석이 지금 행동해야 하나"(과거 이 클래스 안의
 * {@code hasPendingAction} switch)와 "무엇을 낼까"(과거 {@code RandomBotPolicy} 직접 호출)를
 * 모두 포트에 물어본다. 시드 재현성은 여기서 보유하는 {@link Random} 이 유지한다.
 *
 * <p>안전망: 1 라운드 내 봇 액션 최대 {@value #MAX_BOT_ACTIONS_PER_ROOM} 회. 초과 시
 * 경고 로그 + 스케줄 중단 (무한 루프 방어).
 *
 * <p>D-365 — 봇 수({@code botAction})가 던지거나 {@code apply} 가 거절(또는 던짐)하면 ERROR 를 남기고 포트
 * {@link GameEngine#botFallbackAction} 을 <b>한 번</b> 둔다. 예전엔 로그만 남기고 끝나(거절은 같은 수로 재귀) 턴 제한 없는 방이
 * 멈췄다 — 게임마다 어댑터에 안전망을 쓰던 몫을 인프라가 진다(어댑터의 안전망은 그대로, D-118·D-119). 폴백도 실패하면 ERROR 후
 * 이 루프를 끝낸다(같은 상태로 다시 돌지 않는다). 폴백 수도 저장·진행·방송·재무장 순서와 락은 보통 봇 수와 같다.
 *
 * <p>D-122 — <b>IN_GAME 인 방만</b> 진행한다(락 전·락 안 두 번 확인). 탈주 조기 종료·강제
 * 종료로 끝난 방에서 이미 돌던 루프가 버려진 라운드를 계속 두던 경로를 막는다. 게임 중립
 * 판정(방 상태)이다.
 *
 * <p>D-130 — 이 인스턴스에서 방마다 <b>살아 있는 루프 수</b>를 센다(락 경합으로 잠시 뒤 다시 도는 토막도 같은
 * 루프다). 진행 킥({@link GameProgressKick})은 resync·구독마다 불리므로 {@link #scheduleBotsIfIdle} 로만 건다 —
 * 살아 있는 루프 위에 하나 더 걸면 두 루프가 번갈아 락을 잡아 봇이 지연 없이 연달아 둔다. 다른 인스턴스의 루프는
 * 보이지 않는다(그때 겹쳐도 락 안 재조회 덕에 같은 수를 두 번 두지는 않고 속도만 빨라진다).
 */
@Component
public class BotScheduler {

    private static final Logger log = LoggerFactory.getLogger(BotScheduler.class);
    private static final int MAX_BOT_ACTIONS_PER_ROOM = 5000;

    /** D-130 — 방별로 살아 있는 루프 토막 수(이 인스턴스). 0 이 되면 키를 지운다. */
    private final ConcurrentHashMap<String, Integer> liveLoops = new ConcurrentHashMap<>();

    private final RoomService roomService;
    private final GameEngineProvider engines;
    private final GameEventBroadcaster broadcaster;
    private final RoomActionLock lock;
    private final MatchProgressService matchProgress;
    private final BotUserRegistry bots;
    private final TurnTimeoutScheduler turnTimeout;
    private final ExecutorService executor;
    private final Random random;
    private final long botDelayMillis;

    public BotScheduler(RoomService roomService,
                        GameEngineProvider engines,
                        GameEventBroadcaster broadcaster,
                        RoomActionLock lock,
                        MatchProgressService matchProgress,
                        BotUserRegistry bots,
                        @Lazy TurnTimeoutScheduler turnTimeout,
                        @Value("${mirboard.bot.seed:-1}") long seed,
                        @Value("${mirboard.bot.delay-millis:200}") long botDelayMillis) {
        this.roomService = roomService;
        this.engines = engines;
        this.broadcaster = broadcaster;
        this.lock = lock;
        this.matchProgress = matchProgress;
        this.bots = bots;
        this.turnTimeout = turnTimeout;
        this.random = seed < 0 ? new SecureRandom() : new Random(seed);
        this.botDelayMillis = botDelayMillis;
        this.executor = Executors.newThreadPerTaskExecutor(
                Thread.ofVirtual().name("mirboard-bot-", 0).factory());
    }

    /** 비동기 진입점. 호출자는 락 비점유 상태여야 한다. */
    public void scheduleBots(String roomId) {
        liveLoops.merge(roomId, 1, Integer::sum);
        start(roomId, () -> runRoom(roomId, 0));
    }

    /**
     * D-130 — 진행 킥 전용 진입점. 이 인스턴스에 이 방의 루프가 하나도 살아 있지 않을 때만 건다(확인과 등록이 원자적이라
     * 동시에 들어온 킥 둘이 둘 다 걸지 않는다).
     *
     * @return 루프를 걸었으면 true
     */
    public boolean scheduleBotsIfIdle(String roomId) {
        if (liveLoops.putIfAbsent(roomId, 1) != null) {
            return false;
        }
        start(roomId, () -> runRoom(roomId, 0));
        return true;
    }

    /** 루프 한 토막을 가상 스레드로 돌린다. 부르는 쪽이 {@link #liveLoops} 에 몫을 먼저 더해 두고, 토막이 끝나면 덜어 낸다. */
    private void start(String roomId, Runnable body) {
        try {
            executor.execute(() -> {
                try {
                    body.run();
                } finally {
                    loopEnded(roomId);
                }
            });
        } catch (RuntimeException | Error e) {
            // 종료 중 거절·메모리 부족 등 — 돌지 못한 토막의 몫을 되돌린다(안 그러면 그 방의 킥이 재기동 전까지 늘 막힌다).
            loopEnded(roomId);
            throw e;
        }
    }

    private void loopEnded(String roomId) {
        liveLoops.computeIfPresent(roomId, (id, live) -> live > 1 ? live - 1 : null);
    }

    private void runRoom(String roomId, int iterations) {
        if (iterations >= MAX_BOT_ACTIONS_PER_ROOM) {
            log.warn("Bot loop guard tripped at {} iterations: roomId={}", iterations, roomId);
            return;
        }
        Room room;
        try {
            room = roomService.getRoom(roomId);
        } catch (RoomNotFoundException e) {
            // 방이 사라짐 (매치 종료 후 finished + TTL) — 정상 종료.
            return;
        }
        // D-122 — 끝난(또는 아직 시작 안 한) 방은 진행하지 않는다.
        if (room.status() != RoomStatus.IN_GAME) return;
        // 솔로 방이 아니면 아무것도 안 함.
        if (room.botSeats().isEmpty()) return;

        // 봇 액션 사이에 약간 딜레이 — 인간 클라가 UI 갱신 따라잡을 시간 + 사람 페이스
        // 흉내. 시뮬레이션 IT 에서는 mirboard.bot.delay-millis=0 으로 끈다.
        if (botDelayMillis > 0) {
            try {
                Thread.sleep(botDelayMillis);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
        }

        if (!lock.tryAcquire(roomId)) {
            // 다른 액션 처리 중 — 잠시 후 재시도. 이어 가는 토막도 살아 있는 루프로 센다(지금 토막이 끝나기 전에 더한다).
            liveLoops.merge(roomId, 1, Integer::sum);
            start(roomId, () -> {
                try {
                    Thread.sleep(50);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    return;
                }
                runRoom(roomId, iterations);
            });
            return;
        }
        try {
            // D-122 — 락 안에서 재확인. 딜레이·락 대기 사이에 탈주 MATCH_ENDED(이 락 안에서
            // FINISHED 로 만든다)나 강제 종료가 끼었을 수 있다.
            if (!stillInGame(roomId)) {
                return;
            }
            GameEngine engine = engines.forRoom(room);
            GameState state = engine.loadState().orElse(null);
            if (state == null) {
                log.warn("Bot loop: state is null, returning. roomId={}", roomId);
                return;
            }
            if (engine.isRoundOver(state)) {
                log.warn("Bot loop: round is already over (matchProgress should have advanced). roomId={} phase={}",
                        roomId, engine.phaseName(state));
                return;
            }

            int botSeat = nextBotSeat(room, engine, state);
            if (botSeat < 0) {
                // D-130 — 정상 경로다(봇 방의 사람 차례 인계, 경쟁 창, 같은 방에 겹쳐 돈 루프). WARN 이던 때는 봇 방 사람
                // 차례마다 남아 Sentry breadcrumb 을 채웠다. 정말 이상한 "Bot has no legal action" 은 WARN 그대로다.
                log.debug("Bot loop: no pending bot action. roomId={} phase={} botSeats={} pending={}",
                        roomId, engine.phaseName(state), room.botSeats(),
                        engine.pendingSeats(state));
                return;
            }

            GameAction action = null;
            GameEngine.Result result = null;
            RuntimeException failure = null;
            try {
                action = engine.botAction(state, botSeat, random);
                if (action != null) {
                    result = engine.apply(state, botSeat, action);
                }
            } catch (RuntimeException e) {
                failure = e;
            }
            if (failure == null && action == null) {
                // 봇 차례인데 합법 액션 0개 — 데드락 위험. 진단 정보 dump.
                log.warn("Bot has no legal action: roomId={} seat={} phase={} state={}",
                        roomId, botSeat, engine.phaseName(state), state);
                return;
            }
            if (failure != null) {
                // D-365 — 정책 예외·거절이면 포트 폴백을 한 번. 그것도 안 되면 루프를 끝낸다(재귀하지 않는다).
                BotMove fallback = fallbackMove(roomId, engine, state, botSeat, action, failure);
                if (fallback == null) {
                    return;
                }
                action = fallback.action();
                result = fallback.result();
            }

            commit(roomId, room, engine, botSeat, action, result);
        } catch (RuntimeException e) {
            log.error("BotScheduler error in room {}: {}", roomId, e.getMessage(), e);
            return;
        } finally {
            lock.release(roomId);
        }
        // 락 해제 후 재귀 — 다음 봇 있으면 이어서.
        runRoom(roomId, iterations + 1);
    }

    /** 방이 아직 있고 IN_GAME 인가. */
    private boolean stillInGame(String roomId) {
        try {
            return roomService.getRoom(roomId).status() == RoomStatus.IN_GAME;
        } catch (RoomNotFoundException e) {
            return false;
        }
    }

    /**
     * 현재 봇이 액션을 취해야 하는 seat. 없으면 -1.
     *
     * <p>봇 좌석 순서로 훑는다 (pending 순서가 아니라) — 여러 좌석이 동시에 대기하는
     * 단계에서 어느 봇이 먼저 움직이는지가 시드 재현성에 걸리기 때문.
     */
    private static int nextBotSeat(Room room, GameEngine engine, GameState state) {
        List<Integer> pending = engine.pendingSeats(state);
        for (int seat : room.botSeats()) {
            if (pending.contains(seat)) return seat;
        }
        return -1;
    }

    /** 폴백으로 둔 수와 그 결과. */
    private record BotMove(GameAction action, GameEngine.Result result) {
    }

    /**
     * D-365 — 봇 수가 실패했을 때 포트 폴백을 한 번 적용해 본다(락 안, 상태는 같은 것). 둘 수 없거나(null) 폴백도 던지거나 거절되면
     * ERROR 를 남기고 null — 부르는 쪽이 루프를 끝낸다.
     *
     * @param failedAction 실패한 봇 수 — 정책이 던졌으면 null
     */
    private BotMove fallbackMove(String roomId, GameEngine engine, GameState state, int seat,
                                 GameAction failedAction, RuntimeException failure) {
        log.error("Bot move failed, trying the fallback once: roomId={} seat={} action={} err={}",
                roomId, seat, nameOf(failedAction), describe(failure), failure);
        GameAction fallback = null;
        try {
            fallback = engine.botFallbackAction(state, seat);
            if (fallback == null) {
                log.error("Bot move failed and the engine has no fallback, the bot loop stops: roomId={} seat={} phase={}",
                        roomId, seat, engine.phaseName(state));
                return null;
            }
            return new BotMove(fallback, engine.apply(state, seat, fallback));
        } catch (RuntimeException e) {
            log.error("Bot fallback failed too, the bot loop stops: roomId={} seat={} action={} err={}",
                    roomId, seat, nameOf(fallback), describe(e), e);
            return null;
        }
    }

    private static String nameOf(GameAction action) {
        return action == null ? "-" : action.getClass().getSimpleName();
    }

    private static String describe(RuntimeException e) {
        return e instanceof GameActionRejectedException rejected ? "rejected " + rejected.code() : e.toString();
    }

    /** 적용된 봇 수를 저장·진행·방송하고 다음 턴 데드라인을 다시 건다 — 락 안(D-131). */
    private void commit(String roomId, Room room, GameEngine engine, int seat,
                        GameAction action, GameEngine.Result result) {
        engine.saveState(result.newState());
        List<GameEvent> outbound = new ArrayList<>(result.events());
        matchProgress.advance(engine, room, result.newState(), outbound);
        broadcaster.broadcast(roomId, outbound, room.playerIds());
        // Phase 13D — 봇 액션 후에도 다음 턴 타임아웃 (re)스케줄 (인간 차례면 카운트 시작). 락 안이다(D-131).
        // 실패해도(Redis 순간 장애) 봇 수는 이미 저장·방송됐다 — 잡아서 재귀(다음 봇 수)를 건너뛰지 않는다. 던지게 두면
        // runRoom 의 catch 가 루프를 끝내 다음 차례가 봇인 방이 다음 resync·구독 킥까지 멈췄다(컨트롤러·탈주 계속과 같은 규칙).
        try {
            turnTimeout.onTurnAdvanced(roomId);
        } catch (RuntimeException e) {
            log.error("Turn rearm after bot action failed: roomId={} err={}", roomId, e.toString(), e);
        }
        log.debug("Bot action applied: roomId={} seat={} action={} eventsCount={}",
                roomId, seat, action.getClass().getSimpleName(), outbound.size());
    }
}
