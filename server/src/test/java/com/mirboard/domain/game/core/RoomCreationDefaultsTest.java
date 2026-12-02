package com.mirboard.domain.game.core;

import static org.assertj.core.api.Assertions.assertThat;

import com.mirboard.domain.game.skullking.SkullKingGameDefinition;
import com.mirboard.domain.game.tichu.TichuGameDefinition;
import org.junit.jupiter.api.Test;

/**
 * D-130 — 방 만들기의 처음 선택(인원·턴 제한)도 게임이 선언한다. 기본은 지금까지의 동작 그대로 — 인원은 최대, 턴 제한은
 * 끔 — 이라 티츄·스컬킹은 한 줄도 바꾸지 않는다. 원카드만 4명·30초(설계 §3.1 의 기본 4, 버티기 대응 — 사용자 결정).
 *
 * <p>D-131 — 이 값은 서버의 생략 기본이기도 하다({@code RoomService} — {@code RoomServiceCreateDefaultsTest}). 정의는
 * 저장소를 생성자로 받지만 이 메서드는 쓰지 않으므로 null 로 인스턴스를 만든다(예전 RematchSupportTest 와 같은 방식).
 *
 * <p>D-360 — "선언값은 모달이 고를 수 있는 값"(기본 인원이 범위 안, 기본 턴이 선택지 안) 검사는 세 게임만 보던 것을 지우고
 * {@code GameRegistry} 의 기동 검사(모든 정의 — {@code GameRegistryTest})로 옮겼다.
 */
class RoomCreationDefaultsTest {

    @Test
    void defaults_are_the_largest_table_without_a_turn_limit() {
        GameDefinition bare = new GameDefinition() {
            @Override public String id() { return "BARE"; }
            @Override public String displayName() { return "BARE"; }
            @Override public String shortDescription() { return ""; }
            @Override public int minPlayers() { return 2; }
            @Override public int maxPlayers() { return 5; }
            @Override public GameStatus status() { return GameStatus.AVAILABLE; }
            @Override public GameEngine newEngine(GameContext ctx) {
                throw new UnsupportedOperationException();
            }
        };

        assertThat(bare.defaultPlayers()).isEqualTo(5);
        assertThat(bare.defaultTurnSeconds()).isZero();
    }

    @Test
    void tichu_keeps_four_seats_without_a_turn_limit() {
        TichuGameDefinition tichu = new TichuGameDefinition(null, null, null, null);

        assertThat(tichu.defaultPlayers()).isEqualTo(4);
        assertThat(tichu.defaultTurnSeconds()).isZero();
    }

    @Test
    void skull_king_keeps_eight_seats_without_a_turn_limit() {
        SkullKingGameDefinition skullKing = new SkullKingGameDefinition(null, null, null);

        assertThat(skullKing.defaultPlayers()).isEqualTo(8);
        assertThat(skullKing.defaultTurnSeconds()).isZero();
    }

    /**
     * D-360 — 티츄·스컬킹은 정의 단위 테스트가 따로 없어 카탈로그 선언값을 여기서 본다(예전에는 {@code GameCatalogIntegrationTest}
     * 가 위치 games[N] 으로 단정했다). 다른 게임은 각자의 *GameDefinitionTest 가 본다.
     */
    @Test
    void tichu_catalog_entry_is_a_four_player_team_game_with_three_room_options() {
        TichuGameDefinition tichu = new TichuGameDefinition(null, null, null, null);

        assertThat(tichu.id()).isEqualTo("TICHU");
        assertThat(tichu.displayName()).isEqualTo("티츄");
        assertThat(tichu.minPlayers()).isEqualTo(4);
        assertThat(tichu.maxPlayers()).isEqualTo(4);
        assertThat(tichu.playerCounts()).containsExactly(4);
        // D-106 — 티츄만 목표 점수·팀·내기를 다 쓴다.
        assertThat(tichu.supportedRoomOptions())
                .containsExactlyInAnyOrder(RoomOption.TARGET_SCORE, RoomOption.TEAMS, RoomOption.BETTING);
    }

    @Test
    void skull_king_catalog_entry_is_a_two_to_eight_player_game_without_room_options() {
        SkullKingGameDefinition skullKing = new SkullKingGameDefinition(null, null, null);

        assertThat(skullKing.id()).isEqualTo("SKULL_KING");
        assertThat(skullKing.displayName()).isEqualTo("스컬킹");
        assertThat(skullKing.minPlayers()).isEqualTo(2);
        assertThat(skullKing.maxPlayers()).isEqualTo(8);
        assertThat(skullKing.playerCounts()).containsExactly(2, 3, 4, 5, 6, 7, 8);
        // D-106 — 10라운드 고정·개인전·칩 미지원이라 쓰는 옵션이 없다.
        assertThat(skullKing.supportedRoomOptions()).isEmpty();
        // D-154 — 턴 제한 선택지 기본은 끔·30·60·90.
        assertThat(skullKing.turnSecondsChoices()).containsExactly(0, 30, 60, 90);
    }
}
