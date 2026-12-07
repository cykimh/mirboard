package com.mirboard.domain.game.yutmadang;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import com.mirboard.domain.game.core.GameContext;
import com.mirboard.domain.game.core.GameStatus;
import com.mirboard.domain.game.core.RoomOption;
import com.mirboard.domain.game.yutmadang.bot.BotLevel;
import com.mirboard.domain.game.yutmadang.persistence.YutMadangStateStore;
import com.mirboard.domain.game.yutmadang.state.Mode;
import java.lang.reflect.Parameter;
import java.time.Clock;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.config.YamlPropertiesFactoryBean;
import org.springframework.core.io.ClassPathResource;

/** D-344·D-348·D-351 — 카탈로그 메타데이터, 공개 상태 기본값(D-351 공개 — AVAILABLE), 정원·시작 인원, 엔진 팩토리. */
class YutMadangGameDefinitionTest {

    private static YutMadangGameDefinition definition(GameStatus status) {
        return new YutMadangGameDefinition(mock(YutMadangStateStore.class), Clock.systemUTC(), event -> { }, status);
    }

    @Test
    void the_catalog_entry_declares_team_mode_and_bot_level_and_a_whole_turn_limit() {
        YutMadangGameDefinition def = definition(GameStatus.AVAILABLE);
        assertThat(def.id()).isEqualTo("YUT_MADANG");
        assertThat(def.displayName()).isEqualTo("윷마당");
        assertThat(def.minPlayers()).isEqualTo(2);
        assertThat(def.maxPlayers()).isEqualTo(4);
        assertThat(def.playerCounts()).containsExactly(2, 3, 4);
        assertThat(def.supportedRoomOptions()).containsExactlyInAnyOrder(RoomOption.TEAM_MODE, RoomOption.BOT_LEVEL);
        assertThat(def.turnSecondsChoices()).containsExactly(0, 30, 45, 60);
        assertThat(def.defaultTurnSeconds()).isEqualTo(45);
        assertThat(def.turnLimitLabel()).isEqualTo("차례 제한");
        assertThat(def.capacityFor(Map.of(RoomOption.TEAM_MODE, "SOLO"))).isEqualTo(4);
        assertThat(def.playersToStart(Map.of(RoomOption.TEAM_MODE, "SOLO"))).isEqualTo(2);
        assertThat(def.playersToStart(Map.of(RoomOption.TEAM_MODE, "TEAMS_2V2"))).isEqualTo(4);
        assertThat(def.newEngine(new GameContext("r", List.of(1L, 2L)))).isInstanceOf(YutMadangGameEngine.class);
    }

    @Test
    void the_status_defaults_to_available_in_both_places_after_launch() {
        Parameter status = Arrays.stream(YutMadangGameDefinition.class.getConstructors()[0].getParameters())
                .filter(p -> p.getType() == GameStatus.class).findFirst().orElseThrow();
        assertThat(status.getAnnotation(Value.class).value()).isEqualTo("${mirboard.yutmadang.status:AVAILABLE}");
        YamlPropertiesFactoryBean yaml = new YamlPropertiesFactoryBean();
        yaml.setResources(new ClassPathResource("application.yml"));
        assertThat(yaml.getObject().getProperty("mirboard.yutmadang.status"))
                .isEqualTo("${MIRBOARD_YUTMADANG_STATUS:AVAILABLE}");
    }

    @Test
    void an_empty_status_is_refused_with_a_clear_message() {
        assertThatThrownBy(() -> definition(null)).hasMessageContaining("MIRBOARD_YUTMADANG_STATUS");
    }

    @Test
    void settings_read_team_mode_and_bot_level_with_safe_fallbacks() {
        assertThat(YutMadangSettings.from(Map.of(RoomOption.TEAM_MODE, "TEAMS_2V2", RoomOption.BOT_LEVEL, "HARD")))
                .isEqualTo(new YutMadangSettings(Mode.TEAMS_2V2, BotLevel.HARD));
        assertThat(YutMadangSettings.from(Map.of(RoomOption.TEAM_MODE, "??", RoomOption.BOT_LEVEL, "??")))
                .isEqualTo(new YutMadangSettings(Mode.SOLO, BotLevel.NORMAL));
        assertThat(YutMadangSettings.from(null)).isEqualTo(new YutMadangSettings(Mode.SOLO, BotLevel.NORMAL));
    }
}
