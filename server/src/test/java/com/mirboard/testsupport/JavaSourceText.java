package com.mirboard.testsupport;

/**
 * D-360 — 메인 소스 원문을 읽는 검사 테스트({@code ArchitectureBoundaryTest}·{@code GameConfigKeysTest})가 같이 쓰는 주석 걷기.
 *
 * <p>정규식({@code /\*.*?\*\/}·{@code //.*})은 문자열 안의 {@code /*}·{@code //} 를 주석으로 읽는다 — {@code "/api/**"}·
 * {@code "/sounds/*"} 같은 문자열 뒤의 코드가 다음 {@code *\/}(javadoc 끝)까지 통째로 가려져 검사가 엉뚱하게 실패하거나 놓친다.
 * 그래서 문자열("…", 텍스트 블록 """…""")과 문자 리터럴을 건너뛰는 작은 렉서로 걷는다.
 */
public final class JavaSourceText {

    private JavaSourceText() {
    }

    /**
     * 줄·블록 주석을 걷는다(블록 주석 자리는 공백 하나 + 그 안의 줄바꿈 — 줄 번호가 원문과 같다). 문자열·텍스트 블록·문자 리터럴은
     * 그대로 둔다.
     */
    public static String stripComments(String code) {
        StringBuilder out = new StringBuilder(code.length());
        int i = 0;
        int n = code.length();
        while (i < n) {
            char c = code.charAt(i);
            if (c == '/' && i + 1 < n && code.charAt(i + 1) == '/') {
                while (i < n && code.charAt(i) != '\n') i++;
            } else if (c == '/' && i + 1 < n && code.charAt(i + 1) == '*') {
                int end = code.indexOf("*/", i + 2);
                int stop = end < 0 ? n : end + 2;
                out.append(' ');
                for (int k = i; k < stop; k++) {
                    if (code.charAt(k) == '\n') out.append('\n'); // 줄 번호를 원문과 맞춘다
                }
                i = stop;
            } else if (code.startsWith("\"\"\"", i)) {
                int end = code.indexOf("\"\"\"", i + 3);
                int stop = end < 0 ? n : end + 3;
                out.append(code, i, stop);
                i = stop;
            } else if (c == '"' || c == '\'') {
                int j = i + 1;
                while (j < n && code.charAt(j) != c && code.charAt(j) != '\n') {
                    j += code.charAt(j) == '\\' ? 2 : 1;
                }
                int stop = Math.min(n, j + 1);
                out.append(code, i, stop);
                i = stop;
            } else {
                out.append(c);
                i++;
            }
        }
        return out.toString();
    }
}
