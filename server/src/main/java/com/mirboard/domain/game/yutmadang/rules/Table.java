package com.mirboard.domain.game.yutmadang.rules;

import com.mirboard.domain.game.yutmadang.action.RejectionReason;
import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.action.YutMadangActionRejectedException;
import com.mirboard.domain.game.yutmadang.board.Board;
import com.mirboard.domain.game.yutmadang.board.Position;
import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.card.CardDealer;
import com.mirboard.domain.game.yutmadang.event.BoardView;
import com.mirboard.domain.game.yutmadang.event.PieceView;
import com.mirboard.domain.game.yutmadang.event.YutMadangEvent;
import com.mirboard.domain.game.yutmadang.event.YutMadangEvent.CardDiscarded;
import com.mirboard.domain.game.yutmadang.state.EndReason;
import com.mirboard.domain.game.yutmadang.state.Handover;
import com.mirboard.domain.game.yutmadang.state.MatchResult;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.Piece;
import com.mirboard.domain.game.yutmadang.state.SeatState;
import com.mirboard.domain.game.yutmadang.state.Standing;
import com.mirboard.domain.game.yutmadang.state.Totem;
import com.mirboard.domain.game.yutmadang.state.TurnState;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 한 번의 전이를 계산하는 가변 작업대 — 상태를 풀어 놓고 룰(`docs/rules-yutmadang.md`)대로 바꾼 뒤 다시 불변 상태로 묶는다.
 * 순수하다: 저장소·시계·네트워크 없이 상태·난수·시각만 받는다. 거절은 상태를 바꾸기 전에 던진다(작업대째 버려진다).
 */
public final class Table {

    /** 시작 카드 고르기 제한(§4). */
    public static final long DRAFT_MILLIS = 20_000;
    /** 봇이 시작 카드를 고르는 때. */
    public static final long BOT_DRAFT_MILLIS = 1_500;
    /** 무한 루프 방지 액션 상한 — 정상 판은 수백. */
    public static final int ACTION_LIMIT = 20_000;

    private final Mode mode;
    private final int seatCount;
    private final int turnSeconds;
    private final List<SeatState> seats;
    private final List<List<Piece>> sides;
    private final List<Totem> totems;
    private Phase phase;
    private long phaseStartedAt;
    private final int firstSeat;
    private Handover handover;
    private int turnCount;
    private int actionCount;
    private MatchResult result;

    // 지금 차례(풀어 놓은 TurnState)
    private boolean hasTurn;
    private int tSeat;
    private int tNo;
    private long tStartedAt;
    private int throwsLeft;
    private final List<YutResult> results = new ArrayList<>();
    private int thrown;
    private boolean movedSinceThrow;
    private boolean cardUsed;
    private boolean bokTaken;
    private boolean jwibul;
    private boolean ogokbap;
    private final List<YutResult> throwChoice = new ArrayList<>();
    private final List<Integer> choiceSticks = new ArrayList<>();
    private boolean bokPending;

    private final YutRandom rng;
    private final CardDealer dealer;
    private final long now;
    private final List<YutMadangEvent> events = new ArrayList<>();

    private Table(YutMadangState s, YutRandom rng, CardDealer dealer, long now, int turnSeconds) {
        this.mode = s.mode();
        this.seatCount = s.seatCount();
        this.turnSeconds = turnSeconds;
        this.seats = new ArrayList<>(s.seats());
        this.sides = new ArrayList<>();
        for (List<Piece> side : s.sides()) {
            sides.add(new ArrayList<>(side));
        }
        this.totems = new ArrayList<>(s.totems());
        this.phase = s.phase();
        this.phaseStartedAt = s.phaseStartedAt();
        this.firstSeat = s.firstSeat();
        this.handover = s.handover();
        this.turnCount = s.turnCount();
        this.actionCount = s.actionCount();
        this.result = s.result();
        TurnState t = s.turn();
        if (t != null) {
            hasTurn = true;
            tSeat = t.seat();
            tNo = t.no();
            tStartedAt = t.startedAt();
            throwsLeft = t.throwsLeft();
            results.addAll(t.results());
            thrown = t.thrown();
            movedSinceThrow = t.movedSinceThrow();
            cardUsed = t.cardUsed();
            bokTaken = t.bokTaken();
            jwibul = t.jwibul();
            ogokbap = t.ogokbap();
            throwChoice.addAll(t.throwChoice());
            choiceSticks.addAll(t.choiceSticks());
            bokPending = t.bokPending();
        }
        this.rng = rng;
        this.dealer = dealer;
        this.now = now;
    }

    public static Table of(YutMadangState s, YutRandom rng, CardDealer dealer, long now, int turnSeconds) {
        return new Table(s, rng, dealer, now, turnSeconds);
    }

    /** 새 판 — 모두에게 시작 카드 3장 제시(§4). */
    public static Table newMatch(Mode mode, int seatCount, java.util.Set<Integer> bots, int firstSeat, YutRandom rng,
                                 CardDealer dealer, long now, int turnSeconds) {
        int pps = mode.piecesPerSide(seatCount);
        List<SeatState> seatList = new ArrayList<>();
        for (int i = 0; i < seatCount; i++) {
            seatList.add(new SeatState(mode.sideOf(i), bots.contains(i), false, List.of(), dealer.offer(rng, 3, false)));
        }
        List<List<Piece>> sideList = new ArrayList<>();
        for (int i = 0; i < mode.sideCount(seatCount); i++) {
            sideList.add(java.util.Collections.nCopies(pps, Piece.HOME));
        }
        YutMadangState s = new YutMadangState(mode, seatList, sideList, List.of(), Phase.DRAFT, now, firstSeat, null, null,
                0, 0, null);
        return new Table(s, rng, dealer, now, turnSeconds);
    }

    public YutMadangState state() {
        TurnState t = hasTurn
                ? new TurnState(tSeat, tNo, tStartedAt, throwsLeft, results, thrown, movedSinceThrow, cardUsed, bokTaken,
                jwibul, ogokbap, throwChoice, choiceSticks, bokPending)
                : null;
        return new YutMadangState(mode, seats, sides, totems, phase, phaseStartedAt, firstSeat, t, handover, turnCount,
                actionCount, result);
    }

