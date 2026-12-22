import { useEffect } from 'react';
import type { YutCard as CardId, YutCardGroup, YutTurnView } from '@/types/yutmadang';
import { CARD_INFO, GROUP_LABEL, TIMING_LABEL } from './yutMadangData';
import { CardEmblem, GROUP_KEY } from './yutMadangArt';

/**
 * 카드 한 장 — 갈래 색 띠 + 문양, 이름 + 갈래(D-379 — 앞면은 이것만). `detail` 이면 쓰는 때·설명까지(시작·복 칸 고르기처럼 견줘 골라야 하는 곳).
 * 누를 수 있을 때만 버튼.
 *
 * <p>`ready`(D-383) — 지금 쓸 수 있는 내 카드: 안쪽 빛(`ym-card-ready` 의 겹침 층 투명도). 흔들림·바깥 빛 맥박·[쓰기]는 손의 칸
 * {@link YutHandCard} 가 맡는다(D-385 — "지금!" 표는 [쓰기] 버튼이 대신한다). `hasUse` 면 오른쪽에 [쓰기] 자리를 비운다.
 */
export function YutCardFace({
  card,
  usable = false,
  active = false,
  onPick,
  small = false,
  detail = false,
  ready = false,
  hasUse = false,
}: {
  card: CardId;
  usable?: boolean;
  active?: boolean;
  onPick?: () => void;
  small?: boolean;
  detail?: boolean;
  /** 지금 쓸 수 있음 알림(D-383 — 내 차례의 내 손만). */
  ready?: boolean;
  /** 카드 위에 [쓰기]가 얹혀 있다(D-385 — 오른쪽 자리를 비운다). */
  hasUse?: boolean;
}) {
  const info = CARD_INFO[card];
  const cls = `ym-card ym-card-g-${GROUP_KEY[info.group]} ym-card-${info.group === '역전' ? 'turn' : info.timing.toLowerCase()}${
    usable ? ' ym-card-usable' : ''
  }${active ? ' ym-card-active' : ''}${small ? ' ym-card-small' : ''}${detail ? ' ym-card-detail' : ''}${
    ready ? ' ym-card-ready' : ''
  }${hasUse ? ' ym-card-has-use' : ''}`;
  const body = (
    <>
      <span className="ym-card-art">
        <CardEmblem card={card} />
      </span>
      <span className="ym-card-head">
        <span className="ym-card-name">{info.name}</span>
        <span className="ym-card-meta">
          <span className="ym-card-group">{info.group}</span>
          {detail && <span className="ym-card-timing">{TIMING_LABEL[info.timing]}</span>}
        </span>
      </span>
      {detail && <span className="ym-card-text">{info.text}</span>}
    </>
  );
  if (onPick) {
    return (
      <button type="button" className={cls} onClick={onPick} aria-pressed={active}>
        {body}
      </button>
    );
  }
  return <div className={cls}>{body}</div>;
}

/**
 * 내 손의 카드 한 칸(D-385) — 카드 몸통(누르면 설명 창)과, 지금 쓸 수 있으면 카드 위 오른쪽의 큰 [쓰기](누르면 설명 창 없이 바로 —
 * 보내는 길은 게임판의 `pickCard` 하나). 쓸 수 있게 되는 순간 칸 전체가 한 번 크게 흔들리고(`ym-card-wiggle` — 클래스가 붙을 때 한 번)
 * 칸 테두리 빛이 맥박친다(`ym-hand-ready` 의 겹침 층 투명도). 보내고 기다리는 동안(`usable` 꺼짐)에는 [쓰기]가 흐려지기만 한다(자리 유지).
 */
export function YutHandCard({
  card,
  usable,
  ready,
  active,
  onOpen,
  onUse,
}: {
  card: CardId;
  usable: boolean;
  ready: boolean;
  active: boolean;
  onOpen: () => void;
  onUse: () => void;
}) {
  const info = CARD_INFO[card];
  const showUse = ready && info.timing !== 'HELD';
  return (
    <div className={`ym-hand-cell${ready ? ' ym-hand-ready ym-card-wiggle' : ''}`}>
      <YutCardFace card={card} usable={usable} ready={ready} active={active} hasUse={showUse} onPick={onOpen} />
      {showUse && (
        <button
          type="button"
          className="ym-card-use"
          aria-disabled={!usable || undefined}
          title={`${info.name} 바로 쓰기`}
          onClick={onUse}
        >
          쓰기
        </button>
      )}
    </div>
  );
}

/**
 * 대상 고르기·카드 들기 동안 카드 줄 자리에 덮이는 안내 띠의 글(D-385). 대상이 무엇인지 한 줄로 — 대상 목록은 서버가 준 값.
 * `first`(널뛰기)·`picked`(들고 있는 카드로 말을 골랐나)에 따라 다음에 누를 것을 말한다.
 */
export function cardGuideText(card: CardId, { first = null, picked = false }: { first?: number | null; picked?: boolean } = {}): string {
  const name = CARD_INFO[card].name;
  if (CARD_INFO[card].timing === 'MOVE') return picked ? `${name} — 빛나는 갈 곳을 누르세요` : `${name} — 함께 옮길 말을 누르세요`;
  if (card === 'NEOLTTWIGI') return first === null ? '널뛰기 — 자리를 바꿀 내 말뭉치를 누르세요' : '널뛰기 — 자리를 바꿀 상대 말뭉치를 누르세요';
  return `${name} — ${TARGET_GUIDE[card] ?? '대상을 누르세요'}`;
}

