package com.mirboard;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/**
 * D-360 — 모듈 경계(CLAUDE.md "도메인 경계")를 손 grep 대신 테스트로 지킨다. 의존을 늘리지 않으려고 ArchUnit 없이 메인 소스 원문
 * (주석 제외)의 {@code com.mirboard.…} 참조(import·FQN)를 정규식으로 모은다.
 *
 * <ol>
 *   <li>게임 패키지({@code domain.game.<게임>} — core·scoring 제외)는 <b>그 게임 밖에서 참조하지 않는다</b>. 인프라·로비·core·scoring
 *       ·admin 은 {@code GameRegistry}·{@code GameEngine} 포트만 본다. 허용은 {@code RoomChipService}(칩 정산이 티츄 팀 승패에 묶여
 *       있다 — {@code docs/game-port.md} §2) 한 파일의 티츄 참조뿐이다.</li>
 *   <li>게임 패키지끼리 참조하지 않는다(core·scoring 은 허용).</li>
 *   <li>{@code domain.game.*} 는 {@code infra.*} 를 참조하지 않는다. 허용은 파일 이름 규칙
 *       {@code domain/game/<게임>/lifecycle/<이름>RoundStarter.java} — 라운드 스타터가 봇·턴 스케줄러를 부른다(정리는 A25 몫, 끝나면
 *       이 허용을 지운다). 파일 이름 규칙이라 새 게임의 스타터도 그대로 통과한다.</li>
 * </ol>
 *
 * <p>게임 목록은 {@code domain/game} 아래 디렉터리에서 뽑으므로 새 게임도 자동으로 덮인다.
 */
class ArchitectureBoundaryTest {

    private static final Path MAIN = Path.of("src/main/java");
    private static final Path GAME_ROOT = MAIN.resolve("com/mirboard/domain/game");
    private static final Set<String> SHARED_GAME_PACKAGES = Set.of("core", "scoring");

    /** 규칙 1 의 유일한 예외 — 파일(MAIN 기준 상대 경로) → 참조해도 되는 게임. */
    private static final Map<String, String> GAME_REFERENCE_ALLOWED = Map.of(
            "com/mirboard/infra/ws/RoomChipService.java", "tichu");

    /** 규칙 3 의 허용 — 라운드 스타터(파일 이름 규칙). */
    private static final Pattern ROUND_STARTER =
            Pattern.compile("com/mirboard/domain/game/[a-z0-9]+/lifecycle/[A-Za-z0-9]+RoundStarter\\.java");

    private static final Pattern GAME_REF = Pattern.compile("\\bcom\\.mirboard\\.domain\\.game\\.([a-z0-9_]+)\\b");
    private static final Pattern INFRA_REF = Pattern.compile("\\bcom\\.mirboard\\.infra\\.[A-Za-z0-9_.]+");

    private static List<String> games;
    /** MAIN 기준 상대 경로('/' 구분) → 주석을 걷어 낸 원문. */
    private static Map<String, String> sources;

    @BeforeAll
    static void load() throws IOException {
        try (Stream<Path> dirs = Files.list(GAME_ROOT)) {
            games = dirs.filter(Files::isDirectory)
                    .map(p -> p.getFileName().toString())
                    .filter(name -> !SHARED_GAME_PACKAGES.contains(name))
                    .sorted()
                    .toList();
        }
        sources = new TreeMap<>();
        try (Stream<Path> files = Files.walk(MAIN)) {
            for (Path file : files.filter(p -> p.toString().endsWith(".java")).toList()) {
                String rel = MAIN.relativize(file).toString().replace('\\', '/');
                sources.put(rel, stripComments(Files.readString(file)));
            }
        }
        assertThat(games).as("게임 패키지를 찾지 못함 — 작업 디렉터리 확인").contains("tichu", "onecard");
        assertThat(sources).as("메인 소스를 찾지 못함").containsKey("com/mirboard/infra/ws/RoomChipService.java");
    }

    @Test
    void game_packages_are_referenced_only_from_inside_themselves() {
        List<String> violations = new ArrayList<>();
        sources.forEach((file, code) -> {
            String owner = gameOf(file);
            Matcher m = GAME_REF.matcher(code);
            while (m.find()) {
                String target = m.group(1);
                if (!games.contains(target) || target.equals(owner)) continue;
                if (owner != null) continue; // 게임 → 다른 게임은 아래 테스트가 본다
                if (target.equals(GAME_REFERENCE_ALLOWED.get(file))) continue;
                violations.add(file + " → " + m.group());
            }
        });
        assertThat(violations)
                .as("게임 패키지 밖에서 게임 패키지를 참조 — GameRegistry·GameEngine 포트를 거칠 것(허용: RoomChipService 의 티츄)")
                .isEmpty();
    }

    @Test
    void game_packages_do_not_reference_each_other() {
        List<String> violations = new ArrayList<>();
        sources.forEach((file, code) -> {
            String owner = gameOf(file);
            if (owner == null) return;
            Matcher m = GAME_REF.matcher(code);
            while (m.find()) {
                String target = m.group(1);
                if (games.contains(target) && !target.equals(owner)) violations.add(file + " → " + m.group());
            }
        });
        assertThat(violations).as("게임 패키지끼리 참조 — 공통은 domain.game.core·scoring 으로").isEmpty();
    }

    @Test
    void game_domain_does_not_reference_infra_except_round_starters() {
        List<String> violations = new ArrayList<>();
        sources.forEach((file, code) -> {
            if (!file.startsWith("com/mirboard/domain/game/") || ROUND_STARTER.matcher(file).matches()) return;
            Matcher m = INFRA_REF.matcher(code);
            while (m.find()) violations.add(file + " → " + m.group());
        });
        assertThat(violations).as("domain.game 이 infra 를 참조 — 포트·이벤트로 뒤집을 것(허용: */lifecycle/*RoundStarter)")
                .isEmpty();
    }

    /** {@code com/mirboard/domain/game/<게임>/…} 이면 그 게임, 아니면 null(core·scoring 도 null). */
    private static String gameOf(String file) {
        String prefix = "com/mirboard/domain/game/";
        if (!file.startsWith(prefix)) return null;
        String rest = file.substring(prefix.length());
        int slash = rest.indexOf('/');
        if (slash < 0) return null;
        String pkg = rest.substring(0, slash);
        return games.contains(pkg) ? pkg : null;
    }

    /**
     * 줄·블록 주석을 걷는다. 문자열("…", 텍스트 블록 """…""")과 문자 리터럴 안의 {@code //}·{@code /*} 는 주석이 아니다 —
     * "/api/**" 같은 문자열을 주석 시작으로 읽으면 뒤의 참조가 통째로 가려진다.
     */
    static String stripComments(String code) {
        StringBuilder out = new StringBuilder(code.length());
        int i = 0;
        int n = code.length();
        while (i < n) {
            char c = code.charAt(i);
            if (c == '/' && i + 1 < n && code.charAt(i + 1) == '/') {
                while (i < n && code.charAt(i) != '\n') i++;
            } else if (c == '/' && i + 1 < n && code.charAt(i + 1) == '*') {
                int end = code.indexOf("*/", i + 2);
                i = end < 0 ? n : end + 2;
                out.append(' ');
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
