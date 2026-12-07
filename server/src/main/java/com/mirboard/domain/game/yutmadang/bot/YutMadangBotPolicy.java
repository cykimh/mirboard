package com.mirboard.domain.game.yutmadang.bot;

import com.mirboard.domain.game.yutmadang.YutMadangEngine;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.board.Board;
import com.mirboard.domain.game.yutmadang.board.Position;
import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.Piece;
import com.mirboard.domain.game.yutmadang.state.SeatState;
import com.mirboard.domain.game.yutmadang.state.Totem;
import com.mirboard.domain.game.yutmadang.state.TurnState;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * 윷마당 봇 정책 (`docs/plans/yutmadang.md` §5). 결정적이다(난수 없음 — 동점은 후보 순서). 공개 정보 + 자기 손만 본다 —
 * 남의 손은 같은 장수의 아무 카드로 바꾼 상태로 생각한다({@link #sanitize}, 액막이를 몰래 알지 않게).
 *
 * <p>평가 = 내 편 진행 − 상대 편 진행 − 다음 차례들에 잡힐 위험. 쉬움은 위험·카드 판단 없이 진행·잡기만, 보통은 한 수 평가 + 카드,
 * 어려움은 남은 결과를 쓰는 순서까지 읽는다.
 */
public final class YutMadangBotPolicy {

    /** 결과별 확률(공평한 가락 + 빽도 표시, §2). */
    static final Map<YutResult, Double> P = Map.of(
            YutResult.BACK_DO, 1 / 16.0, YutResult.DO, 3 / 16.0, YutResult.GAE, 6 / 16.0,
            YutResult.GEOL, 4 / 16.0, YutResult.YUT, 1 / 16.0, YutResult.MO, 1 / 16.0);

    private static final double DONE_VALUE = 24;
    private static final double THROW_VALUE = 3.0;
    private static final double CARD_COST = 1.0;
    private static final int HARD_BUDGET = 2_500;

    private final YutMadangEngine engine;
    private final BotLevel level;

    public YutMadangBotPolicy(YutMadangEngine engine, BotLevel level) {
        this.engine = engine;
        this.level = level;
    }

    public YutMadangAction decide(YutMadangState real, int seat) {
        YutMadangState state = sanitize(real, seat);
        SeatState me = state.seat(seat);
        if (state.phase() == Phase.DRAFT) {
            return me.offer().isEmpty() ? null : new YutMadangAction.PickCard(DraftPreference.pick(me.offer()), null);
        }
        TurnState t = state.turn();
        if (state.phase() != Phase.PLAYING || t == null || t.seat() != seat) {
            return null;
        }
        if (!t.throwChoice().isEmpty()) {
            return new YutMadangAction.PickThrow(throwValue(t.throwChoice().get(1)) > throwValue(t.throwChoice().get(0)) ? 1 : 0);
        }
        if (t.bokPending()) {
            return pickBok(me);
        }
        int side = state.sideOf(seat);
        if (t.throwsLeft() > 0) {
            if (t.thrown() == 0 && !t.cardUsed() && !me.hand().isEmpty()) {
                YutMadangAction card = preCard(state, seat, side);
                if (card != null) {
                    return card;
                }
            }
            return new YutMadangAction.Throw();
        }
        if (level != BotLevel.EASY && !t.cardUsed() && !t.movedSinceThrow() && me.hand().contains(Card.DEOWIPALGI)) {
            YutResult last = t.results().get(t.results().size() - 1);
            if (last == YutResult.BACK_DO || last == YutResult.DO) {
                YutMadangAction a = YutMadangAction.UseCard.plain(Card.DEOWIPALGI);
                if (engine.accepts(state, seat, a)) {
                    return a;
                }
            }
        }
        return chooseMove(state, seat, side);
    }

    // ---------------------------------------------------------------- 고르기

    private static double throwValue(YutResult r) {
        return r.steps() + (r.bonus() ? THROW_VALUE : 0);
    }

    private YutMadangAction pickBok(SeatState me) {
        Card best = DraftPreference.pick(me.offer());
        if (me.hand().size() < SeatState.HAND_LIMIT) {
            return new YutMadangAction.PickCard(best, null);
        }
        Card worst = me.hand().stream().max((a, b) -> DraftPreference.rank(a) - DraftPreference.rank(b)).orElseThrow();
        if (DraftPreference.rank(best) < DraftPreference.rank(worst)) {
            return new YutMadangAction.PickCard(best, worst);
        }
        return new YutMadangAction.PickCard(null, null);
    }

    // ---------------------------------------------------------------- 던지기 전 카드

    private YutMadangAction preCard(YutMadangState state, int seat, int side) {
        SeatState me = state.seat(seat);
        if (level == BotLevel.EASY) {
            for (Card c : List.of(Card.BOKJUMEONI, Card.OGOKBAP, Card.JWIBULNORI)) {
                YutMadangAction a = YutMadangAction.UseCard.plain(c);
                if (me.hand().contains(c) && engine.accepts(state, seat, a)) {
                    return a;
                }
            }
            return null;
        }
        double base = score(state, side);
        YutMadangAction best = null;
        double bestScore = Double.NEGATIVE_INFINITY;
        for (YutMadangAction a : engine.legalActions(state, seat)) {
            if (!(a instanceof YutMadangAction.UseCard u)) {
                continue;
            }
            double score = switch (u.card()) {
                case OGOKBAP -> 1.4;
                case JWIBULNORI -> 0.8;
                case JANGSEUNG -> totemValue(state, side, u.node());
                case KKACHI -> u.targetSeat() != null && state.seat(u.targetSeat()).hand().size() >= 2 ? 1.2 : 0.6;
                default -> {
                    YutMadangState after = engine.apply(state, seat, a, YutRandom.scripted(), 0).newState();
                    double extra = after.turn() != null && after.turn().seat() == seat
                            ? (after.turn().throwsLeft() - 1) * THROW_VALUE : 0;
                    double hideCost = u.card() == Card.SUMBAKKOKJIL ? 1.0 : 0;
                    yield score(after, side) - base + extra - hideCost;
                }
            };
            if (score > bestScore) {
                bestScore = score;
                best = a;
            }
        }
        double threshold = me.hand().size() >= SeatState.HAND_LIMIT ? 0.5 : 1.5;
        return bestScore >= threshold ? best : null;
    }

    /** 장승 값 — 이번 차례 내 말뭉치가 그 칸에 멈출 확률 × 그 칸에서 잡힐 위험 × 말뭉치 값. */
    private static double totemValue(YutMadangState s, int side, Integer node) {
        if (node == null) {
            return 0;
        }
        double danger = 0;
        for (int t = 0; t < s.sides().size(); t++) {
            if (t != side && active(s, t)) {
                danger += hitChance(s, t, node);
            }
        }
        double v = 0;
        for (Piece p : s.side(side)) {
            if (!p.visible()) {
                continue;
            }
            for (YutResult r : YutResult.values()) {
                if (!r.forward()) {
                    continue;
                }
                Board.Walk w = Board.forward(p.position(), r.steps(), false);
                if (!w.finished() && w.end().node() == node) {
                    v += P.get(r) * Math.min(1, danger) * (Board.HOME_STEPS - p.position().stepsToFinish() + 2);
                }
            }
        }
        return v;
    }

    // ---------------------------------------------------------------- 옮기기

    private YutMadangAction chooseMove(YutMadangState state, int seat, int side) {
        List<YutMadangAction.Move> moves = new ArrayList<>();
        for (YutMadangAction a : engine.legalActions(state, seat)) {
            if (a instanceof YutMadangAction.Move m && (m.card() == null || level != BotLevel.EASY)) {
                moves.add(m);
            }
        }
        if (moves.isEmpty()) {
            return engine.fallbackAction(state, seat);
        }
        YutMadangAction.Move best = null;
        double bestScore = Double.NEGATIVE_INFINITY;
        int[] budget = {HARD_BUDGET};
        for (YutMadangAction.Move m : moves) {
            double score = level == BotLevel.HARD
                    ? sequenceScore(state, seat, side, m, budget)
                    : moveScore(state, seat, side, m);
            if (score > bestScore) {
                bestScore = score;
                best = m;
            }
        }
        return best;
    }

    private double moveScore(YutMadangState state, int seat, int side, YutMadangAction.Move m) {
        YutMadangState after = engine.apply(state, seat, m, YutRandom.scripted(), 0).newState();
        double s = level == BotLevel.EASY ? progressOnly(after, side) : score(after, side);
        if (gainedThrow(state, after, seat)) {
            s += THROW_VALUE;
        }
        return s - (m.card() != null ? CARD_COST : 0);
    }

    /** 어려움 — 이 수 다음에 남은 결과를 가장 좋게 쓰는 순서까지. */
    private double sequenceScore(YutMadangState state, int seat, int side, YutMadangAction.Move m, int[] budget) {
        YutMadangState after = engine.apply(state, seat, m, YutRandom.scripted(), 0).newState();
        double cost = m.card() != null ? CARD_COST : 0;
        return best(state, after, seat, side, budget) - cost;
    }

    private double best(YutMadangState before, YutMadangState s, int seat, int side, int[] budget) {
        budget[0]--;
        TurnState t = s.turn();
        boolean myMovePhase = s.phase() == Phase.PLAYING && t != null && t.seat() == seat && t.throwsLeft() == 0
                && !t.pending() && !t.results().isEmpty();
        if (!myMovePhase || budget[0] <= 0) {
            return score(s, side) + (gainedThrow(before, s, seat) ? THROW_VALUE : 0);
        }
        double bestScore = Double.NEGATIVE_INFINITY;
        for (YutMadangAction a : engine.legalActions(s, seat)) {
            if (a instanceof YutMadangAction.Move m && m.card() == null) {
                YutMadangState next = engine.apply(s, seat, m, YutRandom.scripted(), 0).newState();
                bestScore = Math.max(bestScore, best(before, next, seat, side, budget));
            }
        }
        return bestScore == Double.NEGATIVE_INFINITY ? score(s, side) : bestScore;
    }

    private static boolean gainedThrow(YutMadangState before, YutMadangState after, int seat) {
        TurnState t = after.turn();
        return t != null && t.seat() == seat && t.throwsLeft() > 0 && before.turn() != null
                && t.no() == before.turn().no();
    }

    // ---------------------------------------------------------------- 평가

    private double score(YutMadangState s, int side) {
        return evaluate(s, side);
    }

    /** 내 편 관점의 판 값. */
    public static double evaluate(YutMadangState s, int side) {
        if (s.ended() && s.result() != null) {
            return s.result().winnerSide() == side ? 1_000 : -1_000;
        }
        double mine = sideValue(s, side) - risk(s, side);
        double max = 0;
        double sum = 0;
        int n = 0;
        for (int t = 0; t < s.sides().size(); t++) {
            if (t == side || !active(s, t)) {
                continue;
            }
            double v = sideValue(s, t) - risk(s, t) * 0.5;
            max = Math.max(max, v);
            sum += v;
            n++;
        }
        double opp = n == 0 ? 0 : 0.5 * max + 0.5 * sum / n;
        return mine - opp;
    }

    static double progressOnly(YutMadangState s, int side) {
        double mine = sideValue(s, side);
        double opp = 0;
        for (int t = 0; t < s.sides().size(); t++) {
            if (t != side && active(s, t)) {
                opp = Math.max(opp, sideValue(s, t));
            }
        }
        return mine - opp;
    }

    static double sideValue(YutMadangState s, int side) {
        double v = 0;
        for (Piece p : s.side(side)) {
            if (p.done()) {
                v += DONE_VALUE;
            } else if (p.onBoard()) {
                v += Board.HOME_STEPS - p.position().stepsToFinish();
            }
        }
        return v;
    }

    /** 다음 차례들에 잡힐 위험(확률 × 그 말뭉치 진행). */
    static double risk(YutMadangState s, int side) {
        double total = 0;
        List<Piece> ps = s.side(side);
        List<Integer> seen = new ArrayList<>();
        for (Piece p : ps) {
            if (!p.visible() || seen.contains(p.node())) {
                continue;
            }
            int node = p.node();
            seen.add(node);
            if (s.totems().stream().map(Totem::node).anyMatch(x -> x == node)) {
                continue;
            }
            double value = 0;
            boolean charmed = false;
            for (Piece q : ps) {
                if (q.visible() && q.node() == node) {
                    value += Board.HOME_STEPS - q.position().stepsToFinish() + 2;
                    charmed |= q.charmed();
                }
            }
            if (charmed) {
                continue;
            }
            double safe = 1;
            for (int t = 0; t < s.sides().size(); t++) {
                if (t == side || !active(s, t)) {
                    continue;
                }
                safe *= 1 - Math.min(1, hitChance(s, t, node));
            }
            total += (1 - safe) * value;
        }
        return total;
    }

    /** 편 t 가 다음 차례 한 번의 결과로 그 칸에 멈출 확률(대략 — 말뭉치마다 더함). */
    static double hitChance(YutMadangState s, int t, int node) {
        List<Position> sources = new ArrayList<>();
        boolean home = false;
        for (Piece p : s.side(t)) {
            if (p.visible() && sources.stream().noneMatch(x -> x.node() == p.node())) {
                sources.add(p.position());
            }
            home |= p.home();
        }
        if (home) {
            sources.add(null);
        }
        double chance = 0;
        for (Position from : sources) {
            for (YutResult r : YutResult.values()) {
                int to;
                if (r == YutResult.BACK_DO) {
                    if (from == null) {
                        continue;
                    }
                    to = Board.back(from).node();
                } else {
                    Board.Walk w = Board.forward(from, r.steps(), false);
                    if (w.finished()) {
                        continue;
                    }
                    to = w.end().node();
                }
                if (to == node) {
                    chance += P.get(r);
                }
            }
        }
        return chance;
    }

    static boolean active(YutMadangState s, int side) {
        for (int i = 0; i < s.seatCount(); i++) {
            if (s.sideOf(i) == side && !s.seat(i).out()) {
                return true;
            }
        }
        return false;
    }

    /** 남의 손을 같은 장수의 오곡밥으로 바꾼다 — 봇이 남의 손(특히 액막이)을 몰래 알지 않게. 제시 카드도 지운다. */
    public static YutMadangState sanitize(YutMadangState s, int seat) {
        List<SeatState> seats = new ArrayList<>();
        for (int i = 0; i < s.seatCount(); i++) {
            SeatState x = s.seat(i);
            seats.add(i == seat ? x : new SeatState(x.side(), x.bot(), x.out(),
                    Collections.nCopies(x.hand().size(), Card.OGOKBAP), List.of()));
        }
        return new YutMadangState(s.mode(), seats, s.sides(), s.totems(), s.phase(), s.phaseStartedAt(), s.firstSeat(),
                s.turn(), s.handover(), s.turnCount(), s.actionCount(), s.result());
    }
}
