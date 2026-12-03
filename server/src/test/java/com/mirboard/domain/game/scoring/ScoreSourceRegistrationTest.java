package com.mirboard.domain.game.scoring;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import com.mirboard.domain.game.core.BestScoreSource;
import com.mirboard.domain.game.core.GameContext;
import com.mirboard.domain.game.core.GameDefinition;
import com.mirboard.domain.game.core.GameEngine;
import com.mirboard.domain.game.core.GameRegistry;
import com.mirboard.domain.game.core.GameStatus;
import com.mirboard.domain.game.core.HeadToHeadSource;
import com.mirboard.domain.lobby.auth.UserRepository;
import java.util.List;
import java.util.OptionalInt;
import org.junit.jupiter.api.Test;

/**
 * D-360 — 상대 전적·최고 점수 소스의 {@code gameType()} 은 등록된 게임 id 여야 한다. 틀리면 예전에는 {@code HeadToHeadService} 의
 * 문자열 필터에서 조용히 빠져 프로필에서 그 게임 상대 전적이 사라졌다 — 이제 기동이 멈춘다. 공개 전(DISABLED) 게임도 등록된 id 다.
 */
class ScoreSourceRegistrationTest {

    private final GameRegistry registry = new GameRegistry(List.of(
            game("REAL_GAME", GameStatus.AVAILABLE), game("HIDDEN_GAME", GameStatus.DISABLED)));

    @Test
    void head_to_head_source_with_an_unknown_game_type_stops_startup() {
        assertThatThrownBy(() -> new HeadToHeadService(List.of(h2h("REAL_GAM")), mock(UserRepository.class), registry))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("REAL_GAM");
    }

    @Test
    void head_to_head_sources_of_registered_games_are_accepted_even_when_disabled() {
        assertThatCode(() -> new HeadToHeadService(List.of(h2h("REAL_GAME"), h2h("HIDDEN_GAME")),
                mock(UserRepository.class), registry)).doesNotThrowAnyException();
    }

    @Test
    void best_score_source_with_an_unknown_game_type_stops_startup() {
        assertThatThrownBy(() -> new BestScoreService(List.of(best("YAHTZEE")), registry))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("YAHTZEE");
    }

    @Test
    void best_score_sources_of_registered_games_are_accepted_even_when_disabled() {
        assertThatCode(() -> new BestScoreService(List.of(best("REAL_GAME"), best("HIDDEN_GAME")), registry))
                .doesNotThrowAnyException();
    }

    private static HeadToHeadSource h2h(String gameType) {
        return new HeadToHeadSource() {
            @Override public String gameType() { return gameType; }
            @Override public List<Row> against(long userId) { return List.of(); }
        };
    }

    private static BestScoreSource best(String gameType) {
        return new BestScoreSource() {
            @Override public String gameType() { return gameType; }
            @Override public OptionalInt bestScore(long userId) { return OptionalInt.empty(); }
        };
    }

    private static GameDefinition game(String id, GameStatus status) {
        return new GameDefinition() {
            @Override public String id() { return id; }
            @Override public String displayName() { return id; }
            @Override public String shortDescription() { return ""; }
            @Override public int minPlayers() { return 2; }
            @Override public int maxPlayers() { return 4; }
            @Override public GameStatus status() { return status; }
            @Override public GameEngine newEngine(GameContext ctx) { throw new UnsupportedOperationException(); }
        };
    }
}
