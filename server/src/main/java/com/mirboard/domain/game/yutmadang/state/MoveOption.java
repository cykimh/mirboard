package com.mirboard.domain.game.yutmadang.state;

import com.mirboard.domain.game.yutmadang.card.Card;
import com.mirboard.domain.game.yutmadang.yut.YutResult;

/**
 * 서버가 계산한 갈 수 있는 곳 — 클라는 길을 계산하지 않고 이것을 그린다.
 *
 * @param piece  이동을 보낼 때 쓰는 말 번호(말뭉치의 가장 작은 번호, 대기 말이면 가장 작은 대기 말)
 * @param result 결과 자리
 * @param to     도착 칸, 나면 −1
 * @param card   붙이는 카드(비공개 뷰에만), 없으면 null
 */
public record MoveOption(int piece, int result, YutResult value, int to, Card card) {
}
