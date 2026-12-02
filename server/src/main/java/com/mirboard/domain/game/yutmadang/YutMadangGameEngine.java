package com.mirboard.domain.game.yutmadang;

import com.mirboard.domain.game.core.GameAction;
import com.mirboard.domain.game.core.GameContext;
import com.mirboard.domain.game.core.GameEngine;
import com.mirboard.domain.game.core.GameEvent;
import com.mirboard.domain.game.core.GameState;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.bot.YutMadangBotPolicy;
import com.mirboard.domain.game.yutmadang.event.YutMadangEvent;
import com.mirboard.domain.game.yutmadang.event.YutMadangMatchCompleted;
import com.mirboard.domain.game.yutmadang.persistence.YutMadangStateStore;
import com.mirboard.domain.game.yutmadang.rules.Table;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.OptionalLong;
import java.util.Random;
import java.util.function.BiFunction;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;

/**
 * 윷마당의 {@link GameEngine} 포트 어댑터 (D-348). 순수 룰 엔진 {@link YutMadangEngine} 을 감싸 상태 I/O·시계·난수·뷰·봇·기록 발행을 붙인다.
 *
 * <p><b>차례 전체 마감(D-183)·시작 카드 고르기 20초·봇 고르기</b>는 포트 ⑦ 엔진 타이머 하나로 — {@link #timer} 는 셋 중 가장 이른 것.
 * 인프라 턴 데드라인은 액션마다 다시 걸려 늘 더 늦으므로 {@link #timeoutAction} 은 폴백으로만 남는다.
 *
 * <p>윷 흔들기는 포트 ⑧ {@link #preview} 로만(얏추 D-268 과 같은 모양). 손·제시 카드는 비공개 뷰로만(룰 §12.1).
 */
public final class YutMadangGameEngine implements GameEngine {

    private static final Logger log = LoggerFactory.getLogger(YutMadangGameEngine.class);

    private final GameContext context;
    private final YutMadangEngine rules;
    private final YutMadangBotPolicy bot;
    private final YutMadangStateStore stateStore;
    private final Clock clock;
    private final YutRandom random;
    private final ApplicationEventPublisher publisher;

    public YutMadangGameEngine(GameContext context, YutMadangStateStore stateStore, Clock clock, Random random,
                               ApplicationEventPublisher publisher) {
        this.context = context;
        this.rules = new YutMadangEngine(context.turnSeconds());
        this.bot = new YutMadangBotPolicy(rules, YutMadangSettings.from(context.options()).botLevel());
        this.stateStore = stateStore;
        this.clock = clock;
        this.random = YutRandom.from(random);
        this.publisher = publisher;
    }

    @Override
    public GameContext context() {
        return context;
    }

    // ---------- 상태 I/O ----------

    @Override
    public Optional<GameState> loadState() {
        return stateStore.load(context.roomId()).map(GameState.class::cast);
    }

    @Override
    public void saveState(GameState state) {
        stateStore.save(context.roomId(), yState(state));
    }

    // ---------- 액션 ----------

    @Override
    public Class<? extends GameAction> actionType() {
        return YutMadangAction.class;
    }

    @Override
    public Result apply(GameState state, int seat, GameAction action) {
        YutMadangEngine.Result r = rules.apply(yState(state), seat, yAction(action), random, clock.millis());
        return new Result(r.newState(), List.<GameEvent>copyOf(r.events()));
    }

    /** 포트 ⑧ — 흔들기 입력만. 던질 수 있는 좌석인지는 순수 엔진이 본다. */
    @Override
    public Optional<GameEvent> preview(GameState state, int seat, GameAction input) {
        if (!(state instanceof YutMadangState s) || !(input instanceof YutMadangAction.Shake shake)) {
            return Optional.empty();
        }
        return rules.preview(s, seat, shake).map(GameEvent.class::cast);
    }

    // ---------- 단계 / 진행 질의 ----------

    @Override
    public String phaseName(GameState state) {
        return yState(state).phase().name();
    }

    @Override
    public List<Integer> pendingSeats(GameState state) {
        return rules.pendingSeats(yState(state));
    }

    @Override
    public boolean isRoundOver(GameState state) {
        return yState(state).ended();
    }

    @Override
    public boolean isMatchOver() {
        return stateStore.load(context.roomId()).map(YutMadangState::ended).orElse(false);
    }

    // ---------- 뷰 ----------

    @Override
    public Object publicView(GameState state) {
        return rules.publicView(yState(state), clock.millis());
    }

    @Override
    public Optional<Object> privateView(GameState state, int seat) {
        YutMadangState s = yState(state);
        if (seat < 0 || seat >= s.seatCount()) {
            return Optional.empty();
        }
        return Optional.of(rules.privateView(s, seat));
    }

    // ---------- 봇 / 타임아웃 ----------

    @Override
    public List<GameAction> legalActions(GameState state, int seat) {
        return List.<GameAction>copyOf(rules.legalActions(yState(state), seat));
    }

    /** 봇 정책 — 공개 정보 + 자기 손만 본다(정책 안에서 남의 손을 지운다). 결정적이라 {@code random} 은 쓰지 않는다. */
    @Override
    public GameAction botAction(GameState state, int seat, Random random) {
        return chooseBotAction(yState(state), seat, bot::decide);
    }

