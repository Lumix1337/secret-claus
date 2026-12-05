import type { Look } from '../shared/character-choices.ts';
import type { Language } from '../shared/i18n.ts';

export type View = 'rooms' | 'room' | 'gift' | 'chat' | 'profile' | 'settings';
export type Side = 'giving' | 'receiving';
export type GiftStatus = 'bought' | 'received';
export type GameOutcome = 'completed' | 'cancelled';
export type Currency = 'KZT' | 'RUB' | 'USD' | 'EUR';

export interface Wish {
  title: string;
  note?: string;
  url?: string;
  photo?: string;
}
export interface Wishlist {
  items?: Wish[];
  avoid?: string;
}

export interface Player {
  id: string;
  name: string;
  avatar: Look;
  deleted: boolean;
}
export interface NotificationPrefs {
  draw: boolean;
  chat: boolean;
  gift: boolean;
}

export interface Profile extends Player {
  locale: Language | null;
  notifications?: NotificationPrefs;
}
export type ProfileChanges = Pick<Player, 'name' | 'avatar'>;

export interface Config {
  demo: boolean;
  telegram: boolean;
  botUsername?: string;
  demoPlayers: Pick<Player, 'name' | 'avatar'>[];
}

export interface GameDetails {
  title: string;
  budget: number;
  currency: Currency;
  drawAt: string;
  giftAt: string;
  drawDay?: string | null;
  giftDay?: string | null;
  autoDraw?: boolean;
  requestId?: string;
}

export interface GameListItem extends GameDetails {
  id: string;
  drawn: boolean | 0 | 1;
  revealed?: boolean | 0 | 1;
  outcome: GameOutcome | null;
  count: number;
}

export interface Exclusion {
  first: string;
  second: string;
}

export interface Room extends GameDetails {
  id: string;
  drawn: boolean;
  revealed?: boolean;
  revealedAt?: string | null;
  thanksUpdatedAt?: string | null;
  wishlistUpdatedAt?: string | null;
  chatHeads?: { giving: number; receiving: number } | null;
  outcome: GameOutcome | null;
  code: string;
  invite: string;
  host: boolean;
  hostId: string;
  participants: (Player & { ready: boolean })[];
  exclusions: Exclusion[];
  progress: { bought: number; received: number; total: number } | null;
}

export interface GiftThanks {
  text: string;
  photo?: string;
  sentAt: string;
}

export interface RevealPair {
  giver: Player;
  recipient: Player;
  bought: boolean;
  received: boolean;
  thanks: GiftThanks | null;
}

export interface RevealData {
  revealedAt: string;
  mySanta: Player;
  canThank: boolean;
  myThanks: GiftThanks | null;
  pairs: RevealPair[];
}

export interface Gift {
  recipient: Player;
  wishlist: Wishlist;
  bought: boolean;
  received: boolean;
  santaBought: boolean;
  hasSanta: boolean;
}

export interface Message {
  id: number;
  mine: boolean;
  text: string;
  sentAt: string;
}
export interface Chat {
  canSend: boolean;
  messages: Message[];
  outcome?: GameOutcome;
  counterpartDeleted?: true;
}

export type GameModal =
  | { kind: 'create' | 'edit-room' | 'draw' | 'exclusions' | 'delete' | 'delete-room' | 'reveal-pairs' }
  | { kind: 'join'; code?: string }
  | { kind: 'outcome'; outcome: GameOutcome }
  | { kind: 'invite'; code: string; url: string; title: string }
  | { kind: 'character'; profile: Profile }
  | { kind: 'wishlist'; wishlist: Wishlist; personal: boolean }
  | { kind: 'thanks'; thanks: GiftThanks | null; santaName: string };
