import { Bot, Check, X } from 'lucide-react';
import { avatarSrc } from '@/api/avatar';
import type { GameRecord } from '@/api/users';
import { TierBadge } from '@/components/TierBadge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';

interface ParticipantCardProps {
  userId: number;
  username: string;
  host?: boolean;
  bot?: boolean;
  /** 이 방 게임의 전적. `null` 은 한 판도 안 함, `undefined` 는 아직 못 받음(빈칸). 봇은 쓰지 않는다. */
  record?: GameRecord | null;
  /** D-154 — 나와의 상대 전적(이 방 게임). 나·봇·붙어 본 적 없으면 없음. */
  versusMe?: string;
  /** D-161 — 대기실에서 준비했다(표시만 — 시작은 방장). */
  ready?: boolean;
  /**
   * D-290 — 방장에게만: 이 좌석을 비운다(봇은 빼기, 사람은 내보내기 — 확인은 부르는 쪽). 없으면 버튼을 그리지 않는다(방장 자신의 카드·
   * 방장이 아닌 사람의 화면).
   */
  onRemove?: () => void;
  /** 요청 중이면 잠근다. */
  removePending?: boolean;
  /** D-333 — 방금 들어왔다: 카드가 튀어나온다(`fx-pop-in`, 연출 설정을 따른다). */
  fresh?: boolean;
  /**
   * D-362 — 스티커 바탕(파스텔 셋 중 하나, styles/app-pop.css `.room-sticker[data-tone]`). 대기실이 자리 순서로 돌려 준다 — 뜻 없는
   * 꾸밈이라 색으로 무엇을 가르지 않는다. 없으면 흰 카드.
   */
  tone?: 1 | 2 | 3;
}

/** 승·패(탈주가 있으면 덧붙인다) — 프로필·랭킹과 같은 셈. */
export function recordText(r: GameRecord): string {
  return `${r.winCount}승 ${r.loseCount}패${r.desertCount > 0 ? ` · 탈주 ${r.desertCount}` : ''}`;
}

/** D-272 — 방장 띠의 왕관(장식 — 글자 "방장"이 이름이다). */
function CrownIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false" fill="currentColor">
      <path d="M4 9l4 3.5L12 6l4 6.5L20 9l-1.6 9H5.6z" />
    </svg>
  );
}

/**
 * D-146 — 대기실 참가자 한 명. 아바타·이름·봇/준비 표시와 통합 계급(D-305)과 **이 방 게임**의 전적을 보인다. 안 해 본
 * 게임이면 "첫 판". D-174 — 계급 아이콘은 이름 왼쪽.
 *
 * <p>D-290 — 방장 화면에서는 다른 좌석 카드 오른쪽 위에 [✕](봇 빼기 / 사람 내보내기)가 붙는다.
 *
 * <p>D-272 — 휴대폰은 촘촘한 가로 배치(아바타 왼쪽, 오른쪽에 이름 줄 + 표시·전적 줄)이고, **방장 표시는 카드 맨 위 띠**다(이름 아래 배지에서 옮김).
 *
 * <p>D-362 — B2 스티커: 2px 외곽선·떨어지는 그림자·파스텔 바탕(`tone`)·살짝 기울임, 방장 띠는 카드 양옆으로 나오는 리본(카드는 넘침을
 * 자르지 않는다). 넓은 화면(lg)은 세로 카드(큰 아바타 위, 이름·전적 가운데). 꼴은 styles/app-pop.css 의 `.room-sticker`·`.room-ribbon`.
 */
