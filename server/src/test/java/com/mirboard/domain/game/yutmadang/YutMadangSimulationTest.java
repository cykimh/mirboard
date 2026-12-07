package com.mirboard.domain.game.yutmadang;

import static org.assertj.core.api.Assertions.assertThat;

import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.bot.BotLevel;
import com.mirboard.domain.game.yutmadang.bot.YutMadangBotPolicy;
import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.event.YutMadangEvent;
import com.mirboard.domain.game.yutmadang.invariant.YutMadangInvariantChecker;
import com.mirboard.domain.game.yutmadang.rules.Table;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.Standing;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;

/**
 * 룰 §17 시뮬레이션 — ① 무작위 합법 수(카드 포함)·시간 초과·탈주 퍼징으로 불변식, ② 봇끼리 판으로 판 길이·카드별 승률.
 * 통계는 {@code server/build/yutmadang-sim-stats.txt}. Docker 불필요.
 */
class YutMadangSimulationTest {

    private static final StringBuilder REPORT = new StringBuilder();

    record Config(String name, Mode mode, int seats) {
    }

    static final List<Config> CONFIGS = List.of(
            new Config("개인전 2인", Mode.SOLO, 2),
            new Config("개인전 3인", Mode.SOLO, 3),
            new Config("개인전 4인", Mode.SOLO, 4),
            new Config("2:2 팀전", Mode.TEAMS_2V2, 4));

    // ------------------------------------------------------------------ 퍼징

    @Test
    void random_legal_play_with_timeouts_and_desertions_keeps_invariants_and_ends() {
        int[] powerCounts = new int[3]; // 힘 실은 던지기 결과 {가락, 낙, 오곡밥} (D-381)
        for (Config c : CONFIGS) {
            for (int game = 0; game < 300; game++) {
                Random rnd = new Random(game * 31L + c.seats() * 7L + c.mode().ordinal());
                YutMadangEngine engine = new YutMadangEngine(45);
                YutRandom yr = YutRandom.from(rnd);
                long now = 1_000;
                YutMadangState s = engine.start(c.mode(), c.seats(), Set.of(), rnd.nextInt(c.seats()), yr, now).newState();
                List<List<Card.Group>> handMirror = new ArrayList<>(
                        engine.publicView(s, now).seats().stream().map(v -> v.handGroups()).toList());
                int steps = 0;
                while (!s.ended()) {
                    assertThat(steps++).as(c.name() + " game " + game + " steps").isLessThan(6_000);
                    YutMadangInvariantChecker.check(s);
                    now += 500;
                    int roll = rnd.nextInt(1000);
                    if (roll < 3) {
                        List<Integer> alive = new ArrayList<>();
                        for (int i = 0; i < s.seatCount(); i++) {
                            if (!s.seat(i).out()) {
                                alive.add(i);
                            }
                        }
                        var out = engine.desert(s, alive.get(rnd.nextInt(alive.size())), yr, now);
                        s = out.newState();
                        assertHandMirror(engine, s, handMirror, out.events(), now);
                        continue;
                    }
                    if (roll < 25) {
                        now += 60_000;
                        if (engine.remainingMillis(s, now).orElse(1) <= 0) {
                            var exp = engine.expire(s, yr, now);
                            s = exp.newState();
                            assertHandMirror(engine, s, handMirror, exp.events(), now);
                            continue;
                        }
                    }
                    List<Integer> pending = engine.pendingSeats(s);
                    int seat = pending.get(rnd.nextInt(pending.size()));
                    List<YutMadangAction> legal = engine.legalActions(s, seat);
                    assertThat(legal).as(c.name() + " legal moves for pending seat").isNotEmpty();
                    YutMadangState before = s;
                    YutMadangAction pick = legal.get(rnd.nextInt(legal.size()));
                    if (pick instanceof YutMadangAction.Throw) {
                        pick = YutMadangAction.Throw.withPower(rnd.nextDouble()); // 힘 0~1 고르게 — 낙도 거친다(D-381)
                    }
                    var res = engine.apply(s, seat, pick, yr, now);
                    for (YutMadangEvent e : res.events()) {
                        switch (e) {
                            case YutMadangEvent.YutThrown __ -> powerCounts[0]++;
                            case YutMadangEvent.YutNak __ -> powerCounts[1]++;
                            case YutMadangEvent.ThrowsOffered __ -> powerCounts[2]++;
                            default -> {
                            }
                        }
                    }
                    s = res.newState();
                    assertEventMirror(engine, before, s, res.events(), now);
                    assertHandMirror(engine, s, handMirror, res.events(), now);
                }
                YutMadangInvariantChecker.check(s);
                assertThat(s.result().standings()).hasSize(c.seats());
            }
        }
        int throwsTotal = powerCounts[0] + powerCounts[1] + powerCounts[2];
        assertThat(powerCounts[1]).as("퍼징의 힘 0~1 던지기에서 낙이 난다").isPositive();
        REPORT.append(String.format("퍼징(힘 0~1 고르게, D-381): 던지기 %d · 낙 %d (%.2f%% — 기대 약 1.33%%) · 오곡밥 %d%n%n",
                throwsTotal, powerCounts[1], 100.0 * powerCounts[1] / throwsTotal, powerCounts[2]));
    }

