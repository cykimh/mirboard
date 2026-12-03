package com.mirboard.domain.game.core;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.CALLS_REAL_METHODS;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;

import java.util.Random;
import org.junit.jupiter.api.Test;

/**
 * D-365 — 포트 ⑥ 의 기본값. 봇 수가 예외·거절이면 인프라({@code BotScheduler})가 {@link GameEngine#botFallbackAction} 을 한 번
 * 둔다. 기본 폴백은 {@link GameEngine#timeoutAction}, 기본 봇도 그 폴백이고(예전 기본은 {@code legalActions} 균등 분포 — 모든 게임이
 * 봇을 덮어써 쓰는 곳이 없었다), {@code legalActions} 는 인프라가 부르지 않아 기본 빈 목록이다.
 */
class GameEngineBotDefaultsTest {

    private final GameState state = mock(GameState.class);
    private final GameAction safe = mock(GameAction.class);

    private GameEngine engine() {
        GameEngine engine = mock(GameEngine.class, CALLS_REAL_METHODS);
        doReturn(safe).when(engine).timeoutAction(state, 1);
        return engine;
    }

    @Test
    void the_default_fallback_is_the_timeout_action() {
        assertThat(engine().botFallbackAction(state, 1)).isSameAs(safe);
    }

    @Test
    void the_default_bot_plays_the_fallback() {
        assertThat(engine().botAction(state, 1, new Random(1))).isSameAs(safe);
    }

    /** 새 게임이 구현하지 않아도 된다(기본 메서드) — 목(mock)은 추상 메서드에도 빈 목록을 돌려주므로 선언 자체를 본다. */
    @Test
    void legal_actions_default_to_none() throws Exception {
        assertThat(GameEngine.class.getMethod("legalActions", GameState.class, int.class).isDefault()).isTrue();
        assertThat(engine().legalActions(state, 1)).isEmpty();
    }
}
