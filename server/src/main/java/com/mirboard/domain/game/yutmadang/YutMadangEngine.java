package com.mirboard.domain.game.yutmadang;

import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.action.YutMadangActionRejectedException;
import com.mirboard.domain.game.yutmadang.bot.DraftPreference;
import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.card.CardDealer;
import com.mirboard.domain.game.yutmadang.event.YutMadangEvent;
import com.mirboard.domain.game.yutmadang.rules.Table;
import com.mirboard.domain.game.yutmadang.state.Mode;
import com.mirboard.domain.game.yutmadang.state.MoveOption;
import com.mirboard.domain.game.yutmadang.state.Phase;
import com.mirboard.domain.game.yutmadang.state.Piece;
import com.mirboard.domain.game.yutmadang.state.SeatState;
import com.mirboard.domain.game.yutmadang.state.TurnState;
import com.mirboard.domain.game.yutmadang.state.YutMadangPrivateView;
import com.mirboard.domain.game.yutmadang.state.YutMadangPublicView;
import com.mirboard.domain.game.yutmadang.state.YutMadangState;
import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.OptionalLong;
import java.util.Set;

/**
 * 윷마당 순수 룰 엔진 (`docs/rules-yutmadang.md`). 저장소·시계·네트워크 없이 상태·난수·시각을 인자로 받는다 — 포트 어댑터(S2)가
 * 감싼다(D-98 2계층). 실제 전이는 {@link Table} 이 한다.
 */
public final class YutMadangEngine {

    private final int turnSeconds;
    private final CardDealer dealer;

    public record Result(YutMadangState newState, List<YutMadangEvent> events) {
        public Result {
            events = List.copyOf(events);
        }
    }

    public record Desertion(YutMadangState newState, Table.DesertOutcome outcome, List<YutMadangEvent> events) {
        public Desertion {
            events = List.copyOf(events);
        }
    }

    public YutMadangEngine(int turnSeconds) {
        this(turnSeconds, new CardDealer());
    }

    public YutMadangEngine(int turnSeconds, CardDealer dealer) {
        this.turnSeconds = Math.max(0, turnSeconds);
        this.dealer = dealer;
    }

    public int turnSeconds() {
        return turnSeconds;
    }

    // ---------------------------------------------------------------- 시작·액션

    /** 새 판 — 시작 카드 고르기 단계(§4). 시작 이벤트는 내지 않는다(시작 상태는 resync 로 — 원카드와 같다). */
    public Result start(Mode mode, int seatCount, Set<Integer> bots, int firstSeat, YutRandom rng, long now) {
        if (mode == Mode.TEAMS_2V2 && seatCount != 4) {
            throw new IllegalArgumentException("2:2 needs 4 seats");
        }
        if (seatCount < 2 || seatCount > 4 || firstSeat < 0 || firstSeat >= seatCount) {
            throw new IllegalArgumentException("seats " + seatCount + " first " + firstSeat);
        }
        Table t = Table.newMatch(mode, seatCount, bots, firstSeat, rng, dealer, now, turnSeconds);
        return new Result(t.state(), List.of());
    }

    public Result apply(YutMadangState state, int seat, YutMadangAction action, YutRandom rng, long now) {
        Table t = Table.of(state, rng, dealer, now, turnSeconds);
        t.apply(seat, action);
        return withOptions(t.state(), t.events());
    }

    /**
     * D-350 — 판이 진행 중이면 전이 끝에 차례인 사람의 할 수 있는 이동(공개 {@code TURN_OPTIONS})과 쓸 수 있는 카드(비공개
     * {@code CARD_OPTIONS})를 덧붙인다 — 클라가 길·카드 대상을 계산하지 않고 매 수 resync 하지 않게.
     */
    private Result withOptions(YutMadangState s, List<YutMadangEvent> events) {
        if (s.phase() != Phase.PLAYING || s.turn() == null) {
            return new Result(s, events);
        }
        List<YutMadangEvent> out = new ArrayList<>(events);
        int seat = s.turn().seat();
        out.add(new YutMadangEvent.TurnOptions(seat, s.turn().no(), moves(s, false)));
        YutMadangPrivateView pv = privateView(s, seat);
        out.add(new YutMadangEvent.CardOptions(seat, pv.cardMoves(), pv.cardUses()));
        return new Result(s, out);
    }

