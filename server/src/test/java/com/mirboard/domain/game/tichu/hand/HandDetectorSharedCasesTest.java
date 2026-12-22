package com.mirboard.domain.game.tichu.hand;

import static org.assertj.core.api.Assertions.assertThat;

import com.mirboard.domain.game.tichu.card.Card;
import com.mirboard.domain.game.tichu.card.Suit;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

/** D-396 — 클라 {@code handType.test.ts} 와 같은 예시 표를 읽어 두 판정이 어긋나지 않게 한다. */
class HandDetectorSharedCasesTest {

    static Stream<String> cases() throws IOException {
        try (var in = HandDetectorSharedCasesTest.class.getResourceAsStream("/tichu/hand-cases.txt")) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8).lines()
                    .filter(line -> !line.isBlank() && !line.startsWith("#"))
                    .toList().stream();
        }
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("cases")
    void 표와_같은_조합으로_판정한다(String line) {
        String[] sides = line.split(" => ");
        List<Card> cards = Arrays.stream(sides[0].split(" ")).map(HandDetectorSharedCasesTest::card).toList();
        String actual = HandDetector.detect(cards).map(h -> h.type() + " " + h.rank()).orElse("NONE");
        assertThat(actual).isEqualTo(sides[1]);
    }

    private static Card card(String code) {
        return switch (code) {
            case "MJ" -> Card.mahjong();
            case "PH" -> Card.phoenix();
            case "DR" -> Card.dragon();
            case "DG" -> Card.dog();
            default -> Card.normal(switch (code.charAt(0)) {
                case 'J' -> Suit.JADE;
                case 'S' -> Suit.SWORD;
                case 'P' -> Suit.PAGODA;
                case 'T' -> Suit.STAR;
                default -> throw new IllegalArgumentException(code);
            }, Integer.parseInt(code.substring(1)));
        };
    }
}
