package com.mirboard.domain.game.scoring;

import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface UserGameStatsRepository extends JpaRepository<UserGameStats, UserGameStats.Pk> {

    /** 한 사람의 게임별 전적. D-305 — 통합 행({@link UserGameStats#ALL_GAMES})은 게임이 아니라 뺀다. */
    @Query("SELECT s FROM UserGameStats s WHERE s.userId = :userId AND s.gameType <> '*' ORDER BY s.gameType ASC")
    List<UserGameStats> findGamesOf(@Param("userId") long userId);

    /** D-199·D-305 — 랭킹에 오른 사람들의 통합 레이팅(계급 근거)을 한 번에. */
    List<UserGameStats> findByGameTypeAndUserIdIn(String gameType, java.util.Collection<Long> userIds);

    /**
     * D-164 — 나보다 점수가 높은 사람 수(봇·게스트 제외). 순위 = 이 값 + 1 — 금훈장 이상의 왕관 판정에만 쓴다.
     * D-305 — {@code gameType} 은 늘 통합 행({@link UserGameStats#ALL_GAMES})이다.
     */
    @Query("SELECT COUNT(s) FROM UserGameStats s, User u"
            + " WHERE u.id = s.userId AND u.isBot = false AND s.gameType = :gameType"
            + " AND u.username NOT LIKE :guestPattern AND s.rating > :rating")
    long countRankedAbove(@Param("gameType") String gameType,
                          @Param("guestPattern") String guestPattern,
                          @Param("rating") int rating);

    /**
     * D-160 — 게임별 판수(승+패 합, 봇 제외). 많이 한 게임부터. 한 매치를 여러 사람이 하므로 "사람-판" 수다 — 순서를 정하는
     * 데에는 충분하다.
     */
    @Query("SELECT new com.mirboard.domain.game.scoring.UserGameStatsRepository$GamePlays(s.gameType,"
            + " SUM(s.winCount + s.loseCount))"
            + " FROM UserGameStats s, User u WHERE u.id = s.userId AND u.isBot = false AND s.gameType <> '*'"
            + " GROUP BY s.gameType ORDER BY SUM(s.winCount + s.loseCount) DESC, s.gameType ASC")
    List<GamePlays> countPlaysByGame();

    record GamePlays(String gameType, long plays) {
    }

    /**
     * D-199·D-376 — 메인 랭킹. <b>리셋 없는 누적 전적</b>({@code gameType} 이 {@link UserGameStats#ALL_GAMES} 면 모든 게임 합).
     * 봇·게스트(D-117) 제외, 한 판이라도 한 행만(승·패가 있거나 최근 결과가 있는 — 무승부만 한 행). 순서는 승수 → 승률 → 판수 →
     * 먼저 가입한 순.
     *
     * <p>승수가 같으면 승률이 높은 쪽 = 패가 적은 쪽이다. 승수가 0 이면 승률이 모두 0 이라 판수(= 패)가 많은 쪽이 먼저다. 그래서
     * 나눗셈 없이(0판 나누기 없음) 패 수의 방향만 바꿔 정렬한다.
     */
    @Query("SELECT s FROM UserGameStats s, User u"
            + " WHERE u.id = s.userId AND u.isBot = false AND s.gameType = :gameType"
            + " AND u.username NOT LIKE :guestPattern"
            + " AND (s.winCount + s.loseCount > 0 OR s.recent <> '')"
            + " ORDER BY s.winCount DESC,"
            + " CASE WHEN s.winCount = 0 THEN -s.loseCount ELSE s.loseCount END ASC,"
            + " s.userId ASC")
    List<UserGameStats> findRanking(@Param("gameType") String gameType,
                                    @Param("guestPattern") String guestPattern,
                                    Pageable pageable);

    /**
     * 한 매치 결과를 누적한다. 행이 없으면 기본값(1000)에서 시작하고 rating 에 {@code ratingDelta} 를 더한다(0 이면 그대로 —
     * 무승부·게스트 본인 등). D-305 — 절대값이 아니라 증감을 받는다: 같은 증감을 통합 행과 게임 행 둘에 더하기 때문이다. 판정과
     * 증분이 한 문장이라 같은 유저의 동시 기록에도 갱신이 사라지지 않는다. D-376 — {@code result}(W·L·D 한 글자)는 최근 결과 끝에
     * 붙이고 5글자만 남긴다.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = """
            INSERT INTO user_game_stats
                (user_id, game_type, rating, win_count, lose_count, desert_count, recent, updated_at)
            VALUES (:userId, :gameType, 1000 + :ratingDelta, :win, :lose, :desert, :result, CURRENT_TIMESTAMP)
            ON CONFLICT (user_id, game_type) DO UPDATE SET
                rating       = user_game_stats.rating + :ratingDelta,
                win_count    = user_game_stats.win_count + EXCLUDED.win_count,
                lose_count   = user_game_stats.lose_count + EXCLUDED.lose_count,
                desert_count = user_game_stats.desert_count + EXCLUDED.desert_count,
                recent       = RIGHT(user_game_stats.recent || EXCLUDED.recent, 5),
                updated_at   = CURRENT_TIMESTAMP
            """, nativeQuery = true)
    void record(@Param("userId") long userId,
                @Param("gameType") String gameType,
                @Param("ratingDelta") int ratingDelta,
                @Param("win") int win,
                @Param("lose") int lose,
                @Param("desert") int desert,
                @Param("result") String result);
}