    public List<YutMadangEvent> events() {
        return List.copyOf(events);
    }

    // ================================================================== 액션

    public void apply(int seat, YutMadangAction action) {
        if (phase == Phase.ENDED) {
            throw reject(RejectionReason.MATCH_OVER);
        }
        if (seat < 0 || seat >= seatCount || seats.get(seat).out()) {
            throw reject(RejectionReason.NOT_YOUR_TURN);
        }
        if (action == null) {
            throw reject(RejectionReason.INVALID_ACTION);
        }
        if (actionCount >= ACTION_LIMIT) {
            throw reject(RejectionReason.MATCH_OVER);
        }
        switch (action) {
            case YutMadangAction.PickCard p -> pickCard(seat, p.card(), p.discard());
            case YutMadangAction.Throw t -> throwYut(seat, t.normalizedPower());
            case YutMadangAction.PickThrow p -> pickThrow(seat, p.index());
            case YutMadangAction.Move m -> move(seat, m.piece(), m.result(), m.card());
            case YutMadangAction.UseCard u -> useCard(seat, u);
            case YutMadangAction.Shake __ -> throw reject(RejectionReason.INVALID_ACTION);
        }
        actionCount++;
    }

    private void pickCard(int seat, Card card, Card discard) {
        SeatState st = seats.get(seat);
        if (phase == Phase.DRAFT) {
            if (st.offer().isEmpty() || card == null || !st.offer().contains(card)) {
                throw reject(RejectionReason.BAD_PICK);
            }
            seats.set(seat, st.withHand(List.of(card)).withOffer(List.of()));
            events.add(new YutMadangEvent.DraftPicked(seat, Card.groupsOf(List.of(card))));
            events.add(new YutMadangEvent.HandUpdated(seat, List.of(card)));
            if (seats.stream().noneMatch(x -> !x.out() && !x.offer().isEmpty())) {
                beginPlay();
            }
            return;
        }
        requireTurn(seat);
        if (!bokPending) {
            throw reject(RejectionReason.NO_CHOICE);
        }
        if (card != null) {
            if (!st.offer().contains(card)) {
                throw reject(RejectionReason.BAD_PICK);
            }
            List<Card> hand = new ArrayList<>(st.hand());
            if (hand.size() >= SeatState.HAND_LIMIT) {
                if (discard == null || !hand.remove(discard)) {
                    throw reject(RejectionReason.BAD_PICK);
                }
                events.add(new CardDiscarded(seat, discard, CardDiscarded.Reason.FULL_HAND, hand.size(), Card.groupsOf(hand)));
            }
            hand.add(card);
            seats.set(seat, st.withHand(hand).withOffer(List.of()));
            events.add(new YutMadangEvent.CardGained(seat, hand.size(), true, Card.groupsOf(hand)));
            events.add(new YutMadangEvent.HandUpdated(seat, hand));
        } else {
            seats.set(seat, st.withOffer(List.of()));
            events.add(new YutMadangEvent.CardGained(seat, st.hand().size(), false, Card.groupsOf(st.hand())));
        }
        bokPending = false;
        settleTurn();
    }

    private void throwYut(int seat, double power) {
        requireTurn(seat);
        requireNoPending();
        if (throwsLeft <= 0) {
            throw reject(RejectionReason.NO_THROW_LEFT);
        }
        boolean forcedAvail = handover != null && handover.toSeat() == seat && thrown == 0;
        if (ogokbap && thrown == 0) {
            // 오곡밥 두 번 던지기 — 낙 없음, 맞춤은 굴리는 결과마다(D-381).
            int s1;
            YutResult r1;
            if (forcedAvail) {
                r1 = handover.result();
                s1 = r1.representativeSticks();
                handover = null;
            } else {
                s1 = sticksWithPower(power);
                r1 = YutResult.ofSticks(s1);
            }
            int s2 = sticksWithPower(power);
            YutResult r2 = YutResult.ofSticks(s2);
            throwsLeft--;
            thrown++;
            throwChoice.addAll(List.of(r1, r2));
            choiceSticks.addAll(List.of(s1, s2));
            events.add(new YutMadangEvent.ThrowsOffered(seat, List.copyOf(choiceSticks), List.copyOf(throwChoice), power));
            return;
        }
        int sticks;
        YutResult r;
        boolean forced = false;
        if (forcedAvail) {
            // 떠넘겨 받은 결과는 정해져 있다 — 힘·낙과 무관.
            r = handover.result();
            sticks = r.representativeSticks();
            forced = true;
            handover = null;
        } else {
            if (rolls(nakChance(power))) {
                // 낙 — 결과 없이 던지기 하나를 잃는다. 던진 것으로 쳐서 "던지기 전" 카드는 닫힌다.
                throwsLeft--;
                thrown++;
                events.add(new YutMadangEvent.YutNak(seat, power, throwsLeft, List.copyOf(results)));
                settleTurn();
                return;
            }
            sticks = sticksWithPower(power);
            r = YutResult.ofSticks(sticks);
        }
        throwsLeft--;
        thrown++;
        addResult(r);
        events.add(new YutMadangEvent.YutThrown(seat, sticks, r, forced, throwsLeft, List.copyOf(results), power));
        settleTurn();
    }

    /** 맞춤 확률 m(p) = 0.10·p — 가락 넷이 모두 같은 면(윷 또는 모)으로 떨어질 덤(D-381). */
    public static double matchChance(double power) {
        return 0.10 * power;
    }

    /** 낙 확률 n(p) — 0.8 까지 0, 그 위로 0.20·((p−0.8)/0.2)² (p=0.9 → 5%, p=1 → 20%, D-381). */
    public static double nakChance(double power) {
        if (power < 0.8) {
            return 0;
        }
        double x = (power - 0.8) / 0.2;
        return 0.20 * x * x;
    }

