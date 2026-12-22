// 연출·소리·끊김 점검용 빌드 설정(수동 도구, e2e/fxAudit.mjs 와 짝). 제품 소스는 그대로 두고 **빌드할 때만** 계측을 끼운다:
//   게임 스토어·보내기 함수를 window 에 드러내고(자동으로 두는 손), 소리 함수 이름과 울림/버려짐을 기록한다.
//   FX_OUT=/어디든/dist npx vite build -c e2e/fxAudit.vite.mjs
//   FX_OUT=/어디든/dist FX_PORT=5240 FX_API=http://localhost:8231 FX_ORIGIN=http://localhost:5234 npx vite preview -c e2e/fxAudit.vite.mjs
import { fileURLToPath } from 'node:url';
import base from '../vite.config.ts';

const API = process.env.FX_API ?? 'http://localhost:8231';
const ORIGIN = process.env.FX_ORIGIN ?? 'http://localhost:5234';
let hits = {};

const instrument = {
  name: 'fx-audit-instrument',
  enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0];
    if (!file.includes('/src/') || /\.test\./.test(file)) return null;
    let out = code;
    const note = (k) => (hits[k] = (hits[k] ?? 0) + 1);
    const store = /export const (use\w+Store) = create/.exec(code);
    if (store) {
      note('store');
      out += `\n;((window as any).__fxStores ??= {}).${store[1]} = ${store[1]};\n`;
    }
    const sink = /export const (\w+RoomSink): RoomEventSink/.exec(code);
    if (sink) {
      note('sink');
      out += `\n;((window as any).__fxSinks ??= {}).${sink[1]} = ${sink[1]};\n`;
    }
    if (file.endsWith('/ws/useStompRoom.ts')) {
      out = out.replace(/(\n {2}const sendPreview = useCallback\()/, '\n  (window as any).__fxSend = sendAction;$1');
      if (out !== code) note('send');
    }
    if (file.endsWith('/sound/tableSfx.ts')) {
      out = out.replace('export function playTableSfx(', 'function playTableSfxRaw(');
      out += `\nexport function playTableSfx(cue: TableCue, opts: Omit<TableCueCall, 'cue'> = {}): boolean {
  const live = voiceEnds.filter((e: number) => e > Date.now()).length;
  const ok = playTableSfxRaw(cue, opts);
  (window as any).__fxCue?.('table:' + cue, { ...opts, ok, live });
  return ok;
}\n`;
      note('table');
    }
    if (file.endsWith('/sound/useSfx.ts')) {
      out = out.replace(/const (play\w*|startShake) = useCallback\(\s*\(([^)]*)\)(: [^=]+)? => \{/g, (m, n) => {
        note('sfx.' + n);
        return `${m} (window as any).__fxCue?.('sfx:${n}', { ok: !muted });`;
      });
    }
    if (file.endsWith('/sound/voiceClips.ts')) {
      out = out.replace('const { delayMs = 0, force = false } = options;', (m) => { note('voice'); return `${m} (window as any).__fxCue?.('voice:' + key, { delaySec: delayMs / 1000, ok: true });`; });
    }
    if (file.endsWith('/tichu/effectStore.ts')) {
      out = out.replace("trigger: (kind, text, tone, grand) => {", "trigger: (kind, text, tone, grand) => { (window as any).__fxCue?.('fx:' + kind, { text });");
      out = out.replace('pushArenaFx: (fx) => {', "pushArenaFx: (fx) => { (window as any).__fxCue?.('fx:arena.' + fx.kind, {});");
      note('tichuFx');
    }
    return out === code ? null : { code: out, map: null };
  },
  buildEnd() { console.log('[fx-audit] 계측', JSON.stringify(hits)); },
};

const proxyOne = (ws) => ({
  target: API, ws, changeOrigin: false,
  configure(proxy) {
    // 공용 서버의 허용 출처는 정해져 있다 — 이 점검용 화면은 그 가운데 하나로 말한다.
    proxy.on('proxyReq', (r) => r.getHeader('origin') && r.setHeader('origin', ORIGIN));
    proxy.on('proxyReqWs', (r) => r.setHeader('origin', ORIGIN));
  },
});

export default {
  ...base,
  root: fileURLToPath(new URL('..', import.meta.url)),
  plugins: [instrument, ...base.plugins],
  build: { ...base.build, outDir: process.env.FX_OUT, emptyOutDir: true, minify: false, sourcemap: false },
  preview: {
    port: Number(process.env.FX_PORT ?? 5240), strictPort: true,
    proxy: { '/api': proxyOne(false), '/avatars': proxyOne(false), '/sounds': proxyOne(false), '/voices': proxyOne(false), '/ws': proxyOne(true) },
  },
};
