import { useEffect, useState, type ComponentType } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { loadWithReload } from '@/lib/lazyWithReload';
import { browserSupportStorage, snoozeSupport } from './supportPrompt';

/** 한 번 받은 본문은 모듈에 쥐어 둔다(다시 열 때 기다리지 않게). 실패하면 비워 다음에 다시 받는다. */
let loadedBody: ComponentType | null = null;
let loading: Promise<ComponentType> | null = null;

function loadSupportBody(): Promise<ComponentType> {
  if (!loading) {
    loading = loadWithReload('support-body', () => import('./SupportBody')).then(
      (m) => (loadedBody = m.SupportBody),
      (error: unknown) => {
        loading = null;
        throw error;
      },
    );
  }
  return loading;
}

interface SupportDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * D-368 — 서버비 후원 창(메인 맨 아래 한 줄·대기실 후원 카드가 연다). 창·제목은 여기, 본문(QR·송금 버튼 — `SupportBody`)은 **열 때 받는
 * 조각**이라 QR 부품이 메인 번들에 들어가지 않는다. 받는 동안은 본문 자리에 '불러오는 중…', 못 받으면(배포 뒤 옛 조각이면
 * `loadWithReload` 가 한 번 새로고침) 안내 — 창은 그대로라 받은 뒤 바뀌어도 포커스·가림막이 다시 그려지지 않는다.
 *
 * 휴대폰 폭(640px 아래)은 화면 아래에 붙는 시트 꼴 — 이 창의 className 만 고친다(공용 Dialog 기본값은 그대로). 새 움직임은 없다.
 * 창을 열면 대기실 후원 카드를 14일 숨긴다(`snoozeSupport`, 이 브라우저에만 — 누가 열었는지 서버로 보내지 않는다).
 */
export function SupportDialog({ open, onClose }: SupportDialogProps) {
  const [Body, setBody] = useState<ComponentType | null>(() => loadedBody);
  const [failed, setFailed] = useState(false);

  // 닫히면 실패를 잊는다 — 다시 열 때 다시 받는다(렌더 중 상태 맞추기).
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open && failed) setFailed(false);
  }

  useEffect(() => {
    if (open) snoozeSupport(browserSupportStorage(), Date.now());
  }, [open]);

  useEffect(() => {
    if (!open || Body || failed) return;
    let cancelled = false;
    loadSupportBody().then(
      // 함수 컴포넌트를 상태에 넣으므로 갱신 함수 꼴로 감싼다.
      (component) => {
        if (!cancelled) setBody(() => component);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, Body, failed]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        data-testid="support-dialog"
        aria-busy={!Body && !failed}
        className="app-shell max-h-[calc(100dvh-1rem)] gap-3.5 overflow-y-auto sm:max-w-md max-sm:bottom-0 max-sm:left-0 max-sm:top-auto max-sm:translate-x-0 max-sm:translate-y-0 max-sm:!rounded-b-none max-sm:!border-b-0 max-sm:px-5 max-sm:pt-6 max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      >
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="text-[22px]">커피 한 잔 보태기</DialogTitle>
          <DialogDescription className="break-keep text-[15px] font-bold text-foreground">
            광고 없이 운영해요. 서버비에 커피 한 잔 보태 주실래요? <span aria-hidden>☕</span>
          </DialogDescription>
        </DialogHeader>
        {Body ? (
          <Body />
        ) : (
          <p role="status" className="m-0 py-3 text-center text-sm font-bold text-muted-foreground">
            {failed ? '불러오지 못했어요. 잠시 뒤 새로고침해 주세요.' : '불러오는 중…'}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
