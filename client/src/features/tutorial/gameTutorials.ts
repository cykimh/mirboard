import type { GameTutorial } from './types';

/**
 * D-121 → D-363 — 게임 id → 튜토리얼 **로더** 레지스트리. 클라에서 **튜토리얼용 게임 id 를 아는 유일한 지점**이다(D-74 `gameWiki.ts` 와
 * 같은 부류). 튜토리얼 단계는 게임판 부품(판·카드 그림·게임 스토어)을 끌고 오므로 값을 정적으로 import 하면 열 게임 코드가 첫 화면
 * 번들에 섞인다(D-141 의 "첫 화면은 게임 코드를 받지 않는다"가 여기로 샜다) — 게임마다 따로 받는 조각으로만 둔다(`gameTutorials.test`
 * 가 원문 검사). 허브·대기실은 동기 {@link hasTutorial} 과 `LazyTutorialDialog` 만 본다.
 *
 * <p>새 게임은 `features/{game}/tutorial` 에 `GameTutorial` 을 선언하고 여기 한 줄(게임 id → 동적 import)을 더한다. 빠뜨려도 '게임 방법'
 * 버튼이 안 뜰 뿐 깨지지 않는다.
 */
export const GAME_TUTORIAL_LOADERS: Readonly<Record<string, () => Promise<GameTutorial>>> = {
  TICHU: () => import('@/features/tichu/tutorial/tichuTutorial').then((m) => m.TICHU_TUTORIAL),
  SKULL_KING: () => import('@/features/skullking/tutorial/skullkingTutorial').then((m) => m.SKULL_KING_TUTORIAL),
  ONE_CARD: () => import('@/features/onecard/tutorial/onecardTutorial').then((m) => m.ONE_CARD_TUTORIAL),
  YACHT: () => import('@/features/yacht/tutorial/yachtTutorial').then((m) => m.YACHT_TUTORIAL),
  OMOK: () => import('@/features/omok/tutorial/omokTutorial').then((m) => m.OMOK_TUTORIAL),
  CLOUD_ROUTE: () => import('@/features/cloudroute/tutorial/cloudrouteTutorial').then((m) => m.CLOUD_ROUTE_TUTORIAL),
  ARTILLERY: () => import('@/features/artillery/tutorial/artilleryTutorial').then((m) => m.ARTILLERY_TUTORIAL),
  DAMBADUK: () => import('@/features/dambaduk/tutorial/dambadukTutorial').then((m) => m.DAMBADUK_TUTORIAL),
  STAR_SQUARE: () => import('@/features/starsquare/tutorial/starSquareTutorial').then((m) => m.STAR_SQUARE_TUTORIAL),
  WORD_TEMP: () => import('@/features/wordtemp/tutorial/wordTempTutorial').then((m) => m.WORD_TEMP_TUTORIAL),
  YUT_MADANG: () => import('@/features/yutmadang/tutorial/yutMadangTutorial').then((m) => m.YUT_MADANG_TUTORIAL),
};

/** 받은 튜토리얼(정규화한 id → 값). 미리 받은 대기실이 다이얼로그를 열 때 "불러오는 중"을 거치지 않게 한다. */
const loaded = new Map<string, GameTutorial>();

/** 서버 게임 id(`TICHU` 등)를 레지스트리 키로. 대소문자는 `loadGame` 과 같이 대문자로 정규화하고, 프로토타입 키에 속지 않는다. */
function keyOf(gameId?: string | null): string | undefined {
  if (!gameId) return undefined;
  const key = gameId.toUpperCase();
  return Object.prototype.hasOwnProperty.call(GAME_TUTORIAL_LOADERS, key) ? key : undefined;
}

/** 이 게임에 튜토리얼이 있나 — '게임 방법' 버튼을 그릴지 정하는 동기 판정(받지 않는다). */
export function hasTutorial(gameId?: string | null): boolean {
  return keyOf(gameId) !== undefined;
}

/** 이미 받은 튜토리얼(아직이거나 없으면 undefined). */
export function loadedTutorial(gameId?: string | null): GameTutorial | undefined {
  const key = keyOf(gameId);
  return key ? loaded.get(key) : undefined;
}

/** 튜토리얼을 받는다. 없는 게임이면 undefined 로 끝나고, 조각을 못 받으면 거절된다(부르는 쪽이 안내). */
export function loadTutorial(gameId?: string | null): Promise<GameTutorial | undefined> {
  const key = keyOf(gameId);
  if (!key) return Promise.resolve(undefined);
  return GAME_TUTORIAL_LOADERS[key]().then((tutorial) => {
    loaded.set(key, tutorial);
    return tutorial;
  });
}

/**
 * 튜토리얼 조각을 미리 받는다(대기실 입장 — `preloadGameTable` 옆). 실패는 삼킨다 — 대기실이 잠깐의 네트워크 오류로 바뀌면 안 되고,
 * 다이얼로그를 열 때 다시 받는다.
 */
export function preloadTutorial(gameId?: string | null): void {
  void loadTutorial(gameId).catch(() => {});
}