    /** 포트 ⑧ — 흔들기 미리보기. 시작·유지는 지금 던질 수 있는 좌석만, 멈춤은 빠지지 않은 좌석이면. */
    public Optional<YutMadangEvent.YutShaking> preview(YutMadangState state, int seat, YutMadangAction.Shake input) {
        if (input == null || !input.validNumber() || state.ended() || seat < 0 || seat >= state.seatCount()
                || state.seat(seat).out()) {
            return Optional.empty();
        }
        if (input.shaking()) {
            TurnState t = state.turn();
            if (state.phase() != Phase.PLAYING || t == null || t.seat() != seat || t.pending() || t.throwsLeft() <= 0) {
                return Optional.empty();
            }
        }
        return Optional.of(new YutMadangEvent.YutShaking(seat, input.shaking(), input.n()));
    }

    // ---------------------------------------------------------------- 시간 (포트 ⑦)

    /** 가장 이른 마감까지 남은 시간(ms) — 시작 카드 고르기·봇 고르기·차례 전체 마감. 없으면 empty. */
    public OptionalLong remainingMillis(YutMadangState state, long now) {
        if (state.phase() == Phase.DRAFT) {
            long at = state.phaseStartedAt() + Table.DRAFT_MILLIS;
            boolean botWaiting = state.seats().stream().anyMatch(s -> s.bot() && !s.out() && !s.offer().isEmpty());
            if (botWaiting) {
                at = Math.min(at, state.phaseStartedAt() + Table.BOT_DRAFT_MILLIS);
            }
            return OptionalLong.of(at - now);
        }
        if (state.phase() == Phase.PLAYING && turnSeconds > 0 && state.turn() != null) {
            return OptionalLong.of(state.turn().startedAt() + turnSeconds * 1000L - now);
        }
        return OptionalLong.empty();
    }

    /** 만기 처리 — 고르기 마감·봇 고르기·차례 자동 진행(§4·§11). 시각을 다시 보지 않는다(부르는 쪽이 만기 판정). */
    public Result expire(YutMadangState state, YutRandom rng, long now) {
        Table t = Table.of(state, rng, dealer, now, turnSeconds);
        if (state.phase() == Phase.DRAFT) {
            t.expireDraft((seat, offer) -> DraftPreference.pick(offer));
        } else {
            t.expireTurn();
        }
        return withOptions(t.state(), t.events());
    }

    /** 결정적 폴백 수(포트 {@code timeoutAction}·봇 정책 실패). 할 일이 없으면 null. */
    public YutMadangAction fallbackAction(YutMadangState state, int seat) {
        return Table.of(state, YutRandom.scripted(), dealer, 0, turnSeconds).fallback(seat);
    }

    public Desertion desert(YutMadangState state, int seat, YutRandom rng, long now) {
        Table t = Table.of(state, rng, dealer, now, turnSeconds);
        Table.DesertOutcome outcome = t.desert(seat);
        return new Desertion(t.state(), outcome, withOptions(t.state(), t.events()).events());
    }

    // ---------------------------------------------------------------- 질의

    /** 지금 할 일이 남은 좌석 — DRAFT 는 아직 안 고른 사람(봇 제외 — 엔진 타이머), PLAYING 은 차례 좌석(봇 포함 — 봇 루프). */
    public List<Integer> pendingSeats(YutMadangState state) {
        if (state.phase() == Phase.DRAFT) {
            List<Integer> out = new ArrayList<>();
            for (int i = 0; i < state.seatCount(); i++) {
                SeatState s = state.seat(i);
                if (!s.out() && !s.bot() && !s.offer().isEmpty()) {
                    out.add(i);
                }
            }
            return out;
        }
        if (state.phase() == Phase.PLAYING && state.turn() != null) {
            return List.of(state.turn().seat());
        }
        return List.of();
    }

    /** 합법 액션 전부(카드 포함) — 후보를 만들어 실제로 적용해 보고 거절되지 않는 것만. */
    public List<YutMadangAction> legalActions(YutMadangState state, int seat) {
        List<YutMadangAction> out = new ArrayList<>();
        for (YutMadangAction a : candidates(state, seat)) {
            if (accepts(state, seat, a)) {
                out.add(a);
            }
        }
        return out;
    }

    public boolean accepts(YutMadangState state, int seat, YutMadangAction a) {
        try {
            Table.of(state, YutRandom.scripted(), dealer, 0, turnSeconds).apply(seat, a);
            return true;
        } catch (YutMadangActionRejectedException e) {
            return false;
        }
    }

