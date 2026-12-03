import { useMemo } from 'react';
import qrcode from 'qrcode-generator';
import { Button } from '@/components/ui/button';
import { showToast } from '@/components/toast/toastStore';
import { KAKAOPAY_SUPPORT_URL } from './supportLink';

/** PC(마우스·트랙패드) — 이 조건이 참이면 QR 을, 아니면(휴대폰·`matchMedia` 없음) 송금 버튼을 앞에 둔다. */
export const SUPPORT_DESKTOP_QUERY = '(hover: hover) and (pointer: fine)';
export const SUPPORT_THANKS = '응원 고마워요! ☕';

export function isDesktopPointer(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(SUPPORT_DESKTOP_QUERY).matches;
}

/** QR 둘레의 빈 칸(quiet zone, 칸 수) — 표준 최소 4칸. */
const QUIET = 4;

/**
 * 링크로 만든 QR 을 화면에서 직접 그린다(주소를 외부 QR 서비스에 보내지 않는다). 다크 모드에서도 흰 바탕 + 검은 칸 + 둘레 빈 칸이라
 * 카메라가 읽는다. 칸은 줄마다 이어진 검은 칸을 한 조각으로 묶은 경로 하나.
 */
function SupportQr({ value, size }: { value: string; size: number }) {
  const { total, path } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    let d = '';
    for (let row = 0; row < count; row++) {
      let col = 0;
      while (col < count) {
        if (!qr.isDark(row, col)) {
          col++;
          continue;
        }
        const start = col;
        while (col < count && qr.isDark(row, col)) col++;
        d += `M${start + QUIET} ${row + QUIET}h${col - start}v1h${start - col}z`;
      }
    }
    return { total: count + QUIET * 2, path: d };
  }, [value]);

  return (
    <svg
      role="img"
      aria-label="카카오페이 송금 QR 코드"
      viewBox={`0 0 ${total} ${total}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className="block rounded-[14px] border-2 border-line"
    >
      <rect width={total} height={total} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}

/**
 * D-368 — 후원 창의 본문. `SupportDialog` 가 창을 열 때 받는 조각이다(QR 부품을 메인 번들에 싣지 않는다).
 *
 * - PC: 링크로 그린 QR 을 크게 + "휴대폰 카메라로 찍으면…". PC 에서 링크를 열면 카카오페이 안내만 뜨므로 링크는 작은 글자로만 둔다.
 * - 휴대폰: QR 없이 [카카오페이로 보내기]가 맨 위(누르면 고맙다는 토스트).
 */
export function SupportBody() {
  const desktop = isDesktopPointer();

  return (
    <div data-testid="support-body" data-device={desktop ? 'desktop' : 'mobile'} className="flex flex-col gap-3.5">
      {desktop ? (
        <div className="flex flex-col items-center gap-2.5">
          <SupportQr value={KAKAOPAY_SUPPORT_URL} size={232} />
          <p className="m-0 break-keep text-center text-[15px] font-bold leading-snug">
            휴대폰 카메라로 찍으면 카카오페이 송금 화면이 열려요
          </p>
        </div>
      ) : (
        <Button asChild variant="pop" className="h-12 w-full text-lg no-underline">
          <a
            href={KAKAOPAY_SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => showToast(SUPPORT_THANKS)}
          >
            카카오페이로 보내기
          </a>
        </Button>
      )}

      <p className="m-0 break-keep text-center text-[13.5px] font-medium leading-snug text-muted-foreground">
        금액은 보내는 분이 정해요 · 커피 한 잔 3,000원이면 충분해요
      </p>

      {desktop && (
        <p className="m-0 text-center text-[13px] text-muted-foreground">
          <a
            href={KAKAOPAY_SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center font-bold text-muted-foreground underline underline-offset-[3px]"
          >
            휴대폰이라면 링크로 열기
          </a>
        </p>
      )}
    </div>
  );
}
