package com.mirboard.infra.rest.games;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;

/**
 * D-360 — 카탈로그 IT 들이 {@code GET /api/games} 응답을 <b>위치(games[N])가 아니라 id</b> 로 읽게 하는 도우미.
 *
 * <p>카탈로그는 상태 → 이름순이라 앞 이름의 게임이 공개되면 뒤 게임의 인덱스가 모두 밀린다. 위치로 단정하면 공개·이름 변경마다
 * IT 를 수십~백여 줄 다시 써야 했다. 정렬 규칙은 {@code GameRegistryTest}·{@code GameSummaryOrderTest}, 게임별 선언값은 각
 * *GameDefinitionTest 가 본다.
 */
final class CatalogJson {

    private CatalogJson() {
    }

    static List<String> ids(JsonNode games) {
        List<String> ids = new ArrayList<>();
        games.forEach(g -> ids.add(g.get("id").asText()));
        return ids;
    }

    static JsonNode game(JsonNode games, String id) {
        for (JsonNode g : games) {
            if (id.equals(g.get("id").asText())) return g;
        }
        throw new AssertionError("카탈로그에 " + id + " 가 없다: " + ids(games));
    }

    static String status(JsonNode games, String id) {
        return game(games, id).get("status").asText();
    }

    static List<String> texts(JsonNode array) {
        List<String> out = new ArrayList<>();
        array.forEach(v -> out.add(v.asText()));
        return out;
    }

    static List<Integer> ints(JsonNode array) {
        List<Integer> out = new ArrayList<>();
        array.forEach(v -> out.add(v.asInt()));
        return out;
    }

    /** 상태가 한 덩어리씩 이어진다 — AVAILABLE 이 모두 COMING_SOON 앞에 온다. */
    static void assertAvailableBeforeComingSoon(JsonNode games) {
        boolean seenComingSoon = false;
        for (JsonNode g : games) {
            String status = g.get("status").asText();
            if (status.equals("COMING_SOON")) seenComingSoon = true;
            if (seenComingSoon) {
                assertThat(status).as("준비 중 게임 뒤에 다른 상태가 왔다: " + ids(games)).isEqualTo("COMING_SOON");
            }
        }
    }

    /** {@code id} 가 열린 게임(AVAILABLE) 모두의 뒤에 온다. */
    static void assertAfterEveryAvailable(JsonNode games, String id) {
        List<String> ids = ids(games);
        int at = ids.indexOf(id);
        assertThat(at).as(id + " 가 카탈로그에 있어야 한다").isNotNegative();
        for (int i = at + 1; i < games.size(); i++) {
            assertThat(games.get(i).get("status").asText())
                    .as(id + " 뒤에 열린 게임이 있다: " + ids).isNotEqualTo("AVAILABLE");
        }
    }
}
