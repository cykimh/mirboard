import { GameIcon } from '@/components/GameIcon';

/**
 * D-375 — 게임판 머리 줄(`.gm-header`)의 공용 배지. 꼴은 `.gm-badge`(24-game-menu.css — 2px 선·높이 32px·Jua, 색은 `--gm-badge-*`
 * 변수로 게임이 덮는다) 한 곳이고, 게임 이름 배지·관전 표시는 여기 하나다 — 게임마다 배지 꼴·문구를 다시 만들지 말 것.
 * 머리 줄의 다른 배지(라운드·단계)·[채팅]·⋮ 메뉴 단추도 `gm-badge` 를 단다.
 */

/** 관전 표시 문구 하나(예전 "관전 모드"·"👀 관전 중"이 섞여 있었다). */
export const SPECTATING_LABEL = '관전 중';

/** 머리 줄 맨 앞 — 게임 그림 + 게임 이름 배지. */
export function GameHeaderTitle({ gameId, name }: { gameId: string; name: string }) {
  return (
    <>
      <GameIcon gameId={gameId} size={22} />
      <span className="gm-badge gm-badge-title">{name}</span>
    </>
  );
}

/** 관전 중 표시 — 머리 줄 배지. */
export function SpectatingBadge() {
  return <span className="gm-badge gm-badge-quiet">{SPECTATING_LABEL}</span>;
}
