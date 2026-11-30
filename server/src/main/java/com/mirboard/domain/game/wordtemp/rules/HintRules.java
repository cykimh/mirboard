package com.mirboard.domain.game.wordtemp.rules;

import com.mirboard.domain.game.wordtemp.action.RejectionReason;
import com.mirboard.domain.game.wordtemp.words.AnswerEntry;
import java.util.Optional;

/**
 * 힌트와 정답의 포함 규칙(`docs/rules-wordtemp.md` §5.2, §15-2·3, D-325).
 *
 * <ul>
 *   <li>힌트가 정답 낱말과 같거나 그것을 <b>포함</b> → {@code HINT_IS_ANSWER}(정답 수영 → 수영장 ✗)</li>
 *   <li>힌트가 같은 말(2자 이상)을 <b>포함</b> → {@code HINT_IS_ANSWER}(정답 휴대폰·같은 말 핸드폰 → 핸드폰케이스 ✗). <b>1자 같은 말은 힌트가
 *       그것과 똑같을 때만</b>(호랑이·같은 말 범 → 범 ✗, 범죄 ○)</li>
 *   <li><b>2자 이상</b>인 힌트가 <b>정답 낱말</b> 안에 들어 있음 → {@code HINT_INSIDE_ANSWER}(정답 눈사람 → 사람 ✗, 눈 ○). 같은 말 안에 든
 *       낱말은 막지 않는다(정답 추석·같은 말 한가위 → 가위 ○) — 빤한 쪼개기는 정답 낱말 쪽에서만 생긴다(D-325)</li>
 * </ul>
 */
public final class HintRules {

    private HintRules() {
    }

    /** 정규화된 힌트가 어기는 포함 규칙. 없으면 빈 값. */
    public static Optional<RejectionReason> containment(AnswerEntry answer, String hint) {
        Optional<String> word = WordNormalizer.normalize(answer.word());
        if (word.isPresent() && hint.contains(word.get())) {
            return Optional.of(RejectionReason.HINT_IS_ANSWER);
        }
        for (String form : AnswerForms.of(answer)) {
            if (form.length() >= 2 ? hint.contains(form) : hint.equals(form)) {
                return Optional.of(RejectionReason.HINT_IS_ANSWER);
            }
        }
        if (hint.length() >= 2 && word.isPresent() && word.get().contains(hint)) {
            return Optional.of(RejectionReason.HINT_INSIDE_ANSWER);
        }
        return Optional.empty();
    }
}
