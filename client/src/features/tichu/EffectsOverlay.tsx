import { useEffect } from 'react';
import { useEffectStore } from './effectStore';
import { LacquerEffect } from './LacquerEffects';
import { lacquerTheme } from './tichuTheme';

/**
 * Phase 8G — 화면 전역 이펙트 오버레이. effectStore.active 가 셋팅되면 CSS
 * 애니메이션을 잠깐 노출 후 자동 clear. 소리는 여기서 내지 않는다(D-394 — `tichuSfx` 가 이벤트에서).
 *
 * BOMB → 빨강 플래시 + 폭발 SVG.
 * STRAIGHT_FLUSH_BOMB → 보라 + 별 trail.
 */
export function EffectsOverlay() {
  const active = useEffectStore((s) => s.active);
  const clear = useEffectStore((s) => s.clear);

  useEffect(() => {
    if (!active) return;
    const remaining = Math.max(0, active.expiresAt - Date.now());
    const id = window.setTimeout(clear, remaining);
    return () => window.clearTimeout(id);
  }, [active, clear]);

  if (!active) return null;

  // D-241 — 옻칠 테마는 그림만 바꾼다(노출 시간·해제는 위 그대로).
  if (lacquerTheme) return <LacquerEffect key={active.id} effect={active} />;

  // 내 차례 — 작은 비차단 펄스 배지(화면 가운데, #5). 매 차례라 가볍게.
  // 중앙 정렬은 flex 래퍼로 하고 pop 애니(transform:scale)는 안쪽 요소에만 — 같은
  // 요소에 translate 중앙정렬 + scale 애니를 같이 주면 애니 transform 이 translate 를
  // 덮어써서 중앙에서 벗어난다(다른 이펙트 분기와 동일한 래퍼 패턴).
  if (active.kind === 'MY_TURN') {
    return (
      <div
        key={active.id}
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            padding: '12px 30px',
            borderRadius: 999,
            background: 'rgba(255, 193, 7, 0.95)',
            color: '#1a1a1f',
            fontSize: 24,
            fontWeight: 900,
            letterSpacing: 0.5,
            boxShadow: '0 0 32px 6px rgba(255, 193, 7, 0.6)',
            animation: 'mirboard-fx-pop 1.3s ease-out forwards',
          }}
        >
          🎯 내 차례!
        </div>
      </div>
    );
  }

  // 판 끝 축하(이긴 쪽·관전자) — 결과 카드 제목이 승패를 말하므로 글 없이 트로피만(D-394).
  if (active.kind === 'MATCH_VICTORY') {
    return (
      <div
        key={active.id}
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'center',
          paddingTop: '18vh',
          background: 'radial-gradient(ellipse at center, rgba(240,192,0,0.18) 0%, rgba(0,0,0,0) 60%)',
        }}
      >
        <div
          style={{
            fontSize: 96,
            lineHeight: 1,
            animation: 'mirboard-fx-pop 3.5s ease-out forwards',
            filter: 'drop-shadow(0 0 24px rgba(255,200,0,0.8))',
          }}
        >
          🏆
        </div>
      </div>
    );
  }

  // Phase 15(#4) — 티츄/그랜드 선언: 중앙 대형 배너 (폭발 SVG 없이 골드 펄스).
  if (active.kind === 'TICHU_DECLARED') {
    return (
      <div
        key={active.id}
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            padding: '24px 48px',
            borderRadius: 16,
            background: 'rgba(240, 192, 0, 0.92)',
            color: '#1a1a1f',
            fontSize: 44,
            fontWeight: 900,
            letterSpacing: 1,
            textAlign: 'center',
            boxShadow: '0 0 40px 8px rgba(255, 200, 0, 0.7)',
            animation: 'mirboard-fx-pop 2s ease-out forwards',
          }}
        >
          {active.text ?? '티츄!'}
        </div>
      </div>
    );
  }

  const isStraightFlush = active.kind === 'STRAIGHT_FLUSH_BOMB';
  const flashColor = isStraightFlush ? 'rgba(180, 80, 255, 0.4)' : 'rgba(255, 60, 60, 0.45)';
  const label = isStraightFlush ? 'STRAIGHT FLUSH BOMB!' : 'BOMB!';

  return (
    <div
      key={active.id}
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: flashColor,
        animation: 'mirboard-fx-flash 1.8s ease-out forwards',
      }}
    >
      <svg
        width="320"
        height="320"
        viewBox="0 0 320 320"
        style={{ animation: 'mirboard-fx-burst 1.8s ease-out forwards' }}
      >
        {/* 폭발 spike — 12개 방사형 라인 */}
        {Array.from({ length: 12 }).map((_, i) => {
          const angle = (i * 30) * (Math.PI / 180);
          const x = 160 + Math.cos(angle) * 140;
          const y = 160 + Math.sin(angle) * 140;
          return (
            <line
              key={i}
              x1="160"
              y1="160"
              x2={x}
              y2={y}
              stroke={isStraightFlush ? '#cf6bff' : '#ffd23f'}
              strokeWidth="6"
              strokeLinecap="round"
            />
          );
        })}
        <circle
          cx="160"
          cy="160"
          r="60"
          fill={isStraightFlush ? '#cf6bff' : '#ff6b3f'}
          opacity="0.9"
        />
      </svg>
      <div
        style={{
          position: 'absolute',
          fontSize: 48,
          fontWeight: 900,
          color: '#fff',
          textShadow: '0 0 12px rgba(0,0,0,0.8)',
          letterSpacing: 2,
          animation: 'mirboard-fx-pop 1.8s ease-out forwards',
        }}
      >
        {label}
      </div>
    </div>
  );
}
