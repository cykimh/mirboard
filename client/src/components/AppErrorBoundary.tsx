import type { ReactNode } from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

interface Props {
  children: ReactNode;
  /** 테스트용 — 기본은 지금 주소를 새로 연다. */
  reload?: () => void;
  /** 테스트용 — 기본은 메인(`/games`)을 새로 연다. */
  goHome?: () => void;
}

/**
 * D-360 — 앱 루트의 얇은 오류 경계(`App` 이 라우터를 감싼다). 게임판의 렌더 오류는 더 안쪽의 `BoardErrorBoundary` 가 받고, 여기는 그 밖
 * (허브·대기실·로그인 등)에서 잡지 못한 렌더 오류가 흰 화면이 되지 않게 하는 마지막 그물이다. 라우터 밖이라 이동은 주소를 새로 연다.
 */
export function AppErrorBoundary({
  children,
  reload = () => window.location.reload(),
  goHome = () => window.location.assign('/games'),
}: Props) {
  return (
    <ErrorBoundary
      label="[화면 오류]"
      fallback={() => (
        <div className="app-shell flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
          <Card className="w-full max-w-sm">
            <CardContent className="flex flex-col gap-4 pt-6">
              <Alert variant="destructive">
                <AlertTitle>화면을 그리지 못했어요</AlertTitle>
                <AlertDescription>새로고침하거나 메인으로 돌아가 주세요.</AlertDescription>
              </Alert>
              <div className="flex gap-2">
                <Button type="button" className="h-10 flex-1" onClick={reload}>
                  새로고침
                </Button>
                <Button type="button" variant="outline" className="h-10 flex-1" onClick={goHome}>
                  메인으로
                </Button>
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
