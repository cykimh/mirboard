import type { YutCard as CardId } from '@/types/yutmadang';
import { CARD_INFO, CARD_TIER, TIMING_LABEL } from './yutMadangData';
import { CardEmblem, GROUP_KEY } from './yutMadangArt';

/** 카드 한 장 — 갈래 색 띠 + 문양, 이름·계급 딱지(테두리 색도 계급, D-373)·쓰는 때·한 줄 설명. 누를 수 있을 때만 버튼. */
export function YutCardFace({
  card,
  usable = false,
  active = false,
  onPick,
  small = false,
}: {
  card: CardId;
  usable?: boolean;
  active?: boolean;
  onPick?: () => void;
  small?: boolean;
}) {
  const info = CARD_INFO[card];
  const tier = CARD_TIER[card];
  const cls = `ym-card ym-tier-${tier.toLowerCase()} ym-card-g-${GROUP_KEY[info.group]} ym-card-${info.group === '역전' ? 'turn' : info.timing.toLowerCase()}${
    usable ? ' ym-card-usable' : ''
  }${active ? ' ym-card-active' : ''}${small ? ' ym-card-small' : ''}`;
  const body = (
    <>
      <span className="ym-card-art">
        <CardEmblem card={card} />
      </span>
      <span className="ym-card-head">
        <span className="ym-card-name">
          {info.name}
          <span className="ym-card-tier" title={`계급 ${tier}`}>
            {tier}
          </span>
        </span>
        <span className="ym-card-meta">
          <span className="ym-card-group">{info.group}</span>
          <span className="ym-card-timing">{TIMING_LABEL[info.timing]}</span>
        </span>
      </span>
      {!small && <span className="ym-card-text">{info.text}</span>}
    </>
  );
  if (onPick) {
    return (
      <button type="button" className={cls} onClick={onPick} aria-pressed={active} aria-disabled={!usable} title={info.text}>
        {body}
      </button>
    );
  }
  return (
    <div className={cls} title={info.text}>
      {body}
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

/** 남의 손 — 뒷면 장수만. */
export function YutCardBacks({ count }: { count: number }) {
  return (
    <span className="ym-card-backs" aria-label={`카드 ${count}장`}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="ym-card-back" aria-hidden="true" />
      ))}
    </span>
  );
}
