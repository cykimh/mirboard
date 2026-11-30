package com.mirboard.domain.game.wordtemp.state;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mirboard.domain.game.wordtemp.WordTempConfig;
import com.mirboard.domain.game.wordtemp.WordTempEngine;
import com.mirboard.domain.game.wordtemp.WordTempFixtures;
import com.mirboard.domain.game.wordtemp.WordTempTuning;
import com.mirboard.domain.game.wordtemp.bot.WordTempBotLevel;
import com.mirboard.domain.game.wordtemp.action.WordTempAction;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/**
 * D-325 — 판 상태의 기준 온도: JSON 으로 오가고(Redis), 이 필드가 없던 <b>옛 상태</b>(배포 전에 시작한 판)도 예외 없이 읽혀 지금 설정으로
 * 이어 간다. 옛 상태가 지금 설정보다 뒤 차수에 있어도 멈추지 않는다(가장 가까운 차수의 기준).
 */
class WordTempStateTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private static WordTempState started(WordTempTuning tuning) {
        WordTempEngine engine = new WordTempEngine(WordTempConfig.of(4, Set.of(), 1, 90, WordTempBotLevel.NORMAL)
                .withTuning(tuning), WordTempFixtures.table());
        return engine.start(WordTempFixtures.candidates(4, 1), WordTempFixtures.seedStartingAt(4, 0), 1_000L)
                .newState();
    }

    @Test
    void the_floors_round_trip_through_json() throws Exception {
        WordTempState state = started(WordTempTuning.DEFAULT.withFloors(60, 65, 70, 75, 80));
        assertThat(state.floors()).containsExactly(60, 65, 70, 75, 80);
        WordTempState back = JSON.readValue(JSON.writeValueAsString(state), WordTempState.class);
        assertThat(back).isEqualTo(state);
        assertThat(back.floorsOr(List.of(1, 2))).containsExactly(60, 65, 70, 75, 80);
    }

    @Test
    void an_old_state_without_floors_reads_as_empty_and_falls_back_to_the_config() throws Exception {
        WordTempState state = started(WordTempTuning.DEFAULT);
        ObjectNode json = (ObjectNode) JSON.readTree(JSON.writeValueAsString(state));
        json.remove("floors");
        WordTempState old = JSON.readValue(JSON.writeValueAsString(json), WordTempState.class);
        assertThat(old.floors()).isEmpty();
        assertThat(old.floorsOr(List.of(60, 65, 70))).containsExactly(60, 65, 70);

        // 그 옛 상태를 지금 엔진(설정 60~80)이 이어 받는다 — 예외 없이, 지금 설정의 기준으로
        WordTempEngine engine = new WordTempEngine(WordTempConfig.of(4, Set.of(), 1, 90, WordTempBotLevel.NORMAL)
                .withTuning(WordTempTuning.DEFAULT.withFloors(60, 65, 70, 75, 80)), WordTempFixtures.table());
        WordTempState s = old;
        for (int seat = 0; seat < 4; seat++) {
            s = engine.apply(s, seat, new WordTempAction.SelectWord(1, 0), 2_000L).newState();
        }
        s = engine.apply(s, 0, new WordTempAction.SubmitHint(s.turnNo(), 1, "소금"), 2_000L).newState(); // 62 ≥ 60
        assertThat(s.phase()).isEqualTo(Phase.GUESS);
        assertThat(s.revealed().get(0).floor()).isEqualTo(60);
        assertThat(engine.floors(s)).containsExactly(60, 65, 70, 75, 80);
    }

    @Test
    void floor_at_clamps_to_the_nearest_attempt() {
        assertThat(WordTempState.floorAt(List.of(60, 65, 70), 1)).isEqualTo(60);
        assertThat(WordTempState.floorAt(List.of(60, 65, 70), 3)).isEqualTo(70);
        assertThat(WordTempState.floorAt(List.of(60, 65, 70), 5)).as("설정을 줄인 뒤의 옛 상태").isEqualTo(70);
        assertThat(WordTempState.floorAt(List.of(60, 65, 70), 0)).isEqualTo(60);
    }
}