    /** 정책 + 안전망 — 예외·null·거절되는 수면 ERROR 후 폴백 수(D-118). 둘 차례가 아니면 null. */
    GameAction chooseBotAction(YutMadangState state, int seat, BiFunction<YutMadangState, Integer, YutMadangAction> policy) {
        if (!rules.pendingSeats(state).contains(seat)) {
            return null;
        }
        try {
            YutMadangAction chosen = policy.apply(state, seat);
            if (chosen != null && rules.accepts(state, seat, chosen)) {
                return chosen;
            }
            log.error("Yut Madang bot policy returned a non-legal action, falling back: room={} seat={} action={}",
                    context.roomId(), seat, chosen);
        } catch (RuntimeException e) {
            log.error("Yut Madang bot policy failed, falling back: room={} seat={}", context.roomId(), seat, e);
        }
        return rules.fallbackAction(state, seat);
    }

    @Override
    public GameAction timeoutAction(GameState state, int seat) {
        return rules.fallbackAction(yState(state), seat);
    }

    // ---------- 엔진 타이머 (D-128·D-183) ----------

    @Override
    public Optional<Duration> timer(GameState state) {
        YutMadangState s = yState(state);
        if (s.ended()) {
            return Optional.empty();
        }
        OptionalLong remaining = rules.remainingMillis(s, clock.millis());
        return remaining.isEmpty() ? Optional.empty() : Optional.of(Duration.ofMillis(Math.max(0L, remaining.getAsLong())));
    }

    @Override
    public Optional<Result> onTimer(GameState state) {
        YutMadangState s = yState(state);
        if (s.ended()) {
            return Optional.empty();
        }
        YutMadangEngine.Result r = rules.expire(s, random, clock.millis());
        if (r.events().isEmpty()) {
            return Optional.empty();
        }
        if (s.phase() == Phase.PLAYING) {
            log.info("Yut Madang turn expired: room={} seat={} turn={}", context.roomId(), s.turn().seat(), s.turn().no());
        }
        return Optional.of(new Result(r.newState(), List.<GameEvent>copyOf(r.events())));
    }

    // ---------- 매치 진행 ----------

    @Override
    public Advance advance(GameState newState, List<GameEvent> outbound) {
        YutMadangState s = yState(newState);
        boolean endedNow = s.ended() && outbound.stream().anyMatch(YutMadangEvent.MatchEnded.class::isInstance);
        if (!endedNow) {
            return Advance.NONE;
        }
        record(s);
        return new Advance(true, true);
    }

    @Override
    public DesertOutcome desert(int seat, long deserterUserId, List<GameEvent> outbound) {
        YutMadangState state = stateStore.load(context.roomId()).orElse(null);
        if (state == null) {
            return DesertOutcome.NOT_APPLICABLE;
        }
        YutMadangEngine.Desertion d = rules.desert(state, seat, random, clock.millis());
        switch (d.outcome()) {
            case NOT_APPLICABLE -> {
                return DesertOutcome.NOT_APPLICABLE;
            }
            case MATCH_CONTINUES -> {
                stateStore.save(context.roomId(), d.newState());
                outbound.addAll(d.events());
                log.warn("Yut Madang desertion continued: room={} seat={} userId={}", context.roomId(), seat, deserterUserId);
                return DesertOutcome.MATCH_CONTINUES;
            }
            case MATCH_ENDED -> {
                stateStore.save(context.roomId(), d.newState());
                outbound.addAll(d.events());
                record(d.newState());
                log.warn("Yut Madang desertion ended match: room={} seat={} userId={}", context.roomId(), seat, deserterUserId);
                return DesertOutcome.MATCH_ENDED;
            }
        }
        throw new IllegalStateException("Unreachable desert outcome");
    }

    /** 기록기 실패는 잡아 결과를 실은 ERROR 로 — 판은 끝난다(`docs/game-port.md` "매치 기록기 계약" 3). */
    private void record(YutMadangState state) {
        try {
            publisher.publishEvent(new YutMadangMatchCompleted(context.roomId(), context.playerIds(), state));
        } catch (RuntimeException e) {
            log.error("Yut Madang match record failed, the match still ends: room={} players={} result={}",
                    context.roomId(), context.playerIds(), state.result(), e);
        }
        log.info("Yut Madang match ended: room={} reason={} winnerSide={}", context.roomId(), state.result().reason(),
                state.result().winnerSide());
    }

    static YutMadangState yState(GameState state) {
        if (state instanceof YutMadangState y) {
            return y;
        }
        throw new IllegalArgumentException("Not a YutMadangState: " + (state == null ? "null" : state.getClass().getName()));
    }

    private static YutMadangAction yAction(GameAction action) {
        if (action instanceof YutMadangAction y) {
            return y;
        }
        throw new IllegalArgumentException("Not a YutMadangAction: " + (action == null ? "null" : action.getClass().getName()));
    }

    /** 테스트용 — 봇 고르기 타이머 상수. */
    static long botDraftMillis() {
        return Table.BOT_DRAFT_MILLIS;
    }
}
