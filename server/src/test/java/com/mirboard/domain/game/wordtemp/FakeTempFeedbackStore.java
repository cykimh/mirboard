package com.mirboard.domain.game.wordtemp;

import com.mirboard.domain.game.wordtemp.feedback.TempFeedbackStore;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * 테스트용 신고 저장소(D-323) — 받은 것을 `정답/힌트/방향/온도/버전` 글로 적어 둔다. {@link #failing} 이면 던지고, {@link #delayMs} 만큼
 * 느리게 쓴다(D-325 — 원격 DB 가 느릴 때 액션이 기다리지 않는지 본다).
 */
public final class FakeTempFeedbackStore implements TempFeedbackStore {

    public final List<String> records = new CopyOnWriteArrayList<>();
    public volatile boolean failing;
    public volatile long delayMs;

    @Override
    public void record(String answer, String hint, String direction, int temp, String version) {
        if (delayMs > 0) {
            try {
                Thread.sleep(delayMs);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        if (failing) {
            throw new IllegalStateException("feedback store down");
        }
        records.add(answer + "/" + hint + "/" + direction + "/" + temp + "/" + version);
    }

    @Override
    public List<Row> top(int limit) {
        return List.of();
    }
}
