import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

/**
 * Phase 20a (D-76) — shadcn/ui 기반.
 * - preflight 비활성: 기존 손제작 `styles.css`(전역 button/input/a reset,
 *   GameTable 등)와의 충돌/회귀 방지. shadcn 컴포넌트가 기대하는 최소 base
 *   (box-sizing/border)는 `src/styles/tailwind.css` 에서 .app-shell 스코프로 주입.
 * - darkMode:'class' — `<html>.dark` 토글(themeStore).
 * - 색상은 shadcn slate CSS variables(`src/styles/theme.css`)에 매핑.
 */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        // D-361 — 앱 화면 "캐주얼 팝" 팔레트(styles/app-pop.css). 게임판에는 쓰지 않는다.
        line: 'hsl(var(--line))',
        drop: 'hsl(var(--drop))',
        rule: 'hsl(var(--rule))',
        row: 'hsl(var(--row))',
        tile: 'hsl(var(--tile))',
        pastel: 'hsl(var(--pastel))',
        pop: {
          DEFAULT: 'hsl(var(--pop))',
          foreground: 'hsl(var(--pop-foreground))',
        },
        sel: {
          DEFAULT: 'hsl(var(--sel))',
          foreground: 'hsl(var(--sel-foreground))',
        },
        medal: {
          gold: 'hsl(var(--medal-gold))',
          silver: 'hsl(var(--medal-silver))',
          bronze: 'hsl(var(--medal-bronze))',
          foreground: 'hsl(var(--medal-foreground))',
        },
      },
      // D-361 — 제목·버튼 글자만(본문은 그대로). `font-synthesis` 는 app-pop.css 의 `.font-display`.
      fontFamily: {
        display: ['Jua', 'system-ui', 'sans-serif'],
      },
      // D-361 — 아래로 떨어지는 단색 그림자(흐림 없음). 링 변수와 합쳐지는 tailwind 그림자라 포커스 링과 같이 그려진다.
      // 이름을 위 색 이름(pop·drop 등)과 겹치지 말 것 — `shadow-<색>` 은 그림자 색 유틸이라 같은 클래스가 둘 생겨 색 쪽이 이긴다.
      boxShadow: {
        'lift-sm': '0 3px 0 hsl(var(--drop))',
        lift: '0 4px 0 hsl(var(--drop))',
        'lift-lg': '0 5px 0 hsl(var(--drop))',
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
      },
    },
  },
  plugins: [animate],
} satisfies Config;