    /** 확률이 0 이면 굴리지 않는다 — 힘 0 던지기는 예전 난수 수열 그대로. */
    private boolean rolls(double chance) {
        return chance > 0 && rng.nextDouble() < chance;
    }

    /** 힘을 실은 가락 — 맞춤이면 윷·모 반반의 대표 모양, 아니면 공평한 가락. */
    private int sticksWithPower(double power) {
        if (rolls(matchChance(power))) {
            return (rng.nextInt(2) == 0 ? YutResult.YUT : YutResult.MO).representativeSticks();
        }
        return rng.sticks();
    }

    private void pickThrow(int seat, int index) {
        requireTurn(seat);
        if (throwChoice.isEmpty()) {
            throw reject(RejectionReason.NO_CHOICE);
        }
        if (index < 0 || index >= throwChoice.size()) {
            throw reject(RejectionReason.BAD_PICK);
        }
        YutResult r = throwChoice.get(index);
        throwChoice.clear();
        choiceSticks.clear();
        addResult(r);
        events.add(new YutMadangEvent.ThrowChosen(seat, index, r, throwsLeft, List.copyOf(results)));
        settleTurn();
    }

    private void addResult(YutResult r) {
        results.add(r);
        movedSinceThrow = false;
        if (r.bonus() || (jwibul && r == YutResult.GEOL)) {
            throwsLeft++;
        }
    }

    private void move(int seat, int pieceId, int resultIndex, Card card) {
        requireTurn(seat);
        requireNoPending();
        if (throwsLeft > 0) {
            throw reject(RejectionReason.MUST_THROW);
        }
        if (resultIndex < 0 || resultIndex >= results.size()) {
            throw reject(RejectionReason.BAD_RESULT);
        }
        int side = mode.sideOf(seat);
        Piece p = piece(side, pieceId);
        if (p == null || p.done() || p.hidden()) {
            throw reject(RejectionReason.BAD_PIECE);
        }
        YutResult r = results.get(resultIndex);
        if (card != null) {
            requireCard(seat, card);
            if (card.timing() != Card.Timing.MOVE || movedSinceThrow) {
                throw reject(RejectionReason.CARD_TIMING);
            }
        }
        if (p.home() && r == YutResult.BACK_DO && card != Card.YEONNALLIGI) {
            throw reject(RejectionReason.BAD_PIECE);
        }
        Position from = p.position();
        List<Integer> ids = stackOf(side, pieceId);

        // 도착을 먼저 계산(거절은 바꾸기 전에)
        Position to;
        List<Integer> path;
        boolean finished;
        boolean capturing = true;
        if (card == Card.YEONNALLIGI) {
            // 연은 날아가므로 장승을 넘는다 — 도착 칸만 막히지 않으면 된다(D-373).
            to = Board.nextTurnPoint(from).orElseThrow(() -> reject(RejectionReason.CARD_TARGET));
            if (blocked(side, to.node())) {
                throw reject(RejectionReason.CARD_TARGET);
            }
            path = List.of(to.node());
            finished = false;
            capturing = false;
        } else if (r == YutResult.BACK_DO) {
            if (card != null) {
                throw reject(RejectionReason.CARD_TARGET);
            }
            to = Board.back(from);
            if (blocked(side, to.node())) {
                throw reject(RejectionReason.BAD_PIECE);
            }
            path = List.of(to.node());
            finished = false;
        } else if (card == Card.CHAMMEOGI) {
            int need = Board.stepsToFinish(from);
            if (from == null || Board.forward(from, r.steps(), false).finished() || need > r.steps() + 2) {
                throw reject(RejectionReason.CARD_TARGET);
            }
            path = Board.forward(from, need - 1, false).path();
            if (path.stream().anyMatch(n -> blocked(side, n))) {
                throw reject(RejectionReason.CARD_TARGET);
            }
            finished = true;
            to = null;
        } else {
            // 장승 칸 바로 앞에서 멈춘다(D-373) — 한 걸음도 못 가면 이 말에는 쓸 수 없다.
            Board.Walk walk = walk(mode, totems, side, from, r.steps(), card == Card.JIREUMGIL);
            if (walk == null) {
                throw reject(card != null ? RejectionReason.CARD_TARGET : RejectionReason.BAD_PIECE);
            }
            if (card == Card.JIREUMGIL && walk.turned() == 0) {
                throw reject(RejectionReason.CARD_TARGET);
            }
            finished = walk.finished();
            to = walk.end();
            path = walk.path();
        }

        // 바꾸기
        results.remove(resultIndex);
        movedSinceThrow = true;
        if (card != null) {
            consumeCard(seat, card);
        }
        List<List<Integer>> captured = new ArrayList<>();
        List<Integer> warded = new ArrayList<>();
        boolean bok = false;
        int toNode = -1;
        if (finished) {
            for (int id : ids) {
                sides.get(side).set(id, Piece.DONE);
            }
        } else {
            toNode = to.node();
            placeStack(side, ids, to);
            mergeAt(side, toNode, to);
            if (capturing && capture(side, toNode, captured, warded)) {
                throwsLeft++;
            }
            if (Board.BOK_NODES.contains(toNode) && !bokTaken) { // 연날리기 도착도 받는다(D-373)
                bok = offerBok(seat, side);
            }
        }
        events.add(new YutMadangEvent.PieceMoved(seat, side, List.copyOf(ids), r, card, path, toNode, captured, warded,
                bok, throwsLeft, List.copyOf(results), board(), seats.get(seat).hand().size(),
                Card.groupsOf(seats.get(seat).hand())));
        if (sideDone(side)) {
            finishMatch(EndReason.FINISHED, side);
            return;
        }
        settleTurn();
    }

    private boolean offerBok(int seat, int side) {
        bokTaken = true;
        List<Card> offer = dealer.offer(rng, 2, underdog(side));
        if (offer.isEmpty()) {
            return false;
        }
        seats.set(seat, seats.get(seat).withOffer(offer));
        bokPending = true;
        events.add(new YutMadangEvent.CardOffer(seat, offer));
        return true;
    }

