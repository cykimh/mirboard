package com.mirboard.infra.rest.games;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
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

    @Test
    void catalog_requires_authentication() throws Exception {
        mockMvc.perform(get("/api/games"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error.code").value("UNAUTHORIZED"));
    }

    /**
     * D-102 — 정렬은 status → displayName 이다. D-131 — 원카드가 공개돼(AVAILABLE) 게임이 모두 같은 상태라 이름순 —
     * 구름항로(D-214) · 낱말 온도(D-330) · 담바둑(D-281) · 별자리 수판(D-287) · 스컬킹 · 씨앗포(D-223) · 얏추(D-200, D-207 이름 바꿈 — 오목 앞으로) · 오목(D-190) · 원카드 · 티츄. (닫는 설정의 원카드는 {@code OneCardClosedIntegrationTest}.)
     */
    @Test
    void catalog_lists_every_game_when_authenticated() throws Exception {
        String token = authenticate();

        mockMvc.perform(get("/api/games").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.games").isArray())
                .andExpect(jsonPath("$.games.length()").value(10))
                // D-214 — 구름항로 공개. 같은 AVAILABLE 끼리 이름순이라 맨 앞(ㄱ).
                .andExpect(jsonPath("$.games[0].id").value("CLOUD_ROUTE"))
                .andExpect(jsonPath("$.games[0].displayName").value("구름항로"))
                .andExpect(jsonPath("$.games[0].minPlayers").value(2))
                .andExpect(jsonPath("$.games[0].maxPlayers").value(4))
                // D-215 — 판 길이(짧게·보통·길게).
                .andExpect(jsonPath("$.games[0].supportedRoomOptions").value(org.hamcrest.Matchers.contains("MATCH_LENGTH")))
                .andExpect(jsonPath("$.games[0].status").value("AVAILABLE"))
                .andExpect(jsonPath("$.games[0].playerCounts").value(org.hamcrest.Matchers.contains(2, 3, 4)))
                .andExpect(jsonPath("$.games[0].defaultPlayers").value(4))
                .andExpect(jsonPath("$.games[0].defaultTurnSeconds").value(30))
                .andExpect(jsonPath("$.games[0].turnSecondsChoices").value(org.hamcrest.Matchers.contains(0, 15, 30, 60)))
                // D-286 — 시간 라벨은 게임 선언, 기본 "턴 제한"·"끔"
                .andExpect(jsonPath("$.games[0].turnLimitLabel").value("턴 제한"))
                .andExpect(jsonPath("$.games[0].turnLimitZeroLabel").value("끔"))
                // D-330 — 낱말 온도 공개. 이름순 둘째(ㄴ) — 구름항로(ㄱ) 뒤·담바둑(ㄷ) 앞. 3~6인, 방 옵션은 봇 강도·판 길이,
                // 시간 줄은 출제자의 "힌트 제한"(D-286) — 끔이 없다.
                .andExpect(jsonPath("$.games[1].id").value("WORD_TEMP"))
                .andExpect(jsonPath("$.games[1].displayName").value("낱말 온도"))
                .andExpect(jsonPath("$.games[1].minPlayers").value(3))
                .andExpect(jsonPath("$.games[1].maxPlayers").value(6))
                .andExpect(jsonPath("$.games[1].status").value("AVAILABLE"))
                .andExpect(jsonPath("$.games[1].supportedRoomOptions").value(
                        org.hamcrest.Matchers.contains("BOT_LEVEL", "MATCH_LENGTH")))
                .andExpect(jsonPath("$.games[1].roomOptionChoices[0].values").value(
                        org.hamcrest.Matchers.contains("EASY", "NORMAL", "HARD")))
                .andExpect(jsonPath("$.games[1].roomOptionChoices[1].values").value(
                        org.hamcrest.Matchers.contains("SHORT", "NORMAL", "LONG")))
                .andExpect(jsonPath("$.games[1].playerCounts").value(org.hamcrest.Matchers.contains(3, 4, 5, 6)))
                .andExpect(jsonPath("$.games[1].defaultPlayers").value(4))
                .andExpect(jsonPath("$.games[1].defaultTurnSeconds").value(90))
                .andExpect(jsonPath("$.games[1].turnSecondsChoices").value(org.hamcrest.Matchers.contains(60, 90, 120, 180)))
                .andExpect(jsonPath("$.games[1].turnLimitLabel").value("힌트 제한"))
                .andExpect(jsonPath("$.games[1].turnLimitZeroLabel").value("끔"))
                // D-281 — 담바둑 공개. 같은 AVAILABLE 끼리 이름순 셋째(ㄷ) — 별자리 수판(ㅂ) 앞.
                .andExpect(jsonPath("$.games[2].id").value("DAMBADUK"))
                .andExpect(jsonPath("$.games[2].displayName").value("담바둑"))
                .andExpect(jsonPath("$.games[2].minPlayers").value(2))
                .andExpect(jsonPath("$.games[2].maxPlayers").value(3))
                .andExpect(jsonPath("$.games[2].supportedRoomOptions").value(org.hamcrest.Matchers.contains("BOT_LEVEL")))
                .andExpect(jsonPath("$.games[2].status").value("AVAILABLE"))
                .andExpect(jsonPath("$.games[2].defaultTurnSeconds").value(60))
                // D-287 — 별자리 수판 공개. 이름순 넷째(ㅂ). 시간 줄은 "퍼즐 제한"·0 = "자동"(D-286), 옵션 셋.
                .andExpect(jsonPath("$.games[3].id").value("STAR_SQUARE"))
                .andExpect(jsonPath("$.games[3].displayName").value("별자리 수판"))
                .andExpect(jsonPath("$.games[3].minPlayers").value(1))
                .andExpect(jsonPath("$.games[3].maxPlayers").value(4))
                .andExpect(jsonPath("$.games[3].status").value("AVAILABLE"))
                .andExpect(jsonPath("$.games[3].supportedRoomOptions").value(
                        org.hamcrest.Matchers.contains("BOT_LEVEL", "MATCH_LENGTH", "DIFFICULTY")))
                .andExpect(jsonPath("$.games[3].defaultTurnSeconds").value(0))
                .andExpect(jsonPath("$.games[3].turnSecondsChoices").value(
                        org.hamcrest.Matchers.contains(0, 180, 300, 480, 600, 900, 1200)))
                .andExpect(jsonPath("$.games[3].turnLimitLabel").value("퍼즐 제한"))
                .andExpect(jsonPath("$.games[3].turnLimitZeroLabel").value("자동"))
                .andExpect(jsonPath("$.games[4].id").value("SKULL_KING"))
                .andExpect(jsonPath("$.games[4].displayName").value("스컬킹"))
                .andExpect(jsonPath("$.games[4].minPlayers").value(2))
                .andExpect(jsonPath("$.games[4].maxPlayers").value(8))
                // D-106 — 스컬킹은 10라운드 고정·개인전·칩 미지원이라 쓰는 옵션이 없다.
                .andExpect(jsonPath("$.games[4].supportedRoomOptions").isArray())
                .andExpect(jsonPath("$.games[4].supportedRoomOptions.length()").value(0))
                .andExpect(jsonPath("$.games[4].status").value("AVAILABLE"))
                .andExpect(jsonPath("$.games[4].playerCounts").value(org.hamcrest.Matchers.contains(2, 3, 4, 5, 6, 7, 8)))
                // D-130 — 방 만들기의 처음 선택. 재정의하지 않은 게임은 최대 인원·턴 제한 끔(지금까지와 같다).
                .andExpect(jsonPath("$.games[4].defaultPlayers").value(8))
                .andExpect(jsonPath("$.games[4].defaultTurnSeconds").value(0))
                // D-154 — 턴 제한 선택지도 게임이 선언한다. 기본은 끔·30·60·90.
                .andExpect(jsonPath("$.games[4].turnSecondsChoices").value(org.hamcrest.Matchers.contains(0, 30, 60, 90)))
                // D-220~D-223 — 씨앗포: 2~4인(엔진은 6), 턴 30초, '끔' 없는 선택지 20·30·45·60. D-225 — 방 옵션은 모드(2:2 팀전) 하나.
                .andExpect(jsonPath("$.games[5].id").value("ARTILLERY"))
                .andExpect(jsonPath("$.games[5].displayName").value("씨앗포"))
                .andExpect(jsonPath("$.games[5].minPlayers").value(2))
                .andExpect(jsonPath("$.games[5].maxPlayers").value(4))
                .andExpect(jsonPath("$.games[5].supportedRoomOptions").value(org.hamcrest.Matchers.contains("TEAM_MODE")))
                .andExpect(jsonPath("$.games[5].roomOptionChoices[0].values").value(
                        org.hamcrest.Matchers.contains("SOLO", "TEAMS_2V2")))
                .andExpect(jsonPath("$.games[5].status").value("AVAILABLE"))
                .andExpect(jsonPath("$.games[5].playerCounts").value(org.hamcrest.Matchers.contains(2, 3, 4)))
                .andExpect(jsonPath("$.games[5].defaultPlayers").value(4))
                .andExpect(jsonPath("$.games[5].defaultTurnSeconds").value(30))
                .andExpect(jsonPath("$.games[5].turnSecondsChoices").value(org.hamcrest.Matchers.contains(20, 30, 45, 60)))
                // D-181~D-183·D-200 — 얏추(D-207, 코드 이름은 YACHT 그대로): 1~4인(혼자 하기), 방 옵션 없음, 차례 전체 45초, 선택지 끔·20·30·45·60.
                .andExpect(jsonPath("$.games[6].id").value("YACHT"))
                .andExpect(jsonPath("$.games[6].displayName").value("얏추"))
                .andExpect(jsonPath("$.games[6].minPlayers").value(1))
                .andExpect(jsonPath("$.games[6].maxPlayers").value(4))
                // D-202 — 진행 방식(차례대로 / 모두 같이)
                .andExpect(jsonPath("$.games[6].supportedRoomOptions.length()").value(1))
                .andExpect(jsonPath("$.games[6].supportedRoomOptions[0]").value("TURN_MODE"))
                .andExpect(jsonPath("$.games[6].roomOptionChoices[0].values").value(
                        org.hamcrest.Matchers.contains("SEQUENTIAL", "SIMULTANEOUS")))
                .andExpect(jsonPath("$.games[6].status").value("AVAILABLE"))
                .andExpect(jsonPath("$.games[6].playerCounts").value(org.hamcrest.Matchers.contains(1, 2, 3, 4)))
                .andExpect(jsonPath("$.games[6].defaultPlayers").value(4))
                .andExpect(jsonPath("$.games[6].defaultTurnSeconds").value(45))
                .andExpect(jsonPath("$.games[6].turnSecondsChoices").value(org.hamcrest.Matchers.contains(0, 20, 30, 45, 60)))
                .andExpect(jsonPath("$.games[7].id").value("OMOK"))
                .andExpect(jsonPath("$.games[7].displayName").value("오목"))
                .andExpect(jsonPath("$.games[7].minPlayers").value(2))
                .andExpect(jsonPath("$.games[7].maxPlayers").value(4))
                // D-176 — 모드·룰·봇 난이도(값을 가진 방 옵션). D-190 — 공개.
                .andExpect(jsonPath("$.games[7].supportedRoomOptions").value(
                        org.hamcrest.Matchers.contains("TEAM_MODE", "OMOK_RULE", "BOT_LEVEL")))
                .andExpect(jsonPath("$.games[7].status").value("AVAILABLE"))
                // D-196 — 할 수 있는 인원: 모드가 정원을 정해(1:1 → 2, 2:2 → 4) 3명은 없다. 나머지 게임은 min..max 그대로.
                .andExpect(jsonPath("$.games[7].playerCounts").value(org.hamcrest.Matchers.contains(2, 4)))
                .andExpect(jsonPath("$.games[7].defaultPlayers").value(2))
                .andExpect(jsonPath("$.games[7].defaultTurnSeconds").value(30))
                .andExpect(jsonPath("$.games[7].turnSecondsChoices").value(org.hamcrest.Matchers.contains(0, 15, 30, 60)))
                .andExpect(jsonPath("$.games[8].id").value("ONE_CARD"))
                .andExpect(jsonPath("$.games[8].displayName").value("원카드"))
                .andExpect(jsonPath("$.games[8].minPlayers").value(2))
                .andExpect(jsonPath("$.games[8].maxPlayers").value(6))
                // D-161·D-165 — 원카드는 경쟁 버튼 크기·찾기 난이도만 쓴다.
                .andExpect(jsonPath("$.games[8].supportedRoomOptions").value(
                        org.hamcrest.Matchers.contains("RACE_BUTTON_SIZE", "RACE_BUTTON_VISIBILITY")))
                // D-131 — 공개. 설정을 주지 않은 컨텍스트의 기본값이다.
                .andExpect(jsonPath("$.games[8].status").value("AVAILABLE"))
                .andExpect(jsonPath("$.games[8].playerCounts").value(org.hamcrest.Matchers.contains(2, 3, 4, 5, 6)))
                // D-130 — 원카드만 4명·30초를 선언한다(설계 §3.1 기본 4, 버티기 대응).
                .andExpect(jsonPath("$.games[8].defaultPlayers").value(4))
                .andExpect(jsonPath("$.games[8].defaultTurnSeconds").value(30))
                // D-154 — 원카드는 짧게: 끔·5·10·20·30.
                .andExpect(jsonPath("$.games[8].turnSecondsChoices").value(org.hamcrest.Matchers.contains(0, 5, 10, 20, 30)))
                .andExpect(jsonPath("$.games[9].id").value("TICHU"))
                .andExpect(jsonPath("$.games[9].displayName").value("티츄"))
                .andExpect(jsonPath("$.games[9].minPlayers").value(4))
                .andExpect(jsonPath("$.games[9].maxPlayers").value(4))
                // D-106 — 배열 순서는 RoomOption 선언 순서다. 클라가 인덱스가 아니라
                // includes() 로 읽으므로 순서 자체가 기능은 아니지만, 카탈로그는 계약이라
                // 필드명·값 집합·순서가 말없이 바뀌면 클라가 조용히 어긋난다.
                .andExpect(jsonPath("$.games[9].supportedRoomOptions.length()").value(3))
                .andExpect(jsonPath("$.games[9].supportedRoomOptions[0]").value("TARGET_SCORE"))
                .andExpect(jsonPath("$.games[9].supportedRoomOptions[1]").value("TEAMS"))
                .andExpect(jsonPath("$.games[9].supportedRoomOptions[2]").value("BETTING"))
                .andExpect(jsonPath("$.games[9].status").value("AVAILABLE"))
                .andExpect(jsonPath("$.games[9].playerCounts").value(org.hamcrest.Matchers.contains(4)))
                .andExpect(jsonPath("$.games[9].defaultPlayers").value(4))
                .andExpect(jsonPath("$.games[9].defaultTurnSeconds").value(0));
    }

    @Test
    void single_game_lookup_by_id() throws Exception {
        String token = authenticate();

        mockMvc.perform(get("/api/games/TICHU").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value("TICHU"))
                // D-106 — 목록과 단건이 같은 record 를 쓴다. 한쪽만 필드가 빠지는 회귀 방지.
                .andExpect(jsonPath("$.supportedRoomOptions.length()").value(3))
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
