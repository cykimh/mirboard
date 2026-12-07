import { createElement, lazy, useEffect, useState, type ComponentType } from 'react';
import { BoardErrorBoundary } from '@/components/game/BoardErrorBoundary';
import { loadWithReload } from '@/lib/lazyWithReload';

/**
 * 게임판은 게임마다 따로 받는 조각이다 — 첫 화면(로그인·허브)이 게임판 코드를 받지 않는다. 게임판 파일을 정적으로 import 하면 그 게임
 * 코드가 다시 첫 번들에 섞인다(`gameTables.test` 가 원문 검사). 대기실에서 미리 받아 두면({@link preloadGameTable}) 시작할 때 기다리지 않는다.
 */
const imports = {
  TICHU: () => import('@/features/tichu/GameTable'),
  SKULL_KING: () => import('@/features/skullking/SkullKingTable'),
  ONE_CARD: () => import('@/features/onecard/OneCardTable'),
  YACHT: () => import('@/features/yacht/YachtTable'),
  OMOK: () => import('@/features/omok/OmokTable'),
  CLOUD_ROUTE: () => import('@/features/cloudroute/CloudRouteTable'),
  ARTILLERY: () => import('@/features/artillery/ArtilleryTable'),
  DAMBADUK: () => import('@/features/dambaduk/DambadukTable'),
  STAR_SQUARE: () => import('@/features/starsquare/StarSquareTable'),
  WORD_TEMP: () => import('@/features/wordtemp/WordTempTable'),
  YUT_MADANG: () => import('@/features/yutmadang/YutMadangTable'),
};

/** D-360 — 게임판이 있는 게임 id(서버 `GameDefinition.ID`). `games/registryCompleteness.test` 가 서버 게임 목록과 대조한다. */
export const GAME_TABLE_IDS: readonly string[] = Object.keys(imports);

/** D-360 — 대체 화면의 [나가기]가 게임 중(관전 아님·끝나지 않은 판)이면 먼저 묻는 문구. 게임판들의 `exit()` 확인과 같은 뜻. */
export const BOARD_EXIT_CONFIRM = '게임 중에 나가면 탈주로 처리돼요. 나갈까요?';

/**
 * D-360 — 게임판 조각 하나를 지연 로딩 + "못 받으면 한 번 새로고침"(배포 전에 연 탭이 사라진 조각을 찾는 경우 — `lazyWithReload`) +
 * 오류 경계({@link BoardErrorBoundary})로 감싼다. 경계가 지연 로딩 **바로 위**라서 게임판의 렌더 오류도, 조각을 두 번째에도 받지 못해
 * `loadWithReload` 가 던진 오류도 대체 화면으로 받는다(앱 전체가 흰 화면이 되지 않는다). 대체 화면의 [나가기]는 게임판이 받은 `onExit` —
 * 게임 중(`spectator`·`roomFinished` 둘 다 거짓)이면 {@link BOARD_EXIT_CONFIRM} 으로 먼저 묻는다(게임 중 나가기는 되돌릴 수 없는 탈주).
 *
 * 받지 못한 조각은 `lazy` 가 실패를 기억하므로 `lazy` 를 새로 만들어 조각을 다시 받는다 — [다시 불러오기]에서, 그리고 대체 화면이 떠 있던
 * 게임판이 내려갈 때(나갔다 다시 들어오거나 다음 판으로 새로 붙으면 새 마운트가 다시 받는다). 마운트 때 렌더 중에 새로 만들지 않는다 —
 * 첫 마운트는 커밋 전에 실패하면 Suspense 가 처음부터 다시 그리므로, 렌더에서 고치면 다시 받기가 끝없이 돈다. 새 게임판도 이 함수로
 * 내보낼 것(`gameTables.test` 가 원문 검사) — `<Suspense>` 는 `RoomPage` 가 둔다.
 */
export function boardLazy<M, P extends { onExit?: () => void; spectator?: boolean; roomFinished?: boolean }>(
  chunkName: string,
  load: () => Promise<M>,
  pick: (m: M) => ComponentType<P>,
): ComponentType<P> {
  let failed = false;
  // `LazyExoticComponent` 의 props 는 ref 를 섞은 꼴이라 P 와 바로 맞지 않는다 — 게임판은 ref 를 받지 않는다.
  const make = () =>
    lazy(() =>
      loadWithReload(chunkName, load).then(
        (m) => ({ default: pick(m) }),
        (error: unknown) => {
          failed = true;
          throw error;
        },
      ),
    ) as unknown as ComponentType<P>;
  let Lazy = make();
  const renewIfFailed = () => {
    if (failed) {
      failed = false;
      Lazy = make();
    }
  };
  function Board(props: P) {
    // [다시 불러오기] — 조각을 못 받았으면 `lazy` 를 새로 만들고, 이 컴포넌트도 다시 그려 경계 안쪽에 새 `Lazy` 를 넣는다.
    const [, redraw] = useState(0);
    const onRetry = () => {
      renewIfFailed();
      redraw((n) => n + 1);
    };
    // 커밋된 게임판이 내려갈 때 — 실패를 기억한 `lazy` 를 다음 마운트에 물려주지 않는다.
    useEffect(() => renewIfFailed, []);
    const inGame = !props.spectator && !props.roomFinished;
    return createElement(BoardErrorBoundary, {
      onExit: props.onExit,
      exitConfirm: inGame ? BOARD_EXIT_CONFIRM : undefined,
      onRetry,
      children: createElement(Lazy, props),
    });
  }
  Board.displayName = `Board(${chunkName})`;
  return Board;
}

export const GameTable = boardLazy('tichu', imports.TICHU, (m) => m.GameTable);
export const SkullKingTable = boardLazy('skullking', imports.SKULL_KING, (m) => m.SkullKingTable);
export const OneCardTable = boardLazy('onecard', imports.ONE_CARD, (m) => m.OneCardTable);
export const YachtTable = boardLazy('yacht', imports.YACHT, (m) => m.YachtTable);
export const OmokTable = boardLazy('omok', imports.OMOK, (m) => m.OmokTable);
export const CloudRouteTable = boardLazy('cloudroute', imports.CLOUD_ROUTE, (m) => m.CloudRouteTable);
export const ArtilleryTable = boardLazy('artillery', imports.ARTILLERY, (m) => m.ArtilleryTable);
export const DambadukTable = boardLazy('dambaduk', imports.DAMBADUK, (m) => m.DambadukTable);
export const StarSquareTable = boardLazy('starsquare', imports.STAR_SQUARE, (m) => m.StarSquareTable);
export const WordTempTable = boardLazy('wordtemp', imports.WORD_TEMP, (m) => m.WordTempTable);
export const YutMadangTable = boardLazy('yutmadang', imports.YUT_MADANG, (m) => m.YutMadangTable);

/**
 * 이 게임의 게임판 조각을 미리 받는다(모르는 게임은 아무것도 안 한다). 실패는 삼키고 새로고침하지 않는다 — 대기실이 잠깐의 네트워크
 * 오류로 바뀌면 안 된다. 들어갈 때 위 지연 로딩이 다시 받는다.
 */
export function preloadGameTable(gameType: string): void {
  const load = imports[gameType as keyof typeof imports];
  if (load) void load().catch(() => {});
}
