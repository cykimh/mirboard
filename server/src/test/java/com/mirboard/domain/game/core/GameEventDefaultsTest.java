package com.mirboard.domain.game.core;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mirboard.domain.game.tichu.event.TichuEvent;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * D-365 — 포트 기본값이 맞는 쪽이어야 새 게임이 손으로 덮어쓰지 않아도 된다.
 *
 * <ul>
 *   <li>비공개 이벤트는 기본으로 <b>순번 없음</b>(D-126). 예전 기본 true 라 비공개 이벤트가 있는 게임마다 {@code !isPrivate()} 를
 *       손으로 넣었고, 빠뜨리면 남의 화면에 구멍이 생겨 resync 가 몰렸다.</li>
 *   <li>라우팅 판정 {@code isPrivate()} 는 JSON 에 {@code "private"} 로 새지 않는다 — 예전엔 게임마다
 *       {@code @JsonAutoDetect(isGetterVisibility = NONE)} 한 줄과 검사 테스트를 새로 썼다.</li>
 * </ul>
 */
class GameEventDefaultsTest {

    private final ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();

    /** 공개 이벤트 — 기본 그대로. */
    record PublicEvent(int value) implements GameEvent {
        @Override
        public String envelopeType() {
            return "PUBLIC";
        }
    }

    /** 비공개 이벤트 — 받는 좌석만 선언하고 {@code sequenced()} 는 덮어쓰지 않는다. */
    record PrivateEvent(int seat, int value) implements GameEvent {
        @Override
        public String envelopeType() {
            return "SECRET";
        }

        @Override
        public int privateSeat() {
            return seat;
        }
    }

    @Test
    void a_public_event_takes_a_room_seq_by_default() {
        PublicEvent ev = new PublicEvent(1);
        assertThat(ev.isPrivate()).isFalse();
        assertThat(ev.sequenced()).isTrue();
    }

    @Test
    void a_private_event_takes_no_room_seq_by_default() {
        PrivateEvent ev = new PrivateEvent(2, 1);
        assertThat(ev.isPrivate()).isTrue();
        assertThat(ev.sequenced()).as("D-126 — 비공개는 공개 토픽의 순번을 쓰지 않는다").isFalse();
    }

    @Test
    void the_routing_flag_does_not_leak_into_the_payload() {
        JsonNode pub = mapper.valueToTree(new PublicEvent(1));
        JsonNode priv = mapper.valueToTree(new PrivateEvent(2, 1));

        assertThat(pub.has("private")).isFalse();
        assertThat(priv.has("private")).isFalse();
        assertThat(pub.get("value").asInt()).isEqualTo(1);
        assertThat(priv.get("seat").asInt()).isEqualTo(2);
    }

    /** {@code @JsonAutoDetect} 를 달지 않은 게임(티츄)의 이벤트에도 포트 쪽 {@code @JsonIgnore} 가 그대로 걸린다. */
    @Test
    void a_game_without_its_own_json_guard_drops_the_flag_too() {
        JsonNode dealt = mapper.valueToTree(new TichuEvent.HandDealt(1, List.of(), 8));
        JsonNode turn = mapper.valueToTree(new TichuEvent.TurnChanged(2));

        assertThat(dealt.has("private")).isFalse();
        assertThat(turn.has("private")).isFalse();
        assertThat(dealt.get("seat").asInt()).isEqualTo(1);
    }
}
