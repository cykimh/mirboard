/**
 * D-372 — 운영자가 파일을 올릴 수 있는 **효과음 칸**. 비어 있으면 지금 합성음 그대로, 올리면 게임에서 그 파일이 대신 울린다
 * (덮어쓰기는 `sfxFiles.playSfxFile` 한 곳 — 게임마다 따로 분기하지 않는다).
 *
 * 키 = `<소속>.sfx.<소리 id>`. 소속은 게임 id 를 소문자로·밑줄을 뺀 것(`YUT_MADANG` → `yutmadang`, {@link gameSoundPrefix})이거나
 * 게임 무관 공용 {@link COMMON_SOUND_PREFIX}. 소리 id 는 그 소리를 내는 공용 경로의 이름이다 — `tableSfx` 의 큐(`'yut.land'`)이거나
 * `useSfx` 의 합성 함수 몫(`turn`·`roll`·`stone.slam`·`five`). 재생할 때는 지금 방의 게임 칸 → 공용 칸 순서로 찾는다.
 *
 * 키 목록은 서버 허용 목록(`SoundClipKey`)과 같아야 한다(`voiceClips.test` 가 원문과 대조). 칸은 **실제로 울리는 소리만** 둔다 —
 * 새 칸을 더하면 그 id 를 내는 코드가 있는지 확인할 것.
 */
export interface SfxSlot {
  key: string;
  label: string;
  /** 언제 울리는지 — 관리 화면 설명. */
  description: string;
}

/** 게임 무관 공용 칸의 소속. 게임 id 와 겹치지 않는다. */
export const COMMON_SOUND_PREFIX = 'common';

