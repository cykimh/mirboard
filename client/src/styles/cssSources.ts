/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-ignore — 클라 tsconfig 에 @types/node 가 없다. 이 모듈은 **테스트에서만** import 되고
// vitest 는 Node 에서 돌기 때문에 런타임은 안전하다. Vite `?raw` 를 쓰지 않는 이유는
// vitest 기본 설정(css:false)에서 CSS import 가 빈 문자열이 되기 때문 (D-103).
import { readFileSync } from 'node:fs';

/** 이 파일 기준 상대 경로의 CSS 원문. `import.meta.url` 이라 `__dirname` 이 필요 없다. */
function readCss(relative: string): string {
  const read = readFileSync as unknown as (p: URL, enc: string) => string;
  return read(new URL(relative, import.meta.url), 'utf-8');
}

export const skullkingCssSource = readCss('./parts/18-skullking-table.css');
export const onecardCssSource = readCss('./parts/19-onecard-table.css');
export const yachtCssSource = readCss('./parts/20-yacht-table.css');
export const omokCssSource = readCss('./parts/21-omok-table.css');
export const cloudrouteCssSource = readCss('./parts/22-cloudroute-table.css');
export const artilleryCssSource = readCss('./parts/23-artillery-table.css');
export const dambadukCssSource = readCss('./parts/26-dambaduk-table.css');
export const tichuLacquerCssSource = readCss('./parts/25-tichu-lacquer.css');
export const starsquareCssSource = readCss('./parts/27-starsquare-table.css');
export const wordtempCssSource = readCss('./parts/29-wordtemp-table.css');
export const yutmadangCssSource = readCss('./parts/31-yutmadang-table.css');
export const gameMenuCssSource = readCss('./parts/24-game-menu.css');
export const gameSurfaceCssSource = readCss('./parts/28-game-surface.css');
export const appFxCssSource = readCss('./parts/30-app-fx.css');
export const indexCssSource = readCss('./index.css');
/** D-132 — 스컬킹 옆줄 손패 숨김이 맨 끝 블록인지 원문으로 본다. */
export const responsiveCssSource = readCss('./parts/17-responsive.css');
export const themeCssSource = readCss('./theme.css');
/** D-361 — 앱 화면 "캐주얼 팝"(B2) 꼴. */
export const appPopCssSource = readCss('./app-pop.css');
/** D-375 — 게임판이 떠 있을 때의 B2 꼴(화면 바탕·게임 중 창). */
export const gamePopCssSource = readCss('./game-pop.css');
/** D-375 — 방 채팅 떠 있는 층. */
export const roomChatCssSource = readCss('./parts/15-room-chat.css');
