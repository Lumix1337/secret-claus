import type { GameListItem, Gift, Room, Side } from './types';

export function toGameListItem(room: Room): GameListItem {
  return {
    id: room.id,
    title: room.title,
    budget: room.budget,
    currency: room.currency,
    drawAt: room.drawAt,
    giftAt: room.giftAt,
    drawDay: room.drawDay,
    giftDay: room.giftDay,
    drawn: room.drawn,
    revealed: Boolean(room.revealed),
    outcome: room.outcome,
    count: room.participants.length,
  };
}

export function upsertRoomSummary(rooms: GameListItem[], item: GameListItem): GameListItem[] {
  const index = rooms.findIndex((room) => room.id === item.id);
  if (index === -1) return [item, ...rooms];
  return rooms.map((room, position) => position === index ? { ...room, ...item } : room);
}

export function reconcileOpenedGift(room: Room, gift: Gift | null): Gift | null {
  if (!gift) return null;
  if (!room.drawn || room.outcome === 'cancelled') return null;
  const participant = room.participants.find((player) => player.id === gift.recipient.id);
  if (!participant) return null;
  const recipient = {
    id: participant.id,
    name: participant.name,
    avatar: participant.avatar,
    deleted: participant.deleted,
  };
  if (participant.deleted) {
    return { ...gift, recipient, wishlist: {} };
  }
  const wishlist = participant.ready ? gift.wishlist : {};
  return { ...gift, recipient, wishlist };
}

export function chatSeenStorageKey(playerId: string, roomId: string, side: Side): string {
  return 'santa.chat.seen.' + playerId + '.' + roomId + '.' + side;
}

export function unreadChatSides(room: Room | null, getSeen: (side: Side) => number) {
  if (!room || !room.drawn || room.outcome === 'cancelled' || !room.chatHeads) {
    return { giving: false, receiving: false, any: false };
  }
  const giving = room.chatHeads.giving > getSeen('giving');
  const receiving = room.chatHeads.receiving > getSeen('receiving');
  return { giving, receiving, any: giving || receiving };
}

export function parseDeepLink(rawUrl: string): { authCode: string; authError: string; invite: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  const authCode = parsed.searchParams.get('authCode') ?? '';
  const authError = parsed.searchParams.get('authError') ?? '';
  let invite = parsed.searchParams.get('invite') ?? '';
  if (!invite && parsed.host === 'invite') {
    invite = parsed.pathname.replace(/^\/+|\/+$/g, '');
  } else if (!invite && parsed.pathname.startsWith('/invite/')) {
    invite = parsed.pathname.slice(8).replace(/\/+$/, '');
  }
  return { authCode, authError, invite };
}

export function inviteUrlForClient(room: Pick<Room, 'code' | 'invite'>, baseOrigin: string, inTelegram: boolean): string {
  if (inTelegram) return new URL(room.invite, baseOrigin).href;
  return new URL('/?invite=' + encodeURIComponent(room.code), baseOrigin).href;
}

export function createRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
