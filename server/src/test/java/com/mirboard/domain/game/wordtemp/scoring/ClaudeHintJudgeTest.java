package com.mirboard.domain.game.wordtemp.scoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.anthropic.models.beta.messages.BetaStopReason;
import com.anthropic.models.beta.messages.BetaTextBlockParam;
import com.anthropic.models.beta.messages.MessageCreateParams;
import com.mirboard.domain.game.wordtemp.words.AnswerEntry;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * D-325 — 실시간 채점 요청의 꼴(네트워크 0 — 요청을 만들기만 하고 보내지 않는다): 기준문은 시스템 블록 <b>하나</b>이고 프롬프트 캐시 표식
 * ({@code cache_control: ephemeral})이 달려 있다. 사용자 쪽은 낱말 JSON 하나뿐이다.
 */
class ClaudeHintJudgeTest {

    private static final AnswerEntry PIANO = new AnswerEntry("피아노", "instrument", "건반을 눌러 소리를 내는 큰 악기",
            List.of());

    private final ClaudeHintJudge judge = new ClaudeHintJudge("test-key-not-used", "claude-sonnet-5-6", "score-v3",
            Duration.ofSeconds(5));

    @Test
    void the_scoring_prompt_is_one_cached_system_block() {
        MessageCreateParams params = judge.params(PIANO, "쇼팽").rawParams();
        MessageCreateParams.System system = params.system().orElseThrow();
        assertThat(system.isBetaTextBlockParams()).as("문자열 system 은 캐시 표식을 달 수 없다").isTrue();
        List<BetaTextBlockParam> blocks = system.asBetaTextBlockParams();
        assertThat(blocks).hasSize(1);
        assertThat(blocks.get(0).text()).isEqualTo(ClaudeHintJudge.readPrompt("score-v3"));
        assertThat(blocks.get(0).cacheControl()).as("기준문에 캐시 표식").isPresent();
        assertThat(blocks.get(0).cacheControl().orElseThrow().ttl()).as("5분 캐시(기본)").isEmpty();
    }

    @Test
    void the_user_turn_carries_only_the_words() {
        MessageCreateParams params = judge.params(PIANO, "쇼팽").rawParams();
        assertThat(params.messages()).hasSize(1);
        String user = params.messages().get(0).content().orElseThrow().asString();
        assertThat(user).isEqualTo("{\"answer\":\"피아노\",\"gloss\":\"건반을 눌러 소리를 내는 큰 악기\",\"hint\":\"쇼팽\"}");
        assertThat(params.model().asString()).isEqualTo("claude-sonnet-5-6");
    }

    /** D-391 — 답을 읽기 전에 끝난 까닭부터 본다. 5.6 은 스키마를 못 맞추면 200 에 {@code schema_enforcement_failed} 로 끝난다. */
    @Test
    void only_a_finished_answer_is_read() {
        assertThatCode(() -> ClaudeHintJudge.requireFinished(BetaStopReason.END_TURN)).doesNotThrowAnyException();
        for (BetaStopReason stop : List.of(BetaStopReason.REFUSAL, BetaStopReason.MAX_TOKENS,
                BetaStopReason.of("schema_enforcement_failed"))) {
            assertThatThrownBy(() -> ClaudeHintJudge.requireFinished(stop)).as(stop.asString())
                    .isInstanceOf(HintJudge.JudgeException.class);
        }
    }

    @Test
    void a_verdict_without_usage_numbers_reads_zero_cache_tokens() {
        HintJudge.Verdict verdict = new HintJudge.Verdict(true, 70, "");
        assertThat(verdict.cacheReadTokens()).isZero();
        assertThat(verdict.cacheWriteTokens()).isZero();
    }
}
