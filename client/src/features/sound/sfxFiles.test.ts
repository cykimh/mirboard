/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-ignore — 클라 tsconfig 에 @types/node 가 없다. vitest 는 Node 에서 돌아 런타임은 안전하다(voiceClips.test 와 같은 패턴).
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext } from './testAudio';
import { SFX_SLOTS, gameSoundPrefix, sfxIdOf, soundKeyPrefix } from './soundSlots';

/**
 * D-372 — 효과음 칸: 운영자가 올린 파일이 있으면 공용 재생 경로가 합성 대신 그 파일을 울리고(지금 게임 칸 → 공용 칸), 없으면 합성음 그대로.
 * 음소거·간격 규칙은 그대로, 음량·지연은 파일에도.
 */

const versions = vi.hoisted(() => vi.fn());
vi.mock('@/api/sounds', () => ({
  soundsApi: { versions },
  soundSrc: (key: string, v: number) => `/sounds/${key}?v=${v}`,
}));

interface Played {
  buffer: unknown;
  at: number;
  gain: number;
}
let played: Played[] = [];

/** 버퍼 소스·게인·풀기를 기록하는 가짜 컨텍스트(testAudio 의 것을 넓힌다). */
class FileAudioContext extends FakeAudioContext {
  decodeAudioData(data: ArrayBuffer) {
    return Promise.resolve({ duration: 0.4, from: (data as unknown as { tag: string }).tag } as unknown as AudioBuffer);
  }
  createBufferSource() {
    const node = {
      buffer: null as unknown,
      loop: false,
      gainNode: null as null | { gain: { value: number } },
      connect(next: { gain: { value: number } }) {
        node.gainNode = next;
        return next;
      },
      start(at: number) {
        played.push({ buffer: node.buffer, at, gain: node.gainNode?.gain.value ?? -1 });
      },
      stop() {},
    };
    return node as never;
  }
  createGain() {
    const g = { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} } };
    return Object.assign(g, { connect: (n: unknown) => n }) as never;
  }
}

async function settle() {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
}

async function loadModules() {
  vi.resetModules();
  const sfx = await import('./sfxFiles');
  const table = await import('./tableSfx');
  const voice = await import('./voiceClips');
  return { ...sfx, ...table, ...voice };
}

