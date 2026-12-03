package com.mirboard.domain.game.yutmadang.persistence;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mirboard.domain.game.scoring.EloCalculator;
import com.mirboard.domain.game.scoring.RatedMatchPolicy;
import com.mirboard.domain.game.scoring.UserGameStatsService;
import com.mirboard.domain.game.yutmadang.YutMadangGameDefinition;
import com.mirboard.domain.game.yutmadang.event.YutMadangMatchCompleted;
import com.mirboard.domain.game.yutmadang.state.MatchResult;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.Standing;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.lobby.auth.BotUserRegistry;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * D-348 — 윷마당 매치 종료를 {@code yut_madang_match_results/participants} 에 적재하고 게임별 전적(YUT_MADANG 행)을 갱신한다
 * (`docs/game-port.md` "매치 기록기 계약"). 게스트가 낀 판도 ELO 적용(게스트 본인 것은 저장 안 함), 봇이 끼면 1/4(D-299 —
 * {@link RatedMatchPolicy}), 참가 점수(D-301)·통합 레이팅(D-305)은 {@code UserGameStatsService.record} 한 곳.
 *
 * <p>무승부는 없다(룰 §13). 개인전은 쌍대 방식({@link EloCalculator#freeForAllDeltas} — 점수 = 좌석 수 − 순위, 빠진 사람은 이미 맨 아래),
 * 2:2 는 팀 평균({@link EloCalculator#matchDeltas}, 팀 = seat % 2 — 오목과 같다).
 */
@Component
public class YutMadangMatchRecorder {

    private static final Logger log = LoggerFactory.getLogger(YutMadangMatchRecorder.class);
    private static final String GAME = YutMadangGameDefinition.ID;

    private final JdbcTemplate jdbc;
    private final UserGameStatsService stats;
    private final BotUserRegistry bots;
    private final RatedMatchPolicy ratedMatchPolicy;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    public YutMadangMatchRecorder(JdbcTemplate jdbc, UserGameStatsService stats, BotUserRegistry bots,
                                  RatedMatchPolicy ratedMatchPolicy, ObjectMapper objectMapper, Clock clock) {
        this.jdbc = jdbc;
        this.stats = stats;
        this.bots = bots;
        this.ratedMatchPolicy = ratedMatchPolicy;
        this.objectMapper = objectMapper;
        this.clock = clock;
    }

    @EventListener
    @Transactional
    public void onMatchCompleted(YutMadangMatchCompleted event) {
        List<Long> playerIds = event.playerIds();
        YutMadangState state = event.state();
        MatchResult result = state.result();
        double eloFactor = ratedMatchPolicy.eloFactor(playerIds);
        boolean rated = eloFactor > RatedMatchPolicy.UNRATED;
        Map<Integer, Standing> bySeat = new LinkedHashMap<>();
        result.standings().forEach(s -> bySeat.put(s.seat(), s));

        Long matchId = jdbc.queryForObject(
                "INSERT INTO yut_madang_match_results (room_id, finished_at, mode, seat_count, end_reason, turns, payload_json)"
                        + " VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
                Long.class,
                event.roomId(), Timestamp.from(Instant.now(clock)), state.mode().name(), state.seatCount(),
                result.reason().name(), state.turnCount(), payload(state));

        // ELO 입력은 갱신 전 전적으로 만든다(K-factor 의 판 수 임계가 정확하도록).
        Map<Long, Integer> ratingDeltas = Map.of();
        if (rated) {
            if (state.mode() == Mode.TEAMS_2V2) {
                List<EloCalculator.PlayerInput> team0 = new ArrayList<>();
                List<EloCalculator.PlayerInput> team1 = new ArrayList<>();
                for (int seat = 0; seat < playerIds.size(); seat++) {
                    (seat % 2 == 0 ? team0 : team1).add(stats.ratingInput(playerIds.get(seat)));
                }
                ratingDeltas = EloCalculator.matchDeltas(team0, team1, result.winnerSide() == 0, eloFactor);
            } else {
                List<EloCalculator.Placement> placements = new ArrayList<>();
                for (int seat = 0; seat < playerIds.size(); seat++) {
                    Standing st = bySeat.get(seat);
                    placements.add(new EloCalculator.Placement(stats.ratingInput(playerIds.get(seat)),
                            playerIds.size() - st.rank(), st.out()));
                }
                ratingDeltas = EloCalculator.freeForAllDeltas(placements, eloFactor);
            }
        }

        Map<Long, String> outcome = new LinkedHashMap<>();
        // D-305 — userId 오름차순(통합 행 잠금 순서를 매치마다 같게 — 교착 방지).
        for (int seat : UserGameStatsService.seatsInUserIdOrder(playerIds)) {
            long userId = playerIds.get(seat);
            Standing st = bySeat.get(seat);
            boolean win = st.won();
            jdbc.update("INSERT INTO yut_madang_match_participants"
                            + " (match_id, user_id, seat, side, final_rank, finished, remaining, is_win, deserted)"
                            + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    matchId, userId, seat, st.side(), st.rank(), st.finished(), st.remaining(), win, st.out());
            if (bots.isBot(userId)) {
                continue;                                   // 봇 계정 자신은 전적을 쌓지 않는다
            }
            stats.record(userId, GAME, win, ratingDeltas.get(userId), st.out(), eloFactor);
            outcome.put(userId, win ? "win" : st.out() ? "deserted" : "lose");
        }
        log.info("Yut Madang match recorded: room={} matchId={} mode={} reason={} outcome={} eloApplied={} ratingDeltas={}",
                event.roomId(), matchId, state.mode(), result.reason(), outcome, rated, ratingDeltas);
    }

    private String payload(YutMadangState state) {
        try {
            return objectMapper.writeValueAsString(state);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Failed to serialize yut madang match payload", e);
        }
    }
}
