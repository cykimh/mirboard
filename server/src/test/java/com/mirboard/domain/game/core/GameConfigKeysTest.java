package com.mirboard.domain.game.core;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Properties;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.config.YamlPropertiesFactoryBean;
import org.springframework.core.io.ClassPathResource;

/**
 * D-360 — {@code application.yml} 의 게임 블록({@code mirboard.<게임 패키지>})에 적힌 잎 키가 메인 소스에서 실제로 읽히는지 본다.
 *
 * <p>원카드 경쟁 설정 5줄이 {@code omok:} 블록 아래로 들어가 {@code mirboard.omok.*} 가 되는 바람에 아무도 읽지 않았다
 * ({@code OneCardGameDefinition} 은 {@code mirboard.onecard.*} 를 읽는다). @Value 기본값과 같아 증상이 없었지만 운영에서 값을 바꾸면
 * 효과가 없다. 대상 블록은 {@code domain/game} 아래 패키지 이름(core·scoring 제외)에서 뽑으므로 새 게임도 자동으로 덮인다 — yml 블록이 없는
 * 게임은 볼 키가 없을 뿐 실패하지 않는다.
 *
 * <p>"읽힌다" = 메인 소스(주석 제외)에 플레이스홀더 "${mirboard.키:" 또는 "${mirboard.키}" 가 있거나, 키가
 * {@code @ConfigurationProperties} prefix 아래에 있다.
 */
class GameConfigKeysTest {

    private static final Path MAIN_SOURCES = Path.of("src/main/java");
    private static final Path GAME_PACKAGES = MAIN_SOURCES.resolve("com/mirboard/domain/game");
    private static final Set<String> NOT_GAMES = Set.of("core", "scoring");

    private static final Pattern PLACEHOLDER = Pattern.compile("\\$\\{(mirboard\\.[A-Za-z0-9.\\-]+)[:}]");
    private static final Pattern CONFIG_PROPERTIES = Pattern.compile(
            "@ConfigurationProperties\\(\\s*(?:(?:prefix|value)\\s*=\\s*)?\"([^\"]+)\"");

    @Test
    void every_leaf_key_in_a_game_block_is_read_by_main_sources() throws IOException {
        List<String> games = gamePackages();
        assertThat(games).as("게임 패키지를 찾지 못함 — 작업 디렉터리 확인").contains("tichu", "onecard", "omok");

        Properties yaml = applicationYml();
        Set<String> readKeys = new HashSet<>();
        Set<String> prefixes = new HashSet<>();
        collectReaders(readKeys, prefixes);

        List<String> unread = new ArrayList<>();
        int checked = 0;
        // stringPropertyNames() 는 값이 문자열인 키만 준다 — yml 의 숫자(3000)·실수(1.0) 값 키가 빠지므로 keySet 을 쓴다.
        Set<String> yamlKeys = new TreeSet<>();
        for (Object k : yaml.keySet()) yamlKeys.add(String.valueOf(k));
        assertThat(yamlKeys).as("숫자 값 키도 읽혀야 한다").contains("mirboard.guest.sweep-batch");
        for (String raw : yamlKeys) {
            String key = raw.replaceAll("\\[\\d+]", "");
            if (!isGameKey(key, games)) continue;
            checked++;
            boolean read = readKeys.contains(key)
                    || prefixes.stream().anyMatch(p -> key.startsWith(p + "."));
            if (!read) unread.add(key);
        }

        assertThat(checked).as("게임 블록 키를 하나도 못 찾음 — yml 경로 확인").isPositive();
        assertThat(unread)
                .as("application.yml 게임 블록에 있지만 메인 소스가 읽지 않는 키 — 다른 게임 블록 아래로 잘못 들어갔는지 확인")
                .isEmpty();
    }

    private static List<String> gamePackages() throws IOException {
        try (Stream<Path> dirs = Files.list(GAME_PACKAGES)) {
            return dirs.filter(Files::isDirectory)
                    .map(p -> p.getFileName().toString())
                    .filter(name -> !NOT_GAMES.contains(name))
                    .sorted()
                    .toList();
        }
    }

    private static Properties applicationYml() {
        YamlPropertiesFactoryBean factory = new YamlPropertiesFactoryBean();
        factory.setResources(new ClassPathResource("application.yml"));
        Properties props = factory.getObject();
        assertThat(props).isNotNull();
        return props;
    }

    /** {@code mirboard.<게임 패키지>.…} 꼴인가. */
    private static boolean isGameKey(String key, List<String> games) {
        return games.stream().anyMatch(game -> key.startsWith("mirboard." + game + "."));
    }

    private static void collectReaders(Set<String> readKeys, Set<String> prefixes) throws IOException {
        try (Stream<Path> files = Files.walk(MAIN_SOURCES)) {
            for (Path source : files.filter(p -> p.toString().endsWith(".java")).toList()) {
                String code = stripComments(Files.readString(source));
                Matcher placeholder = PLACEHOLDER.matcher(code);
                while (placeholder.find()) readKeys.add(placeholder.group(1));
                Matcher props = CONFIG_PROPERTIES.matcher(code);
                while (props.find()) prefixes.add(props.group(1));
            }
        }
    }

    /** 블록·줄 주석 제거. 줄 주석 제거가 문자열 안의 {@code //}(예: URL 기본값)를 자를 수 있지만, 키는 그보다 앞에 있어 남는다. */
    private static String stripComments(String code) {
        return code.replaceAll("(?s)/\\*.*?\\*/", "").replaceAll("//[^\\n]*", "");
    }
}
