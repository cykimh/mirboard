package com.mirboard.domain.game.yutmadang;

import com.mirboard.domain.game.core.RoomOption;
import com.mirboard.domain.game.yutmadang.bot.BotLevel;
import com.mirboard.domain.game.yutmadang.state.Mode;
import java.util.Map;

/** 방 설정 → 윷마당 설정. 모르는 값은 개인전·보통(오목 {@code OmokSettings} 와 같은 규칙). */
public record YutMadangSettings(Mode mode, BotLevel botLevel) {

    public static YutMadangSettings from(Map<RoomOption, String> options) {
        String team = options == null ? null : options.get(RoomOption.TEAM_MODE);
        Mode mode = "TEAMS_2V2".equals(team) ? Mode.TEAMS_2V2 : Mode.SOLO;
        return new YutMadangSettings(mode, BotLevel.parse(options == null ? null : options.get(RoomOption.BOT_LEVEL)));
    }
}