    private void useCard(int seat, YutMadangAction.UseCard u) {
        requireTurn(seat);
        requireNoPending();
        Card card = u.card();
        if (card == null) {
            throw reject(RejectionReason.INVALID_ACTION);
        }
        requireCard(seat, card);
        switch (card.timing()) {
            case PRE -> {
                if (thrown > 0) {
                    throw reject(RejectionReason.CARD_TIMING);
                }
            }
            case POST -> {
                if (throwsLeft > 0 || results.isEmpty() || movedSinceThrow) {
                    throw reject(RejectionReason.CARD_TIMING);
                }
            }
            case MOVE, HELD -> throw reject(RejectionReason.CARD_TIMING);
        }
        int side = mode.sideOf(seat);
        Integer targetSeat = null;
        Integer node = null;
        Handover ho = null;
        YutResult rethrow = null;
        Integer rethrowSticks = null;
        List<List<Integer>> sentHome = new ArrayList<>();
        List<Integer> warded = new ArrayList<>();
        boolean extraThrow = false;
        switch (card) {
            case OGOKBAP -> ogokbap = true;
            case JWIBULNORI -> jwibul = true;
            case DEOWIPALGI -> {
                YutResult last = results.remove(results.size() - 1);
                ho = new Handover(nextSeat(seat), last);
                handover = ho;
                int sticks = rng.sticks(); // 카드 효과의 다시 던지기 — 힘 없음(D-381)
                rethrow = YutResult.ofSticks(sticks);
                rethrowSticks = sticks;
                addResult(rethrow);
            }
            case NEOLTTWIGI -> {
                // 내 말뭉치 하나 ↔ 상대 말뭉치 하나(D-373). 잡기 없음 — 옮겨 간 칸에서 같은 편은 업히고 다른 편은 같이 선다.
                List<Integer> a = myVisibleStack(side, u.piece());
                int ts = u.targetSide() == null ? -1 : u.targetSide();
                if (ts < 0 || ts >= sides.size() || ts == side || !sideActive(ts) || u.targetPiece() == null) {
                    throw reject(RejectionReason.CARD_TARGET);
                }
                Piece tp = piece(ts, u.targetPiece());
                if (tp == null || !tp.visible()) {
                    throw reject(RejectionReason.CARD_TARGET);
                }
                List<Integer> b = stackOf(ts, u.targetPiece());
                Position pa = sides.get(side).get(a.get(0)).position();
                Position pb = tp.position();
                if (pa.node() == pb.node() || totemAt(pa.node()) || totemAt(pb.node())
                        || b.stream().anyMatch(id -> sides.get(ts).get(id).charmed())) {
                    throw reject(RejectionReason.CARD_TARGET);
                }
                placeStack(side, a, pb);
                placeStack(ts, b, pa);
                mergeAt(side, pb.node(), pb);
                mergeAt(ts, pa.node(), pa);
            }
            case GANGGANGSULLAE -> extraThrow = ganggang(side, sentHome, warded);
            case JULDARIGI -> {
                int ts = u.targetSide() == null ? -1 : u.targetSide();
                if (ts < 0 || ts >= sides.size() || ts == side || !sideActive(ts) || u.targetPiece() == null) {
                    throw reject(RejectionReason.CARD_TARGET);
                }
                Piece tp = piece(ts, u.targetPiece());
                if (tp == null || !tp.visible()) {
                    throw reject(RejectionReason.CARD_TARGET);
                }
                Position to = pullTo(ts, tp.position());
                placeStack(ts, stackOf(ts, u.targetPiece()), to);
                mergeAt(ts, to.node(), to);
            }
            case JANGSEUNG -> {
                int n = u.node() == null ? -1 : u.node();
                if (n < 2 || n > 28 || occupied(n) || totemAt(n)) { // 도 칸(1)은 출발을 막으므로 안 된다(D-373)
                    throw reject(RejectionReason.CARD_TARGET);
                }
                totems.add(new Totem(n, seat, 2));
                node = n;
            }
            case KKACHI -> {
                int target = u.targetSeat() == null ? -1 : u.targetSeat();
                if (target < 0 || target >= seatCount || seats.get(target).out()
                        || mode.sideOf(target) == side || seats.get(target).hand().isEmpty()) {
                    throw reject(RejectionReason.CARD_TARGET);
                }
                List<Card> hand = new ArrayList<>(seats.get(target).hand());
                Card gone = hand.remove(rng.nextInt(hand.size()));
                seats.set(target, seats.get(target).withHand(hand));
                targetSeat = target;
                events.add(new CardDiscarded(target, gone, CardDiscarded.Reason.MAGPIE, hand.size(), Card.groupsOf(hand)));
                events.add(new YutMadangEvent.HandUpdated(target, hand));
            }
            case BUJEOK -> {
                for (int id : myVisibleStack(side, u.piece())) {
                    sides.get(side).set(id, sides.get(side).get(id).withCharm(seat));
                }
            }
            case SUMBAKKOKJIL -> {
                for (int id : myVisibleStack(side, u.piece())) {
                    sides.get(side).set(id, sides.get(side).get(id).withHidden(seat));
                }
            }
            case BOKJUMEONI -> {
                int home = firstHome(side);
                if (home < 0 || blocked(side, Board.MO_SPOT.node())) {
                    throw reject(RejectionReason.CARD_TARGET);
                }
                placeStack(side, List.of(home), Board.MO_SPOT); // 모 칸(D-373) — 카드로 놓인 것이라 복 칸 카드 없음
                mergeAt(side, Board.MO_SPOT.node(), Board.MO_SPOT);
                extraThrow = true;
            }
            case GOSSAUM -> gossaum(side, myVisibleStack(side, u.piece()), sentHome, warded);
            default -> throw reject(RejectionReason.CARD_TIMING);
        }
        if (extraThrow) {
            throwsLeft++;
        }
        consumeCard(seat, card);
        events.add(new YutMadangEvent.CardUsed(seat, card, targetSeat, node, ho, rethrow, rethrowSticks, sentHome, warded,
                throwsLeft, List.copyOf(results), board(), handCounts(), handGroups()));
        if (sideDone(side)) {
            finishMatch(EndReason.FINISHED, side);
            return;
        }
        settleTurn();
    }

