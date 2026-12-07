package com.mirboard.infra.rest.users;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mirboard.domain.game.scoring.RatedMatchPolicy;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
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

/**
 * Phase 8D — GET /api/users/{id}/stats 검증. 신규 가입 사용자는 rating 1000 +
 * tier MISSILE(D-164·D-167 — 시작 1000점).
 */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
@TestPropertySource(properties = {
        "mirboard.jwt.secret=userstats-test-secret-must-be-32-bytes-or-more"
})
class UserStatsIntegrationTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    @Container
    static final GenericContainer<?> REDIS =
            new GenericContainer<>(DockerImageName.parse("redis:7-alpine"))
                    .withExposedPorts(6379);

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
    com.mirboard.domain.game.scoring.UserGameStatsService gameStats;

    @Test
    void new_user_starts_at_bronze_with_rating_1000() throws Exception {
        long userId = registerAndGetId("usalice", "validpass1");
        String token = login("usalice", "validpass1");

        mockMvc.perform(get("/api/users/" + userId + "/stats")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.userId").value(userId))
                .andExpect(jsonPath("$.username").value("usalice"))
                .andExpect(jsonPath("$.winCount").value(0))
                .andExpect(jsonPath("$.loseCount").value(0))
                .andExpect(jsonPath("$.rating").value(1000))
                .andExpect(jsonPath("$.tier").value("MISSILE"));
    }

    @Test
    void unknown_user_returns_404() throws Exception {
        registerAndGetId("uslookup", "validpass1");
        String token = login("uslookup", "validpass1");

        mockMvc.perform(get("/api/users/999999/stats")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    @Test
    void ranking_defaults_to_all_games_this_month_and_excludes_bots() throws Exception {
        long me = registerAndGetId("rkuser", "validpass1");
        String token = login("rkuser", "validpass1");
        // D-199·D-209 — 랭킹은 이번 달에 한 판이라도 기록된 사람만 싣는다. gameType 을 안 주면 전체(모든 게임 합).
        gameStats.record(me, "TICHU", true, 20, false, RatedMatchPolicy.UNRATED);
        gameStats.record(me, "ONE_CARD", false, null, false, RatedMatchPolicy.UNRATED);
        gameStats.record(me, "TICHU", true, 20, false, RatedMatchPolicy.UNRATED);

        mockMvc.perform(get("/api/users/ranking?limit=100")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.gameType").value("ALL"))
                .andExpect(jsonPath("$.month").value(
                        java.time.YearMonth.now(java.time.ZoneId.of("Asia/Seoul")).toString()))
                // 두 게임의 합 + 승률 + 최근 결과(오래된 것 → 최근).
                .andExpect(jsonPath("$.entries[?(@.username == 'rkuser')].winCount").value(2))
                .andExpect(jsonPath("$.entries[?(@.username == 'rkuser')].loseCount").value(1))
                .andExpect(jsonPath("$.entries[?(@.username == 'rkuser')].winRate").value(67))
                .andExpect(jsonPath("$.entries[?(@.username == 'rkuser')].recent").value("WLW"))
                // 계급은 통합 레이팅에서(D-305).
                .andExpect(jsonPath("$.entries[?(@.username == 'rkuser')].rating").value(1040))
                .andExpect(jsonPath("$.entries[?(@.username == 'rkuser')].tier").value("BRONZE_STAR"));

        mockMvc.perform(get("/api/users/ranking?gameType=all&limit=5")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.gameType").value("ALL"))
                .andExpect(jsonPath("$.entries").isArray())
                // 시드 봇(bot_*)은 랭킹에서 제외 — 어떤 entry 도 bot_ 로 시작하지 않음.
                .andExpect(jsonPath("$.entries[?(@.username =~ /bot_.*/)]").isEmpty())
                .andExpect(jsonPath("$.entries[0].rank").value(1));
    }

    // ---------- D-115 — 게임별 전적 ----------

    @Test
    void stats_lists_per_game_records_and_puts_the_unified_rating_at_top_level() throws Exception {
        long userId = registerAndGetId("gsmulti", "validpass1");
        String token = login("gsmulti", "validpass1");
        gameStats.record(userId, "TICHU", true, 20, false, RatedMatchPolicy.UNRATED);
        gameStats.record(userId, "SKULL_KING", false, -35, true, RatedMatchPolicy.UNRATED);

        mockMvc.perform(get("/api/users/" + userId + "/stats")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                // D-305 — 최상위 rating·tier 는 통합 레이팅(1000 → 1020 → 985). 승·패는 TICHU 호환 값 그대로.
                .andExpect(jsonPath("$.rating").value(985))
                .andExpect(jsonPath("$.tier").value("BULLET"))
                .andExpect(jsonPath("$.winCount").value(1))
                // 통합 행('*')은 게임 목록에 없다.
                .andExpect(jsonPath("$.games.length()").value(2))
                // 게임별 rating 은 그 게임에서 얻고 잃은 만큼(기록용), tier 는 어느 줄이든 통합 계급.
                .andExpect(jsonPath("$.games[?(@.gameType == 'TICHU')].rating").value(1020))
                .andExpect(jsonPath("$.games[?(@.gameType == 'TICHU')].tier").value("BULLET"))
                .andExpect(jsonPath("$.games[?(@.gameType == 'SKULL_KING')].rating").value(965))
                .andExpect(jsonPath("$.games[?(@.gameType == 'SKULL_KING')].desertCount").value(1))
                .andExpect(jsonPath("$.games[?(@.gameType == 'SKULL_KING')].tier").value("BULLET"));
    }

    @Test
    void ranking_is_per_game() throws Exception {
        long sk = registerAndGetId("gsskonly", "validpass1");
        long tc = registerAndGetId("gstconly", "validpass1");
        String token = login("gsskonly", "validpass1");
        gameStats.record(sk, "SKULL_KING", true, 300, false, RatedMatchPolicy.UNRATED);
        gameStats.record(tc, "TICHU", true, 400, false, RatedMatchPolicy.UNRATED);

        mockMvc.perform(get("/api/users/ranking?gameType=SKULL_KING&limit=100")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.gameType").value("SKULL_KING"))
                .andExpect(jsonPath("$.entries[?(@.username == 'gsskonly')].rating").value(1300))
                .andExpect(jsonPath("$.entries[?(@.username == 'gsskonly')].winRate").value(100))
                .andExpect(jsonPath("$.entries[?(@.username == 'gsskonly')].recent").value("W"))
                .andExpect(jsonPath("$.entries[?(@.username == 'gstconly')]").isEmpty());
    }

    @Test
    void ranking_for_unknown_game_is_404() throws Exception {
        registerAndGetId("gsunknown", "validpass1");
        String token = login("gsunknown", "validpass1");

        mockMvc.perform(get("/api/users/ranking?gameType=NOPE")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    /** D-160 — 랭킹 탭 순서: 전체에서 많이 한 게임부터(승+패 합). */
    @Test
    void game_plays_are_ordered_by_total_plays() throws Exception {
        long oc = registerAndGetId("gsocmany", "validpass1");
        String token = login("gsocmany", "validpass1");
        for (int i = 0; i < 6; i++) {
            gameStats.record(oc, "ONE_CARD", i % 2 == 0, null, false, RatedMatchPolicy.UNRATED);
        }

        mockMvc.perform(get("/api/users/ranking/games")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.games[0].gameType").value("ONE_CARD"))
                .andExpect(jsonPath("$.games[0].plays").value(org.hamcrest.Matchers.greaterThanOrEqualTo(6)));
    }

    @Test
    void me_win_lose_is_the_sum_over_games() throws Exception {
        long userId = registerAndGetId("gsme", "validpass1");
        String token = login("gsme", "validpass1");
        gameStats.record(userId, "TICHU", true, null, false, RatedMatchPolicy.UNRATED);
        gameStats.record(userId, "SKULL_KING", false, null, false, RatedMatchPolicy.UNRATED);
        gameStats.record(userId, "SKULL_KING", true, null, false, RatedMatchPolicy.UNRATED);

        mockMvc.perform(get("/api/me").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.winCount").value(2))
                .andExpect(jsonPath("$.loseCount").value(1));
    }

    /** D-164·D-305 — 금훈장(1400+) 이상은 통합 레이팅 순위로 왕관. 최고점이면 별왕관이다. */
    @Test
    void the_top_gold_badge_wears_the_star_crown() throws Exception {
        long top = registerAndGetId("gscrown", "validpass1");
        String token = login("gscrown", "validpass1");
        gameStats.record(top, "ONE_CARD", true, 8000, false, RatedMatchPolicy.UNRATED);

        mockMvc.perform(get("/api/users/" + top + "/stats").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tier").value("STAR_CROWN"))
                .andExpect(jsonPath("$.games[?(@.gameType == 'ONE_CARD')].tier").value("STAR_CROWN"));
        // D-199 — 랭킹 순서는 이번 달 승수지만 계급은 그대로 누적 레이팅 순위에서 온다.
        mockMvc.perform(get("/api/users/ranking?gameType=ONE_CARD&limit=100").header("Authorization", "Bearer " + token))
                .andExpect(jsonPath("$.entries[?(@.username == 'gscrown')].tier").value("STAR_CROWN"));
    }

    /**
     * D-198 — 명예 계정(기본 설정 `창엽2`)은 모든 게임에서 별왕관으로 보이기만 한다. 레이팅·순위는 그대로이고 다른 사람의 계급도 그대로다.
     * 가입은 자모가 풀린(NFD) 이름으로 해서 NFC 비교까지 끝에서 끝으로 본다.
     */
    @Test
    void honorary_user_wears_the_honorary_tier_everywhere_without_touching_rating_or_order() throws Exception {
        String nfd = java.text.Normalizer.normalize("창엽2", java.text.Normalizer.Form.NFD);
        long hon = registerAndGetId(nfd, "validpass1");
        long other = registerAndGetId("hnother", "validpass1");
        String token = login(nfd, "validpass1");
        gameStats.record(hon, "YACHT", false, -50, false, RatedMatchPolicy.UNRATED);    // 점수로는 총알
        gameStats.record(other, "YACHT", true, 100, false, RatedMatchPolicy.UNRATED);  // 점수로는 은별

        // 전적: 한 게임 줄·최상위(통합)·fixedTier 모두 명예 계급, 레이팅은 그대로.
        mockMvc.perform(get("/api/users/" + hon + "/stats").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("창엽2"))
                .andExpect(jsonPath("$.tier").value("SKULL"))
                .andExpect(jsonPath("$.rating").value(950))
                .andExpect(jsonPath("$.fixedTier").value("SKULL"))
                .andExpect(jsonPath("$.games[?(@.gameType == 'YACHT')].tier").value("SKULL"))
                .andExpect(jsonPath("$.games[?(@.gameType == 'YACHT')].rating").value(950));

        // 보통 계정은 그대로, fixedTier 없음.
        mockMvc.perform(get("/api/users/" + other + "/stats").header("Authorization", "Bearer " + token))
                .andExpect(jsonPath("$.fixedTier").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.games[?(@.gameType == 'YACHT')].tier").value("SILVER_STAR"));

        // 랭킹: 순서는 이번 달 승수 그대로(1승이 먼저), 계급 표시만 해골(D-335).
        mockMvc.perform(get("/api/users/ranking?gameType=YACHT&limit=100").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.entries[?(@.username == '창엽2')].tier").value("SKULL"))
                .andExpect(jsonPath("$.entries[?(@.username == '창엽2')].rating").value(950))
                .andExpect(jsonPath("$.entries[?(@.username == '창엽2')].rank").value(2))
                .andExpect(jsonPath("$.entries[?(@.username == 'hnother')].rank").value(1))
                .andExpect(jsonPath("$.entries[?(@.username == 'hnother')].tier").value("SILVER_STAR"));
    }

    // ---------- helpers ----------

    private long registerAndGetId(String username, String password) throws Exception {
        var body = objectMapper.writeValueAsString(
                Map.of("username", username, "password", password));
        MvcResult res = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString())
                .get("userId").asLong();
    }

    private String login(String username, String password) throws Exception {
        var body = objectMapper.writeValueAsString(
                Map.of("username", username, "password", password));
        MvcResult res = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString())
                .get("accessToken").asText();
    }
}
