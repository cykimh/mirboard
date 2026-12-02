import type { ReactNode } from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

interface Props {
  children: ReactNode;
  /** 게임판이 받은 명시적 나가기(`RoomPage` 의 `handleLeave`). 없으면 [나가기]를 그리지 않는다. */
  onExit?: () => void;
  /**
   * 있으면 [나가기]가 이 문구로 먼저 묻는다(`window.confirm`) — 게임 중의 나가기는 되돌릴 수 없는 탈주라 게임판들의 `exit()` 처럼
   * 확인을 거친다. 관전·끝난 판처럼 잃을 것이 없으면 쓰는 쪽이 넘기지 않는다(`boardLazy`).
   */
  exitConfirm?: string;
  /** [다시 불러오기] 직전에 부른다 — `boardLazy` 가 받지 못한 조각을 새로 받게 한다. */
  onRetry?: () => void;
}

/**
 * D-360 — 게임판 바로 위의 오류 경계. 게임판 열 개가 서버 payload 를 각자 그리므로 예상 밖 모양 하나가 렌더 오류를 내면, 경계가 없을 때
 * 머리 줄 [나가기]·채팅까지 사라진 흰 화면이 된다(탭을 닫으면 유예 뒤 탈주). 여기서 받아:
 * - [다시 불러오기] — 안쪽을 새로 붙인다. 게임판의 소켓 훅이 reset·resync 를 다시 돈다.
 * - [나가기] — 명시적 나가기(`onExit`). 게임 중이면 `exitConfirm` 으로 탈주 확인을 먼저 거친다.
 *
 * 조각을 두 번째에도 받지 못한 오류(`loadWithReload` 가 던진다)도 여기서 받는다 — `pages/gameTables.boardLazy` 가 경계를 지연 로딩
 * 바로 위에 둔다. 게임판은 `.app-shell` 밖이라 대체 화면이 스스로 `.app-shell` 을 단다.
 */
export function BoardErrorBoundary({ children, onExit, exitConfirm, onRetry }: Props) {
  const exit = () => {
    if (!onExit) return;
    if (exitConfirm && !window.confirm(exitConfirm)) return;
    onExit();
  };
  return (
    <ErrorBoundary
      label="[게임판 오류]"
      onRetry={onRetry}
      fallback={(retry) => (
        <div className="app-shell flex justify-center p-4 text-foreground" data-testid="board-error">
          <Card className="w-full max-w-sm">
            <CardContent className="flex flex-col gap-4 pt-6">
              <Alert variant="destructive">
                <AlertTitle>게임판을 그리지 못했어요</AlertTitle>
                <AlertDescription>다시 불러오면 지금 판의 상태를 서버에서 새로 받아 그려요.</AlertDescription>
              </Alert>
              <div className="flex gap-2">
                <Button type="button" className="h-10 flex-1" onClick={retry}>
                  다시 불러오기
                </Button>
                {onExit && (
                  <Button type="button" variant="outline" className="h-10 flex-1" onClick={exit}>
                    나가기
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
