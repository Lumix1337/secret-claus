import test from 'node:test';
import assert from 'node:assert/strict';
import { formatGameDate } from '../shared/i18n.ts';
import { chatSeenStorageKey, inviteUrlForClient, parseDeepLink, reconcileOpenedGift, toGameListItem, unreadChatSides, upsertRoomSummary } from '../src/game-state.ts';

const baseAvatar = { hero: 'fox', color: 'peach', accessory: 'scarf' };
const deletedAvatar = { hero: 'bear', color: 'lavender', accessory: 'none' };

function sampleRoom(overrides = {}) {
  return {
    id: 'room-2',
    title: 'Зимний вечер',
    budget: 12000,
    currency: 'KZT',
    drawAt: '2026-12-20T00:00:00.000Z',
    giftAt: '2026-12-25T23:59:59.000Z',
    drawDay: '2026-12-20',
    giftDay: '2026-12-25',
    drawn: true,
    outcome: null,
    code: 'WINTER26',
    invite: '/?invite=WINTER26',
    host: true,
    hostId: 'p1',
    participants: [
      { id: 'p1', name: 'Аня', avatar: baseAvatar, deleted: false, ready: true },
      { id: 'p2', name: 'Дима', avatar: baseAvatar, deleted: false, ready: true },
      { id: 'p3', name: 'Мира', avatar: baseAvatar, deleted: false, ready: true },
    ],
    exclusions: [],
    progress: { total: 3, bought: 0, received: 0 },
    ...overrides,
  };
}

test('upsertRoomSummary prepends newly created or joined rooms and updates existing ones in place', () => {
  const existing = [{
    id: 'room-1',
    title: 'Старая игра',
    budget: 5000,
    currency: 'RUB',
    drawAt: '2026-12-10T00:00:00.000Z',
    giftAt: '2026-12-15T23:59:59.000Z',
    drawn: false,
    outcome: null,
    count: 2,
  }];

  const added = upsertRoomSummary(existing, toGameListItem(sampleRoom({ drawn: false })));
  assert.deepEqual(added.map(({ id }) => id), ['room-2', 'room-1']);
  assert.equal(added[0].count, 3);
  assert.equal(added[0].drawn, false);

  const updated = upsertRoomSummary(added, toGameListItem(sampleRoom({ drawn: true, outcome: 'completed' })));
  assert.deepEqual(updated.map(({ id }) => id), ['room-2', 'room-1']);
  assert.equal(updated[0].drawn, true);
  assert.equal(updated[0].outcome, 'completed');
});

test('reconcileOpenedGift immediately scrubs deleted recipient name and wishlist and drops cancelled games', () => {
  const openedGift = {
    recipient: { id: 'p2', name: 'Дима', avatar: baseAvatar, deleted: false },
    wishlist: { items: [{ title: 'Секретная книга', note: 'Мягкая обложка', url: 'https://example.com' }], avoid: 'Свечи' },
    bought: false,
    received: false,
    hasSanta: true,
  };

  const afterDeletion = sampleRoom({
    participants: [
      { id: 'p1', name: 'Аня', avatar: baseAvatar, deleted: false, ready: true },
      { id: 'p2', name: 'Игрок удалён', avatar: deletedAvatar, deleted: true, ready: false },
      { id: 'p3', name: 'Мира', avatar: baseAvatar, deleted: false, ready: true },
    ],
  });

  const scrubbed = reconcileOpenedGift(afterDeletion, openedGift);
  assert.ok(scrubbed);
  assert.equal(scrubbed.recipient.deleted, true);
  assert.equal(scrubbed.recipient.name, 'Игрок удалён');
  assert.deepEqual(scrubbed.recipient.avatar, deletedAvatar);
  assert.deepEqual(scrubbed.wishlist, {});

  assert.equal(reconcileOpenedGift(sampleRoom({ outcome: 'cancelled' }), openedGift), null);
});

test('formatGameDate formats explicit localized calendar dates with year across ru, kk, and en', () => {
  assert.match(formatGameDate('ru', '', '2026-12-06', true), /6 декабря 2026/);
  assert.equal(formatGameDate('kk', '', '2026-12-06', true), '6 желтоқсан 2026');
  assert.equal(formatGameDate('en', '', '2026-12-06', true), 'December 6, 2026');
});

test('unreadChatSides flags only sides whose incoming message id exceeds the last seen id', () => {
  const room = sampleRoom({ chatHeads: { giving: 12, receiving: 5 } });
  const seen = { giving: 12, receiving: 3 };
  assert.deepEqual(unreadChatSides(room, (side) => seen[side]), { giving: false, receiving: true, any: true });
  assert.deepEqual(unreadChatSides(sampleRoom({ outcome: 'cancelled', chatHeads: { giving: 12, receiving: 5 } }), () => 0),
    { giving: false, receiving: false, any: false });
});

test('chatSeenStorageKey isolates read markers by player id, room id, and chat side', () => {
  const playerA = chatSeenStorageKey('p1', 'room-2', 'giving');
  const playerB = chatSeenStorageKey('p2', 'room-2', 'giving');
  const otherSide = chatSeenStorageKey('p1', 'room-2', 'receiving');
  assert.notEqual(playerA, playerB);
  assert.notEqual(playerA, otherSide);
  assert.match(playerA, /p1/);
  assert.match(playerA, /room-2/);
  assert.match(playerA, /giving/);
});

test('parseDeepLink extracts invite codes and auth params from both custom scheme and web URLs', () => {
  assert.deepEqual(parseDeepLink('secretclaus://invite/SNOW26'), { authCode: '', authError: '', invite: 'SNOW26' });
  assert.deepEqual(parseDeepLink('secretclaus://auth?authCode=abc123&invite=WINTER'), {
    authCode: 'abc123', authError: '', invite: 'WINTER',
  });
  assert.deepEqual(parseDeepLink('secretclaus://auth?authError=cancelled'), {
    authCode: '', authError: 'cancelled', invite: '',
  });
  assert.deepEqual(parseDeepLink('https://santa.example.com/?invite=GIFT99'), {
    authCode: '', authError: '', invite: 'GIFT99',
  });
  assert.equal(parseDeepLink('not a url'), null);
});

test('inviteUrlForClient returns Telegram link inside Telegram and public web link on Web/APK', () => {
  const room = { code: 'SNOW26', invite: 'https://t.me/SecretClaus_2027_bot?start=i_SNOW26' };
  assert.equal(
    inviteUrlForClient(room, 'https://santa.example.com', true),
    'https://t.me/SecretClaus_2027_bot?start=i_SNOW26',
  );
  assert.equal(
    inviteUrlForClient(room, 'https://santa.example.com', false),
    'https://santa.example.com/?invite=SNOW26',
  );
});