    /** 강강술래 — 내 보이는 말뭉치 모두 한 걸음. 잡았으면 true(한 번 더 1번). */
    private boolean ganggang(int side, List<List<Integer>> captured, List<Integer> warded) {
        Map<Integer, List<Integer>> stacks = visibleStacks(side);
        if (stacks.isEmpty()) {
            throw reject(RejectionReason.CARD_TARGET);
        }
        Map<List<Integer>, Position> targets = new LinkedHashMap<>();
        for (List<Integer> ids : stacks.values()) {
            Board.Walk w = walk(mode, totems, side, sides.get(side).get(ids.get(0)).position(), 1, false);
            if (w != null) { // 앞 칸이 장승이면 그 말뭉치는 제자리(D-373)
                targets.put(ids, w.end());
            }
        }
        if (targets.isEmpty()) {
            throw reject(RejectionReason.CARD_TARGET);
        }
        List<Integer> landed = new ArrayList<>();
        for (Map.Entry<List<Integer>, Position> e : targets.entrySet()) {
            if (e.getValue() == null) {
                for (int id : e.getKey()) {
                    sides.get(side).set(id, Piece.DONE);
                }
            } else {
                placeStack(side, e.getKey(), e.getValue());
                if (!landed.contains(e.getValue().node())) {
                    landed.add(e.getValue().node());
                }
            }
        }
        boolean any = false;
        for (int n : landed) {
            Position pos = sides.get(side).stream().filter(Piece::visible).filter(x -> x.node() == n).findFirst()
                    .map(Piece::position).orElseThrow();
            mergeAt(side, n, pos);
            any |= capture(side, n, captured, warded);
        }
        return any;
    }

    private void gossaum(int side, List<Integer> mine, List<List<Integer>> sentHome, List<Integer> warded) {
        Position p = sides.get(side).get(mine.get(0)).position();
        for (int i = p.index() + 1; i <= p.route().end(); i++) {
            int n = p.route().node(i);
            int bestSide = -1;
            List<Integer> best = List.of();
            for (int t = 0; t < sides.size(); t++) {
                if (t == side) {
                    continue;
                }
                List<Integer> st = visibleAt(t, n);
                if (st.size() > best.size()) {
                    best = st;
                    bestSide = t;
                }
            }
            if (bestSide < 0) {
                continue;
            }
            if (mine.size() > best.size()) {
                if (!protectedStack(bestSide, best, n)) {
                    sendHome(bestSide, best, sentHome, warded);
                }
            } else if (mine.size() < best.size()) {
                if (!protectedStack(side, mine, p.node())) {
                    sendHome(side, mine, sentHome, warded);
                }
            }
            return;
        }
        throw reject(RejectionReason.CARD_TARGET);
    }

    // ================================================================== 차례 진행

    private void beginPlay() {
        phase = Phase.PLAYING;
        phaseStartedAt = now;
        int s = seats.get(firstSeat).out() ? nextSeat(firstSeat) : firstSeat;
        startTurn(s);
    }

    private void startTurn(int seat) {
        // §10 만료: 부적 → 숨김 → 장승
        for (List<Piece> side : sides) {
            for (int i = 0; i < side.size(); i++) {
                if (side.get(i).charmSeat() == seat) {
                    side.set(i, side.get(i).withCharm(-1));
                }
            }
        }
        for (int s = 0; s < sides.size(); s++) {
            List<Piece> side = sides.get(s);
            for (int i = 0; i < side.size(); i++) {
                if (side.get(i).hiddenSeat() == seat) {
                    Piece revealed = side.get(i).withHidden(-1);
                    side.set(i, revealed);
                    mergeAt(s, revealed.node(), revealed.position());
                }
            }
        }
        for (int i = totems.size() - 1; i >= 0; i--) {
            Totem t = totems.get(i);
            if (t.seat() == seat) {
                if (t.turnsLeft() <= 1) {
                    totems.remove(i);
                } else {
                    totems.set(i, new Totem(t.node(), t.seat(), t.turnsLeft() - 1));
                }
            }
        }
        if (handover != null && handover.toSeat() != seat) {
            // 받을 사람이 빠져 차례가 넘어왔다 — 이 사람이 받는다(§9 더위팔기).
            handover = new Handover(seat, handover.result());
        }
        hasTurn = true;
        tSeat = seat;
        tNo = ++turnCount;
        tStartedAt = now;
        throwsLeft = 1;
        results.clear();
        thrown = 0;
        movedSinceThrow = false;
        cardUsed = false;
        bokTaken = false;
        jwibul = false;
        ogokbap = false;
        throwChoice.clear();
        choiceSticks.clear();
        bokPending = false;
        events.add(new YutMadangEvent.TurnStarted(seat, tNo, turnSeconds, board(), handover));
    }

    /** 고르기가 없으면 쓸 수 없는 결과를 버리고, 다 끝났으면 다음 좌석으로. */
    private void settleTurn() {
        if (phase != Phase.PLAYING || bokPending || !throwChoice.isEmpty() || throwsLeft > 0) {
            return;
        }
        int side = mode.sideOf(tSeat);
        for (int i = results.size() - 1; i >= 0; i--) {
            if (!usable(side, results.get(i))) {
                YutResult r = results.remove(i);
                events.add(new YutMadangEvent.ResultDiscarded(tSeat, r, List.copyOf(results)));
            }
        }
        if (results.isEmpty()) {
            startTurn(nextSeat(tSeat));
        }
    }

    private boolean usable(int side, YutResult r) {
        for (Piece p : sides.get(side)) {
            if (canMove(side, p, r)) {
                return true;
            }
        }
        return false;
    }

