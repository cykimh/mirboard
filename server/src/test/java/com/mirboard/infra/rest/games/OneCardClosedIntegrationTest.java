package com.mirboard.infra.rest.games;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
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
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

/**
 * D-131 — 원카드를 다시 닫는 설정(`MIRBOARD_ONECARD_STATUS=COMING_SOON`, 운영 런북 `docs/deploy.md` 의 되돌리기)이 그대로
 * 듣는지 고정한다. 공개 전에는 기본값이 이 경로를 늘 지켰지만, 공개 뒤에는 설정을 준 이 테스트만 지킨다 — 카탈로그에는
 * "준비 중"으로 공개 게임 뒤에 오고, 방은 만들 수 없다(`RoomService` 가 AVAILABLE 만 허용).
 */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
@TestPropertySource(properties = {
        "mirboard.jwt.secret=onecard-closed-test-secret-must-be-32-bytes-or-more",
        "mirboard.onecard.status=COMING_SOON"
})
class OneCardClosedIntegrationTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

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
    void a_closed_one_card_is_listed_as_coming_soon_after_the_open_games() throws Exception {
        String token = authenticate("closedc6e6");

        mockMvc.perform(get("/api/games").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.games.length()").value(10))
                // D-190·D-200·D-214·D-223·D-281·D-287·D-330 — 오목·얏추(YACHT, D-207 — 이름순으로 오목 앞)·구름항로·씨앗포·담바둑·별자리 수판·낱말 온도도 공개라 열린 게임(이름순)에 끼고, 닫힌 원카드는 맨 뒤다.
                .andExpect(jsonPath("$.games[0].id").value("CLOUD_ROUTE"))
                .andExpect(jsonPath("$.games[1].id").value("WORD_TEMP"))
                .andExpect(jsonPath("$.games[2].id").value("DAMBADUK"))
                .andExpect(jsonPath("$.games[3].id").value("STAR_SQUARE"))
                .andExpect(jsonPath("$.games[4].id").value("SKULL_KING"))
                .andExpect(jsonPath("$.games[5].id").value("ARTILLERY"))
                .andExpect(jsonPath("$.games[6].id").value("YACHT"))
                .andExpect(jsonPath("$.games[7].id").value("OMOK"))
                .andExpect(jsonPath("$.games[8].id").value("TICHU"))
                .andExpect(jsonPath("$.games[9].id").value("ONE_CARD"))
                .andExpect(jsonPath("$.games[9].status").value("COMING_SOON"));
    }

    @Test
    void a_closed_one_card_room_cannot_be_created() throws Exception {
        String token = authenticate("closedr90c");

        mockMvc.perform(post("/api/rooms")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "원카드 방", "gameType", "ONE_CARD"))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error.code").value("GAME_NOT_AVAILABLE"));
    }

    private String authenticate(String username) throws Exception {
        var body = objectMapper.writeValueAsString(Map.of("username", username, "password", "validpass1"));
        mockMvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON).content(body));
        var login = mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(login.getResponse().getContentAsString()).get("accessToken").asText();
    }
}
