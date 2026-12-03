package com.mirboard.domain.game.yutmadang.lifecycle;

import com.mirboard.domain.game.core.GameStartingEvent;
import com.mirboard.domain.game.yutmadang.YutMadangEngine;
import com.mirboard.domain.game.yutmadang.YutMadangGameDefinition;
import com.mirboard.domain.game.yutmadang.YutMadangSettings;
import com.mirboard.domain.game.yutmadang.persistence.YutMadangStateStore;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import com.mirboard.domain.lobby.auth.BotUserRegistry;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * 윷마당 판 시작 (D-348) — 선 좌석을 뽑고 모두에게 시작 카드 3장을 제시한 상태를 저장한다(룰 §4). 시작 이벤트는 내지 않는다 — 시작 상태
 * (내 제시 카드 포함)는 resync 의 공개·비공개 뷰로. 봇 고르기·고르기 마감은 엔진 타이머가 맡는다(무장은 {@code onTurnAdvanced}).
 */
@Component
public class YutMadangRoundStarter {

    private static final Logger log = LoggerFactory.getLogger(YutMadangRoundStarter.class);

    private final YutMadangStateStore stateStore;
    private final BotUserRegistry bots;
    private final Clock clock;
    private final Random random;
    private final com.mirboard.infra.bot.BotScheduler botScheduler;
    private final com.mirboard.infra.bot.TurnTimeoutScheduler turnTimeout;

    @Autowired
    public YutMadangRoundStarter(YutMadangStateStore stateStore,
                                 BotUserRegistry bots,
                                 Clock clock,
                                 @Lazy com.mirboard.infra.bot.BotScheduler botScheduler,
                                 @Lazy com.mirboard.infra.bot.TurnTimeoutScheduler turnTimeout) {
        this(stateStore, bots, clock, new SecureRandom(), botScheduler, turnTimeout);
    }

    public YutMadangRoundStarter(YutMadangStateStore stateStore,
                                 BotUserRegistry bots,
                                 Clock clock,
                                 Random random,
                                 com.mirboard.infra.bot.BotScheduler botScheduler,
                                 com.mirboard.infra.bot.TurnTimeoutScheduler turnTimeout) {
        this.stateStore = stateStore;
        this.bots = bots;
        this.clock = clock;
        this.random = random;
        this.botScheduler = botScheduler;
        this.turnTimeout = turnTimeout;
    }

    @EventListener
    public void onGameStarting(GameStartingEvent event) {
        if (!YutMadangGameDefinition.ID.equals(event.gameType())) {
            return;
        }
        List<Long> players = event.playerIds();
        Mode mode = YutMadangSettings.from(event.options()).mode();
        int seats = players.size();
        if (seats < 2 || seats > 4 || (mode == Mode.TEAMS_2V2 && seats != 4)) {
            // D-364 — 시작 실패는 던져 RoomService 가 방을 FINISHED 로 정리하게 한다.
            throw new IllegalStateException("Yut Madang got " + seats + " players in " + mode + " — room=" + event.roomId());
        }
        Set<Integer> botSeats = new HashSet<>();
        for (int i = 0; i < seats; i++) {
            if (bots.isBot(players.get(i))) {
                botSeats.add(i);
            }
        }
        int first = random.nextInt(seats);
        // 시작에는 차례 제한이 쓰이지 않는다(제한은 어댑터가 방 설정으로) — 0 으로 만든다.
        YutMadangState state = new YutMadangEngine(0)
                .start(mode, seats, botSeats, first, YutRandom.from(random), clock.millis()).newState();
        stateStore.save(event.roomId(), state);

        log.info("Yut Madang match started: room={} mode={} seats={} bots={} first={}", event.roomId(), mode, seats,
                botSeats, first);
        botScheduler.scheduleBots(event.roomId());
        turnTimeout.onTurnAdvanced(event.roomId());
    }
}
