package com.mirboard;

import static org.assertj.core.api.Assertions.assertThat;

import com.mirboard.testsupport.JavaSourceText;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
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
 *   <li><b>게임 이름</b>이 그 게임 패키지 밖 코드(주석 제외, 문자열·식별자 포함)에 나오지 않는다 — 규칙 1 은 패키지 참조만 보므로
 *       {@code if ("YUT_MADANG".equals(room.gameType()))} 같은 이름 분기는 여기서 잡는다(예전 손 grep
 *       {@code grep -rn skullking …/infra} 의 몫). 이름 = 패키지 이름, 정의의 {@code ID} 상수 값(밑줄 있게·없게), {@code displayName()}
 *       이 돌려주는 한글 이름. 영문은 대소문자를 가리지 않는다(식별자 {@code isYutMadang} 도 걸린다). 허용은
 *       {@link #GAME_NAME_ALLOWED} 의 파일·게임 쌍뿐이다.</li>
 * </ol>
 *
 * <p>게임 목록은 {@code domain/game} 아래 디렉터리에서 뽑으므로 새 게임도 자동으로 덮인다. 주석은
 * {@link JavaSourceText} 로 걷는다 — "/api/**" 같은 문자열을 주석 시작으로 읽으면 뒤의 참조가 통째로 가려진다.
 */
class ArchitectureBoundaryTest {

    private static final Path MAIN = Path.of("src/main/java");
    private static final Path GAME_ROOT = MAIN.resolve("com/mirboard/domain/game");
    private static final Set<String> SHARED_GAME_PACKAGES = Set.of("core", "scoring");

    /** 규칙 1 의 유일한 예외 — 파일(MAIN 기준 상대 경로) → 참조해도 되는 게임. */
    private static final Map<String, String> GAME_REFERENCE_ALLOWED = Map.of(
            "com/mirboard/infra/ws/RoomChipService.java", "tichu");

    /**
     * 규칙 4 의 허용 — 파일(MAIN 기준 상대 경로) → 이름이 나와도 되는 게임 패키지. 늘릴 때는 까닭을 줄 끝에 적는다(이름 분기는 포트·
     * 정의 메서드로 옮기는 것이 먼저다).
     */
    private static final Map<String, Set<String>> GAME_NAME_ALLOWED = Map.of(
            // 규칙 1 과 같은 예외 — 칩 정산이 티츄 팀 승패에 묶여 있다(판돈은 티츄만 — 그 검사도 여기, D-82·D-360).
            "com/mirboard/infra/ws/RoomChipService.java", Set.of("tichu"),
            // LEGACY_GAME — 전적 응답 최상위 호환 필드가 가리키는 게임(D-115 이전엔 티츄뿐).
            "com/mirboard/infra/rest/users/UserController.java", Set.of("tichu"),
            // SITE_NAME — 초대 링크 미리보기의 사이트 문구(D-145).
            "com/mirboard/infra/web/RoomPreviewRenderer.java", Set.of("tichu", "skullking", "onecard"),
            // OMOK_RULE — 오목 룰 방 옵션(D-176·D-177). 방 옵션 열거형이 core 에 있다.
            "com/mirboard/domain/game/core/RoomOption.java", Set.of("omok"),
            // 음성·효과음 클립 키 허용 목록 — 클라 VOICE_CLIPS·SFX_SLOTS 와 같은 값(D-265). 키 접두어가 게임 소속이다(D-372 효과음 칸).
            "com/mirboard/domain/sound/SoundClipKey.java",
            Set.of("yacht", "onecard", "yutmadang", "omok", "tichu", "dambaduk", "starsquare", "wordtemp"));

    /** 규칙 3 의 허용 — 라운드 스타터(파일 이름 규칙). */
    private static final Pattern ROUND_STARTER =
            Pattern.compile("com/mirboard/domain/game/[a-z0-9]+/lifecycle/[A-Za-z0-9]+RoundStarter\\.java");

    private static final Pattern GAME_REF = Pattern.compile("\\bcom\\.mirboard\\.domain\\.game\\.([a-z0-9_]+)\\b");
    private static final Pattern INFRA_REF = Pattern.compile("\\bcom\\.mirboard\\.infra\\.[A-Za-z0-9_.]+");
    private static final Pattern ID_CONSTANT =
            Pattern.compile("\\bpublic\\s+static\\s+final\\s+String\\s+ID\\s*=\\s*\"([A-Z0-9_]+)\"");
    private static final Pattern DISPLAY_NAME =
            Pattern.compile("\\bString\\s+displayName\\s*\\(\\s*\\)\\s*\\{\\s*return\\s+\"([^\"]+)\"\\s*;");

    private static List<String> games;
    /** 게임 패키지 → 규칙 4 가 찾는 이름(소문자). */
    private static Map<String, Set<String>> gameNames;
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
                sources.put(rel, JavaSourceText.stripComments(Files.readString(file)));
            }
        }
        assertThat(games).as("게임 패키지를 찾지 못함 — 작업 디렉터리 확인").contains("tichu", "onecard");
        assertThat(sources).as("메인 소스를 찾지 못함").containsKey("com/mirboard/infra/ws/RoomChipService.java");
        gameNames = new TreeMap<>();
        for (String game : games) gameNames.put(game, namesOf(game));
        assertThat(gameNames.get("onecard")).as("이름 뽑기 — ID 상수·displayName()").contains("onecard", "one_card", "원카드");
    }

    /** 패키지 이름 + 정의의 {@code ID} 상수(밑줄 있게·없게) + {@code displayName()} 한글 이름. 정의가 아직 없는 게임은 패키지 이름만. */
    private static Set<String> namesOf(String game) {
        Set<String> names = new LinkedHashSet<>();
        names.add(game);
        String prefix = "com/mirboard/domain/game/" + game + "/";
        String id = null;
        String displayName = null;
        for (Map.Entry<String, String> e : sources.entrySet()) {
            if (!e.getKey().startsWith(prefix)) continue;
            Matcher idMatch = ID_CONSTANT.matcher(e.getValue());
            if (id == null && idMatch.find()) id = idMatch.group(1);
            Matcher nameMatch = DISPLAY_NAME.matcher(e.getValue());
            if (displayName == null && nameMatch.find()) displayName = nameMatch.group(1);
        }
        if (id != null) {
            assertThat(displayName)
                    .as(game + " — ID 상수(" + id + ")는 있는데 displayName() 의 문자열을 못 뽑음. displayName() 이 문자열을 바로"
                            + " 돌려주게 하거나 이 테스트의 DISPLAY_NAME 을 고칠 것")
                    .isNotNull();
            names.add(id.toLowerCase(Locale.ROOT));
            names.add(id.replace("_", "").toLowerCase(Locale.ROOT));
        }
        if (displayName != null) names.add(displayName.toLowerCase(Locale.ROOT));
        return names;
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

    @Test
    void game_names_do_not_appear_outside_their_package() {
        List<String> violations = new ArrayList<>();
        sources.forEach((file, code) -> {
            String owner = gameOf(file);
            String lower = code.toLowerCase(Locale.ROOT);
            gameNames.forEach((game, names) -> {
                if (game.equals(owner) || GAME_NAME_ALLOWED.getOrDefault(file, Set.of()).contains(game)) return;
                for (String name : names) {
                    int at = lower.indexOf(name);
                    if (at >= 0) violations.add(file + ":" + lineOf(code, at) + " → " + game + " (\"" + name + "\")");
                }
            });
        });
        assertThat(violations)
                .as("게임 패키지 밖 코드에 게임 이름(문자열·식별자) — 이름 분기는 GameDefinition·GameEngine 포트 메서드로 옮길 것"
                        + "(불가피하면 GAME_NAME_ALLOWED 에 까닭과 함께)")
                .isEmpty();
    }

    @Test
    void allowed_game_names_are_still_needed() {
        // 허용 목록이 낡으면(이름이 빠진 파일) 다음 사람이 그 자리를 빈 허용으로 쓴다 — 쓰이지 않는 허용은 지운다.
        List<String> stale = new ArrayList<>();
        GAME_NAME_ALLOWED.forEach((file, allowed) -> {
            String code = sources.get(file);
            for (String game : allowed) {
                boolean used = code != null && gameNames.getOrDefault(game, Set.of()).stream()
                        .anyMatch(code.toLowerCase(Locale.ROOT)::contains);
                if (!used) stale.add(file + " → " + game);
            }
        });
        assertThat(stale).as("GAME_NAME_ALLOWED 에 있지만 더는 그 이름이 나오지 않음 — 허용을 지울 것").isEmpty();
    }

    private static int lineOf(String code, int index) {
        int line = 1;
        for (int i = 0; i < index; i++) {
            if (code.charAt(i) == '\n') line++;
        }
        return line;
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
}