    private List<YutMadangAction> candidates(YutMadangState state, int seat) {
        List<YutMadangAction> c = new ArrayList<>();
        if (state.ended() || seat < 0 || seat >= state.seatCount()) {
            return c;
        }
        SeatState st = state.seat(seat);
        if (state.phase() == Phase.DRAFT) {
            st.offer().forEach(card -> c.add(new YutMadangAction.PickCard(card, null)));
            return c;
        }
        TurnState t = state.turn();
        if (t == null || t.seat() != seat) {
            return c;
        }
        if (!t.throwChoice().isEmpty()) {
            c.add(new YutMadangAction.PickThrow(0));
            c.add(new YutMadangAction.PickThrow(1));
            return c;
        }
        if (t.bokPending()) {
            c.add(new YutMadangAction.PickCard(null, null));
            for (Card card : st.offer()) {
                c.add(new YutMadangAction.PickCard(card, null));
                for (Card d : new LinkedHashSet<>(st.hand())) {
                    c.add(new YutMadangAction.PickCard(card, d));
                }
            }
            return c;
        }
        int side = state.sideOf(seat);
        List<Integer> mine = stackReps(state, side);
        if (t.throwsLeft() > 0) {
            c.add(YutMadangAction.Throw.plain());
            for (Card card : new LinkedHashSet<>(st.hand())) {
                c.addAll(cardUses(state, seat, card, mine));
            }
            return c;
        }
        List<Integer> movers = new ArrayList<>(mine);
        int home = firstHome(state, side);
        if (home >= 0) {
            movers.add(home);
        }
        Set<YutResult> seen = new LinkedHashSet<>();
        for (int i = 0; i < t.results().size(); i++) {
            if (!seen.add(t.results().get(i))) {
                continue;
            }
            for (int p : movers) {
                c.add(new YutMadangAction.Move(p, i, null));
                for (Card card : new LinkedHashSet<>(st.hand())) {
                    if (card.timing() == Card.Timing.MOVE) {
                        c.add(new YutMadangAction.Move(p, i, card));
                    }
                }
            }
        }
        if (st.hand().contains(Card.DEOWIPALGI)) {
            c.add(YutMadangAction.UseCard.plain(Card.DEOWIPALGI));
        }
        return c;
    }

    private List<YutMadangAction.UseCard> cardUses(YutMadangState state, int seat, Card card, List<Integer> mine) {
        List<YutMadangAction.UseCard> c = new ArrayList<>();
        int side = state.sideOf(seat);
        switch (card) {
            case OGOKBAP, JWIBULNORI, GANGGANGSULLAE, BOKJUMEONI -> c.add(YutMadangAction.UseCard.plain(card));
            case NEOLTTWIGI -> { // 내 말뭉치 × 상대 말뭉치(D-373)
                for (int p : mine) {
                    for (int ts = 0; ts < state.sides().size(); ts++) {
                        if (ts == side) {
                            continue;
                        }
                        for (int tp : stackReps(state, ts)) {
                            c.add(new YutMadangAction.UseCard(card, p, null, ts, tp, null, null));
                        }
                    }
                }
            }
            case BUJEOK, SUMBAKKOKJIL, GOSSAUM -> mine.forEach(p ->
                    c.add(new YutMadangAction.UseCard(card, p, null, null, null, null, null)));
            case JULDARIGI -> {
                for (int ts = 0; ts < state.sides().size(); ts++) {
                    if (ts == side) {
                        continue;
                    }
                    for (int p : stackReps(state, ts)) {
                        c.add(new YutMadangAction.UseCard(card, null, null, ts, p, null, null));
                    }
                }
            }
            case JANGSEUNG -> {
                for (int n = 1; n <= 28; n++) {
                    c.add(new YutMadangAction.UseCard(card, null, null, null, null, n, null));
                }
            }
            case KKACHI -> {
                for (int s = 0; s < state.seatCount(); s++) {
                    if (state.sideOf(s) != side) {
                        c.add(new YutMadangAction.UseCard(card, null, null, null, null, null, s));
                    }
                }
            }
            default -> {
            }
        }
        return c;
    }

