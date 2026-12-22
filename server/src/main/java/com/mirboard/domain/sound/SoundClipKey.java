package com.mirboard.domain.sound;

import java.util.Set;

/**
 * D-265 — 올릴 수 있는 음성 클립 키의 허용 목록. 여기 없는 키는 올리지도 내려받지도 못한다(임의 파일 저장소가 되지 않게).
 * 얏추 키의 끝은 족보 칸 이름(요트 {@code Category}), 원카드 키는 경쟁 결과({@code CALLED}·{@code CAUGHT}),
 * 윷마당 키의 끝은 던진 결과(윷·모·빽도만 외친다 — D-371)다.
 * D-372 — 효과음 칸 {@code <소속>.sfx.<소리 id>} 도 여기 있다(소속 = 게임 id 소문자·밑줄 뺌, 공용은 {@code common}). 관리 화면은 키 접두어로
 * 게임별 영역을 나눈다. 클라의 {@code features/sound/voiceClips.ts}({@code VOICE_CLIPS}) + {@code soundSlots.ts}({@code SFX_SLOTS}) 목록과 같아야 한다.
 */
public final class SoundClipKey {

    public static final Set<String> ALLOWED = Set.of(
            "yacht.made.SMALL_STRAIGHT",
            "yacht.made.FULL_HOUSE",
            "yacht.made.LARGE_STRAIGHT",
            "yacht.made.FOUR_OF_A_KIND",
            "yacht.made.YACHT",
            "onecard.call",
            "onecard.catch",
            "yutmadang.throw.YUT",
            "yutmadang.throw.MO",
            "yutmadang.throw.BACK_DO",
            // D-372 — 효과음 칸(`<게임>.sfx.<소리 id>`, 공용은 `common.sfx.`). 비어 있으면 클라 합성음 그대로.
            "common.sfx.turn",
            "common.sfx.clock.tick",
            "common.sfx.clock.last",
            "common.sfx.match.win",
            "common.sfx.match.lose",
            "yutmadang.sfx.yut.shake",
            "yutmadang.sfx.yut.land",
            "yutmadang.sfx.piece.step",
            "yutmadang.sfx.piece.stack",
            "yutmadang.sfx.piece.capture",
            "yutmadang.sfx.piece.home",
            "yutmadang.sfx.piece.finish",
            "onecard.sfx.card.play",
            "onecard.sfx.card.draw",
            "onecard.sfx.card.attack",
            "onecard.sfx.card.suit",
            "onecard.sfx.deck.shuffle",
            "onecard.sfx.race.open",
            "yacht.sfx.roll",
            "yacht.sfx.die.hold",
            "yacht.sfx.die.release",
            "yacht.sfx.score.commit",
            "yacht.sfx.score.bonus",
            "omok.sfx.stone.place",
            "omok.sfx.stone.slam",
            "omok.sfx.five",
            "omok.sfx.move.rejected",
            "tichu.sfx.bomb",
            "tichu.sfx.straight-flush",
            "tichu.sfx.declare.stamp",
            "tichu.sfx.card.play",
            "tichu.sfx.stone.slide",
            "skullking.sfx.card.play",
            "skullking.sfx.card.attack",
            "skullking.sfx.card.suit",
            "skullking.sfx.score.commit",
            "skullking.sfx.score.bonus",
            "skullking.sfx.temp.correct",
            "skullking.sfx.temp.wrong",
            "dambaduk.sfx.stone.place",
            "dambaduk.sfx.stone.slide",
            "dambaduk.sfx.wall.build",
            "dambaduk.sfx.home.made",
            "starsquare.sfx.star.place",
            "starsquare.sfx.star.erase",
            "starsquare.sfx.star.line",
            "starsquare.sfx.star.complete",
            "starsquare.sfx.star.solved",
            "starsquare.sfx.star.closing",
            "wordtemp.sfx.temp.send",
            "wordtemp.sfx.temp.reveal",
            "wordtemp.sfx.temp.pass",
            "wordtemp.sfx.temp.call",
            "wordtemp.sfx.temp.correct",
            "wordtemp.sfx.temp.wrong",
            "cloudroute.sfx.cloud.dice",
            "cloudroute.sfx.stone.place",
            "cloudroute.sfx.cloud.hop",
            "cloudroute.sfx.cloud.fly",
            "cloudroute.sfx.coin.pay",
            "cloudroute.sfx.coin.gain",
            "cloudroute.sfx.score.commit",
            "cloudroute.sfx.score.bonus",
            "cloudroute.sfx.wall.build",
            "cloudroute.sfx.race.called",
            "cloudroute.sfx.race.caught",
            "cloudroute.sfx.card.draw",
            "cloudroute.sfx.card.use",
            "cloudroute.sfx.card.reverse",
            "cloudroute.sfx.bok.open",
            "cloudroute.sfx.seat.out",
            "artillery.sfx.seed.fire",
            "artillery.sfx.seed.boom",
            "artillery.sfx.seed.hit",
            "artillery.sfx.wall.build",
            "artillery.sfx.home.made",
            "artillery.sfx.stone.slide",
            "artillery.sfx.seat.out");

    private SoundClipKey() {
    }

    public static boolean isAllowed(String key) {
        return key != null && ALLOWED.contains(key);
    }
}
