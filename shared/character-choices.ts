export const characterChoices = {
  hero: {
    fox: 'Лис', bear: 'Мишка', penguin: 'Пингвин', rabbit: 'Заяц',
    cat: 'Кот', deer: 'Оленёнок', owl: 'Сова',
  },
  color: { peach: 'Персик', mint: 'Мята', lavender: 'Лаванда', gold: 'Золото' },
  accessory: {
    none: 'Без аксессуара', scarf: 'Шарф', hat: 'Колпак', glasses: 'Очки',
    mustache: 'Усы', bow: 'Бабочка', earmuffs: 'Наушники', crown: 'Корона',
  },
} as const;

export type CharacterGroup = keyof typeof characterChoices;
export type Look = { [Group in CharacterGroup]: keyof typeof characterChoices[Group] };
