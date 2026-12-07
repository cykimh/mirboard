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
      <button type="button" className={cls} onClick={onPick} aria-pressed={active} aria-disabled={!usable}>
        {body}
      </button>
    );
  }
  return <div className={cls}>{body}</div>;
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
