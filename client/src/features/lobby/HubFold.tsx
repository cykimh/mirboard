import {
  useCallback,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * D-366 — 메인(휴대폰)의 칸 접기. "열린 방"·게임 묶음 제목을 누르면 그 칸의 몸통이 위로 말려 접힌다.
 *
 * - 넓은 화면(1024px 이상 — 메인이 두 단이 되는 `lg`)에서는 접지 않는다: 제목은 그냥 제목이고 몸통은 늘 보인다(휴대폰에서
 *   접어 둔 칸도 편다).
 * - 접은 칸은 이 브라우저에 기억한다(`localStorage` {@link HUB_FOLD_KEY} — 화면 편의라 서버로 보내지 않고, 못 읽거나 못 쓰면
 *   기억만 못 한다).
 * - 제목 줄 전체가 누르는 곳이다: 제목 버튼의 `::after` 가 제목 줄(`relative`, 휴대폰 높이 40px 이상)을 덮는다. 줄 안의
 *   다른 버튼([새 방 만들기])은 `relative z-[1]` 로 그 위에 둔다.
 * - 말림은 styles/app-pop.css 의 `.hub-fold`(격자 행 1fr → 0fr + 접힌 뒤 `visibility: hidden` 이라 접힌 칸은 키보드·보조기기에서
 *   빠진다). 동작 줄이기·연출 끄기면 17 의 `.hub-fold` 블록이 전환을 끈다(바로 접힌다).
 */
export const HUB_FOLD_KEY = "mirboard.hub.folded";
/** 메인이 두 단이 되는 폭(tailwind `lg`) — 이 폭부터는 접지 않는다. */
export const WIDE_HUB_QUERY = "(min-width: 1024px)";

function readFolded(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(HUB_FOLD_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, v]) => v === true),
    ) as Record<string, boolean>;
  } catch {
    return {};
  }
}

function writeFolded(folded: Record<string, boolean>) {
  try {
    localStorage.setItem(HUB_FOLD_KEY, JSON.stringify(folded));
  } catch {
    // 기억만 못 한다.
  }
}

function subscribeWide(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const mql = window.matchMedia(WIDE_HUB_QUERY);
  mql.addEventListener?.("change", onChange);
  return () => mql.removeEventListener?.("change", onChange);
}

function wideNow(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia(WIDE_HUB_QUERY).matches
  );
}

/** 넓은 화면(두 단)인가 — 폭이 바뀌면 다시 그린다. `matchMedia` 가 없으면(테스트 등) 휴대폰으로 본다. */
export function useWideHub(): boolean {
  return useSyncExternalStore(subscribeWide, wideNow, () => false);
}

export interface HubFold {
  /** 접을 수 있는 화면인가(휴대폰). */
  foldable: boolean;
  /** 이 칸이 지금 접혀 있나 — 넓은 화면에서는 늘 false. */
  isFolded: (key: string) => boolean;
  toggle: (key: string) => void;
}

export function useHubFold(): HubFold {
  const wide = useWideHub();
  const [folded, setFolded] = useState<Record<string, boolean>>(readFolded);
  const toggle = useCallback((key: string) => {
    setFolded((prev) => {
      const next = { ...prev };
      if (next[key]) delete next[key];
      else next[key] = true;
      writeFolded(next);
      return next;
    });
  }, []);
  const isFolded = useCallback(
    (key: string) => !wide && !!folded[key],
    [wide, folded],
  );
  return { foldable: !wide, isFolded, toggle };
}

const foldBodyId = (key: string) => `hub-fold-${key}`;

/**
 * 칸 제목. 휴대폰이면 제목 글자를 누르는 버튼으로 감싼다(이름 = 제목, `aria-expanded`). 넓은 화면이면 그냥 제목.
 * 부르는 쪽의 제목 줄은 `relative` 여야 한다(누르는 곳이 줄 전체로 늘어난다).
 */
export function FoldTitle({
  fold,
  foldKey,
  id,
  className,
  children,
}: {
  fold: HubFold;
  foldKey: string;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <h2 id={id} className={className}>
      {fold.foldable ? (
        <button
          type="button"
          aria-expanded={!fold.isFolded(foldKey)}
          aria-controls={foldBodyId(foldKey)}
          onClick={() => fold.toggle(foldKey)}
          className={cn(
            "m-0 cursor-pointer appearance-none rounded-md border-0 bg-transparent p-0 text-left [color:inherit] [font:inherit]",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            "after:absolute after:inset-0 after:content-['']",
          )}
        >
          {children}
        </button>
      ) : (
        children
      )}
    </h2>
  );
}

/** 제목 줄 끝의 꺾쇠(장식) — 접히면 오른쪽을 본다. 넓은 화면에는 없다. */
export function FoldChevron({
  fold,
  foldKey,
}: {
  fold: HubFold;
  foldKey: string;
}) {
  if (!fold.foldable) return null;
  return (
    <ChevronDown
      aria-hidden
      strokeWidth={3}
      className={cn(
        "h-5 w-5 shrink-0 text-foreground",
        fold.isFolded(foldKey) && "-rotate-90",
      )}
    />
  );
}

/** 칸 몸통 — 접히면 위로 말린다. 안쪽 여백(-m-2 p-2)은 카드 그림자·스티커 기울기가 말리는 상자에 잘리지 않게 하는 몫이다. */
export function FoldBody({
  fold,
  foldKey,
  className,
  children,
}: {
  fold: HubFold;
  foldKey: string;
  className?: string;
  children: ReactNode;
}) {
  const folded = fold.isFolded(foldKey);
  return (
    <div
      id={foldBodyId(foldKey)}
      data-fold={foldKey}
      data-folded={folded ? "" : undefined}
      className="hub-fold"
    >
      <div className="hub-fold-inner">
        <div className={className}>{children}</div>
      </div>
    </div>
  );
}
