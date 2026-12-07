package com.mirboard.domain.game.yutmadang.card;

import java.util.List;

/**
 * 윷마당 카드 16장 (`docs/rules-yutmadang.md` §9). id 는 이름 로마자 — 화면 이름은 {@link #label()}.
 * 갈래({@link #group()})는 §9 의 다섯 묶음 — 남의 손에서도 공개된다(D-379, 이름은 비공개).
 */
public enum Card {
    OGOKBAP("오곡밥", Rarity.COMMON, Timing.PRE, Group.THROW),
    JWIBULNORI("쥐불놀이", Rarity.COMMON, Timing.PRE, Group.THROW),
    DEOWIPALGI("더위팔기", Rarity.RARE, Timing.POST, Group.THROW),
    YEONNALLIGI("연날리기", Rarity.COMMON, Timing.MOVE, Group.MOVE),
    NEOLTTWIGI("널뛰기", Rarity.COMMON, Timing.PRE, Group.MOVE),
    GANGGANGSULLAE("강강술래", Rarity.RARE, Timing.PRE, Group.MOVE),
    JIREUMGIL("지름길 열쇠", Rarity.COMMON, Timing.MOVE, Group.MOVE),
    JULDARIGI("줄다리기", Rarity.COMMON, Timing.PRE, Group.BLOCK),
    JANGSEUNG("장승", Rarity.COMMON, Timing.PRE, Group.BLOCK),
    KKACHI("까치 소식", Rarity.RARE, Timing.PRE, Group.BLOCK),
    BUJEOK("부적", Rarity.COMMON, Timing.PRE, Group.GUARD),
    SUMBAKKOKJIL("숨바꼭질", Rarity.COMMON, Timing.PRE, Group.GUARD),
    AENGMAGI("액막이", Rarity.COMMON, Timing.HELD, Group.GUARD),
    BOKJUMEONI("복주머니", Rarity.UNDERDOG, Timing.PRE, Group.COMEBACK),
    CHAMMEOGI("참먹이", Rarity.RARE, Timing.MOVE, Group.COMEBACK),
    GOSSAUM("고싸움", Rarity.RARE, Timing.PRE, Group.COMEBACK);

    /** 나오는 비율 등급(§8.1). */
    public enum Rarity {
        COMMON, RARE, UNDERDOG
    }

    /**
     * 쓰는 때(§8.3). {@code PRE} 던지기 전 · {@code POST} 던진 뒤(따로 쓰기 — 더위팔기) · {@code MOVE} 던진 뒤(첫 이동에 붙이기) ·
     * {@code HELD} 지녀 두기(저절로).
     */
    public enum Timing {
        PRE, POST, MOVE, HELD
    }

    /**
     * 갈래(§9 — 던지기·움직임·방해·지키기·역전). 남의 손에서도 공개되는 정보다(D-379) — 와이어 이름에 카드 id 가 섞이지 않게
     * 카드 이름과 겹치지 않는 낱말만 쓴다(은닉 테스트가 카드 id 문자열을 찾는다).
     */
    public enum Group {
        THROW, MOVE, BLOCK, GUARD, COMEBACK
    }

    private final String label;
    private final Rarity rarity;
    private final Timing timing;
    private final Group group;

    Card(String label, Rarity rarity, Timing timing, Group group) {
        this.label = label;
        this.rarity = rarity;
        this.timing = timing;
        this.group = group;
    }

    public String label() {
        return label;
    }

    public Rarity rarity() {
        return rarity;
    }

    public Timing timing() {
        return timing;
    }

    public Group group() {
        return group;
    }

    /** 손의 공개 모습(D-379) — 장마다 갈래, 갈래 순서로 정렬(손 순서가 새지 않게). */
    public static List<Group> groupsOf(List<Card> hand) {
        return hand.stream().map(Card::group).sorted().toList();
    }
}
