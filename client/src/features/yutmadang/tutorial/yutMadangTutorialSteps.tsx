import type { TutorialStep } from '@/features/tutorial/types';
import type { YutCard } from '@/types/yutmadang';
import { YutSticks } from '../YutSticks';
import { YutCardFace } from '../YutCard';

/**
 * 윷마당 튜토리얼 — 콘텐츠 출처 `docs/rules-yutmadang.md`(요약). 룰을 바꾸면 같은 커밋으로 여기를 고친다 — `yutMadangTutorialSteps.test`
 * 가 핵심 문구를 붙잡는다.
 */
const LIST = { lineHeight: 1.7, paddingLeft: 18 } as const;
const ROW = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '8px 0' } as const;

const STICKS: Array<[number, Parameters<typeof YutSticks>[0]['result']]> = [
  [0b0010, 'DO'],
  [0b0011, 'GAE'],
  [0b0111, 'GEOL'],
  [0b1111, 'YUT'],
  [0, 'MO'],
  [0b0001, 'BACK_DO'],
];

const SAMPLE_CARDS: YutCard[] = ['OGOKBAP', 'BUJEOK', 'CHAMMEOGI'];

export const YUT_MADANG_TUTORIAL_STEPS: TutorialStep[] = [
  {
    title: '말을 먼저 다 내면 이겨요',
    source: '§3·§13',
    body: (
      <ul style={LIST}>
        <li>오른쪽 아래 참먹이에서 출발해 판을 한 바퀴 돌아 <b>참먹이를 지나면</b> 말이 나요.</li>
        <li>말은 2인 4개, 3~4인 3개. 2:2 는 편이 말 4개를 함께 써요.</li>
        <li>개인전은 누군가 말을 다 내면 그 자리에서 끝 — 나머지는 난 말 수, 남은 걸음으로 순위를 매겨요.</li>
      </ul>
    ),
  },
  {
    title: '윷 결과',
    source: '§2',
    body: (
      <>
        <div style={ROW}>
          {STICKS.map(([sticks, r]) => (
            <YutSticks key={r} sticks={sticks} result={r} shaking={false} fxKey={0} />
          ))}
        </div>
        <ul style={LIST}>
          <li>젖혀진 가락 수로 도(1)·개(2)·걸(3)·윷(4)·모(5). 표시 가락 하나만 젖혀지면 <b>빽도</b> — 한 칸 뒤로.</li>
          <li><b>윷·모</b>가 나오면 한 번 더 던져요. 다 던진 뒤 결과를 말에 하나씩 나눠 써요.</li>
          <li>옮길 말을 누르면 갈 곳이 판에 떠요. 새 말은 멍석 오른쪽 위의 <b>대기 말</b>을 눌러 내요.</li>
          <li>
            [던지기]를 꾹 누르면 윷을 흔들며 <b>힘</b>을 모아요 — 버튼 위 게이지가 오가고, 떼는 순간의 힘으로 던져요. 세게 던질수록 윷·모가
            조금 더 잘 나와요. 흔드는 모습은 다른 사람 화면에도 보여요.
          </li>
          <li>
            게이지 끝의 빨간 띠(<b>낙 위험</b>)에서 던지면 <b>낙</b>이 날 수 있어요 — 가락이 멍석 밖으로 튕겨 나가 그 던지기를 잃어요.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: '업기·잡기',
    source: '§5.3·§6',
    body: (
      <ul style={LIST}>
        <li>내 말이 있는 칸에 서면 <b>업혀서</b> 함께 움직여요.</li>
        <li>남의 말이 있는 칸에 서면 <b>잡아서</b> 처음으로 돌려보내고 한 번 더 던져요.</li>
        <li>부적이 붙은 말은 잡히지 않고 같이 서요. <b>장승</b> 칸은 상대 말이 지나가지도 서지도 못해요.</li>
      </ul>
    ),
  },
  {
    title: '지름길',
    source: '§1·§7',
    body: (
      <ul style={LIST}>
        <li>모서리 <b>모·뒷모</b>나 가운데 <b>방</b>에 멈추면 다음 이동은 안쪽 지름길로 가요.</li>
        <li>지나가기만 하면 꺾지 않아요. 모 → 방 → 참먹이가 가장 짧은 길이에요.</li>
        <li>도에서 빽도가 나오면 참먹이에 서요 — 다음에 아무 결과나 나오면 나요.</li>
      </ul>
    ),
  },
  {
    title: '카드 얻기',
    source: '§8.2',
    body: (
      <>
        <div style={ROW}>
          {SAMPLE_CARDS.map((c) => (
            <YutCardFace key={c} card={c} small />
          ))}
        </div>
        <ul style={LIST}>
          <li>시작할 때 3장 중 1장을 골라요(모두 동시에).</li>
          <li>복 칸(모·뒷모·찌모·방)에 <b>정확히 멈추면</b> 2장 중 1장 — 한 차례에 한 번. 손에는 2장까지.</li>
          <li>카드 앞면엔 이름과 <b>갈래</b>(던지기·움직임·방해·지키기·역전). 남의 카드는 장수와 갈래만 보여요 — 이름은 몰라요.</li>
        </ul>
      </>
    ),
  },
  {
    title: '카드 쓰기',
    source: '§8.3',
    body: (
      <ul style={LIST}>
        <li>내 카드는 윷판 바로 위에 있어요. 지금 쓸 수 있으면 카드가 흔들리며 빛나고 카드 위에 <b>[쓰기]</b>가 떠요 — 누르면 바로 써요.</li>
        <li>카드를 누르면 설명이 떠요(창의 [쓰기]로도 써요). 대상을 고르는 동안엔 카드 줄의 <b>[그만]</b>으로 그만둬요.</li>
        <li>내 차례에 <b>한 장</b> — 던지기 전, 또는 다 던지고 옮기기 전에 써요. 남의 차례에 끼어드는 카드는 없어요.</li>
        <li>연날리기·지름길 열쇠·참먹이는 [쓰기]로 카드를 들면 그 카드로 갈 수 있는 말만 빛나요 — 말을 누르면 갈 곳이 떠요.</li>
        <li>액막이는 손에 들고만 있으면 저절로 한 번 지켜 줘요. 쓴 카드는 모두에게 보여요.</li>
      </ul>
    ),
  },
  {
    title: '시간',
    source: '§11',
    body: (
      <ul style={LIST}>
        <li>차례 제한은 던지기·옮기기를 모두 합친 <b>한 차례 전체</b>예요.</li>
        <li>시간이 다 되면 남은 던지기와 옮기기를 서버가 대신 해요(카드는 쓰지 않아요).</li>
      </ul>
    ),
  },
];