const TARGET_GUIDE: Partial<Record<CardId, string>> = {
  JULDARIGI: '당길 상대 말을 누르세요',
  JANGSEUNG: '장승을 세울 칸을 누르세요',
  KKACHI: '이름표의 [까치 소식 보내기]를 누르세요',
  BUJEOK: '지킬 내 말을 누르세요',
  SUMBAKKOKJIL: '숨길 내 말을 누르세요',
  GOSSAUM: '겨룰 내 말을 누르세요',
};

/** 쓰는 때별 안내(D-379 — 설명 창의 [쓰기]가 꺼진 까닭). */
const TIMING_HINT: Record<(typeof CARD_INFO)[CardId]['timing'], string> = {
  PRE: '내 차례에 던지기 전에 써요',
  POST: '내 차례에 다 던진 뒤, 말을 옮기기 전에 써요',
  MOVE: '내 차례에 다 던진 뒤 말을 옮길 때 붙여 써요',
  HELD: '들고만 있으면 내 말이 잡힐 때 저절로 쓰여요',
};

/**
 * 지금 [쓰기]를 못 누르는 까닭 한 줄 — null 이면 쓸 수 있다. 쓸 수 있는지는 서버가 보낸 값(`usable` — `CARD_OPTIONS`)만 믿고,
 * 이 함수는 왜 꺼졌는지를 말로 풀 뿐이다(판정을 새로 하지 않는다).
 */
export function cardBlockReason(
  card: CardId,
  { usable, myTurn, canAct, turn }: { usable: boolean; myTurn: boolean; canAct: boolean; turn: YutTurnView | null },
): string | null {
  if (usable) return null;
  const timing = CARD_INFO[card].timing;
  if (timing === 'HELD' || !myTurn || !turn) return TIMING_HINT[timing];
  if (!canAct) return '보내는 중이에요 — 잠시 뒤에 다시 눌러 주세요';
  if (turn.cardUsed) return '카드는 한 차례에 한 장 — 이번 차례엔 이미 썼어요';
  if (turn.bokPending || turn.throwChoice.length > 0) return '고르기를 먼저 끝내 주세요';
  const inWindow = timing === 'PRE' ? turn.thrown === 0 : turn.throwsLeft === 0 && turn.afterThrowWindow;
  if (!inWindow) return TIMING_HINT[timing];
  return timing === 'MOVE' ? '이 카드를 붙여 갈 수 있는 곳이 없어요' : '지금은 이 카드를 쓸 대상이 없어요';
}

/**
 * 카드 설명 창(D-379) — 내 손의 카드를 누르면 뜬다. 이름·갈래·쓰는 때·설명 전문 + [쓰기](꺼졌으면 까닭 한 줄).
 * 닫기는 [×]·바깥 누르기·Esc. 실수로 쓰지 않게 — 카드를 누르는 것만으로는 아무 액션도 보내지 않는다.
 */
export function YutCardDetail({
  card,
  blockReason,
  onUse,
  onClose,
}: {
  card: CardId;
  blockReason: string | null;
  onUse: () => void;
  onClose: () => void;
}) {
  const info = CARD_INFO[card];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="ym-card-sheet-backdrop" data-testid="ym-card-backdrop" onClick={onClose}>
      <div
        className={`ym-card-sheet ym-card-g-${GROUP_KEY[info.group]}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${info.name} 카드`}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="ym-card-sheet-close" aria-label="닫기" onClick={onClose}>
          ×
        </button>
        <div className="ym-card-sheet-head">
          <span className="ym-card-art">
            <CardEmblem card={card} />
          </span>
          <span className="ym-card-head">
            <span className="ym-card-sheet-name">{info.name}</span>
            <span className="ym-card-meta">
              <span className="ym-card-group">{info.group}</span>
              <span className="ym-card-timing">{TIMING_LABEL[info.timing]}</span>
            </span>
          </span>
        </div>
        <p className="ym-card-sheet-text">{info.text}</p>
        {info.timing !== 'HELD' && (
          <button type="button" className="ym-primary ym-card-sheet-use" disabled={blockReason !== null} onClick={onUse}>
            쓰기
          </button>
        )}
        {blockReason && <p className="ym-card-sheet-why">{blockReason}</p>}
      </div>
    </div>
  );
}

/** 손 칸 수 — 손은 2장까지(룰 §6). 내 손은 늘 이만큼 칸을 그린다(D-370 — 빈 칸은 자리표시). */
export const HAND_SLOTS = 2;

/** 내 손의 빈 칸 — 카드 칸과 같은 크기. 손이 비었으면 첫 칸에 받는 곳을 알려 준다. */
export function YutCardSlot({ hint }: { hint?: string }) {
  return (
    <div className="ym-card-slot" aria-hidden={hint ? undefined : true}>
      {hint ?? '빈 자리'}
    </div>
  );
}

/**
 * 좌석 이름표의 손 — 장마다 뒷면에 갈래 색 + 갈래 글자(D-379, 이름은 비공개). 갈래를 모르면(구 서버) 무늬 뒷면 장수만.
 */
export function YutCardBacks({ count, groups }: { count: number; groups?: YutCardGroup[] }) {
  const known = groups && groups.length > 0 && groups.length === count ? groups : null;
  const label = known ? `카드 ${count}장 — ${known.map((g) => GROUP_LABEL[g]).join('·')}` : `카드 ${count}장`;
  return (
    <span className="ym-card-backs" role="img" aria-label={label} title={count > 0 ? label : undefined}>
      {known
        ? known.map((g, i) => {
            const name = GROUP_LABEL[g];
            return (
              <span key={i} className={`ym-card-back ym-card-back-g ym-card-g-${GROUP_KEY[name]}`} aria-hidden="true">
                {name}
              </span>
            );
          })
        : Array.from({ length: count }, (_, i) => <span key={i} className="ym-card-back" aria-hidden="true" />)}
    </span>
  );
}
