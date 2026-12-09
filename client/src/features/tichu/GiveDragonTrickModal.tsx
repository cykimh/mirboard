import { t } from '@/i18n/messages';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { VIEW_POS_LABEL, viewPosOf } from './seatView';

interface GiveDragonTrickModalProps {
  open: boolean;
  opponentSeats: number[];
  /** D-387 — 좌석 번호 대신 화면 방향 + 이름으로 고른다. 없으면 예전처럼 좌석 번호. */
  mySeat?: number;
  nameOf?: (seat: number) => string;
  onConfirm: (toSeat: number) => void;
}

/** Phase 20e(D-76) — shadcn Dialog 재디자인. 즉시 양도 로직 불변. */
export function GiveDragonTrickModal({
  open,
  opponentSeats,
  mySeat,
  nameOf,
  onConfirm,
}: GiveDragonTrickModalProps) {
  // 화면 자리 순서(왼쪽 먼저)로 놓는다 — 버튼 위치가 좌석 위치와 같다.
  const seats =
    mySeat === undefined
      ? opponentSeats
      : [...opponentSeats].sort((a, b) => ((a - mySeat + 4) % 4) - ((b - mySeat + 4) % 4));
  return (
    <Dialog open={open}>
      <DialogContent
        className="app-shell max-w-xs gap-3 p-4"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="text-base">{t('dragon.title')}</DialogTitle>
          <DialogDescription className="text-xs">{t('dragon.body')}</DialogDescription>
        </DialogHeader>
        <div className="flex justify-center gap-2">
          {seats.map((seat) => {
            const pos = mySeat === undefined ? null : VIEW_POS_LABEL[viewPosOf(seat, mySeat)];
            return (
              <Button
                key={seat}
                type="button"
                size="sm"
                onClick={() => onConfirm(seat)}
              >
                {pos && nameOf ? (
                  <>
                    {pos.label === '왼쪽' ? `${pos.arrow} ` : ''}
                    {pos.label} · {nameOf(seat)}
                    {pos.label === '오른쪽' ? ` ${pos.arrow}` : ''}
                  </>
                ) : (
                  `${t('dragon.giveTo')} ${seat}`
                )}
              </Button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function opponentSeatsOf(mySeat: number): number[] {
  // Team A: 0, 2 / Team B: 1, 3. 상대 팀 두 좌석.
  return mySeat % 2 === 0 ? [1, 3] : [0, 2];
}
