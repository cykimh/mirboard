package com.mirboard.infra.bot;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mirboard.domain.game.scoring.UserGameStatsService;
import com.mirboard.domain.game.scoring.UserGameStatsService.GameStats;
import com.mirboard.domain.game.yutmadang.YutMadangGameDefinition;
import com.mirboard.domain.game.yutmadang.invariant.YutMadangInvariantChecker;
import com.mirboard.domain.game.yutmadang.persistence.YutMadangStateStore;
import com.mirboard.domain.game.yutmadang.state.EndReason;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.lobby.auth.BotUserRegistry;
import com.mirboard.domain.lobby.auth.User;
import com.mirboard.domain.lobby.auth.UserRepository;
import com.mirboard.domain.lobby.room.Room;
import com.mirboard.domain.lobby.room.RoomService;
import com.mirboard.domain.lobby.room.RoomSettingsUpdate;
import com.mirboard.domain.lobby.room.RoomStatus;
import com.mirboard.domain.lobby.room.TeamPolicy;
import com.mirboard.infra.ws.DesertionService;
import java.time.Clock;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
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
 * 윷마당 서버 전 배선 (S2, D-348) — 정의 등록 → 시작 이벤트 → 라운드 시작(선 추첨·시작 카드 제시) → 엔진 타이머(봇 고르기·차례 전체 마감)
 * / 봇 루프(정책, 차례 안 여러 액션) / 탈주 → 매치 종료 → 기록(V27). 그리고 손 카드가 비공개 뷰로만 가는 resync.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
@TestPropertySource(properties = {
        "mirboard.jwt.secret=yutmadang-flow-test-secret-must-be-32-bytes-or-more",
        "mirboard.bot.seed=4242",
        "mirboard.bot.delay-millis=0",
        "mirboard.scheduling.poll-interval-millis=50",
        "mirboard.yutmadang.status=AVAILABLE"
})
class YutMadangServerFlowIT {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer<?> PG = new PostgreSQLContainer<>("postgres:16-alpine");

    @Container
    static final GenericContainer<?> REDIS =
            new GenericContainer<>(DockerImageName.parse("redis:7-alpine")).withExposedPorts(6379);

    @DynamicPropertySource
    static void wireRedis(DynamicPropertyRegistry registry) {
        registry.add("spring.data.redis.host", REDIS::getHost);
        registry.add("spring.data.redis.port", REDIS::getFirstMappedPort);
    }

    @Autowired RoomService roomService;
    @Autowired BotUserRegistry bots;
    @Autowired YutMadangStateStore stateStore;
    @Autowired UserRepository users;
    @Autowired UserGameStatsService stats;
    @Autowired DesertionService desertion;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;

    @Test
    void two_bots_finish_a_match_and_it_is_recorded() {
        runAllBotMatch(2);
    }

    @Test
    void four_bots_finish_a_solo_match_and_it_is_recorded() {
        runAllBotMatch(4);
    }

    @Test
    void the_team_mode_setting_makes_a_four_seat_team_match_that_bots_finish() {
        long hostBot = bots.getBotIds().get(1);
        Room room = roomService.createRoom(hostBot, "ym-team", YutMadangGameDefinition.ID, TeamPolicy.SEQUENTIAL, false,
                RoomService.DEFAULT_TARGET_SCORE, 0, RoomService.DEFAULT_STAKE, null);
        room = roomService.updateSettings(room.roomId(), hostBot,
                new RoomSettingsUpdate(null, null, null, null, null, Map.of("TEAM_MODE", "TEAMS_2V2", "BOT_LEVEL", "HARD")));
        roomService.fillBots(room.roomId(), hostBot);
        room = roomService.startNow(room.roomId(), hostBot);
        assertThat(room.playerIds()).hasSize(4);

        YutMadangState ended = awaitEnded(room.roomId(), 90);
        assertThat(ended.mode()).isEqualTo(Mode.TEAMS_2V2);
        assertThat(ended.result().standings()).filteredOn(s -> s.rank() == 1).hasSize(2);
        assertRecorded(room.roomId(), 4);
    }

    /** 3인 — 사람이 시작 카드를 고르는 사이 탈주하면 고르기에서 빠지고 봇 둘이 끝까지 둔다. 사람은 패 + 탈주 1. */
    @Test
    void a_human_deserting_during_the_draft_leaves_the_bots_to_finish() {
        long human = human("ymdes");
        Room room = roomService.createRoom(human, "ym-desert", YutMadangGameDefinition.ID, TeamPolicy.SEQUENTIAL, true,
                RoomService.DEFAULT_TARGET_SCORE, 0, RoomService.DEFAULT_STAKE, 3);
        assertThat(room.status()).isEqualTo(RoomStatus.IN_GAME);
        String roomId = room.roomId();
        int humanSeat = room.playerIds().indexOf(human);
        assertThat(stateStore.load(roomId).orElseThrow().phase()).isEqualTo(Phase.DRAFT);

        assertThat(desertion.processDesertion(roomId, human)).isTrue();
        YutMadangState ended = awaitEnded(roomId, 60);
        assertThat(ended.seat(humanSeat).out()).isTrue();
        assertRecorded(roomId, 3);
        GameStats humanStats = stats.get(human, YutMadangGameDefinition.ID);
        assertThat(humanStats.loseCount()).isEqualTo(1);
        assertThat(humanStats.desertCount()).isEqualTo(1);
    }

