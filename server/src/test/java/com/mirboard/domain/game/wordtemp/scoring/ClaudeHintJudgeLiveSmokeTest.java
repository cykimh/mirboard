package com.mirboard.domain.game.wordtemp.scoring;

import static org.assertj.core.api.Assertions.assertThat;

import com.mirboard.domain.game.wordtemp.scoring.HintJudge.Verdict;
import com.mirboard.domain.game.wordtemp.words.AnswerEntry;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * <b>진짜 API 를 부른다 — CI·평소 테스트에서는 돌지 않는다.</b> {@code MIRBOARD_WORDTEMP_LIVE_SMOKE=1} 과 {@code ANTHROPIC_API_KEY} 가
 * 둘 다 있을 때만 켜진다(운영자 PC 에서 한 번씩 — 호출 6번, 약 $0.02):
 *
 * <pre>
 * MIRBOARD_WORDTEMP_LIVE_SMOKE=1 ANTHROPIC_API_KEY=… ./gradlew :server:test --rerun \
 *     --tests "com.mirboard.domain.game.wordtemp.scoring.ClaudeHintJudgeLiveSmokeTest"
 * </pre>
 *
 * 보는 것: SDK 요청 꼴(구조화 출력·effort low·서버 쪽 fallbacks·기준문 캐시 표식 — D-325)이 받아들여지는지, 답이 스키마대로 읽히는지,
 * {@code score-v3}(D-322) 판정 — 고유명사는 <b>쓸 수 있는 힌트</b>로 연상 점수를 받고, 활용형(명사 아님)만 무효 — 을 하는지, 지연이 SDK 시간
 * 제한 5초 안인지. 키·응답 원문은 찍지 않는다(캐시 토큰 수만 찍는다).
 */
@EnabledIfEnvironmentVariable(named = "MIRBOARD_WORDTEMP_LIVE_SMOKE", matches = "1")
@EnabledIfEnvironmentVariable(named = "ANTHROPIC_API_KEY", matches = ".+")
class ClaudeHintJudgeLiveSmokeTest {

    private static final AnswerEntry SEA = new AnswerEntry("바다", "nature",
            "지구 표면의 대부분을 덮고 있는 짠물이 넓게 고인 곳", List.of());
    private static final AnswerEntry PIANO = new AnswerEntry("피아노", "instrument",
            "건반을 눌러 줄을 때려 소리를 내는 큰 건반 악기", List.of());

    private final ClaudeHintJudge judge = new ClaudeHintJudge(System.getenv("ANTHROPIC_API_KEY"),
            System.getenv().getOrDefault("MIRBOARD_WORD_TEMP_MODEL", "claude-sonnet-5-5"), "score-v3",
            Duration.ofSeconds(5));

    private Verdict ask(String hint) {
        return ask(SEA, hint);
    }

    private Verdict ask(AnswerEntry answer, String hint) {
        long started = System.nanoTime();
        Verdict verdict = judge.judge(answer, hint);
        System.out.printf("[wordtemp-smoke] %s/%s → valid=%s score=%d (%dms, cacheRead=%d cacheWrite=%d)%n", answer.word(),
                hint, verdict.validNoun(), verdict.score(), (System.nanoTime() - started) / 1_000_000,
                verdict.cacheReadTokens(), verdict.cacheWriteTokens());
        return verdict;
    }

    @Test
    void common_nouns_get_a_score_in_the_expected_band() {
        Verdict close = ask("짠맛");
        assertThat(close.validNoun()).isTrue();
        assertThat(close.score()).isBetween(40, 95);
        Verdict far = ask("연필");
        assertThat(far.validNoun()).isTrue();
        assertThat(far.score()).isBetween(0, 39);
        Verdict hot = ask("파도");
        assertThat(hot.validNoun()).isTrue();
        assertThat(hot.score()).isBetween(75, 95);
    }

    /** score-v3(D-322) — 고유명사(인물·상표)는 쓸 수 있는 힌트이고 정답과 묶여 알려진 것이면 창의적 연상 점수(60~85)를 받는다. */
    @Test
    void proper_nouns_are_valid_hints_under_score_v3_and_get_an_association_score() {
        Verdict chopin = ask(PIANO, "쇼팽");
        assertThat(chopin.validNoun()).as("사람 이름도 힌트다").isTrue();
        assertThat(chopin.score()).isBetween(55, 95);
        assertThat(ask("넷플릭스").validNoun()).as("상표도 힌트다(연관이 약하면 낮은 온도)").isTrue();
    }

    @Test
    void a_conjugated_form_is_still_invalid() {
        assertThat(ask("달리는").validNoun()).as("활용형 — 명사가 아니다").isFalse();
    }
}