    private static final com.fasterxml.jackson.databind.ObjectMapper MAPPER = new com.fasterxml.jackson.databind.ObjectMapper();

    /**
     * 이벤트 거울(룰 §12.3, D-126) — 공개 뷰가 바뀐 액션은 순번 있는 공개 이벤트를 하나 이상 낸다. 같은 시각으로 두 뷰를 그려 시계 값은 같다.
     */
    private static void assertEventMirror(YutMadangEngine engine, YutMadangState before, YutMadangState after,
                                          List<YutMadangEvent> events, long now) {
        try {
            String a = MAPPER.writeValueAsString(engine.publicView(before, now));
            String b = MAPPER.writeValueAsString(engine.publicView(after, now));
            if (!a.equals(b)) {
                assertThat(events).as("public view changed without a public event").anyMatch(e -> !e.isPrivate() && e.sequenced());
            }
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * D-379 — 남의 손은 장수 + 갈래만 공개다. 공개 이벤트만 따라가도 공개 뷰의 좌석별 갈래({@code handGroups})가 맞아야 하고(resync 에 기대지 않는다,
     * D-126), 손이 바뀌었다고만 알리는 이벤트(시작 고르기·복 칸 받기·탈주)에는 카드 이름이 없어야 한다.
     */
    private static void assertHandMirror(YutMadangEngine engine, YutMadangState s, List<List<Card.Group>> mirror,
                                         List<YutMadangEvent> events, long now) {
        for (YutMadangEvent e : events) {
            if (e.isPrivate() || !e.sequenced()) {
                continue;
            }
            switch (e) {
                case YutMadangEvent.DraftPicked d -> mirror.set(d.seat(), d.handGroups());
                case YutMadangEvent.CardGained g -> mirror.set(g.seat(), g.handGroups());
                case YutMadangEvent.CardDiscarded d -> mirror.set(d.seat(), d.handGroups());
                case YutMadangEvent.PieceMoved m -> mirror.set(m.seat(), m.handGroups());
                case YutMadangEvent.CardUsed u -> {
                    for (int i = 0; i < u.seatHandGroups().size(); i++) {
                        mirror.set(i, u.seatHandGroups().get(i));
                    }
                }
                case YutMadangEvent.SeatOut o -> mirror.set(o.seat(), List.of());
                default -> {
                }
            }
            if (e instanceof YutMadangEvent.DraftPicked || e instanceof YutMadangEvent.CardGained
                    || e instanceof YutMadangEvent.SeatOut) {
                try {
                    String json = MAPPER.writeValueAsString(e);
                    for (Card c : Card.values()) {
                        assertThat(json).as("card name leaked in " + e).doesNotContain(c.name());
                    }
                } catch (com.fasterxml.jackson.core.JsonProcessingException ex) {
                    throw new IllegalStateException(ex);
                }
            }
        }
        var seats = engine.publicView(s, now).seats();
        for (var v : seats) {
            assertThat(mirror.get(v.seat())).as("hand groups of seat " + v.seat() + " from events").isEqualTo(v.handGroups());
            assertThat(v.handGroups()).hasSize(v.handCount());
        }
    }

    // ------------------------------------------------------------------ 봇 판 통계

    @Test
    void bot_matches_report_length_and_card_win_rates() throws IOException {
        int games = Integer.parseInt(System.getenv().getOrDefault("YUTMADANG_SIM_GAMES", "2000"));
        REPORT.append("윷마당 시뮬레이션 — 보통 봇끼리, 판마다 ").append(games).append("번(시드 고정)\n");
        REPORT.append("어림 시간 = 던지기 2.5초 + 옮기기 2.5초 + 카드 쓰기 4초 + 고르기 3초 + 차례 넘김 1초 + 시작 고르기 8초\n\n");
        Map<Card, int[]> cardTotals = new EnumMap<>(Card.class);
        for (Config c : CONFIGS) {
            runConfig(c, games, cardTotals);
        }
        REPORT.append("\n카드별(모든 설정 합) — 쓴 판 수 · 쓴 사람이 이긴 비율 · 같은 판의 기준 승률 평균\n");
        for (Card card : Card.values()) {
            int[] t = cardTotals.getOrDefault(card, new int[3]);
            REPORT.append(String.format("  %-6s %6d판  승률 %5.1f%%  (기준 %5.1f%%)  차이 %+5.1f%n", card.label(), t[0],
                    t[0] == 0 ? 0 : 100.0 * t[1] / t[0], t[0] == 0 ? 0 : t[2] / 10.0 / t[0],
                    t[0] == 0 ? 0 : 100.0 * t[1] / t[0] - t[2] / 10.0 / t[0]));
        }
        assertThat(cardTotals.values().stream().mapToInt(x -> x[0]).sum()).isPositive();
        if ("1".equals(System.getenv("MIRBOARD_BOT_EVAL"))) {
            forcedCardExperiment(games);
        }
    }

    /**
     * 카드 하나의 힘 — 2인 개인전에서 좌석 0 은 시작 카드로 그 카드를 받고(고르기 없이), 좌석 1 은 보통대로 고른다. 선은 번갈아.
     * 기준은 좌석 0 도 보통대로 고른 판. "쓴 사람 승률"과 달리 쓸 때를 고르는 선택 편향이 없다.
     */
    private void forcedCardExperiment(int games) {
        YutMadangEngine engine = new YutMadangEngine(45);
        YutMadangBotPolicy bot = new YutMadangBotPolicy(engine, BotLevel.NORMAL);
        REPORT.append("\n시작 카드 실험(2인, 보통 봇, 판마다 ").append(games).append("번) — 좌석 0 이 그 카드로 시작했을 때 승률\n");
        double base = forcedWinRate(engine, bot, null, games)[0];
        REPORT.append(String.format("  (보통대로 고름)  %5.1f%%%n", base));
        String only = System.getenv().getOrDefault("YUTMADANG_FORCED_CARDS", ""); // 조율용 — 쉼표로 카드 id
        for (Card card : Card.values()) {
            if (card == Card.BOKJUMEONI || !only.isEmpty() && !List.of(only.split(",")).contains(card.name())) {
                continue;
            }
            double[] r = forcedWinRate(engine, bot, card, games);
            REPORT.append(String.format("  %-6s %5.1f%%  (%+5.1f)  그 카드를 쓴 판 %5.1f%%%n", card.label(), r[0], r[0] - base, r[1]));
        }
    }

    /** {승률, 좌석 0 이 시작 카드를 쓴 판 비율}(액막이는 저절로 쓰인 판). */
    private double[] forcedWinRate(YutMadangEngine engine, YutMadangBotPolicy bot, Card card, int games) {
        int wins = 0;
        int usedGames = 0;
        for (int g = 0; g < games; g++) {
            Random rnd = new Random(777_000L + g);
            YutRandom yr = YutRandom.from(rnd);
            YutMadangState s = engine.start(Mode.SOLO, 2, Set.of(0, 1), g % 2, yr, 0).newState();
            if (card != null) {
                var seats = new ArrayList<>(s.seats());
                seats.set(0, seats.get(0).withOffer(List.of(card)));
                s = new YutMadangState(s.mode(), seats, s.sides(), s.totems(), s.phase(), s.phaseStartedAt(), s.firstSeat(),
                        s.turn(), s.handover(), s.turnCount(), s.actionCount(), s.result());
            }
            boolean used = false;
            while (!s.ended()) {
                if (s.phase() == Phase.DRAFT) {
                    s = engine.expire(s, yr, s.phaseStartedAt() + Table.BOT_DRAFT_MILLIS).newState();
                    continue;
                }
                int seat = s.turn().seat();
                var res = engine.apply(s, seat, bot.decide(s, seat), yr, 0);
                if (card != null && !used) {
                    used = res.events().stream().anyMatch(e -> e instanceof YutMadangEvent.CardUsed u && u.seat() == 0 && u.card() == card
                            || e instanceof YutMadangEvent.PieceMoved m && m.seat() == 0 && m.card() == card
                            || e instanceof YutMadangEvent.CardDiscarded d && d.seat() == 0 && d.card() == card
                            && d.reason() == YutMadangEvent.CardDiscarded.Reason.WARD);
                }
                s = res.newState();
            }
            if (s.result().winnerSide() == 0) {
                wins++;
            }
            if (used) {
                usedGames++;
            }
        }
        return new double[] {100.0 * wins / games, 100.0 * usedGames / games};
    }

    private void runConfig(Config c, int games, Map<Card, int[]> cardTotals) {
        YutMadangEngine engine = new YutMadangEngine(45);
        YutMadangBotPolicy bot = new YutMadangBotPolicy(engine, BotLevel.NORMAL);
        int[] turnsArr = new int[games];
        double[] minutes = new double[games];
        int firstWins = 0;
        int underdogWins = 0;
        long actions = 0;
        int maxThrowsInTurn = 0;
        int[] rolled = new int[3]; // 힘 실은 가락 {던짐, 윷·모, 낙} — 봇 힘 0.8(D-381), 떠넘김 제외
        Set<Integer> all = new HashSet<>();
        for (int i = 0; i < c.seats(); i++) {
            all.add(i);
        }
        for (int g = 0; g < games; g++) {
            Random rnd = new Random(10_000L * c.seats() + 17L * c.mode().ordinal() + g);
            YutRandom yr = YutRandom.from(rnd);
            long now = 0;
            int first = g % c.seats();
            YutMadangState s = engine.start(c.mode(), c.seats(), all, first, yr, now).newState();
            double secs = 8;
            Map<Integer, Set<Card>> used = new java.util.HashMap<>();
            int throwsThisTurn = 0;
            int lastTurn = -1;
            while (!s.ended()) {
                if (s.phase() == Phase.DRAFT) {
                    s = engine.expire(s, yr, s.phaseStartedAt() + Table.BOT_DRAFT_MILLIS).newState();
                    continue;
                }
                int seat = s.turn().seat();
                YutMadangAction a = bot.decide(s, seat);
                var res = engine.apply(s, seat, a, yr, now);
                actions++;
                secs += switch (a) {
                    case YutMadangAction.Throw __ -> 2.5;
                    case YutMadangAction.Move m -> m.card() != null ? 4 : 2.5;
                    case YutMadangAction.UseCard __ -> 4;
                    default -> 3;
                };
                for (YutMadangEvent e : res.events()) {
                    if (e instanceof YutMadangEvent.CardUsed u) {
                        used.computeIfAbsent(u.seat(), k -> new HashSet<>()).add(u.card());
                    } else if (e instanceof YutMadangEvent.CardDiscarded d && d.reason() == YutMadangEvent.CardDiscarded.Reason.WARD) {
                        used.computeIfAbsent(d.seat(), k -> new HashSet<>()).add(Card.AENGMAGI);
                    } else if (e instanceof YutMadangEvent.PieceMoved m && m.card() != null) {
                        used.computeIfAbsent(m.seat(), k -> new HashSet<>()).add(m.card());
                    } else if (e instanceof YutMadangEvent.TurnStarted ts) {
                        secs += 1;
                        if (ts.turnNo() != lastTurn) {
                            throwsThisTurn = 0;
                            lastTurn = ts.turnNo();
                        }
                    } else if (e instanceof YutMadangEvent.YutThrown y) {
                        maxThrowsInTurn = Math.max(maxThrowsInTurn, ++throwsThisTurn);
                        if (!y.forced()) {
                            rolled[0]++;
                            rolled[1] += y.result().bonus() ? 1 : 0;
                        }
                    } else if (e instanceof YutMadangEvent.YutNak) {
                        rolled[2]++;
                    }
                }
                s = res.newState();
                YutMadangInvariantChecker.check(s);
            }
            turnsArr[g] = s.turnCount();
            minutes[g] = secs / 60.0;
            List<Standing> st = s.result().standings();
            Set<Integer> winners = new HashSet<>();
            st.stream().filter(Standing::won).forEach(x -> winners.add(x.seat()));
            if (winners.contains(first)) {
                firstWins++;
            }
            if (used.values().stream().anyMatch(x -> x.contains(Card.BOKJUMEONI))
                    && used.entrySet().stream().anyMatch(e -> e.getValue().contains(Card.BOKJUMEONI)
                    && winners.contains(e.getKey()))) {
                underdogWins++;
            }
            double base = 1000.0 / (c.mode() == Mode.TEAMS_2V2 ? 2 : c.seats());
            for (var e : used.entrySet()) {
                for (Card card : e.getValue()) {
                    int[] t = cardTotals.computeIfAbsent(card, k -> new int[3]);
                    t[0]++;
                    t[1] += winners.contains(e.getKey()) ? 1 : 0;
                    t[2] += (int) Math.round(base);
                }
            }
        }
        Arrays.sort(turnsArr);
        Arrays.sort(minutes);
        double firstRate = 100.0 * firstWins / games;
        REPORT.append(String.format("%s: 차례 p50 %d · p90 %d · 최대 %d | 어림 %.1f분 p50 · %.1f분 p90 · %.1f분 최대 | 판당 액션 %.0f | "
                        + "선 승률 %.1f%% (기준 %.1f%%) | 한 차례 최다 던지기 %d | 복주머니 쓴 사람 승 %d판 | "
                        + "봇 힘 %.1f 윷·모 %.1f%% (공평 12.5%%) · 낙 %d%n",
                c.name(), turnsArr[games / 2], turnsArr[games * 9 / 10], turnsArr[games - 1],
                minutes[games / 2], minutes[games * 9 / 10], minutes[games - 1], (double) actions / games,
                firstRate, 100.0 / (c.mode() == Mode.TEAMS_2V2 ? 2 : c.seats()), maxThrowsInTurn, underdogWins,
                YutMadangAction.Throw.BOT_POWER, 100.0 * rolled[1] / Math.max(1, rolled[0]), rolled[2]));
        assertThat(rolled[2]).as(c.name() + " 봇 힘 0.8 은 낙이 없다").isZero();
    }

    @AfterAll
    static void write() throws IOException {
        if (REPORT.isEmpty()) {
            return;
        }
        Path out = Path.of("build", "yutmadang-sim-stats.txt");
        Files.createDirectories(out.getParent());
        Files.writeString(out, REPORT.toString());
    }
}
