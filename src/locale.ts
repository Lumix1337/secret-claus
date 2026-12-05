import { createContext, useContext } from 'react';
import { formatGameDate, translate, type Language, type Translate } from '../shared/i18n.ts';
import type { GameDetails } from './types';

export const Locale = createContext<Language>('ru');

export function useText() {
  const language = useContext(Locale);
  const t: Translate = (text, values) => translate(language, text, values);
  const count = (value: number) => new Intl.NumberFormat(language).format(value);
  const date = (iso: string, day?: string | null) => formatGameDate(language, iso, day);
  const fullDate = (day: string) => formatGameDate(language, '', day, true);
  const money = ({ budget, currency }: Pick<GameDetails, 'budget' | 'currency'>) => new Intl.NumberFormat(language, {
    style: 'currency', currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0,
  }).format(budget);
  return { language, t, count, date, fullDate, money };
}
