package com.mirboard.testsupport;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** D-360 — 원문 검사 테스트들이 같이 쓰는 주석 걷기. 문자열 안의 {@code //}·{@code /*} 는 주석이 아니다. */
class JavaSourceTextTest {

    @Test
    void strips_line_and_block_comments() {
        String code = "int a = 1; // tichu\n/* omok */ int b = 2;\n/** javadoc\n * yacht\n */\nint c;";

        String stripped = JavaSourceText.stripComments(code);

        assertThat(stripped).contains("int a = 1;", "int b = 2;", "int c;")
                .doesNotContain("tichu", "omok", "yacht", "javadoc");
    }

    @Test
    void line_numbers_survive_multi_line_block_comments() {
        String code = "/**\n * a\n * b\n */\nclass X {}\n";

        String stripped = JavaSourceText.stripComments(code);

        assertThat(stripped.lines().toList()).hasSize(code.lines().toList().size());
        assertThat(stripped.lines().toList().get(4)).isEqualTo("class X {}");
    }

    @Test
    void block_comment_opener_inside_a_string_does_not_hide_later_code() {
        // 문자열의 "/*" 를 주석 시작으로 읽으면 다음 "*/"(javadoc 끝)까지 지워져 그 사이 @Value 가 사라진다.
        String code = """
                String SOUNDS = "/sounds/*";
                @Value("${mirboard.onecard.race-window-ms:3000}") long window;
                /** 끝 */
                int after;
                """;

        String stripped = JavaSourceText.stripComments(code);

        assertThat(stripped).contains("\"/sounds/*\"", "${mirboard.onecard.race-window-ms:3000}", "int after;")
                .doesNotContain("끝");
    }

    @Test
    void line_comment_opener_inside_a_string_is_kept() {
        String code = "String url = \"http://example.test/a\"; String next = \"com.mirboard.infra.ws.X\";";

        assertThat(JavaSourceText.stripComments(code)).isEqualTo(code);
    }

    @Test
    void text_blocks_and_char_literals_are_kept() {
        String code = "char slash = '/'; char star = '*'; String t = \"\"\"\n  // not a comment\n  \"\"\"; int x;";

        assertThat(JavaSourceText.stripComments(code)).isEqualTo(code);
    }

    @Test
    void escaped_quote_does_not_end_the_string() {
        String code = "String s = \"a\\\"// still string\"; int y; // gone";

        assertThat(JavaSourceText.stripComments(code)).isEqualTo("String s = \"a\\\"// still string\"; int y; ");
    }
}