describe('효과음 칸 덮어쓰기 (D-372)', () => {
  beforeEach(() => {
    played = [];
    localStorage.clear();
    versions.mockReset();
    vi.stubGlobal('AudioContext', FileAudioContext);
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve({ tag: url } as unknown as ArrayBuffer) }),
      ),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('올린 게임 칸 파일이 있으면 합성 대신 그 파일을, 음량·지연을 실어 울린다', async () => {
    versions.mockResolvedValue({ 'yutmadang.sfx.yut.land': 7 });
    const m = await loadModules();
    m.setSfxGame('YUT_MADANG');
    await settle();

    expect(m.playTableSfx('yut.land', { gain: 0.5, delaySec: 0.2, level: 3 })).toBe(true);
    expect(played).toHaveLength(1);
    expect((played[0].buffer as { from: string }).from).toBe('/sounds/yutmadang.sfx.yut.land?v=7');
    expect(played[0].at).toBeCloseTo(10.2);
    expect(played[0].gain).toBeCloseTo(m.SFX_FILE_VOLUME * 0.5);
  });

  it('게임 칸이 비어 있으면 공용 칸을, 둘 다 비면 합성음을 낸다', async () => {
    versions.mockResolvedValue({ 'common.sfx.match.win': 3 });
    const m = await loadModules();
    m.setSfxGame('ONE_CARD');
    await settle();

    m.playTableSfx('match.win');
    expect((played[0].buffer as { from: string }).from).toBe('/sounds/common.sfx.match.win?v=3');

    played = [];
    expect(m.playTableSfx('card.play')).toBe(true); // 합성음 — 버퍼 소스를 쓰지 않는다.
    expect(played).toHaveLength(0);
  });

  it('다른 게임 칸의 파일은 쓰지 않는다', async () => {
    versions.mockResolvedValue({ 'dambaduk.sfx.stone.place': 1 });
    const m = await loadModules();
    m.setSfxGame('OMOK');
    await settle();

    m.playTableSfx('stone.place');
    expect(played).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalledWith('/sounds/dambaduk.sfx.stone.place?v=1');
  });

  it('음소거면 파일도 울리지 않는다', async () => {
    versions.mockResolvedValue({ 'common.sfx.clock.tick': 1 });
    const m = await loadModules();
    m.setSfxGame('YACHT');
    await settle();

    localStorage.setItem('mirboard.sfxMuted', '1');
    expect(m.playTableSfx('clock.tick')).toBe(false);
    expect(played).toHaveLength(0);
  });

  it('아직 풀리지 않은 파일은 이번엔 합성음으로 넘어가고 받아 두었다가 다음부터 쓴다', async () => {
    versions.mockResolvedValue({ 'omok.sfx.stone.place': 2 });
    const m = await loadModules();
    await m.loadVoiceClips();
    m.setSfxGame('OMOK');
    // 미리 받기가 끝나기 전 — 이번엔 합성음 몫(null).
    expect(m.playSfxFile('stone.place')).toBeNull();
    await settle();
    expect(m.playSfxFile('stone.place')).toBeCloseTo(0.4);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('목록을 한 번도 받지 않았으면 재생 경로가 받기를 시작하지 않는다(방 화면이 시작한다)', async () => {
    const m = await loadModules();
    expect(m.playSfxFile('turn')).toBeNull();
    expect(versions).not.toHaveBeenCalled();
  });
});

/** 칸은 실제로 울리는 소리만 — 합성 큐면 그 게임 폴더가 그 큐를 내고, 아니면 `useSfx` 가 그 id 로 파일을 찾는다. */
describe('SFX_SLOTS (D-372)', () => {
  const here = (relative: string) => new URL(relative, import.meta.url);
  type Entry = { name: string; isDirectory(): boolean };
  const listDir = readdirSync as unknown as (p: URL, o: { withFileTypes: true }) => Entry[];
  const read = (url: URL) => (readFileSync as unknown as (p: URL, enc: string) => string)(url, 'utf-8');
  const folderText = (dir: URL): string =>
    listDir(dir, { withFileTypes: true })
      .map((e) =>
        e.isDirectory()
          ? folderText(new URL(`${e.name}/`, dir))
          : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
            ? read(new URL(e.name, dir))
            : '',
      )
      .join('\n');

  it('키는 `<소속>.sfx.<id>` 꼴이고 겹치지 않는다', async () => {
    const keys = SFX_SLOTS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(sfxIdOf(key), key).toMatch(/^[a-z]+([.-][a-z]+)*$/);
    expect(gameSoundPrefix('YUT_MADANG')).toBe('yutmadang');
  });

  it('칸마다 그 소리를 내는 코드가 있다', async () => {
    const { isTableCue } = await import('./tableSfx');
    const useSfxText = read(here('./useSfx.ts'));
    const sharedText = folderText(here('../../components/')) + folderText(here('../lobby/'));
    for (const { key } of SFX_SLOTS) {
      const id = sfxIdOf(key)!;
      const prefix = soundKeyPrefix(key);
      if (isTableCue(id)) {
        const text = prefix === 'common' ? sharedText + folderText(here('../')) : folderText(here(`../${prefix}/`));
        expect(text.includes(`'${id}'`), `${key} — 그 큐를 내는 코드가 없다`).toBe(true);
      } else {
        expect(useSfxText.includes(`playSfxFile('${id}'`) || useSfxText.includes('playSfxFile(key)'), key).toBe(true);
      }
    }
  });
});
