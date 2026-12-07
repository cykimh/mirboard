package com.mirboard.domain.game.yutmadang.persistence;

import com.mirboard.domain.game.core.HeadToHeadSource;
import com.mirboard.domain.game.yutmadang.YutMadangGameDefinition;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** 윷마당 상대 전적 — 다른 편 사람만 센다(2:2 의 팀원은 상대가 아니다), 최종 순위로 승·패·무. */
@Component
public class YutMadangHeadToHead implements HeadToHeadSource {

    private final JdbcTemplate jdbc;

    public YutMadangHeadToHead(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public String gameType() {
        return YutMadangGameDefinition.ID;
    }

    @Override
    public List<Row> against(long userId) {
        return jdbc.query("""
                SELECT o.user_id AS opp,
                       SUM(CASE WHEN me.final_rank < o.final_rank THEN 1 ELSE 0 END) AS w,
                       SUM(CASE WHEN me.final_rank > o.final_rank THEN 1 ELSE 0 END) AS l,
                       SUM(CASE WHEN me.final_rank = o.final_rank THEN 1 ELSE 0 END) AS d
                  FROM yut_madang_match_participants me
                  JOIN yut_madang_match_participants o ON o.match_id = me.match_id AND o.side <> me.side
                 WHERE me.user_id = ?
                 GROUP BY o.user_id
                """, (rs, i) -> new Row(rs.getLong("opp"), rs.getInt("w"), rs.getInt("l"), rs.getInt("d")), userId);
    }
}
