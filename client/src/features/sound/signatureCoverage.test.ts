/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-ignore — 클라 tsconfig 에 @types/node 가 없다. vitest 는 Node 에서 돌아 런타임은 안전하다(sharedBoundary.test 와 같은 패턴).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * D-388 — 모든 게임이 "시그니처 사운드"를 같은 길로 낸다: 게임 폴더(`*RoomSink.ts` 가 있는 `features/*`)마다 순간 → 주인공 좌석 파일
 * `*Signature.ts` 하나가 있고, sink 가 그 결과를 공용 `playSignatureMoments` 로 넘긴다. 새 게임도 이 둘을 갖출 것.
 * 게임 폴더에서 시그니처 사운드 주소(`voiceSrc`)를 직접 쓰거나 `<audio>` 로 시그니처 사운드를 따로 내지 않는다(공용 함수 하나 — 한 번만·끄기 규칙).
 */
function here(relative: string): URL {
  return new URL(relative, import.meta.url);
}
type Entry = { name: string; isDirectory(): boolean };
const listDir = readdirSync as unknown as (p: URL, o: { withFileTypes: true }) => Entry[];
const read = (url: URL) => (readFileSync as unknown as (p: URL, enc: string) => string)(url, 'utf-8');

const FEATURES = here('../');

function gameFolders(): { dir: string; files: string[] }[] {
  return listDir(FEATURES, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({
      dir: d.name,
      files: listDir(new URL(`${d.name}/`, FEATURES), { withFileTypes: true })
        .filter((f) => !f.isDirectory())
        .map((f) => f.name),
    }))
    .filter(({ files }) => files.some((f) => /RoomSink\.ts$/.test(f)));
}

describe('시그니처 사운드는 모든 게임 sink 가 공용 함수로 낸다 (D-388)', () => {
  const games = gameFolders();

  it('게임 폴더를 디렉터리에서 찾는다', () => {
    expect(games.length).toBeGreaterThanOrEqual(11);
  });

  it.each(games.map((g) => [g.dir, g] as const))('%s — *Signature.ts 가 있고 sink 가 playSignatureMoments 로 넘긴다', (_, game) => {
    const signature = game.files.find((f) => /Signature\.ts$/.test(f) && !/\.test\./.test(f));
    expect(signature, `${game.dir}/*Signature.ts`).toBeDefined();
    const sink = game.files.find((f) => /RoomSink\.ts$/.test(f))!;
    const sinkSource = read(new URL(`${game.dir}/${sink}`, FEATURES));
    expect(sinkSource).toMatch(/playSignatureMoments\(/);
    expect(sinkSource).toContain(`./${signature!.replace(/\.ts$/, '')}'`);
  });

  it.each(games.map((g) => [g.dir, g] as const))('%s — 게임 폴더는 시그니처 사운드 주소를 직접 쓰지 않는다', (_, game) => {
    for (const file of game.files.filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))) {
      const source = read(new URL(`${game.dir}/${file}`, FEATURES));
      expect(source, `${game.dir}/${file}`).not.toMatch(/voiceSrc|\/voices\//);
    }
  });
});