    /** 카드 없이 이 결과로 이 말이 움직일 수 있는가 — 숨지 않은 판 위 말이나 대기 말, 장승에 막히지 않음(D-373). */
    private boolean canMove(int side, Piece p, YutResult r) {
        if (p.home()) {
            return r.forward() && walk(mode, totems, side, null, r.steps(), false) != null;
        }
        if (!p.visible()) {
            return false;
        }
        if (r == YutResult.BACK_DO) {
            return !blocked(side, Board.back(p.position()).node());
        }
        return walk(mode, totems, side, p.position(), r.steps(), false) != null;
    }

    public int nextSeat(int from) {
        for (int i = 1; i <= seatCount; i++) {
            int s = (from + i) % seatCount;
            if (!seats.get(s).out()) {
                return s;
            }
        }
        return from;
    }

    // ================================================================== 탈주

    public enum DesertOutcome {
        NOT_APPLICABLE, MATCH_CONTINUES, MATCH_ENDED
    }

    public DesertOutcome desert(int seat) {
        if (phase == Phase.ENDED || seat < 0 || seat >= seatCount || seats.get(seat).out()) {
            return DesertOutcome.NOT_APPLICABLE;
        }
        int side = mode.sideOf(seat);
        seats.set(seat, seats.get(seat).asOut());
        if (mode == Mode.TEAMS_2V2) {
            events.add(new YutMadangEvent.SeatOut(seat, board()));
            finishMatch(EndReason.DESERTED, 1 - side);
            return DesertOutcome.MATCH_ENDED;
        }
        // 개인전 — 말·부적·장승 치우기
        List<Piece> mine = sides.get(side);
        for (int i = 0; i < mine.size(); i++) {
            mine.set(i, Piece.HOME);
        }
        for (List<Piece> other : sides) {
            for (int i = 0; i < other.size(); i++) {
                if (other.get(i).charmSeat() == seat) {
                    other.set(i, other.get(i).withCharm(-1));
                }
            }
        }
        totems.removeIf(t -> t.seat() == seat);
        events.add(new YutMadangEvent.SeatOut(seat, board()));
        List<Integer> alive = aliveSeats();
        if (alive.size() == 1) {
            finishMatch(seatCount == 2 ? EndReason.DESERTED : EndReason.LAST_STANDING, mode.sideOf(alive.get(0)));
            return DesertOutcome.MATCH_ENDED;
        }
        if (phase == Phase.DRAFT) {
            if (seats.stream().noneMatch(x -> !x.out() && !x.offer().isEmpty())) {
                beginPlay();
            }
        } else if (hasTurn && tSeat == seat) {
            startTurn(nextSeat(seat));
        }
        return DesertOutcome.MATCH_CONTINUES;
    }

    // ================================================================== 끝·순위

    private void finishMatch(EndReason reason, int winnerSide) {
        phase = Phase.ENDED;
        hasTurn = false;
        bokPending = false;
        throwChoice.clear();
        choiceSticks.clear();
        for (int i = 0; i < seatCount; i++) {
            if (!seats.get(i).offer().isEmpty()) {
                seats.set(i, seats.get(i).withOffer(List.of()));
            }
        }
        result = new MatchResult(reason, winnerSide, standings(winnerSide));
        events.add(new YutMadangEvent.MatchEnded(result));
    }

    private List<Standing> standings(int winnerSide) {
        record Row(int seat, int side, int finished, int remaining, boolean out) {
        }
        List<Row> rows = new ArrayList<>();
        for (int i = 0; i < seatCount; i++) {
            int side = mode.sideOf(i);
            List<Piece> ps = sides.get(side);
            int finished = (int) ps.stream().filter(Piece::done).count();
            int remaining = ps.stream().filter(x -> !x.done()).mapToInt(x -> Board.stepsToFinish(x.position())).sum();
            rows.add(new Row(i, side, finished, remaining, seats.get(i).out()));
        }
        Comparator<Row> order = Comparator
                .comparing((Row r) -> r.out())
                .thenComparing(r -> r.side() != winnerSide)
                .thenComparing(Comparator.comparingInt(Row::finished).reversed())
                .thenComparingInt(Row::remaining);
        List<Row> sorted = rows.stream().sorted(order.thenComparingInt(Row::seat)).toList();
        List<Standing> out = new ArrayList<>();
        for (Row r : sorted) {
            int rank = 1 + (int) rows.stream().filter(o -> order.compare(o, r) < 0).count();
            if (mode == Mode.TEAMS_2V2) {
                rank = r.side() == winnerSide && !r.out() ? 1 : 2;
            }
            out.add(new Standing(r.seat(), r.side(), rank, r.finished(), r.remaining(), r.out()));
        }
        return out;
    }

    // ================================================================== 시간 초과·폴백

    /** 결정적 폴백 수(§11) — 차례 마감 자동 진행·봇 정책 실패. 이 좌석이 할 일이 없으면 null. */
    public YutMadangAction fallback(int seat) {
        if (phase == Phase.DRAFT) {
            List<Card> offer = seats.get(seat).offer();
            return offer.isEmpty() ? null : new YutMadangAction.PickCard(offer.get(0), null);
        }
        if (phase != Phase.PLAYING || !hasTurn || tSeat != seat) {
            return null;
        }
        if (!throwChoice.isEmpty()) {
            int best = throwChoice.get(1).steps() > throwChoice.get(0).steps() ? 1 : 0;
            return new YutMadangAction.PickThrow(best);
        }
        if (bokPending) {
            return new YutMadangAction.PickCard(null, null);
        }
        if (throwsLeft > 0) {
            return YutMadangAction.Throw.plain();
        }
        if (results.isEmpty()) {
            return null;
        }
        int side = mode.sideOf(seat);
        YutResult r = results.get(0);
        List<Piece> ps = sides.get(side);
        int pick = -1;
        for (int i = 0; i < ps.size(); i++) {
            if (!canMove(side, ps.get(i), r) || !ps.get(i).visible()) {
                continue;
            }
            if (pick < 0) {
                pick = i;
                continue;
            }
            int a = ps.get(i).position().stepsToFinish();
            int b = ps.get(pick).position().stepsToFinish();
            if (r == YutResult.BACK_DO ? a > b : a < b) {
                pick = i;
            }
        }
        if (pick < 0) {
            pick = firstHome(side);
        }
        return new YutMadangAction.Move(pick, 0, null);
    }

