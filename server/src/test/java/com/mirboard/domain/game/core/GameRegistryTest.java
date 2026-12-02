package com.mirboard.domain.game.core;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.mirboard.domain.game.tichu.TichuGameDefinition;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.ToIntFunction;
import org.junit.jupiter.api.Test;

class GameRegistryTest {

    @Test
    void catalog_sorts_available_before_coming_soon_then_by_displayName() {
        var tichu = tichuMetadataOnly();         // AVAILABLE, "티츄"
        var goSoon = stub("GO", "바둑", GameStatus.COMING_SOON);
        var chessSoon = stub("CHESS", "체스", GameStatus.COMING_SOON);

        var registry = new GameRegistry(List.of(goSoon, tichu, chessSoon));

        var ids = registry.catalog().stream().map(GameDefinition::id).toList();
        assertThat(ids).containsExactly("TICHU", "GO", "CHESS");  // 가 < 체 in Hangul order
    }

    @Test
    void catalog_excludes_disabled_games() {
        var enabled = stub("A", "A-game", GameStatus.AVAILABLE);
        var disabled = stub("Z", "Z-game", GameStatus.DISABLED);

        var registry = new GameRegistry(List.of(enabled, disabled));

        assertThat(registry.catalog()).extracting(GameDefinition::id).containsExactly("A");
    }

    @Test
    void available_filters_only_available_status() {
        var enabled = stub("A", "A", GameStatus.AVAILABLE);
        var soon = stub("B", "B", GameStatus.COMING_SOON);

        var registry = new GameRegistry(List.of(enabled, soon));

        assertThat(registry.available()).extracting(GameDefinition::id).containsExactly("A");
    }

    @Test
    void require_throws_for_unknown_id() {
        var registry = new GameRegistry(List.of(tichuMetadataOnly()));

        assertThatThrownBy(() -> registry.require("UNKNOWN"))
                .isInstanceOf(GameNotFoundException.class);
    }

    @Test
    void require_throws_for_disabled_id() {
        var disabled = stub("X", "X", GameStatus.DISABLED);
        var registry = new GameRegistry(List.of(disabled));

        assertThatThrownBy(() -> registry.require("X"))
                .isInstanceOf(GameNotFoundException.class);
    }

