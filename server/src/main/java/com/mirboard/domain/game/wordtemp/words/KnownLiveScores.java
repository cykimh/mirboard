package com.mirboard.domain.game.wordtemp.words;

import java.util.OptionalInt;

/**
 * 실시간 채점으로 <b>이미 매긴</b> (정답, 힌트) 쌍의 온도(D-325) — 채점기가 메모리에 들고 있는 지도를 엔진이 잠금 안에서 본다. 조회는
 * 메모리에서 끝나야 한다({@link SimilarityTable} 과 같은 조건).
 *
 * <p><b>표가 아니다.</b> 엔진은 여기서 찾은 힌트를 실시간 출처({@code HintSource.LIVE})로 기록하고 판 상한을 쓰지 않으며 "채점 중"을 거치지
 * 않는다. 봇 정책에는 넘기지 않는다 — 봇은 진짜 표만 안다(이 지도를 보면 "이 쌍은 이 정답으로 매겨진 적이 있다"가 새어 정답 쪽으로 쏠린다).
 */
@FunctionalInterface
public interface KnownLiveScores {

    /** 이미 매긴 쌍이면 그 온도, 아니면(모름·아직 지도를 다 읽지 못함) 빈 값. */
    OptionalInt lookup(String answer, String hint);

    /** 아무것도 모른다 — 표만으로 진행하는 판·테스트. */
    KnownLiveScores NONE = (answer, hint) -> OptionalInt.empty();
}
