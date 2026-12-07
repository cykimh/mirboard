package com.mirboard.domain.game.scoring;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.io.Serializable;
import java.util.Objects;

/**
 * D-115 — 한 유저의 한 게임 전적. {@code users} 화이트리스트(D-02) 밖에 둔다.
 * 쓰기는 {@link UserGameStatsRepository#record} 의 upsert 한 경로뿐이라 세터가 없다.
 */
@Entity
@Table(name = "user_game_stats")
@IdClass(UserGameStats.Pk.class)
public class UserGameStats {

    /**
     * D-305 — 통합 레이팅 행의 {@code game_type}. 게임 id 로 쓸 수 없는 글자라 실제 게임과 겹치지 않는다.
     * 이 행의 rating 이 계급의 근거이고 승·패·탈주·최근 결과는 모든 게임 합이다(D-376 메인 랭킹 "전체"도 이 행).
     */
    public static final String ALL_GAMES = "*";

    /** D-376 — {@code recent} 에 남기는 결과 수. */
    public static final int RECENT_LIMIT = 5;

    @Id
    @Column(name = "user_id")
    private Long userId;

    @Id
    @Column(name = "game_type", length = 32)
    private String gameType;

    @Column(nullable = false)
    private int rating;

    @Column(name = "win_count", nullable = false)
    private int winCount;

    @Column(name = "lose_count", nullable = false)
    private int loseCount;

    @Column(name = "desert_count", nullable = false)
    private int desertCount;

    /** D-376 — 최근 결과, 오래된 것 → 최근, 최대 {@value #RECENT_LIMIT}글자(W 승 · L 패 · D 무). */
    @Column(nullable = false, length = RECENT_LIMIT)
    private String recent;

    protected UserGameStats() {
    }

    public Long getUserId() {
        return userId;
    }

    public String getGameType() {
        return gameType;
    }

    public int getRating() {
        return rating;
    }

    public int getWinCount() {
        return winCount;
    }

    public int getLoseCount() {
        return loseCount;
    }

    public int getDesertCount() {
        return desertCount;
    }

    public String getRecent() {
        return recent;
    }

    public static class Pk implements Serializable {
        private Long userId;
        private String gameType;

        public Pk() {
        }

        public Pk(Long userId, String gameType) {
            this.userId = userId;
            this.gameType = gameType;
        }

        @Override
        public boolean equals(Object o) {
            if (this == o) return true;
            if (!(o instanceof Pk other)) return false;
            return Objects.equals(userId, other.userId) && Objects.equals(gameType, other.gameType);
        }

        @Override
        public int hashCode() {
            return Objects.hash(userId, gameType);
        }
    }
}