    @Test
    void duplicate_ids_fail_at_construction() {
        var a = stub("DUP", "A", GameStatus.AVAILABLE);
        var b = stub("DUP", "B", GameStatus.AVAILABLE);

        assertThatThrownBy(() -> new GameRegistry(List.of(a, b)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("DUP");
    }

    // ── D-360 — 정의끼리 맞아야 하는 조건을 기동 때 검사한다(어기면 게임 id 를 담은 IllegalStateException). ──

    @Test
    void a_well_formed_definition_is_accepted() {
        var registry = new GameRegistry(List.of(new Spec("GOOD_1"), tichuMetadataOnly(), new TeamModeTestGame()));

        assertThat(registry.find("GOOD_1")).isPresent();
    }

    @Test
    void an_id_that_is_not_upper_snake_case_is_rejected() {
        for (String bad : List.of("tichu", "One-Card", "1GAME", "", "GAME ID")) {
            assertThatThrownBy(() -> new GameRegistry(List.of(new Spec(bad))))
                    .as(bad)
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("'" + bad + "'");
        }
    }

    @Test
    void player_range_must_start_at_one_or_more_and_not_be_inverted() {
        assertThatThrownBy(() -> new GameRegistry(List.of(new Spec("ZERO_MIN").players(0, 4))))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("ZERO_MIN");
        assertThatThrownBy(() -> new GameRegistry(List.of(new Spec("INVERTED").players(4, 2))))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("INVERTED");
    }

    @Test
    void default_players_must_be_within_the_range() {
        assertThatThrownBy(() -> new GameRegistry(List.of(new Spec("TOO_MANY").defaultPlayers(5))))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("TOO_MANY");
        assertThatThrownBy(() -> new GameRegistry(List.of(new Spec("TOO_FEW").defaultPlayers(1))))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("TOO_FEW");
    }

    @Test
    void default_turn_seconds_must_be_one_of_the_choices() {
        assertThatThrownBy(() -> new GameRegistry(List.of(new Spec("ODD_TURN").turns(45, List.of(0, 30, 60)))))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("ODD_TURN");
    }

    @Test
    void every_option_combination_starts_and_fits_within_the_player_range() {
        // 2:2 의 정원이 최대 인원(4)을 넘는다.
        var overCapacity = new Spec("OVER_CAP").options(EnumSet.of(RoomOption.TEAM_MODE))
                .seats(o -> 2, o -> teams(o) ? 5 : 2);
        // 1:1 의 시작 인원(3)이 정원(2)보다 많다 — 영원히 시작할 수 없다.
        var cannotStart = new Spec("NO_START").options(EnumSet.of(RoomOption.TEAM_MODE))
                .seats(o -> teams(o) ? 4 : 3, o -> teams(o) ? 4 : 2);
        // 시작 인원이 최소 인원보다 적다.
        var belowMin = new Spec("BELOW_MIN").seats(o -> 1, o -> 4);

        for (var def : List.of(overCapacity, cannotStart, belowMin)) {
            assertThatThrownBy(() -> new GameRegistry(List.of(def)))
                    .as(def.id())
                    .isInstanceOf(IllegalStateException.class).hasMessageContaining(def.id());
        }
    }

    @Test
    void betting_is_tichu_only() {
        // RoomChipService 가 칩 정산을 티츄 팀 승패에 묶어 둬서 다른 게임이 BETTING 을 선언하면 정산되지 않는다.
        assertThatThrownBy(() -> new GameRegistry(List.of(new Spec("CHIPS").options(EnumSet.of(RoomOption.BETTING)))))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("CHIPS").hasMessageContaining("BETTING");
        assertThat(new GameRegistry(List.of(tichuMetadataOnly())).find("TICHU")).isPresent();
    }

    private static boolean teams(Map<RoomOption, String> options) {
        return "TEAMS_2V2".equals(options.get(RoomOption.TEAM_MODE));
    }

    /** 검사를 하나씩 어기게 고칠 수 있는 정의(기본은 2~4인·옵션 없음·포트 기본값 — 통과한다). */
    private static final class Spec implements GameDefinition {
        private final String id;
        private int min = 2;
        private int max = 4;
        private Integer defaultPlayers;
        private int defaultTurnSeconds = 0;
        private List<Integer> turnChoices = List.of(0, 30, 60, 90);
        private EnumSet<RoomOption> options = EnumSet.noneOf(RoomOption.class);
        private ToIntFunction<Map<RoomOption, String>> toStart;
        private ToIntFunction<Map<RoomOption, String>> capacity;

        Spec(String id) {
            this.id = id;
        }

        Spec players(int min, int max) {
            this.min = min;
            this.max = max;
            return this;
        }

        Spec defaultPlayers(int n) {
            this.defaultPlayers = n;
            return this;
        }

        Spec turns(int defaultSeconds, List<Integer> choices) {
            this.defaultTurnSeconds = defaultSeconds;
            this.turnChoices = choices;
            return this;
        }

        Spec options(EnumSet<RoomOption> options) {
            this.options = options;
            return this;
        }

        Spec seats(ToIntFunction<Map<RoomOption, String>> toStart, ToIntFunction<Map<RoomOption, String>> capacity) {
            this.toStart = toStart;
            this.capacity = capacity;
            return this;
        }

        @Override public String id() { return id; }
        @Override public String displayName() { return id; }
        @Override public String shortDescription() { return ""; }
        @Override public int minPlayers() { return min; }
        @Override public int maxPlayers() { return max; }
        @Override public GameStatus status() { return GameStatus.AVAILABLE; }
        @Override public Set<RoomOption> supportedRoomOptions() { return EnumSet.copyOf(options); }
        @Override public int defaultPlayers() { return defaultPlayers != null ? defaultPlayers : max; }
        @Override public int defaultTurnSeconds() { return defaultTurnSeconds; }
        @Override public List<Integer> turnSecondsChoices() { return turnChoices; }
        @Override public int capacityFor(Map<RoomOption, String> o) { return capacity != null ? capacity.applyAsInt(o) : max; }
        @Override public int playersToStart(Map<RoomOption, String> o) { return toStart != null ? toStart.applyAsInt(o) : min; }
        @Override public GameEngine newEngine(GameContext ctx) { throw new UnsupportedOperationException(); }
    }

    /**
     * 카탈로그 정렬은 <b>실제</b> 티츄 메타데이터(AVAILABLE / "티츄")로 검증해야 의미가
     * 있으므로 stub 으로 바꾸지 않는다. D-98 이후 생성자가 엔진용 협력자를 받지만
     * {@code id()/displayName()/status()} 는 그것들을 건드리지 않으므로 null 로 충분하다.
     */
    private static GameDefinition tichuMetadataOnly() {
        return new TichuGameDefinition(null, null, null, null);
    }

    /** 테스트 전용 {@link GameDefinition} stub — {@link FakeGameDefinition} 로 분리. */
    private static GameDefinition stub(String id, String name, GameStatus status) {
        return new FakeGameDefinition(id, name, status);
    }
}
