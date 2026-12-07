import type { ReactNode, Ref } from 'react';
import { MATCH_END_BACK, MATCH_END_EXIT } from './matchEnd';

/**
 * D-375 — 판 끝 결과 카드의 공용 틀(B2 — 2px 선·떨어지는 그림자·Jua 제목, `28-game-surface.css` 의 `.game-end`). 제목 문구는 게임이
 * D-336 공용 표(`matchEndTitle` — 혼자 판은 게임이 정한다)로 넘기고, 버튼 이름은 여기서 공용 값("대기실로"/"나가기")으로 고정한다.
 * 안쪽 순위·점수 줄은 `children`, 카드 바탕·글자·강조색은 게임 클래스(`className`)가 `--game-end-*` 변수로 정한다 — 카드 틀·제목 글꼴·
 * 버튼 꼴을 게임마다 다시 만들지 말 것. 판 그림(게임별 테마)은 카드 밖이라 그대로다.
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
  /** 게임 클래스 — 자리·바탕·강조색(`--game-end-bg`·`--game-end-fg`·`--game-end-accent` …)을 정한다. */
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
  return (
    <section ref={cardRef} className={`game-end${className ? ` ${className}` : ''}`} aria-label={ariaLabel} role={role}>
      {art}
      <h2 className={`game-end-title${titleClassName ? ` ${titleClassName}` : ''}`}>{title}</h2>
      {reason != null && reason !== false && <p className="game-end-reason">{reason}</p>}
      {children}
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
      {after}
    </section>
  );
}

/**
 * D-375 — 결과 없이 끝난 방(방장 강제 종료·결과 도착 직전의 찰나 — D-240)의 안내. 결과 카드와 같은 틀·버튼이고 [나가기] 하나뿐이다.
 * `className` 은 그 게임 결과 카드의 클래스(색 변수)를 넘긴다.
 */
export function GameEndedNote({ className, onExit }: { className?: string; onExit?: () => void }) {
  return (
    <section className={`game-end game-end-note${className ? ` ${className}` : ''}`} aria-label="게임 종료">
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