    /** 차례 마감 — 이 차례를 끝까지 폴백 수로 둔다. */
    public void expireTurn() {
        if (phase != Phase.PLAYING || !hasTurn) {
            return;
        }
        int seat = tSeat;
        int no = tNo;
        int guard = 0;
        while (phase == Phase.PLAYING && hasTurn && tSeat == seat && tNo == no && guard++ < 500) {
            YutMadangAction a = fallback(seat);
            if (a == null) {
                break;
            }
            apply(seat, a);
        }
    }

    /** 시작 카드 고르기 마감·봇 고르기 — 만기된 좌석만. {@code botPick} 은 봇 좌석의 고르기. */
    public void expireDraft(java.util.function.BiFunction<Integer, List<Card>, Card> botPick) {
        if (phase != Phase.DRAFT) {
            return;
        }
        boolean deadline = now >= phaseStartedAt + DRAFT_MILLIS;
        boolean botTime = now >= phaseStartedAt + BOT_DRAFT_MILLIS;
        for (int i = 0; i < seatCount && phase == Phase.DRAFT; i++) {
            SeatState st = seats.get(i);
            if (st.out() || st.offer().isEmpty()) {
                continue;
            }
            if (st.bot() && botTime) {
                Card c = botPick.apply(i, st.offer());
                apply(i, new YutMadangAction.PickCard(st.offer().contains(c) ? c : st.offer().get(0), null));
            } else if (deadline) {
                apply(i, new YutMadangAction.PickCard(st.offer().get(0), null));
            }
        }
    }

    // ================================================================== 말 도우미

    private Piece piece(int side, Integer id) {
        if (id == null || id < 0 || id >= sides.get(side).size()) {
            return null;
        }
        return sides.get(side).get(id);
    }

    /** 이 말과 함께 움직이는 말 — 대기 말이면 그 하나, 판 위면 같은 칸·같은 숨김 상태의 같은 편 말. */
    public List<Integer> stackOf(int side, int id) {
        Piece p = sides.get(side).get(id);
        if (!p.onBoard()) {
            return List.of(id);
        }
        List<Integer> out = new ArrayList<>();
        List<Piece> ps = sides.get(side);
        for (int i = 0; i < ps.size(); i++) {
            Piece q = ps.get(i);
            if (q.onBoard() && q.node() == p.node() && q.hidden() == p.hidden()) {
                out.add(i);
            }
        }
        return out;
    }

    private List<Integer> myVisibleStack(int side, Integer id) {
        Piece p = piece(side, id);
        if (p == null || !p.visible()) {
            throw reject(RejectionReason.CARD_TARGET);
        }
        return stackOf(side, id);
    }

    private List<Integer> visibleAt(int side, int node) {
        List<Integer> out = new ArrayList<>();
        List<Piece> ps = sides.get(side);
        for (int i = 0; i < ps.size(); i++) {
            if (ps.get(i).visible() && ps.get(i).node() == node) {
                out.add(i);
            }
        }
        return out;
    }

    /** 칸 → 말뭉치(보이는 것만, 칸 번호 순서 아님 — 말 번호 순으로 처음 나온 칸 순). */
    private Map<Integer, List<Integer>> visibleStacks(int side) {
        Map<Integer, List<Integer>> out = new LinkedHashMap<>();
        List<Piece> ps = sides.get(side);
        for (int i = 0; i < ps.size(); i++) {
            if (ps.get(i).visible()) {
                out.computeIfAbsent(ps.get(i).node(), k -> new ArrayList<>()).add(i);
            }
        }
        return out;
    }

    private void placeStack(int side, List<Integer> ids, Position to) {
        for (int id : ids) {
            sides.get(side).set(id, sides.get(side).get(id).moveTo(to));
        }
    }

    /** 그 칸의 같은 편 보이는 말을 한 자리로(업기). */
    private void mergeAt(int side, int node, Position pos) {
        for (int id : visibleAt(side, node)) {
            sides.get(side).set(id, sides.get(side).get(id).moveTo(pos));
        }
    }

    /** 그 칸에 장승이 있다(누구 것이든). */
    private boolean totemAt(int node) {
        return totems.stream().anyMatch(t -> t.node() == node);
    }

    /** 이 편의 말은 그 칸을 지나거나 설 수 없다 — 다른 편이 세운 장승(§9 장승, D-373). */
    private boolean blocked(int side, int node) {
        return blockedBy(mode, totems, side, node);
    }

    public static boolean blockedBy(Mode mode, List<Totem> totems, int side, int node) {
        for (Totem t : totems) {
            if (t.node() == node && mode.sideOf(t.seat()) != side) {
                return true;
            }
        }
        return false;
    }

    /**
     * 장승을 지키는 앞 걸음(§9 장승, D-373) — 이 편을 막는 장승 칸에 닿으면 그 바로 앞 칸에서 멈춘다(남은 걸음은 버린다).
     * 첫 걸음부터 막히면 null(이 말에는 이 결과를 쓸 수 없다). 봇 평가도 같은 함수를 쓴다.
     */
    public static Board.Walk walk(Mode mode, List<Totem> totems, int side, Position from, int n, boolean key) {
        Board.Walk w = Board.forward(from, n, key);
        if (totems.isEmpty()) {
            return w;
        }
        List<Integer> path = w.path();
        for (int k = 0; k < path.size(); k++) {
            if (blockedBy(mode, totems, side, path.get(k))) {
                return k == 0 ? null : Board.forward(from, k, key);
            }
        }
        return w;
    }

    /** 줄다리기 — 두 걸음 뒤(도보다 뒤로는 안 감), 끌려가는 편을 막는 장승 칸은 넘지도 서지도 않는다. 한 걸음도 못 가면 거절. */
    private Position pullTo(int side, Position from) {
        Position to = null;
        for (int k = 1; k <= 2 && from.index() - k >= 1; k++) {
            Position cand = Board.settle(from.route(), from.index() - k);
            if (blocked(side, cand.node())) {
                break;
            }
            to = cand;
        }
        if (to == null) {
            throw reject(RejectionReason.CARD_TARGET);
        }
        return to;
    }

