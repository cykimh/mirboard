/// <reference types="vitest" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// @types/node 없이 읽는다(설정 파일만 Node 에서 돈다).
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const DEV_API = env.MIRBOARD_DEV_API ?? 'http://localhost:8080';

/**
 * D-361 — @fontsource 글꼴 CSS(Jua)에서 예비 형식(woff)을 걷고 woff2 만 남긴다. 앱 화면 꼴(styles/app-pop.css 의 :has)을 입는
 * 브라우저는 모두 woff2 를 읽으므로 woff 는 받을 일이 없고, 남기면 dist(서버 jar)에 조각마다 파일만 는다(87개, 약 1MB).
 * Vite 가 url() 을 자산으로 바꾸기 전에 고쳐야 해서 'pre'.
 */
function fontsourceWoff2Only(): Plugin {
  return {
    name: 'mirboard:fontsource-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!/[\\/]@fontsource[\\/][^?]+\.css(\?|$)/.test(id)) return null;
      return { code: code.replace(/,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g, ''), map: null };
    },
  };
}

export default defineConfig({
  plugins: [react(), fontsourceWoff2Only()],
  resolve: {
    alias: {
      '@': '/src',
    },
  },
  build: {
    // D-361 — 글꼴(Jua 조각)은 작아도 CSS 에 base64 로 끼워 넣지 않는다. 기본값(4KB 미만 자산은 끼워 넣음)이면 조각 19개가 CSS 에
    // 실려 gzip 이 두 배가 된다. 따로 둔 파일은 그 글자가 쓰일 때만 받는다(unicode-range). 나머지 자산은 Vite 기본 규칙(undefined).
    assetsInlineLimit: (file: string) => (/\.woff2?$/.test(file) ? false : undefined),
    rollupOptions: {
      output: {
        // 자주 안 바뀌는 라이브러리를 따로 떼어 배포마다 다시 받지 않게(브라우저 캐시). 게임판은 pages/gameTables 의 지연 로딩이 나눈다.
        manualChunks(id) {
          if (id.indexOf('node_modules') < 0) return undefined;
          if (/[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return 'react';
          if (/[\\/]node_modules[\\/](@stomp|sockjs-client)[\\/]/.test(id)) return 'stomp';
          // 나머지는 쓰는 곳을 따라간다 — 한데 모으면 티츄 게임판만 쓰는 끌어 놓기(@dnd-kit)까지 첫 화면에 섞인다.
          return undefined;
        },
      },
    },
  },
  server: {
    // 로컬에서 여러 작업 세션이 동시에 띄울 때 포트를 나눈다 — VITE_PORT·MIRBOARD_DEV_API(CONTRIBUTING.md).
    port: Number(env.VITE_PORT ?? 5173),
    proxy: {
      '/api': DEV_API,
      // 아바타 조회는 비-/api 공개 경로(D-80) — dev 에서도 백엔드로 프록시해야 표시됨.
      '/avatars': DEV_API,
      // 게임 음성 클립 재생도 비-/api 공개 경로(D-265).
      '/sounds': DEV_API,
      // 시그니처 사운드 재생도 비-/api 공개 경로(D-388).
      '/voices': DEV_API,
      '/ws': {
        target: DEV_API,
        ws: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
  },
});