    /** 사람이 손을 놓아도 고르기 20초 마감과 차례 전체 마감(1초)이 대신 둔다 — 시간 초과로 빠지지 않는다(룰 §11). */
    @Test
    void an_idle_human_is_carried_by_the_draft_deadline_and_the_whole_turn_timer() {
        long human = human("ymidle");
        Room room = roomService.createRoom(human, "ym-idle", YutMadangGameDefinition.ID, TeamPolicy.SEQUENTIAL, true,
                RoomService.DEFAULT_TARGET_SCORE, /*turnSeconds*/ 1, RoomService.DEFAULT_STAKE, 2);
        String roomId = room.roomId();
        int humanSeat = room.playerIds().indexOf(human);
        Awaitility.await("사람 차례가 저절로 지나감").atMost(40, TimeUnit.SECONDS).pollInterval(Duration.ofMillis(100))
                .until(() -> stateStore.load(roomId).map(s -> s.turnCount() >= 3).orElse(false));
        YutMadangState s = stateStore.load(roomId).orElseThrow();
        YutMadangInvariantChecker.check(s);
        assertThat(s.seat(humanSeat).hand()).isNotEmpty();
        assertThat(s.seat(humanSeat).out()).isFalse();
        assertThat(desertion.processDesertion(roomId, human)).isTrue();
        assertThat(awaitEnded(roomId, 10).result().reason()).isEqualTo(EndReason.DESERTED);
    }

    /** 손·제시 카드는 본인 비공개 뷰로만 — 공개 뷰에는 장수와 고르는 중 표시만. */
    @Test
    void resync_carries_my_offer_privately_and_only_counts_publicly() throws Exception {
        String alice = registerAndLogin("ymal" + UUID.randomUUID().toString().substring(0, 4));
        String bob = registerAndLogin("ymbo" + UUID.randomUUID().toString().substring(0, 4));
        MvcResult created = mockMvc.perform(post("/api/rooms").header("Authorization", "Bearer " + alice)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", "ym-resync", "gameType", "YUT_MADANG"))))
                .andExpect(status().isCreated()).andReturn();
        String roomId = objectMapper.readTree(created.getResponse().getContentAsString()).get("roomId").asText();
        mockMvc.perform(post("/api/rooms/" + roomId + "/join").header("Authorization", "Bearer " + bob))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/rooms/" + roomId + "/start").header("Authorization", "Bearer " + alice))
                .andExpect(status().isOk());

        for (String token : new String[] {alice, bob}) {
            MvcResult r = mockMvc.perform(get("/api/rooms/" + roomId + "/resync").header("Authorization", "Bearer " + token))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.phase").value("DRAFT"))
                    .andExpect(jsonPath("$.tableView.seats.length()").value(2))
                    .andExpect(jsonPath("$.tableView.seats[0].choosing").value(true))
                    .andExpect(jsonPath("$.tableView.board.sides[0].length()").value(4))
                    .andExpect(jsonPath("$.privateHand.offer.length()").value(3))
                    .andExpect(jsonPath("$.privateHand.hand.length()").value(0))
                    .andReturn();
            JsonNode body = objectMapper.readTree(r.getResponse().getContentAsString());
            String table = body.get("tableView").toString();
            for (JsonNode card : body.get("privateHand").get("offer")) {
                assertThat(table).doesNotContain(card.asText());
            }
        }
    }

    private long human(String prefix) {
        return users.save(User.create(prefix + UUID.randomUUID().toString().substring(0, 4), "x", Clock.systemUTC()))
                .getId();
    }

    private void runAllBotMatch(int capacity) {
        long hostBot = bots.getBotIds().get(capacity - 2);
        Room room = roomService.createRoom(hostBot, "ym-bots-" + capacity, YutMadangGameDefinition.ID,
                TeamPolicy.SEQUENTIAL, true, RoomService.DEFAULT_TARGET_SCORE, 0, RoomService.DEFAULT_STAKE, capacity);
        assertThat(room.status()).isEqualTo(RoomStatus.IN_GAME);
        assertThat(room.playerIds()).hasSize(capacity);
        YutMadangState ended = awaitEnded(room.roomId(), 90);
        assertThat(ended.seatCount()).isEqualTo(capacity);
        assertThat(ended.result().reason()).isEqualTo(EndReason.FINISHED);
        assertRecorded(room.roomId(), capacity);
    }

    private YutMadangState awaitEnded(String roomId, int seconds) {
        Awaitility.await("판 종료").atMost(seconds, TimeUnit.SECONDS).pollInterval(Duration.ofMillis(100))
                .until(() -> stateStore.load(roomId).map(YutMadangState::ended).orElse(false));
        YutMadangState state = stateStore.load(roomId).orElseThrow();
        YutMadangInvariantChecker.check(state);
        return state;
    }

    private void assertRecorded(String roomId, int seats) {
        Awaitility.await("매치 기록").atMost(10, TimeUnit.SECONDS).pollInterval(Duration.ofMillis(100))
                .until(() -> jdbc.queryForObject(
                        "SELECT COUNT(*) FROM yut_madang_match_results WHERE room_id = ?", Integer.class, roomId) == 1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM yut_madang_match_participants p"
                        + " JOIN yut_madang_match_results r ON r.id = p.match_id WHERE r.room_id = ?",
                Integer.class, roomId)).isEqualTo(seats);
    }

    private String registerAndLogin(String username) throws Exception {
        String body = objectMapper.writeValueAsString(Map.of("username", username, "password", "validpass1"));
        mockMvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON).content(body));
        MvcResult login = mockMvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andReturn();
        return objectMapper.readTree(login.getResponse().getContentAsString()).get("accessToken").asText();
    }
}
