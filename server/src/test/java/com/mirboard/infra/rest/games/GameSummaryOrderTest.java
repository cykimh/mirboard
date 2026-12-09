package com.mirboard.infra.rest.games;

import static org.assertj.core.api.Assertions.assertThat;

import com.mirboard.domain.game.core.GameContext;
import com.mirboard.domain.game.core.GameDefinition;
import com.mirboard.domain.game.core.GameEngine;
import com.mirboard.domain.game.core.GameStatus;
import com.mirboard.domain.game.core.RoomOption;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/**
 * D-106 — `GameSummary.of` 의 `.sorted()` 계약. 카탈로그 응답의 `supportedRoomOptions`
 * 는 {@link RoomOption} <b>선언 순서</b>로 고정이고, 클라·문서가 그 순서를 계약으로 읽는다.
 *
 * <p>이 테스트가 따로 필요한 이유: 통합 테스트({@code GameCatalogIntegrationTest})는 실제
 * 게임 정의만 통과시키는데 둘 다 {@code EnumSet} 을 반환한다. {@code EnumSet} 은 명세상
 * <b>항상</b> 자연(선언) 순서로 순회하므로, {@code .sorted()} 를 지워도 통합 테스트는 전부
 * 통과한다 — 순서 보장이 구현의 부수 효과와 우연히 일치할 뿐이다. 순서가 흐트러진 집합을
 * 반환하는 정의를 넣어야 비로소 정렬 자체를 검증할 수 있다.
 *
 * <p>{@code GameSummary.of} 는 패키지 사설이라 같은 패키지의 이 테스트가 Spring 컨텍스트
 * 없이 직접 부른다.
 */
class GameSummaryOrderTest {

    /** 선언 순서와 어긋난 순회 순서를 갖는 집합을 반환하는 정의. */
    private record ShuffledOptionsGame(Set<RoomOption> options) implements GameDefinition {

        @Override
        public String id() {
            return "SHUFFLED";
        }

        @Override
        public String displayName() {
            return "순서 뒤집힌 게임";
        }

        @Override
        public String shortDescription() {
            return "";
        }

        @Override
        public int minPlayers() {
            return 2;
        }

        @Override
        public int maxPlayers() {
            return 4;
        }

        @Override
        public GameStatus status() {
            return GameStatus.AVAILABLE;
        }

        @Override
        public Set<RoomOption> supportedRoomOptions() {
            return options;
        }

        @Override
        public GameEngine newEngine(GameContext ctx) {
            throw new UnsupportedOperationException("카탈로그 매핑만 검증한다");
        }
    }

    @Test
    void room_options_are_emitted_in_declaration_order_regardless_of_set_iteration_order() {
        // LinkedHashSet 은 삽입 순서로 순회한다 — 여기서는 선언 순서의 정확한 역순.
        Set<RoomOption> reversed = new LinkedHashSet<>();
        reversed.add(RoomOption.RACE_BUTTON_SIZE);
        reversed.add(RoomOption.TEAMS);
        reversed.add(RoomOption.TARGET_SCORE);

        var summary = GameCatalogController.GameSummary.of(new ShuffledOptionsGame(reversed));

        assertThat(summary.supportedRoomOptions())
                .containsExactly(RoomOption.TARGET_SCORE, RoomOption.TEAMS, RoomOption.RACE_BUTTON_SIZE);
    }

    /** 순서 계약이 enum 선언 순서를 따른다는 것 자체를 못박는다 — 상수를 재배치하면 깨진다. */
    @Test
    void declaration_order_is_the_contract() {
        // D-161 — 원카드 경쟁 버튼 크기가 맨 뒤에 붙었다. D-176 — 맵 옵션 셋이 그 뒤에. D-215 — 판 길이가 맨 뒤에. D-202 — 진행 방식이 그 뒤에.
        // D-283 — 난이도가 그 뒤에. D-386 — 판돈(BETTING)을 걷었다.
        assertThat(RoomOption.values())
                .containsExactly(RoomOption.TARGET_SCORE, RoomOption.TEAMS,
                        RoomOption.RACE_BUTTON_SIZE, RoomOption.RACE_BUTTON_VISIBILITY,
                        RoomOption.TEAM_MODE, RoomOption.OMOK_RULE, RoomOption.BOT_LEVEL, RoomOption.MATCH_LENGTH,
                        RoomOption.TURN_MODE, RoomOption.DIFFICULTY);
    }

    /** D-176 — 선언한 맵 옵션만 선택지·기본값이 실린다(자기 필드가 있는 예전 옵션은 빠진다). 선언 순서. */
    @Test
    void valued_room_options_carry_their_choices() {
        Set<RoomOption> declared = new LinkedHashSet<>();
        declared.add(RoomOption.BOT_LEVEL);
        declared.add(RoomOption.TARGET_SCORE);
        declared.add(RoomOption.TEAM_MODE);

        var summary = GameCatalogController.GameSummary.of(new ShuffledOptionsGame(declared));

        assertThat(summary.roomOptionChoices()).containsExactly(
                new GameCatalogController.RoomOptionChoices(RoomOption.TEAM_MODE, List.of("SOLO", "TEAMS_2V2"), "SOLO"),
                new GameCatalogController.RoomOptionChoices(RoomOption.BOT_LEVEL, List.of("EASY", "NORMAL", "HARD"),
                        "NORMAL"));
        assertThat(GameCatalogController.GameSummary.of(new ShuffledOptionsGame(Set.of())).roomOptionChoices())
                .isEmpty();
    }

    /** D-130 — 방 만들기의 처음 선택(인원·턴 제한)도 정의에서 그대로 실린다. 재정의하지 않으면 최대 인원·끔. */
    @Test
    void room_creation_defaults_come_from_the_definition() {
        var plain = GameCatalogController.GameSummary.of(new ShuffledOptionsGame(Set.of()));
        var declared = GameCatalogController.GameSummary.of(new DeclaredDefaultsGame());

        assertThat(plain.defaultPlayers()).isEqualTo(4);
        assertThat(plain.defaultTurnSeconds()).isZero();
        assertThat(declared.defaultPlayers()).isEqualTo(3);
        assertThat(declared.defaultTurnSeconds()).isEqualTo(60);
    }

    /** 처음 선택을 선언한 정의(2~4인 · 기본 3명 · 60초). */
    private record DeclaredDefaultsGame() implements GameDefinition {

        @Override
        public String id() {
            return "DECLARED";
        }

        @Override
        public String displayName() {
            return "기본값 선언 게임";
        }

        @Override
        public String shortDescription() {
            return "";
        }

        @Override
        public int minPlayers() {
            return 2;
        }

        @Override
        public int maxPlayers() {
            return 4;
        }

        @Override
        public GameStatus status() {
            return GameStatus.AVAILABLE;
        }

        @Override
        public int defaultPlayers() {
            return 3;
        }

        @Override
        public int defaultTurnSeconds() {
            return 60;
        }

        @Override
        public GameEngine newEngine(GameContext ctx) {
            throw new UnsupportedOperationException("카탈로그 매핑만 검증한다");
        }
    }

    @Test
    void empty_options_map_to_empty_list() {
        var summary = GameCatalogController.GameSummary.of(new ShuffledOptionsGame(Set.of()));

        assertThat(summary.supportedRoomOptions()).isEmpty();
    }
}
