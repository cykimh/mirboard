import { useState, type ReactNode, type Ref } from 'react';
import { MATCH_END_BACK, MATCH_END_EXIT } from './matchEnd';
import { useMatchEndSheetHeight } from './matchEndSheet';

/**
 * D-375 — 판 끝 결과 카드의 공용 틀(B2 — 2px 선·떨어지는 그림자·Jua 제목, `28-game-surface.css` 의 `.game-end`). 제목 문구는 게임이
 * D-336 공용 표(`matchEndTitle` — 혼자 판은 게임이 정한다)로 넘기고, 버튼 이름은 여기서 공용 값("대기실로"/"나가기")으로 고정한다.
 * 안쪽 순위·점수 줄은 `children`, 카드 바탕·글자·강조색은 게임 클래스(`className`)가 `--game-end-*` 변수로 정한다 — 카드 틀·제목 글꼴·
 * 버튼 꼴을 게임마다 다시 만들지 말 것. 판 그림(게임별 테마)은 카드 밖이라 그대로다.
 *
 * D-384 — 카드는 게임판 흐름 속이 아니라 **화면 아래 고정 시트**다(28 `.game-end` — 휴대폰 가로 꽉·넓은 화면 가운데 최대 폭, 높이 60dvh 를
 * 넘으면 시트 안 스크롤). 맨 위 손잡이(`.game-end-grip`)를 누르면 접혀 제목 + 버튼 한 줄만 남고(그림·까닭·안쪽·after 는 그리지 않는다)
 * 판이 보인다. 시트 높이는 `--game-end-sheet-h`(`matchEndSheet`)로 알려 레이팅 카드가 바로 위에 쌓인다. 게임은 자리·등장을 정하지 않는다.
 */
export interface MatchEndCardProps {
  /** 제목 — 보통 `matchEndTitle(view)`. */
  title: ReactNode;
  /** 제목 아래 한 줄(끝난 까닭 등). */
  reason?: ReactNode;
  /** 순위·점수 줄 등 게임이 그리는 안쪽. 끝난 까닭 아래, 버튼 위. */
  children?: ReactNode;
  /** 제목 위 그림(오목 현판 돌 등). */
  art?: ReactNode;
  /** 게임 클래스 — 바탕·강조색(`--game-end-bg`·`--game-end-fg`·`--game-end-accent` …)을 정한다. 자리는 공용 시트(D-384). */
  className?: string;
  /** 제목에 덧붙일 게임 클래스(연출·강조색 — 글꼴·크기는 공용 틀이 정한다). */
  titleClassName?: string;
  /** D-153 — 판이 끝나 대기실로 돌아왔다. [대기실로](주 버튼). */
  onBackToRoom?: () => void;
  /** [나가기] — [대기실로]가 있으면 보조, 없으면 주 버튼. */
  onExit?: () => void;
  /** 버튼 줄 뒤쪽에 덧붙일 게임 버튼(오목 "수 번호 보기" 등) — `.game-btn` 을 쓸 것. */
  extraActions?: ReactNode;
  /** 버튼 줄 **아래**에 둘 긴 내용(낱말 온도 "낱말 돌아보기" — 버튼이 휴대폰 첫 화면 밖으로 밀리지 않게). */
  after?: ReactNode;
  ariaLabel?: string;
  role?: string;
  cardRef?: Ref<HTMLElement>;
}

export function MatchEndCard({
  title,
  reason,
  children,
  art,
  className,
  titleClassName,
  onBackToRoom,
  onExit,
  extraActions,
  after,
  ariaLabel = '판 결과',
  role,
  cardRef,
}: MatchEndCardProps) {
  const hasActions = Boolean(onBackToRoom || onExit || extraActions);
  const [folded, setFolded] = useState(false);
  const sheetRef = useMatchEndSheetHeight(cardRef);
  return (
    <section
      ref={sheetRef}
      className={`game-end${folded ? ' game-end-folded' : ''}${className ? ` ${className}` : ''}`}
      aria-label={ariaLabel}
      role={role}
    >
      <button
        type="button"
        className="game-end-grip"
        aria-expanded={!folded}
        aria-label={folded ? '결과 펼치기' : '결과 접기'}
        onClick={() => setFolded((f) => !f)}
      >
        <span className="game-end-grip-bar" aria-hidden="true" />
      </button>
      {!folded && art}
      <h2 className={`game-end-title${titleClassName ? ` ${titleClassName}` : ''}`}>{title}</h2>
      {!folded && reason != null && reason !== false && <p className="game-end-reason">{reason}</p>}
      {!folded && children}
      {hasActions && (
        <div className="game-end-actions">
          {onBackToRoom && (
            <button type="button" className="game-btn game-btn-primary" onClick={onBackToRoom}>
              {MATCH_END_BACK}
            </button>
          )}
          {onExit && (
            <button type="button" className={onBackToRoom ? 'game-btn' : 'game-btn game-btn-primary'} onClick={onExit}>
              {MATCH_END_EXIT}
            </button>
          )}
          {extraActions}
        </div>
      )}
      {!folded && after}
    </section>
  );
}

/**
 * D-375 — 결과 없이 끝난 방(방장 강제 종료·결과 도착 직전의 찰나 — D-240)의 안내. 결과 카드와 같은 틀·버튼이고 [나가기] 하나뿐이다.
 * `className` 은 그 게임 결과 카드의 클래스(색 변수)를 넘긴다. D-384 — 같은 아래 시트(한 줄뿐이라 접기 손잡이는 없다).
 */
export function GameEndedNote({ className, onExit }: { className?: string; onExit?: () => void }) {
  const sheetRef = useMatchEndSheetHeight<HTMLElement>();
  return (
    <section ref={sheetRef} className={`game-end game-end-note${className ? ` ${className}` : ''}`} aria-label="게임 종료">
      <p className="game-end-reason">게임이 종료되었습니다.</p>
      {onExit && (
        <div className="game-end-actions">
          <button type="button" className="game-btn game-btn-primary" onClick={onExit}>
            {MATCH_END_EXIT}
          </button>
        </div>
      )}
    </section>
  );
}
