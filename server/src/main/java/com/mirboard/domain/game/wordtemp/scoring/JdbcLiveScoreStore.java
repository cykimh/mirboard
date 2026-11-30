package com.mirboard.domain.game.wordtemp.scoring;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** {@link LiveScoreStore} 의 Postgres 구현(V25 {@code word_temp_live_scores}). */
@Repository
public class JdbcLiveScoreStore implements LiveScoreStore {

    private final JdbcTemplate jdbc;
    private final Clock clock;

    public JdbcLiveScoreStore(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Override
    public Optional<Stored> findAndTouch(Key key) {
        // D-325 — 무효 행은 "없음"(다시 묻는다)
        List<Stored> rows = jdbc.query("UPDATE word_temp_live_scores SET hits = hits + 1, last_seen_at = ?"
                        + " WHERE answer = ? AND hint = ? AND model = ? AND prompt_version = ? AND valid"
                        + " RETURNING valid, score",
                (rs, i) -> new Stored(rs.getBoolean("valid"), rs.getInt("score")),
                Timestamp.from(Instant.now(clock)), key.answer(), key.hint(), key.model(), key.promptVersion());
        return rows.stream().findFirst();
    }

    @Override
    public Stored insertFirst(Key key, Stored value) {
        Timestamp now = Timestamp.from(Instant.now(clock));
        jdbc.update("INSERT INTO word_temp_live_scores"
                        + " (answer, hint, model, prompt_version, valid, score, hits, created_at, last_seen_at)"
                        + " VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)"
                        // D-325 — 먼저 쓴 유효 값은 그대로, 남아 있는 무효 행(옛 판정)은 새 값으로 올린다
                        + " ON CONFLICT (answer, hint, model, prompt_version) DO UPDATE SET valid = EXCLUDED.valid,"
                        + " score = EXCLUDED.score, created_at = EXCLUDED.created_at, last_seen_at = EXCLUDED.last_seen_at"
                        + " WHERE word_temp_live_scores.valid = false",
                key.answer(), key.hint(), key.model(), key.promptVersion(), value.valid(), value.score(), now, now);
        List<Stored> rows = jdbc.query("SELECT valid, score FROM word_temp_live_scores"
                        + " WHERE answer = ? AND hint = ? AND model = ? AND prompt_version = ?",
                (rs, i) -> new Stored(rs.getBoolean("valid"), rs.getInt("score")),
                key.answer(), key.hint(), key.model(), key.promptVersion());
        return rows.isEmpty() ? value : rows.get(0);
    }

    @Override
    public List<Known> recentValid(String model, String promptVersion, int limit) {
        return jdbc.query("SELECT answer, hint, score FROM word_temp_live_scores"
                        + " WHERE model = ? AND prompt_version = ? AND valid ORDER BY last_seen_at DESC LIMIT ?",
                (rs, i) -> new Known(rs.getString("answer"), rs.getString("hint"), rs.getInt("score")),
                model, promptVersion, Math.max(0, limit));
    }

    @Override
    public int createdSince(Instant since) {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM word_temp_live_scores WHERE created_at >= ?",
                Integer.class, Timestamp.from(since));
        return count == null ? 0 : count;
    }
}
