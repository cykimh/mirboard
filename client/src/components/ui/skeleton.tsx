import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

function Skeleton({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      // D-361 — `ui-skeleton`: 앱 화면에서는 흰 카드 위에서도 보이는 구분선 색(styles/app-pop.css — 범위 안의 muted 는 줄 바탕이라 묻힌다).
      className={cn('ui-skeleton animate-pulse rounded-md bg-muted', className)}
      {...props}
    />
  );
}

export { Skeleton };
