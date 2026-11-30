package com.mirboard.domain.game.wordtemp.scoring;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * 실시간 점수 캐시(D-312·D-317) — Postgres {@code word_temp_live_scores}(V25). 운영 Redis 는 저장하지 않아 부적합하다.
 * 키는 (정답, 힌트, 모델, 기준문 버전)이고 <b>처음 쓴 유효 값이 정본</b>이다. {@code hits} 로 놓친 낱말 수집을 겸한다 — 낱말과 횟수뿐이고
 * 사용자·방 식별자는 없다.
 *
 * <p><b>무효 판정은 캐시하지 않는다(D-325).</b> 채점기가 한 번 "쓸 수 없는 낱말"로 오판하면 그 쌍이 영영 무효로 남던 구조를 끊는다 — 읽기는
 * {@code valid=false} 행을 "없음"으로 보고, 쓰기는 남아 있는 {@code valid=false} 행(D-325 전에 쓴 것)을 새 유효 값으로 올린다.
 *
 * <p>방 잠금 밖(채점기의 가상 스레드)에서만 부른다.
 */
public interface LiveScoreStore {

    record Key(String answer, String hint, String model, String promptVersion) {
    }

    /** @param score {@code valid} 가 아니면 0 */
    record Stored(boolean valid, int score) {
    }

    /** 실시간 채점으로 매긴 유효한 쌍 하나 — 채점기의 메모리 지도에 올린다. */
    record Known(String answer, String hint, int score) {
    }

    /**
     * 이미 <b>유효하게</b> 매긴 쌍이면 그 값 — 그리고 {@code hits} +1·{@code last_seen_at} 갱신(다시 나온 낱말). {@code valid=false} 행은 없는
     * 것으로 본다(D-325 — 다시 묻는다).
     */
    Optional<Stored> findAndTouch(Key key);

    /**
     * 처음이면 쓰고, 누가 먼저 유효 값을 썼으면 그 값을 돌려준다(먼저 쓴 쪽이 이긴다). 남아 있는 행이 {@code valid=false} 면 이 값으로 올린다
     * (D-325 — 그때 {@code created_at} 도 지금으로: 오늘 다시 부른 호출이라 하루 상한의 이어 세기에 든다). 채점기는 유효 값만 넘긴다.
     */
    Stored insertFirst(Key key, Stored value);

    /** {@code since} 뒤에 새로 매긴(또는 무효에서 올린) 쌍의 수 — 하루 호출 상한을 재시작 뒤에도 잇는다. */
    int createdSince(Instant since);

    /**
     * 이 모델·기준문으로 유효하게 매긴 쌍 — 최근에 다시 나온 것부터 {@code limit} 개(D-325, 채점기의 메모리 지도). 판 하나에서 한 번 읽는다
     * (잠금 밖 가상 스레드).
     */
    List<Known> recentValid(String model, String promptVersion, int limit);
}
