package com.mirboard.domain.game.wordtemp.feedback;

import jakarta.annotation.PreDestroy;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * "온도가 이상해요" 신고를 <b>방 잠금 밖</b>에서 저장한다(D-325). 포트 어댑터의 {@code apply} 는 방 액션 잠금(SET NX EX 2s) 안에서 불리므로
 * 거기서 DB 를 기다리면 안 된다 — 원격 Supabase(D-169)가 느리거나 잠에서 깨는 첫 호출이면 같은 방의 다음 액션이 {@code BUSY} 가 되고, 2초를
 * 넘기면 잠금이 먼저 풀린다. 그래서 어댑터는 여기에 맡기고 바로 돌아오며, 저장은 가상 스레드에서 한다.
 *
 * <p>저장 실패는 판을 막지 않는다(신고는 부가 기능이다) — ERROR 로그만. 넘기는 것은 낱말뿐이다(정답, 힌트, 방향, 온도, 버전 — 누가·어느
 * 방에서는 없다).
 */
@Component
public class TempFeedbackWriter {

    private static final Logger log = LoggerFactory.getLogger(TempFeedbackWriter.class);

    private final TempFeedbackStore store;
    private final Executor executor;

    @Autowired
    public TempFeedbackWriter(TempFeedbackStore store) {
        this(store, Executors.newVirtualThreadPerTaskExecutor());
    }

    /** @param executor 저장을 돌릴 곳 — 운영은 가상 스레드, 테스트는 같은 스레드({@link #direct})도 쓴다 */
    public TempFeedbackWriter(TempFeedbackStore store, Executor executor) {
        this.store = store;
        this.executor = executor;
    }

    /** 같은 스레드에서 바로 저장한다 — 진행을 손으로 모는 단위 테스트용(운영 경로가 아니다). */
    public static TempFeedbackWriter direct(TempFeedbackStore store) {
        return new TempFeedbackWriter(store, Runnable::run);
    }

    /** 맡기고 바로 돌아온다. */
    public void record(String answer, String hint, String direction, int temp, String version) {
        try {
            executor.execute(() -> write(answer, hint, direction, temp, version));
        } catch (RejectedExecutionException e) {
            log.error("Word temperature feedback dropped (shutting down): answer={} hint={}", answer, hint);
        }
    }

    private void write(String answer, String hint, String direction, int temp, String version) {
        try {
            store.record(answer, hint, direction, temp, version);
        } catch (RuntimeException e) {
            log.error("Word temperature feedback not recorded: answer={} hint={} version={}", answer, hint, version, e);
        }
    }

    @PreDestroy
    void shutdown() {
        if (executor instanceof ExecutorService service) {
            service.shutdown();
        }
    }
}
