package com.mirboard.domain.game.yutmadang.bot;

import static org.assertj.core.api.Assertions.assertThat;

import com.mirboard.domain.game.yutmadang.YutMadangEngine;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.invariant.YutMadangInvariantChecker;
import com.mirboard.domain.game.yutmadang.rules.Table;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Random;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** 봇 정책 — 늘 합법·결정적, 단계별 강도(평가 표는 {@code MIRBOARD_BOT_EVAL=1}). */
class YutMadangBotPolicyTest {

    private final YutMadangEngine engine = new YutMadangEngine(45);

    @Test
    void every_level_plays_only_legal_actions_to_the_end_in_every_mode() {
        for (BotLevel level : BotLevel.values()) {
            YutMadangBotPolicy bot = new YutMadangBotPolicy(engine, level);
            for (int g = 0; g < 12; g++) {
                Mode mode = g % 4 == 3 ? Mode.TEAMS_2V2 : Mode.SOLO;
                int seats = mode == Mode.TEAMS_2V2 ? 4 : 2 + g % 3;
                YutMadangState s = play(bot, bot, mode, seats, g, true);
                assertThat(s.ended()).isTrue();
            }
        }
    }

    @Test
    void the_same_position_gets_the_same_decision() {
        YutMadangBotPolicy bot = new YutMadangBotPolicy(engine, BotLevel.HARD);
        Random rnd = new Random(5);
        YutMadangState s = engine.start(Mode.SOLO, 3, Set.of(0, 1, 2), 0, YutRandom.from(rnd), 0).newState();
        for (int i = 0; i < 60 && !s.ended(); i++) {
            if (s.phase() == Phase.DRAFT) {
                s = engine.expire(s, YutRandom.from(rnd), Table.BOT_DRAFT_MILLIS).newState();
                continue;
            }
            int seat = s.turn().seat();
            YutMadangAction a = bot.decide(s, seat);
            assertThat(bot.decide(s, seat)).isEqualTo(a);
            s = engine.apply(s, seat, a, YutRandom.from(rnd), 0).newState();
        }
    }

    @Test
    void strength_table() throws IOException {
        if (!"1".equals(System.getenv("MIRBOARD_BOT_EVAL"))) {
            return;
        }
        int games = 1_000;
        StringBuilder out = new StringBuilder("윷마당 봇 강도 — 2인 개인전, 선 번갈아, 판마다 " + games + "번(시드 고정)\n");
        BotLevel[][] pairs = {{BotLevel.EASY, BotLevel.EASY}, {BotLevel.NORMAL, BotLevel.EASY},
                {BotLevel.HARD, BotLevel.NORMAL}, {BotLevel.HARD, BotLevel.EASY}};
        for (BotLevel[] pair : pairs) {
            YutMadangBotPolicy a = new YutMadangBotPolicy(engine, pair[0]);
            YutMadangBotPolicy b = new YutMadangBotPolicy(engine, pair[1]);
            int wins = 0;
            long worstNanos = 0;
            long start = System.nanoTime();
            for (int g = 0; g < games; g++) {
                YutMadangState s = play(a, b, Mode.SOLO, 2, 50_000 + g, false);
                wins += s.result().winnerSide() == 0 ? 1 : 0;
            }
            long ms = (System.nanoTime() - start) / 1_000_000;
            out.append(String.format("  %s 대 %s: %.1f%% (%d ms)%n", pair[0], pair[1], 100.0 * wins / games, ms));
        }
        Path p = Path.of("build", "yutmadang-bot-strength.txt");
        Files.createDirectories(p.getParent());
        Files.writeString(p, out.toString());
    }

    /** 좌석 0(과 짝수 좌석)은 a, 나머지는 b. */
    private YutMadangState play(YutMadangBotPolicy a, YutMadangBotPolicy b, Mode mode, int seats, long seed, boolean check) {
        Random rnd = new Random(seed);
        YutRandom yr = YutRandom.from(rnd);
        Set<Integer> bots = new java.util.HashSet<>();
        for (int i = 0; i < seats; i++) {
            bots.add(i);
        }
        YutMadangState s = engine.start(mode, seats, bots, (int) (seed % seats), yr, 0).newState();
        int guard = 0;
        while (!s.ended() && guard++ < 5_000) {
            if (s.phase() == Phase.DRAFT) {
                s = engine.expire(s, yr, s.phaseStartedAt() + Table.BOT_DRAFT_MILLIS).newState();
                continue;
            }
            int seat = s.turn().seat();
            YutMadangAction act = (seat % 2 == 0 ? a : b).decide(s, seat);
            if (check) {
                assertThat(engine.accepts(s, seat, act)).as("legal " + act).isTrue();
            }
            s = engine.apply(s, seat, act, yr, 0).newState();
            if (check) {
                YutMadangInvariantChecker.check(s);
            }
        }
        return s;
    }
}
