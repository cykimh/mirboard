package com.mirboard.domain.game.yutmadang.state;

import com.mirboard.domain.game.yutmadang.event.BoardView;
import com.mirboard.domain.game.yutmadang.yut.YutResult;
import java.util.List;

/**
 * 공개 뷰 — 손·제시 카드는 장수·고르는 중 여부만(§12.1). 비공개 뷰와 타입을 나눈다.
 *
 * @param turnRemainingMs  차례 마감까지(제한 끔·차례 없음이면 null) — 바깥 resync 값과 다르다(D-183)
 * @param draftRemainingMs 시작 카드 고르기 마감까지(DRAFT 만)
 * @param moves            차례인 사람이 지금 할 수 있는 이동(카드 없이)
 */
public record YutMadangPublicView(Phase phase,
                                  Mode mode,
                                  int piecesPerSide,
                                  int firstSeat,
                                  List<SeatView> seats,
                                  BoardView board,
                                  TurnView turn,
                                  Handover handover,
                                  int turnSeconds,
                                  Long turnRemainingMs,
                                  Long draftRemainingMs,
                                  List<MoveOption> moves,
                                  MatchResult result) {

    /** @param choosing 카드 고르는 중(시작·복 칸) */
    public record SeatView(int seat, int side, boolean bot, boolean out, int handCount, boolean choosing) {
    }

    public record TurnView(int seat, int no, int throwsLeft, List<YutResult> results, int thrown, boolean cardUsed,
                           boolean bokTaken, boolean jwibul, boolean ogokbap, List<YutResult> throwChoice,
                           List<Integer> choiceSticks, boolean bokPending, boolean afterThrowWindow) {
    }
}
