package com.mirboard.domain.game.yutmadang.state;

import com.mirboard.domain.game.yutmadang.action.YutMadangAction;
import com.mirboard.domain.game.yutmadang.card.Card;
import java.util.List;

/**
 * 비공개 뷰 — 본인 큐로만(§12.1).
 *
 * @param offer     제시된 카드(시작·복 칸), 없으면 빈 목록
 * @param cardMoves 지금 카드를 붙여 할 수 있는 이동(연날리기·지름길 열쇠·참먹이)
 * @param cardUses  지금 쓸 수 있는 카드와 대상(서버가 거절하지 않는 것만)
 */
public record YutMadangPrivateView(int seat, List<Card> hand, List<Card> offer, List<MoveOption> cardMoves,
                                   List<YutMadangAction.UseCard> cardUses) {
}