    private boolean occupied(int node) {
        return sides.stream().flatMap(List::stream).anyMatch(p -> p.onBoard() && p.node() == node);
    }

    private boolean protectedStack(int side, List<Integer> ids, int node) {
        return totems.stream().anyMatch(t -> t.node() == node)
                || ids.stream().anyMatch(id -> sides.get(side).get(id).charmed());
    }

    /** 그 칸의 잡을 수 있는 남의 말뭉치를 모두 잡는다(§6). 잡았으면 true. */
    private boolean capture(int side, int node, List<List<Integer>> captured, List<Integer> warded) {
        boolean any = false;
        for (int t = 0; t < sides.size(); t++) {
            if (t == side) {
                continue;
            }
            List<Integer> st = visibleAt(t, node);
            if (st.isEmpty() || protectedStack(t, st, node)) {
                continue;
            }
            sendHome(t, st, captured, warded);
            any = true;
        }
        return any;
    }

    /** 대기로 — 액막이가 있으면 도 칸으로(§9). */
    private void sendHome(int side, List<Integer> ids, List<List<Integer>> sent, List<Integer> warded) {
        int wardSeat = -1;
        for (int s = 0; s < seatCount; s++) {
            if (mode.sideOf(s) == side && !seats.get(s).out() && seats.get(s).hand().contains(Card.AENGMAGI)) {
                wardSeat = s;
                break;
            }
        }
        for (int id : ids) {
            sent.add(List.of(side, id));
        }
        if (wardSeat >= 0) {
            List<Card> hand = new ArrayList<>(seats.get(wardSeat).hand());
            hand.remove(Card.AENGMAGI);
            seats.set(wardSeat, seats.get(wardSeat).withHand(hand));
            events.add(new CardDiscarded(wardSeat, Card.AENGMAGI, CardDiscarded.Reason.WARD, hand.size(), Card.groupsOf(hand)));
            events.add(new YutMadangEvent.HandUpdated(wardSeat, hand));
            for (int id : ids) {
                sides.get(side).set(id, Piece.at(Board.DO));
            }
            mergeAt(side, Board.DO.node(), Board.DO);
            warded.add(side);
        } else {
            for (int id : ids) {
                sides.get(side).set(id, Piece.HOME);
            }
        }
    }

    private int firstHome(int side) {
        List<Piece> ps = sides.get(side);
        for (int i = 0; i < ps.size(); i++) {
            if (ps.get(i).home()) {
                return i;
            }
        }
        return -1;
    }

    private boolean sideDone(int side) {
        return sides.get(side).stream().allMatch(Piece::done);
    }

    private boolean sideActive(int side) {
        for (int s = 0; s < seatCount; s++) {
            if (mode.sideOf(s) == side && !seats.get(s).out()) {
                return true;
            }
        }
        return false;
    }

    /** 꼴찌 — 난 말이 가장 적고(공동 포함) 가장 많은 편보다 적다(§8.1). */
    private boolean underdog(int side) {
        int mine = finishedCount(side);
        int min = Integer.MAX_VALUE;
        int max = Integer.MIN_VALUE;
        for (int t = 0; t < sides.size(); t++) {
            if (!sideActive(t)) {
                continue;
            }
            int f = finishedCount(t);
            min = Math.min(min, f);
            max = Math.max(max, f);
        }
        return mine == min && mine < max;
    }

    private int finishedCount(int side) {
        return (int) sides.get(side).stream().filter(Piece::done).count();
    }

    private List<Integer> aliveSeats() {
        List<Integer> out = new ArrayList<>();
        for (int i = 0; i < seatCount; i++) {
            if (!seats.get(i).out()) {
                out.add(i);
            }
        }
        return out;
    }

    // ================================================================== 카드·검사 도우미

    private void requireTurn(int seat) {
        if (phase != Phase.PLAYING) {
            throw reject(RejectionReason.WRONG_PHASE);
        }
        if (!hasTurn || tSeat != seat) {
            throw reject(RejectionReason.NOT_YOUR_TURN);
        }
    }

    private void requireNoPending() {
        if (bokPending || !throwChoice.isEmpty()) {
            throw reject(RejectionReason.PENDING_CHOICE);
        }
    }

    private void requireCard(int seat, Card card) {
        if (!seats.get(seat).hand().contains(card)) {
            throw reject(RejectionReason.CARD_NOT_IN_HAND);
        }
        if (cardUsed) {
            throw reject(RejectionReason.CARD_ALREADY_USED);
        }
    }

    private void consumeCard(int seat, Card card) {
        List<Card> hand = new ArrayList<>(seats.get(seat).hand());
        hand.remove(card);
        seats.set(seat, seats.get(seat).withHand(hand));
        cardUsed = true;
        events.add(new YutMadangEvent.HandUpdated(seat, hand));
    }

    public BoardView board() {
        List<List<PieceView>> views = new ArrayList<>();
        for (List<Piece> side : sides) {
            List<PieceView> v = new ArrayList<>();
            for (int i = 0; i < side.size(); i++) {
                v.add(PieceView.of(i, side.get(i)));
            }
            views.add(v);
        }
        return new BoardView(views, totems);
    }

    private List<Integer> handCounts() {
        return seats.stream().map(s -> s.hand().size()).toList();
    }

    /** 좌석마다 손의 갈래(D-379 — 공개, 정렬). */
    private List<List<Card.Group>> handGroups() {
        return seats.stream().map(s -> Card.groupsOf(s.hand())).toList();
    }

    public Optional<Integer> turnSeat() {
        return hasTurn ? Optional.of(tSeat) : Optional.empty();
    }

    private static YutMadangActionRejectedException reject(RejectionReason reason) {
        return new YutMadangActionRejectedException(reason);
    }
}
