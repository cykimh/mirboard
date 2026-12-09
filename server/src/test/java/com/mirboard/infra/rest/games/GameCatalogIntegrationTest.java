package com.mirboard.infra.rest.games;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mirboard.domain.game.core.GameDefinition;
import com.mirboard.domain.game.core.GameRegistry;
import com.mirboard.domain.game.core.HeadToHeadSource;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
@TestPropertySource(properties = {
        "mirboard.jwt.secret=catalog-test-secret-must-be-32-bytes-or-more"
})
class GameCatalogIntegrationTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer<?> MYSQL = new PostgreSQLContainer<>("postgres:16-alpine");

    // D-113 — 로그인 잠금·레이트리밋이 Redis 를 쓴다. 자기 컨테이너가 없으면 개발자 머신의
    // compose Redis 에 붙어 로컬에서만 통과했다(CI 21회 연속 실패의 원인).
    @Container
    static final GenericContainer<?> REDIS =
            new GenericContainer<>(DockerImageName.parse("redis:7-alpine")).withExposedPorts(6379);

    @DynamicPropertySource
    static void wireRedis(DynamicPropertyRegistry registry) {
        registry.add("spring.data.redis.host", REDIS::getHost);
        registry.add("spring.data.redis.port", REDIS::getFirstMappedPort);
    }

    @Autowired
    MockMvc mockMvc;

    @Autowired
    ObjectMapper objectMapper;

    @Autowired
    GameRegistry registry;

    @Autowired
    List<GameDefinition> definitions;

    @Autowired
    List<HeadToHeadSource> headToHeadSources;

    @Test
    void catalog_requires_authentication() throws Exception {
        mockMvc.perform(get("/api/games"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));
    }

    /**
     * D-102 — 정렬은 status → displayName 이다(규칙 자체는 {@code GameRegistryTest}·{@code GameSummaryOrderTest}). D-360 — 위치
     * games[N] 으로 단정하지 않는다: 앞 이름의 게임이 공개되면 뒤 게임 인덱스가 모두 밀려 이 테스트를 크게 다시 써야 했다. 여기서는
     * 응답 순서가 레지스트리 카탈로그 순서와 같은지, 모든 항목에 필드가 다 있는지만 본다. 게임별 선언값은 각 *GameDefinitionTest
     * (티츄·스컬킹은 {@code RoomCreationDefaultsTest})가 본다.
     */
    @Test
    void catalog_lists_every_game_in_registry_order_with_every_field() throws Exception {
        JsonNode games = catalog(authenticate());

        List<String> expected = registry.catalog().stream().map(GameDefinition::id).toList();
        assertThat(CatalogJson.ids(games)).containsExactlyElementsOf(expected);
        assertThat(games.size()).isEqualTo(registry.catalog().size());

        for (JsonNode g : games) {
            String id = g.get("id").asText();
            for (String text : List.of("id", "displayName", "status", "turnLimitLabel", "turnLimitZeroLabel")) {
                assertThat(g.path(text).asText()).as(id + "." + text).isNotBlank();
            }
            assertThat(g.path("shortDescription").isTextual()).as(id + ".shortDescription").isTrue();
            for (String number : List.of("minPlayers", "maxPlayers", "defaultPlayers", "defaultTurnSeconds")) {
                assertThat(g.path(number).isInt()).as(id + "." + number).isTrue();
            }
            for (String array : List.of("playerCounts", "turnSecondsChoices")) {
                assertThat(g.path(array).isArray() && !g.path(array).isEmpty()).as(id + "." + array).isTrue();
            }
            for (String array : List.of("supportedRoomOptions", "roomOptionChoices")) {
                assertThat(g.path(array).isArray()).as(id + "." + array).isTrue();
            }
        }
    }

    /**
     * 설정을 주지 않은 컨텍스트(운영이 타는 기본값)에서 공개된 게임은 카탈로그에 AVAILABLE 로 나온다. 새 게임이 공개돼도 깨지지
     * 않고(포함 검사), 공개 게임이 기본값 실수로 닫히면 깨진다. 닫는 설정의 경로는 {@code OneCardClosedIntegrationTest}·
     * {@code OnlyOneCardOpenIntegrationTest}.
     */
    @Test
    void public_games_are_available_in_the_default_context() throws Exception {
        JsonNode games = catalog(authenticate());

        List<String> available = new java.util.ArrayList<>();
        games.forEach(g -> {
            if (g.get("status").asText().equals("AVAILABLE")) available.add(g.get("id").asText());
        });
        // D-131·D-184·D-190·D-200·D-214·D-223·D-281·D-287·D-330 — 지금 공개된 열 게임.
        assertThat(available).contains("CLOUD_ROUTE", "WORD_TEMP", "DAMBADUK", "STAR_SQUARE", "SKULL_KING",
                "ARTILLERY", "YACHT", "OMOK", "ONE_CARD", "TICHU");
    }

    /**
     * 응답 매핑({@code GameSummary.of})을 대표 게임으로 본다 — 게임 선언값이 JSON 필드로 그대로 나가는지. 위치가 아니라 id 로 찾는다.
     */
    @Test
    void representative_entries_carry_their_declarations() throws Exception {
        JsonNode games = catalog(authenticate());

        // D-330·D-286 — 낱말 온도: 3~6인, 값을 가진 옵션 둘(선택지가 함께 나간다), 시간 줄 이름은 "힌트 제한"·끔이 없다.
        JsonNode wordTemp = CatalogJson.game(games, "WORD_TEMP");
        assertThat(wordTemp.get("displayName").asText()).isEqualTo("낱말 온도");
        assertThat(wordTemp.get("minPlayers").asInt()).isEqualTo(3);
        assertThat(wordTemp.get("maxPlayers").asInt()).isEqualTo(6);
        assertThat(CatalogJson.ints(wordTemp.get("playerCounts"))).containsExactly(3, 4, 5, 6);
        assertThat(wordTemp.get("defaultPlayers").asInt()).isEqualTo(4);
        assertThat(wordTemp.get("defaultTurnSeconds").asInt()).isEqualTo(90);
        assertThat(CatalogJson.ints(wordTemp.get("turnSecondsChoices"))).containsExactly(60, 90, 120, 180);
        assertThat(CatalogJson.texts(wordTemp.get("supportedRoomOptions"))).containsExactly("BOT_LEVEL", "MATCH_LENGTH");
        assertThat(CatalogJson.texts(wordTemp.get("roomOptionChoices").get(0).get("values")))
                .containsExactly("EASY", "NORMAL", "HARD");
        assertThat(CatalogJson.texts(wordTemp.get("roomOptionChoices").get(1).get("values")))
                .containsExactly("SHORT", "NORMAL", "LONG");
        assertThat(wordTemp.get("turnLimitLabel").asText()).isEqualTo("힌트 제한");
        assertThat(wordTemp.get("turnLimitZeroLabel").asText()).isEqualTo("끔");

        // D-287·D-286 — 별자리 수판: 0 의 이름이 "자동".
        JsonNode starSquare = CatalogJson.game(games, "STAR_SQUARE");
        assertThat(starSquare.get("turnLimitLabel").asText()).isEqualTo("퍼즐 제한");
        assertThat(starSquare.get("turnLimitZeroLabel").asText()).isEqualTo("자동");

        // D-106 — 배열 순서는 RoomOption 선언 순서다. 클라가 인덱스가 아니라 includes() 로 읽으므로 순서 자체가 기능은 아니지만,
        // 카탈로그는 계약이라 필드명·값 집합·순서가 말없이 바뀌면 클라가 조용히 어긋난다. D-130 — 재정의하지 않은 기본값(최대 인원·끔).
        JsonNode tichu = CatalogJson.game(games, "TICHU");
        assertThat(CatalogJson.texts(tichu.get("supportedRoomOptions"))).containsExactly("TARGET_SCORE", "TEAMS");
        assertThat(tichu.get("roomOptionChoices").isEmpty()).isTrue();
        assertThat(CatalogJson.ints(tichu.get("playerCounts"))).containsExactly(4);
        assertThat(tichu.get("defaultPlayers").asInt()).isEqualTo(4);
        assertThat(tichu.get("defaultTurnSeconds").asInt()).isZero();
        assertThat(tichu.get("turnLimitLabel").asText()).isEqualTo("턴 제한");
        assertThat(tichu.get("turnLimitZeroLabel").asText()).isEqualTo("끔");
    }

    /**
     * D-360 — 등록된 게임(공개 전 DISABLED 포함 — 정의 Bean 전부)마다 상대 전적 소스가 정확히 하나다. 빠뜨리면 프로필에서 그 게임
     * 상대 전적이 조용히 사라진다. 상대 전적이 뜻이 없는 게임은 아래 예외 목록에 이유와 함께 넣는다(지금은 없다). 이 컨텍스트가 뜬
     * 것 자체가 모든 정의가 {@code GameRegistry} 기동 검사를 통과했다는 뜻이다.
     */
    @Test
    void every_registered_game_has_exactly_one_head_to_head_source() {
        Set<String> withoutHeadToHead = Set.of();

        for (GameDefinition definition : definitions) {
            String id = definition.id();
            long count = headToHeadSources.stream().filter(source -> id.equals(source.gameType())).count();
            assertThat(count).as(id + " 의 HeadToHeadSource 수").isEqualTo(withoutHeadToHead.contains(id) ? 0 : 1);
        }
    }

    @Test
    void single_game_lookup_by_id() throws Exception {
        String token = authenticate();

        mockMvc.perform(get("/api/games/TICHU").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value("TICHU"))
                // D-106 — 목록과 단건이 같은 record 를 쓴다. 한쪽만 필드가 빠지는 회귀 방지.
                .andExpect(jsonPath("$.supportedRoomOptions.length()").value(2)) // D-386 — 판돈(BETTING)을 걷어 TARGET_SCORE·TEAMS
                .andExpect(jsonPath("$.defaultPlayers").value(4))
                .andExpect(jsonPath("$.defaultTurnSeconds").value(0))
                .andExpect(jsonPath("$.playerCounts").value(org.hamcrest.Matchers.contains(4)))
                .andExpect(jsonPath("$.status").value("AVAILABLE"));
    }

    @Test
    void unknown_game_returns_404_with_code() throws Exception {
        String token = authenticate();

        mockMvc.perform(get("/api/games/NONEXISTENT").header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("GAME_NOT_AVAILABLE"));
    }

    private JsonNode catalog(String token) throws Exception {
        MvcResult result = mockMvc.perform(get("/api/games").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.games").isArray())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).get("games");
    }

    private String authenticate() throws Exception {
        var body = objectMapper.writeValueAsString(
                Map.of("username", "catalogu", "password", "validpass1"));
        mockMvc.perform(post("/api/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
        MvcResult login = mockMvc.perform(post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode json = objectMapper.readTree(login.getResponse().getContentAsString());
        return json.get("accessToken").asText();
    }
}
