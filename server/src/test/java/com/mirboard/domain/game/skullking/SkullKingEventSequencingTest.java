package com.mirboard.domain.game.skullking;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mirboard.domain.game.skullking.event.SkullKingEvent;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * D-365 — 포트 기본값이 "비공개 = 순번 없음"으로 바뀌어도 스컬킹은 지금 동작 그대로다(D-126 의 예외 — 손패 {@code HAND_DEALT} 도
 * 방 순번을 쓴다. 클라가 그 구멍을 라운드 경계 resync 로 쓰고 있다). 그리고 다른 게임처럼 {@code "private"} 는 JSON 에 없다.
 */
class SkullKingEventSequencingTest {

    private final ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();

    @Test
    void the_hand_stays_private_and_still_takes_a_room_seq() {
        SkullKingEvent dealt = new SkullKingEvent.HandDealt(1, List.of(), 3);
        assertThat(dealt.isPrivate()).isTrue();
        assertThat(dealt.privateSeat()).isEqualTo(1);
        assertThat(dealt.sequenced()).as("D-126 예외 — 스컬킹은 아직 순번 있음").isTrue();
    }

    @Test
    void public_events_take_a_room_seq() {
        assertThat(new SkullKingEvent.BidSubmitted(0).sequenced()).isTrue();
        assertThat(new SkullKingEvent.BidsRevealed(Map.of(0, 1)).sequenced()).isTrue();
    }

    @Test
    void the_routing_flag_is_not_in_the_payload() {
        JsonNode dealt = mapper.valueToTree(new SkullKingEvent.HandDealt(1, List.of(), 3));
        assertThat(dealt.has("private")).isFalse();
        assertThat(dealt.get("roundNumber").asInt()).isEqualTo(3);
    }
}
