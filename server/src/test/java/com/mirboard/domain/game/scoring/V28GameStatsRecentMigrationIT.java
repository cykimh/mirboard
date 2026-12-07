package com.mirboard.domain.game.scoring;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.Map;
import java.util.TreeMap;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * D-376 — V28 이 누적 전적({@code user_game_stats})에 최근 결과 열을 더하고, 월간 행(V19)의 최근 결과를 달 순서로 이어 끝 5글자로
 * 채우는지. 승·패·탈주·레이팅은 건드리지 않고(리셋 없는 랭킹은 누적 값 그대로를 읽는다), 월간 표도 그대로 남는다.
 *
 * <p>{@link V23RatingRaiseMigrationIT} 와 같이 운영 순서를 재현한다: V27 까지 → 데이터 삽입 → V28. 운영 DB 는 {@code mirboard}
 * 스키마(D-169)라 기본 스키마가 public 이 아닐 때도 같은지 본다.
 */
@Testcontainers
class V28GameStatsRecentMigrationIT {

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    private Flyway flywayUpTo(String schema, String target) {
        return Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .schemas(schema)
                .locations("classpath:db/migration")
                .target(target)
                .load();
    }

    @Test
    void fills_recent_from_the_monthly_rows_in_the_public_schema() throws Exception {
        verify("public");
    }

    @Test
    void follows_the_default_schema_when_it_is_not_public() throws Exception {
        verify("mirboard");
    }

    private void verify(String schema) throws Exception {
        flywayUpTo(schema, "27").migrate();
        try (Connection c = DriverManager.getConnection(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
             Statement st = c.createStatement()) {
            st.execute("SET search_path TO " + schema);
            st.executeUpdate("INSERT INTO users (username, password_hash) VALUES ('veteran', 'x'), ('drawer', 'x')");
            // 누적 전적 — 월간 전적(V19)이 생기기 전 판까지 들어 있다.
            st.executeUpdate("INSERT INTO user_game_stats (user_id, game_type, rating, win_count, lose_count, desert_count)"
                    + " SELECT id, 'ONECARD', 1100, 30, 12, 2 FROM users WHERE username = 'veteran'"
                    + " UNION ALL SELECT id, 'YACHT', 1000, 4, 1, 0 FROM users WHERE username = 'veteran'"
                    + " UNION ALL SELECT id, '*', 1080, 34, 13, 2 FROM users WHERE username = 'veteran'"
                    + " UNION ALL SELECT id, 'OMOK', 1000, 0, 0, 0 FROM users WHERE username = 'drawer'"   // 무승부만
                    + " UNION ALL SELECT id, '*', 1000, 0, 0, 0 FROM users WHERE username = 'drawer'");
            st.executeUpdate("INSERT INTO user_monthly_stats (user_id, game_type, stat_month, win_count, lose_count, recent)"
                    + " SELECT id, 'ONECARD', DATE '2026-10-01', 1, 0, 'W' FROM users WHERE username = 'veteran'"
                    + " UNION ALL SELECT id, 'ONECARD', DATE '2026-11-01', 2, 1, 'WLW' FROM users WHERE username = 'veteran'"
                    + " UNION ALL SELECT id, 'ONECARD', DATE '2026-12-01', 0, 2, 'LL' FROM users WHERE username = 'veteran'"
                    + " UNION ALL SELECT id, '*', DATE '2026-11-01', 1, 0, 'W' FROM users WHERE username = 'veteran'"
                    + " UNION ALL SELECT id, '*', DATE '2026-12-01', 0, 2, 'LL' FROM users WHERE username = 'veteran'"
                    + " UNION ALL SELECT id, 'OMOK', DATE '2026-12-01', 0, 0, 'DD' FROM users WHERE username = 'drawer'"
                    + " UNION ALL SELECT id, '*', DATE '2026-12-01', 0, 0, 'DD' FROM users WHERE username = 'drawer'");

            flywayUpTo(schema, "28").migrate();

            assertThat(rows(st)).isEqualTo(new TreeMap<>(Map.of(
                    // 달 순서로 이어(W + WLW + LL) 끝 5글자. 승·패·탈주·레이팅은 그대로.
                    "veteran:ONECARD", "1100 30-12-2 WLWLL",
                    "veteran:YACHT", "1000 4-1-0 ",          // 월간 행 없음 → '' (다음 판부터 쌓인다)
                    "veteran:*", "1080 34-13-2 WLL",
                    "drawer:OMOK", "1000 0-0-0 DD",
                    "drawer:*", "1000 0-0-0 DD")));
            // 월간 표는 지우지 않는다.
            try (ResultSet rs = st.executeQuery("SELECT count(*) FROM user_monthly_stats")) {
                rs.next();
                assertThat(rs.getInt(1)).isEqualTo(7);
            }
        }
    }

    private static Map<String, String> rows(Statement st) throws Exception {
        Map<String, String> rows = new TreeMap<>();
        try (ResultSet rs = st.executeQuery("SELECT u.username, s.game_type, s.rating, s.win_count, s.lose_count,"
                + " s.desert_count, s.recent FROM user_game_stats s JOIN users u ON u.id = s.user_id")) {
            while (rs.next()) {
                rows.put(rs.getString(1) + ":" + rs.getString(2),
                        rs.getInt(3) + " " + rs.getInt(4) + "-" + rs.getInt(5) + "-" + rs.getInt(6) + " "
                                + rs.getString(7));
            }
        }
        return rows;
    }
}