    /** 편의 보이는 말뭉치마다 가장 작은 말 번호. */
    public static List<Integer> stackReps(YutMadangState state, int side) {
        List<Integer> out = new ArrayList<>();
        Set<Integer> nodes = new LinkedHashSet<>();
        List<Piece> ps = state.side(side);
        for (int i = 0; i < ps.size(); i++) {
            if (ps.get(i).visible() && nodes.add(ps.get(i).node())) {
                out.add(i);
            }
        }
        return out;
    }

    public static int firstHome(YutMadangState state, int side) {
        List<Piece> ps = state.side(side);
        for (int i = 0; i < ps.size(); i++) {
            if (ps.get(i).home()) {
                return i;
            }
        }
        return -1;
    }

    // ---------------------------------------------------------------- 뷰

    public YutMadangPublicView publicView(YutMadangState state, long now) {
        List<YutMadangPublicView.SeatView> seats = new ArrayList<>();
        for (int i = 0; i < state.seatCount(); i++) {
            SeatState s = state.seat(i);
            seats.add(new YutMadangPublicView.SeatView(i, s.side(), s.bot(), s.out(), s.hand().size(), !s.offer().isEmpty(),
                    Card.groupsOf(s.hand())));
        }
        TurnState t = state.turn();
        YutMadangPublicView.TurnView turn = t == null ? null
                : new YutMadangPublicView.TurnView(t.seat(), t.no(), t.throwsLeft(), t.results(), t.thrown(), t.cardUsed(),
                t.bokTaken(), t.jwibul(), t.ogokbap(), t.throwChoice(), t.choiceSticks(), t.bokPending(),
                t.throwsLeft() == 0 && !t.results().isEmpty() && !t.movedSinceThrow() && !t.pending());
        Long turnRemaining = null;
        Long draftRemaining = null;
        if (state.phase() == Phase.DRAFT) {
            draftRemaining = Math.max(0, state.phaseStartedAt() + Table.DRAFT_MILLIS - now);
        } else if (state.phase() == Phase.PLAYING && turnSeconds > 0 && t != null) {
            turnRemaining = Math.max(0, t.startedAt() + turnSeconds * 1000L - now);
        }
        int pps = state.sides().isEmpty() ? 0 : state.side(0).size();
        return new YutMadangPublicView(state.phase(), state.mode(), pps, state.firstSeat(), seats,
                Table.of(state, YutRandom.scripted(), dealer, now, turnSeconds).board(), turn, state.handover(),
                turnSeconds, turnRemaining, draftRemaining, moves(state, false), state.result());
    }

    public YutMadangPrivateView privateView(YutMadangState state, int seat) {
        SeatState s = state.seat(seat);
        List<YutMadangAction.UseCard> uses = new ArrayList<>();
        List<MoveOption> cardMoves = List.of();
        TurnState t = state.turn();
        if (state.phase() == Phase.PLAYING && t != null && t.seat() == seat && !s.hand().isEmpty() && !t.cardUsed()) {
            for (YutMadangAction a : legalActions(state, seat)) {
                if (a instanceof YutMadangAction.UseCard u) {
                    uses.add(u);
                }
            }
            cardMoves = moves(state, true);
        }
        return new YutMadangPrivateView(seat, s.hand(), s.offer(), cardMoves, uses);
    }

    /** 차례인 사람의 이동 — 카드 없는 것(공개) 또는 카드를 붙인 것(비공개). 실제로 적용해 도착을 읽는다. */
    private List<MoveOption> moves(YutMadangState state, boolean withCards) {
        TurnState t = state.turn();
        if (state.phase() != Phase.PLAYING || t == null || t.throwsLeft() > 0 || t.pending()) {
            return List.of();
        }
        List<MoveOption> out = new ArrayList<>();
        for (YutMadangAction a : candidates(state, t.seat())) {
            if (!(a instanceof YutMadangAction.Move m) || (m.card() != null) != withCards) {
                continue;
            }
            try {
                Table tb = Table.of(state, YutRandom.scripted(), dealer, 0, turnSeconds);
                tb.apply(t.seat(), m);
                int to = tb.events().stream()
                        .filter(e -> e instanceof YutMadangEvent.PieceMoved)
                        .map(e -> ((YutMadangEvent.PieceMoved) e).to())
                        .findFirst().orElse(-1);
                out.add(new MoveOption(m.piece(), m.result(), t.results().get(m.result()), to, m.card()));
            } catch (YutMadangActionRejectedException e) {
                // 갈 수 없는 이동
            }
        }
        return out;
    }
}