export function ParticipantCard({
  userId,
  username,
  host = false,
  bot = false,
  record,
  versusMe,
  ready = false,
  onRemove,
  removePending = false,
  fresh = false,
  tone,
}: ParticipantCardProps) {
  const played = !!record && record.winCount + record.loseCount > 0;
  return (
    <li
      aria-label={username}
      data-tone={tone}
      className={
        'room-sticker relative flex min-h-24 min-w-0 items-center gap-2 rounded-[20px] border-2 border-line bg-card px-2.5 pb-2.5 text-card-foreground shadow-lift-lg ' +
        'lg:min-h-[236px] lg:flex-col lg:justify-start lg:gap-2 lg:px-3 lg:pb-3.5 lg:pt-[54px] lg:text-center' +
        (host ? ' pt-[38px]' : ' pt-2.5') +
        (fresh ? ' fx-pop-in' : '')
      }
    >
      {/* D-290 — 방장의 [✕]: 봇은 빼기, 사람은 내보내기. 카드 오른쪽 위 모서리의 작은 동그라미로 보이고 누르는 곳은 40×40(D-272) —
          D-362 앱 화면에서는 투명 층으로 44px(app-pop.css `.room-x`). 좁은 가로 카드(lg 아래)는 동그라미가 모서리에 걸터앉아(카드 밖으로
          반쯤) 이름 줄을 가리지 않는다 — 안쪽에 두면 이름 자리를 24px 먹어 다섯 글자 별명도 잘렸다. 넓은 세로 카드는 안쪽 모서리. */}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          disabled={removePending}
          aria-label={bot ? `${username} 빼기` : `${username} 내보내기`}
          title={bot ? '봇 빼기' : '내보내기'}
          className="room-x group absolute -right-3.5 -top-3.5 z-10 flex h-10 w-10 items-center justify-center rounded-none border-0 bg-transparent p-0 hover:bg-transparent focus-visible:outline-none disabled:opacity-50 lg:right-0 lg:top-0"
        >
          <span className="flex h-[26px] w-[26px] items-center justify-center rounded-full border-2 border-line bg-card text-card-foreground group-hover:bg-destructive group-hover:text-destructive-foreground group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2">
            <X aria-hidden className="h-3.5 w-3.5" strokeWidth={3} />
          </span>
        </button>
      )}
      {host && (
        <span
          data-testid="host-strip"
          className="room-ribbon absolute -left-[9px] -right-[9px] top-2 flex h-[26px] items-center justify-center gap-1 rounded-[7px] border-2 border-line font-display text-[15px] leading-none lg:top-3 lg:h-7 lg:text-base"
        >
          <CrownIcon />
          방장
        </span>
      )}
      <Avatar className="h-[42px] w-[42px] shrink-0 border-2 border-line bg-card lg:h-[72px] lg:w-[72px]">
        {!bot && <AvatarImage src={avatarSrc(userId)} alt="" />}
        <AvatarFallback className="bg-card font-display text-[15px] text-card-foreground lg:text-2xl">
          {bot ? (
            <span data-testid="bot-face" className="inline-flex">
              <Bot aria-hidden className="h-[22px] w-[22px] lg:h-9 lg:w-9" strokeWidth={2.2} />
            </span>
          ) : (
            username.slice(0, 2).toUpperCase()
          )}
        </AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 lg:w-full lg:flex-none lg:items-center lg:gap-1.5">
        {/* D-174 — 계급 아이콘은 이름 왼쪽(게임판 좌석과 같은 자리). */}
        <span className="flex min-w-0 max-w-full items-center gap-1.5 lg:justify-center" data-testid="participant-name">
          {!bot && record && <TierBadge tier={record.tier} size={20} />}
          {/* D-362 — 좁은 휴대폰(375 이하)에서 한 줄 말줄임이면 다섯 글자 별명도 두 글자만 남아 두 줄까지 감는다. */}
          <span
            className="line-clamp-2 min-w-0 font-display text-[17px] leading-[1.3] [overflow-wrap:anywhere] lg:text-[22px] lg:leading-[1.25]"
            title={username}
          >
            {username}
          </span>
        </span>
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] font-bold leading-[1.35] lg:justify-center lg:text-sm">
          {bot && (
            // D-361 — 앱 화면의 배지 테두리가 2px(app-pop.css)라 줄 높이 14px 로 카드 높이를 지킨다(D-272).
            <Badge variant="outline" className="bg-card px-2 py-0.5 text-[12.5px] leading-[14px] text-card-foreground">
              봇
            </Badge>
          )}
          {ready && !host && (
            <Badge
              variant="outline"
              // D-361 — 초록 테두리는 중요도로(app-pop.css 의 `.ui-badge` 남색 외곽선이 명시도로 이긴다). D-362 — 파스텔 위에서 초록 글자는
              // 4.5:1 에 못 미쳐 글자는 진한 색, 초록은 테두리와 체크 표시(색만으로 가르지 않게)로.
              className="gap-0.5 !border-emerald-600 bg-card px-1.5 py-0.5 text-[12.5px] leading-[14px] text-card-foreground"
            >
              <Check aria-hidden className="h-3 w-3 text-emerald-700 dark:text-emerald-400" strokeWidth={3.2} />
              준비
            </Badge>
          )}
          {!bot && record !== undefined && (
            <>
              {played && record && <span>{recordText(record)}</span>}
              {/* D-201 — 점수를 겨루는 게임(요트)의 개인 최고 점수. 혼자만 해 본 사람은 이것만 있다. */}
              {record?.bestScore != null && <span>최고 {record.bestScore}점</span>}
              {!played && record?.bestScore == null && <span>첫 판</span>}
            </>
          )}
        </div>
        {versusMe && (
          <span className="truncate text-[13px] font-bold leading-[1.35] lg:max-w-full lg:text-sm">나와 {versusMe}</span>
        )}
      </div>
    </li>
  );
}