export const SFX_SLOTS: readonly SfxSlot[] = [
  // ── 공용(모든 게임) ──
  { key: 'common.sfx.turn', label: '내 차례 알림', description: '내 차례가 됐을 때' },
  { key: 'common.sfx.clock.tick', label: '마지막 3·2초', description: '차례 마감 3초·2초 전 "똑"' },
  { key: 'common.sfx.clock.last', label: '마지막 1초', description: '차례 마감 1초 전' },
  { key: 'common.sfx.match.win', label: '이김', description: '판이 끝나고 내가 이겼을 때' },
  { key: 'common.sfx.match.lose', label: '짐', description: '판이 끝나고 내가 졌을 때' },
  // ── 윷마당 ──
  { key: 'yutmadang.sfx.yut.shake', label: '윷 흔들기', description: '윷가락을 꾹 눌러 흔드는 동안(짧은 파일이 되풀이된다)' },
  { key: 'yutmadang.sfx.yut.land', label: '윷 떨어짐', description: '윷가락이 멍석에 떨어질 때(결과 가락까지 이 파일 하나)' },
  { key: 'yutmadang.sfx.piece.step', label: '말 놓기', description: '말이 판에 놓일 때' },
  { key: 'yutmadang.sfx.piece.stack', label: '업기', description: '내 말 위에 말을 업을 때' },
  { key: 'yutmadang.sfx.piece.capture', label: '잡기', description: '상대 말을 잡았을 때' },
  { key: 'yutmadang.sfx.piece.home', label: '잡힘', description: '내 말이 잡혀 집으로 돌아갈 때' },
  { key: 'yutmadang.sfx.piece.finish', label: '나기', description: '말이 판을 다 돌아 났을 때' },
  // ── 원카드 ──
  { key: 'onecard.sfx.card.play', label: '카드 내기', description: '카드를 낼 때' },
  { key: 'onecard.sfx.card.draw', label: '카드 먹기', description: '더미에서 카드를 가져올 때' },
  { key: 'onecard.sfx.card.attack', label: '공격 카드', description: '공격 카드를 낼 때' },
  { key: 'onecard.sfx.card.suit', label: '무늬 바꾸기', description: '7 을 내고 무늬를 바꿀 때' },
  { key: 'onecard.sfx.deck.shuffle', label: '더미 섞기', description: '버린 카드를 다시 섞을 때' },
  { key: 'onecard.sfx.race.open', label: '원카드! 기회', description: '원카드!/잡기! 버튼이 뜰 때' },
  // ── 얏추 ──
  { key: 'yacht.sfx.roll', label: '주사위 굴림', description: '주사위가 굴러 멈출 때(남의 굴림은 작게)' },
  { key: 'yacht.sfx.die.hold', label: '주사위 고정', description: '주사위를 눌러 고정할 때' },
  { key: 'yacht.sfx.die.release', label: '고정 풀기', description: '고정한 주사위를 풀 때' },
  { key: 'yacht.sfx.score.commit', label: '점수 기록', description: '점수표 칸에 적을 때' },
  { key: 'yacht.sfx.score.bonus', label: '보너스', description: '상단 보너스 +35 가 붙을 때' },
  // ── 오목 ──
  { key: 'omok.sfx.stone.place', label: '돌 놓기', description: '돌을 놓을 때' },
  { key: 'omok.sfx.stone.slam', label: '강하게 두기', description: '돌을 강하게 내려칠 때' },
  { key: 'omok.sfx.five', label: '5목', description: '다섯 개가 이어져 이겼을 때' },
  { key: 'omok.sfx.move.rejected', label: '둘 수 없는 자리', description: '금수·막힌 자리에 두려 할 때' },
  // ── 티츄 ──
  { key: 'tichu.sfx.bomb', label: '폭탄', description: '폭탄(포카드)이 나왔을 때' },
  { key: 'tichu.sfx.straight-flush', label: '스트레이트 플러시', description: '스트레이트 플러시 폭탄이 나왔을 때' },
  { key: 'tichu.sfx.declare.stamp', label: '티츄 선언', description: '누군가 티츄·그랜드 티츄를 선언할 때' },
  { key: 'tichu.sfx.card.play', label: '카드 내기', description: '카드를 낼 때(남의 것은 작게)' },
  { key: 'tichu.sfx.stone.slide', label: '트릭 가져감', description: '가운데 카드가 가져간 사람에게 쓸려 갈 때' },
  // ── 스컬킹 ──
  { key: 'skullking.sfx.card.play', label: '카드 내기', description: '숫자 카드를 낼 때(남의 것은 작게)' },
  { key: 'skullking.sfx.card.attack', label: '스컬킹·해적', description: '스컬킹이나 해적을 낼 때' },
  { key: 'skullking.sfx.card.suit', label: '인어', description: '인어를 낼 때' },
  { key: 'skullking.sfx.score.commit', label: '트릭 땄을 때', description: '내가 트릭을 가져갈 때' },
  { key: 'skullking.sfx.score.bonus', label: '포획 보너스', description: '해적·인어·스컬킹을 잡고 트릭을 가져갈 때' },
  { key: 'skullking.sfx.temp.correct', label: '예측 성공', description: '라운드가 끝나고 내 예측이 맞았을 때' },
  { key: 'skullking.sfx.temp.wrong', label: '예측 실패', description: '라운드가 끝나고 내 예측이 틀렸을 때' },
  // ── 담바둑 ──
  { key: 'dambaduk.sfx.stone.place', label: '돌 놓기', description: '처음 돌을 놓을 때' },
  { key: 'dambaduk.sfx.stone.slide', label: '돌 옮기기', description: '돌이 판 위를 미끄러져 갈 때' },
  { key: 'dambaduk.sfx.wall.build', label: '담 세우기', description: '담 한 칸을 세울 때' },
  { key: 'dambaduk.sfx.home.made', label: '집 생김', description: '집이 새로 생기거나 넓어질 때' },
  // ── 별자리 수판 ──
  { key: 'starsquare.sfx.star.place', label: '별 켜기', description: '칸에 숫자를 넣을 때' },
  { key: 'starsquare.sfx.star.erase', label: '별 끄기', description: '칸을 지울 때' },
  { key: 'starsquare.sfx.star.line', label: '별자리 선', description: '줄 하나가 맞아 이어질 때' },
  { key: 'starsquare.sfx.star.complete', label: '별자리 완성', description: '내 판이 별자리가 됐을 때' },
  { key: 'starsquare.sfx.star.solved', label: '누군가 완성', description: '누군가 판을 다 풀었을 때(남의 것은 작게)' },
  { key: 'starsquare.sfx.star.closing', label: '마감 시작', description: '첫 완성 뒤 마감이 시작될 때(아직 푸는 사람에게)' },
  // ── 낱말 온도 ──
  { key: 'wordtemp.sfx.temp.send', label: '낱말 보내기', description: '힌트·답을 보낼 때' },
  { key: 'wordtemp.sfx.temp.reveal', label: '온도 공개', description: '힌트의 온도가 공개될 때' },
  { key: 'wordtemp.sfx.temp.pass', label: '기준 통과', description: '힌트가 기준 온도를 넘었을 때' },
  { key: 'wordtemp.sfx.temp.call', label: '추리 시작', description: '내가 추리할 차례가 됐을 때' },
  { key: 'wordtemp.sfx.temp.correct', label: '정답', description: '정답을 맞혔을 때' },
  { key: 'wordtemp.sfx.temp.wrong', label: '모두 오답', description: '아무도 못 맞혔을 때' },
  // ── 구름항로(D-397) ──
  { key: 'cloudroute.sfx.cloud.dice', label: '주사위 굴림', description: '주사위가 구르는 동안(남의 굴림은 작게)' },
  { key: 'cloudroute.sfx.stone.place', label: '주사위 멈춤', description: '주사위가 바닥에 멈출 때' },
  { key: 'cloudroute.sfx.cloud.hop', label: '한 칸 이동', description: '말이 한 칸씩 갈 때마다(짧고 작은 소리가 좋다)' },
  { key: 'cloudroute.sfx.cloud.fly', label: '비행', description: '정류장·편지·소용돌이로 날아갈 때' },
  { key: 'cloudroute.sfx.coin.pay', label: '돈 냄', description: '통행료·벌금을 낼 때' },
  { key: 'cloudroute.sfx.coin.gain', label: '돈 받음', description: '통행료·급여·상금을 받을 때' },
  { key: 'cloudroute.sfx.score.commit', label: '땅 사기', description: '땅을 샀을 때' },
  { key: 'cloudroute.sfx.score.bonus', label: '섬 독점', description: '섬의 땅을 모두 가졌을 때' },
  { key: 'cloudroute.sfx.wall.build', label: '건물 짓기', description: '건물을 지었을 때' },
  { key: 'cloudroute.sfx.race.called', label: '인수', description: '누군가 남의 땅을 인수했을 때' },
  { key: 'cloudroute.sfx.race.caught', label: '내 땅을 뺏김', description: '남이 내 땅을 인수했을 때' },
  { key: 'cloudroute.sfx.card.draw', label: '편지 뽑기', description: '구름 편지를 뽑을 때' },
  { key: 'cloudroute.sfx.card.use', label: '편지 열림', description: '편지가 뒤집혀 내용이 보일 때' },
  { key: 'cloudroute.sfx.card.reverse', label: '소용돌이', description: '소용돌이에 빠졌을 때' },
  { key: 'cloudroute.sfx.bok.open', label: '등불 축제', description: '축제를 열었을 때' },
  { key: 'cloudroute.sfx.seat.out', label: '탈락', description: '누군가 파산하거나 나갔을 때' },
  // ── 씨앗포(D-397) ──
  { key: 'artillery.sfx.seed.fire', label: '발사', description: '씨앗을 쏘는 순간(남의 것은 작게)' },
  { key: 'artillery.sfx.seed.boom', label: '터짐', description: '씨앗이 땅에 떨어져 터질 때' },
  { key: 'artillery.sfx.seed.hit', label: '명중', description: '새싹이 맞아 체력이 깎일 때' },
  { key: 'artillery.sfx.wall.build', label: '덩굴 쌓기', description: '덩굴탄이 흙을 쌓을 때' },
  { key: 'artillery.sfx.home.made', label: '물뿌리개', description: '체력을 채울 때' },
  { key: 'artillery.sfx.stone.slide', label: '바람 바뀜', description: '차례가 바뀌며 바람이 달라질 때' },
  { key: 'artillery.sfx.seat.out', label: '시듦', description: '누군가 시들어 빠질 때' },
];

/** 게임 id(카탈로그 `YUT_MADANG`) → 소리 키의 소속(`yutmadang`). */
export function gameSoundPrefix(gameId: string): string {
  return gameId.toLowerCase().replace(/_/g, '');
}

/** 키의 소속(첫 마디). */
export function soundKeyPrefix(key: string): string {
  const dot = key.indexOf('.');
  return dot < 0 ? key : key.slice(0, dot);
}

/** 소속 + 소리 id → 효과음 칸 키. */
export function sfxSlotKey(prefix: string, id: string): string {
  return `${prefix}.sfx.${id}`;
}

/** 효과음 칸 키면 소리 id, 아니면(음성 키 등) null. */
export function sfxIdOf(key: string): string | null {
  const marker = '.sfx.';
  const at = key.indexOf(marker);
  return at < 0 ? null : key.slice(at + marker.length);
}
