import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { gameWikiUrl } from '@/features/lobby/gameWiki';
import { loadWithReload } from '@/lib/lazyWithReload';
import { hasTutorial, loadTutorial, loadedTutorial } from './gameTutorials';
import { TutorialDialog } from './TutorialDialog';
import { markTutorialSeen } from './useTutorialGate';
import type { GameTutorial } from './types';

interface LazyTutorialDialogProps {
  /** 서버 게임 id. 튜토리얼이 없는 게임·null 이면 아무것도 그리지 않는다. */
  gameId: string | null | undefined;
  open: boolean;
  /** 사용자가 닫았을 때(받은 튜토리얼이면 열람 기록 뒤). 부모가 `open` 을 내려 닫으면 부르지 않는다. */
  onClose: () => void;
}

/** 이 다이얼로그가 받은 결과 — 다른 게임으로 바뀌면 버린다. */
type Got = { id: string; tutorial?: GameTutorial; failed?: boolean };

/**
 * D-363 — 게임 튜토리얼을 **열 때 받아서** `TutorialDialog` 에 넘긴다(허브·대기실용 — 첫 화면 번들에 게임 코드를 싣지 않으려고).
 * 받는 동안은 같은 창 자리에 '불러오는 중…'. 이미 받은 튜토리얼(대기실 입장 때 `preloadTutorial`)이면 기다리지 않고 바로 그린다.
 * 열람 기록(seenKey)은 받은 튜토리얼을 사용자가 닫을 때 남긴다 — 부모가 `open` 을 내려 닫으면(게임 시작) 기록하지 않는다(D-121
 * `useTutorialGate.hide` 와 같은 뜻).
 *
 * <p>못 받으면 게임판 조각과 같이 `loadWithReload` 로 **한 번 새로고침**한다 — 배포 전에 연 탭은 사라진 옛 해시 조각을 찾으므로 다시
 * 열어도 소용없다. 새로고침한 뒤에도 못 받으면(진짜 장애) "새로고침해 주세요" 안내(닫았다 다시 열면 다시 받는다). 미리 받기
 * (`preloadTutorial`)는 실패를 삼키고 새로고침하지 않는다 — 사용자가 누르지 않은 일로 방 화면을 바꾸지 않는다.
 */
export function LazyTutorialDialog({ gameId, open, onClose }: LazyTutorialDialogProps) {
  const id = gameId && hasTutorial(gameId) ? gameId.toUpperCase() : null;
  const [got, setGot] = useState<Got | null>(null);

  // 닫히면 실패를 잊는다 — 다시 열 때 다시 받는다(렌더 중 상태 맞추기, React 권장 꼴).
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open && got?.failed) setGot(null);
  }

  const mine = got && got.id === id ? got : null;
  const tutorial = loadedTutorial(id) ?? mine?.tutorial;
  const failed = !!mine?.failed;

  useEffect(() => {
    if (!open || !id || tutorial || failed) return;
    let cancelled = false;
    loadWithReload(`tutorial-${id}`, () => loadTutorial(id)).then(
      (t) => {
        if (!cancelled) setGot(t ? { id, tutorial: t } : { id, failed: true });
      },
      () => {
        if (!cancelled) setGot({ id, failed: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, id, tutorial, failed]);

  if (!id) return null;

  if (tutorial) {
    return (
      <TutorialDialog
        tutorial={tutorial}
        open={open}
        moreUrl={gameWikiUrl(id)}
        onClose={() => {
          markTutorialSeen(tutorial.seenKey);
          onClose();
        }}
      />
    );
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="app-shell" style={{ maxWidth: 560 }} aria-busy={!failed}>
        <DialogHeader>
          <DialogTitle>게임 방법</DialogTitle>
          <DialogDescription>
            {failed ? '게임 방법을 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.' : '불러오는 중…'}
          </DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}
