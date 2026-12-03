import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface SupportCardProps {
  /** [커피 한 잔 보태기] — 후원 창을 연다(여는 쪽이 카드를 내린다, 창이 14일 숨김을 남긴다). */
  onOpen: () => void;
  /** [다음에] — 14일 숨김을 남기고 카드를 내린다. */
  onLater: () => void;
  className?: string;
}

/**
 * D-368 — 판을 끝까지 마치고 대기실로 돌아왔을 때 대기실 아래쪽에 뜨는 한 줄 카드(보일지는 `supportPrompt`). 떠 있는 버튼·전면 팝업이
 * 아니라 대기실 흐름 안의 카드다. D-272 — 누르는 것은 높이 40px, 큰 머리 줄·구분선 없음.
 */
export function SupportCard({ onOpen, onLater, className }: SupportCardProps) {
  return (
    <section
      aria-label="서버비 후원"
      data-testid="support-card"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[18px] border-2 border-line bg-card px-3.5 py-2.5 text-card-foreground',
        className,
      )}
    >
      <p className="m-0 min-w-0 flex-1 basis-56 break-keep text-[14.5px] font-bold leading-snug">
        광고 없이 운영해요. 서버비에 커피 한 잔 보태 주실래요? <span aria-hidden>☕</span>
      </p>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <Button type="button" variant="ghost" className="h-10 bg-transparent px-3 text-[15px]" onClick={onLater}>
          다음에
        </Button>
        <Button type="button" variant="outline" className="h-10 px-3.5 text-[15px]" onClick={onOpen}>
          커피 한 잔 보태기
        </Button>
      </div>
    </section>
  );
}
