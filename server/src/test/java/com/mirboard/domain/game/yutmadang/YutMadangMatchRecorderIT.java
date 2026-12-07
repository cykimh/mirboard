package com.mirboard.domain.game.yutmadang;

import static org.assertj.core.api.Assertions.assertThat;

import com.mirboard.domain.game.core.HeadToHeadSource;
import com.mirboard.domain.game.scoring.UserGameStatsService;
import com.mirboard.domain.game.scoring.UserGameStatsService.GameStats;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.event.YutMadangMatchCompleted;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.Piece;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import com.mirboard.domain.lobby.auth.BotUserRegistry;
import com.mirboard.domain.lobby.auth.User;
import com.mirboard.domain.lobby.auth.UserRepository;
import java.time.Clock;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

/** 윷마당 매치 종료가 매치 기록(V27) + 게임별 전적(승패·개인전/팀 ELO·탈주·봇 판)·상대 전적으로 남는지 (룰 §13·§14, D-348). */
@SpringBootTest
@Testcontainers
@TestPropertySource(properties = "mirboard.jwt.secret=yutmadang-recorder-test-secret-must-be-32-bytes-or-more")
class YutMadangMatchRecorderIT {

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

    @Autowired ApplicationEventPublisher publisher;
    @Autowired UserGameStatsService stats;
    @Autowired UserRepository users;
    @Autowired BotUserRegistry bots;
    @Autowired JdbcTemplate jdbc;
    @Autowired List<HeadToHeadSource> headToHead;

    private final YutMadangEngine engine = new YutMadangEngine(45);

    private long human() {
        return users.save(User.create("ym" + UUID.randomUUID().toString().replace("-", "").substring(0, 8), "x",
                Clock.systemUTC())).getId();
    }

    private GameStats yut(long userId) {
        return stats.get(userId, YutMadangGameDefinition.ID);
    }

    /** 좌석 {@code seat} 의 편이 마지막 말을 내며 이긴 판. */
    private YutMadangState wonBy(YutMadangState s, int seat) {
        int side = s.sideOf(seat);
        int n = s.side(side).size();
        for (int i = 1; i < n; i++) {
            s = YutMadangStates.piece(s, side, i, Piece.DONE);
        }
        s = YutMadangStates.results(YutMadangStates.at(s, side, 0, 19), YutResult.GAE);
        return engine.apply(s, seat, new YutMadangAction.Move(0, 0, null), YutRandom.scripted(), 0).newState();
    }

    @Test
    void a_two_player_match_records_rows_and_moves_ratings_and_head_to_head() {
        long a = human();
        long b = human();
        YutMadangState ended = wonBy(YutMadangStates.solo2(), 0);
        String room = UUID.randomUUID().toString();
        publisher.publishEvent(new YutMadangMatchCompleted(room, List.of(a, b), ended));

        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM yut_madang_match_results WHERE room_id = ?", Integer.class,
                room)).isEqualTo(1);
        assertThat(yut(a).winCount()).isEqualTo(1);
        assertThat(yut(b).loseCount()).isEqualTo(1);
        assertThat(yut(a).rating()).isGreaterThan(UserGameStatsService.DEFAULT_RATING);
        assertThat(yut(a).rating()).isGreaterThan(yut(b).rating());
        HeadToHeadSource h2h = headToHead.stream().filter(h -> h.gameType().equals("YUT_MADANG")).findFirst().orElseThrow();
        assertThat(h2h.against(a)).singleElement().satisfies(r -> {
            assertThat(r.opponentId()).isEqualTo(b);
            assertThat(r.wins()).isEqualTo(1);
        });
    }

    @Test
    void a_team_match_wins_for_both_partners_and_partners_are_not_opponents() {
        long[] p = {human(), human(), human(), human()};
        YutMadangState ended = wonBy(YutMadangStates.playing(Mode.TEAMS_2V2, 4, 2), 2);
        publisher.publishEvent(new YutMadangMatchCompleted(UUID.randomUUID().toString(), List.of(p[0], p[1], p[2], p[3]),
                ended));
        assertThat(yut(p[0]).winCount()).isEqualTo(1);
        assertThat(yut(p[2]).winCount()).isEqualTo(1);
        assertThat(yut(p[1]).loseCount()).isEqualTo(1);
        assertThat(yut(p[3]).loseCount()).isEqualTo(1);
        HeadToHeadSource h2h = headToHead.stream().filter(h -> h.gameType().equals("YUT_MADANG")).findFirst().orElseThrow();
        assertThat(h2h.against(p[0])).extracting(HeadToHeadSource.Row::opponentId).containsExactlyInAnyOrder(p[1], p[3]);
    }

    @Test
    void a_deserter_loses_with_a_desertion_and_a_bot_match_only_moves_a_quarter() {
        long human = human();
        long bot = bots.getBotIds().get(0);
        YutMadangState ended = engine.desert(YutMadangStates.solo2(), 0, YutRandom.scripted(), 0).newState();
        publisher.publishEvent(new YutMadangMatchCompleted(UUID.randomUUID().toString(), List.of(human, bot), ended));
        GameStats g = yut(human);
        assertThat(g.loseCount()).isEqualTo(1);
        assertThat(g.desertCount()).isEqualTo(1);
        assertThat(g.rating()).isBetween(UserGameStatsService.DEFAULT_RATING - 5, UserGameStatsService.DEFAULT_RATING);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM user_game_stats WHERE user_id = ? AND game_type = 'YUT_MADANG'",
                Integer.class, bot)).isZero();
    }
}
