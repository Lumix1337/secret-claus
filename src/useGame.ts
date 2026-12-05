import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { normalizeLanguage, translate, type Language } from '../shared/i18n.ts';
import { ApiError, request } from './api';
import { loadTelegram, type TelegramWebApp } from './telegram-webapp';
import type { Chat, Config, Exclusion, GameDetails, GameListItem, GameModal, GameOutcome, Gift, GiftStatus, Profile, ProfileChanges, Room, Side, View, Wishlist } from './types';

const languageKey = 'santa.language';
const sessionKey = 'santa.session';
const roomKey = 'santa.room';
const chatWindow = 100;

interface GameState {
  token: string | null;
  language: Language;
  config: Config | null;
  telegram?: TelegramWebApp;
  notifications: boolean;
  me: Profile | null;
  rooms: GameListItem[];
  room: Room | null;
  view: View;
  side: Side;
  gift: Gift | null;
  reveal: boolean;
  chat: Chat | null;
  modal: GameModal | null;
  modalError: string;
  loading: boolean;
  failure: string;
}

function initialState(): GameState {
  return {
    token: sessionStorage.getItem(sessionKey), language: normalizeLanguage(localStorage.getItem(languageKey)),
    config: null, notifications: false, me: null, rooms: [], room: null, view: 'rooms',
    gift: null, reveal: false, side: 'giving', chat: null, modal: null, modalError: '', loading: true, failure: '',
  };
}

export function useGame() {
  const [state, setState] = useState(initialState);
  const latest = useRef(state);
  const [busy, setBusy] = useState(false);
  const acting = useRef(false);
  const polling = useRef(false);
  const opened = useRef(new Set<string>());
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number>(0);

  function update(patch: Partial<GameState>) {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setState(next);
  }

  const text = (value: string) => translate(latest.current.language, value);
  const api = <T,>(path: string, method?: string, body?: object) => {
    const { token, language } = latest.current;
    return request<T>(path, token, language, method, body);
  };
  const readRoom = (id: string) => api<Room>('/rooms/' + id + '?summary=1');
  const chatPath = (id: string, side: Side) => '/rooms/' + id + '/chat?side=' + side;
  const readChat = (id: string, side: Side, after = 0) => api<Chat>(chatPath(id, side) + '&sync=1&after=' + after);

  function announce(message: string) {
    setToast(text(message));
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 4300);
  }

  function showModal(modal: GameModal) {
    update({ modal, modalError: '' });
  }

  function closeModal() {
    update({ modal: null, modalError: '' });
  }

  async function run(task: () => void | Promise<void>) {
    if (acting.current) return false;
    acting.current = true;
    setBusy(true);
    if (latest.current.modalError) update({ modalError: '' });
    try {
      await task();
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : text('Сервер не смог выполнить запрос. Попробуйте ещё раз.');
      if (latest.current.modal) update({ modalError: message });
      else announce(message);
      return false;
    } finally {
      acting.current = false;
      setBusy(false);
    }
  }

  function requireRoom() {
    const room = latest.current.room;
    if (!room) throw new Error(text('Игра не найдена.'));
    return room;
  }

  async function selectRoom(id: string) {
    const room = await readRoom(id);
    sessionStorage.setItem(roomKey, id);
    update({ room, view: 'room', gift: null, reveal: false, side: 'giving', chat: null });
  }

  async function initializePlayer() {
    const [me, rooms] = await Promise.all([api<Profile>('/profile?summary=1'), api<GameListItem[]>('/rooms')]);
    const query = new URLSearchParams(location.search);
    const start = latest.current.telegram?.initDataUnsafe?.start_param ?? query.get('tgWebAppStartParam') ?? '';
    const invite = query.get('invite') ?? (start.startsWith('i_') ? start.slice(2) : '');
    const linked = query.get('room') ?? (start.startsWith('g_') ? start.slice(2) : sessionStorage.getItem(roomKey));
    const firstRoom = rooms.find(({ id }) => id === linked) ?? rooms[0];
    const room = firstRoom ? await readRoom(firstRoom.id) : null;
    if (room) sessionStorage.setItem(roomKey, room.id);
    opened.current.clear();
    update({
      me, rooms, room, view: room ? 'room' : 'rooms', gift: null, reveal: false, side: 'giving', chat: null,
      language: !localStorage.getItem(languageKey) && me.locale ? normalizeLanguage(me.locale) : latest.current.language,
      modal: invite ? { kind: 'join', code: invite } : null, modalError: '',
    });
  }

  async function startSession(data: { demo: number } | { initData: string }) {
    const locale = localStorage.getItem(languageKey) || undefined;
    const { token } = await api<{ token: string }>('/session', 'POST', { ...data, locale });
    sessionStorage.setItem(sessionKey, token);
    update({ token });
    await initializePlayer();
  }

  const boot = useEffectEvent(async () => {
    try {
      const config = await api<Config>('/config');
      update({ config });
      if (config.telegram) {
        const telegram = await loadTelegram(text);
        telegram?.ready();
        telegram?.expand();
        update({
          telegram,
          notifications: Boolean(telegram?.initDataUnsafe?.user?.allows_write_to_pm),
          language: localStorage.getItem(languageKey) ? latest.current.language : normalizeLanguage(telegram?.initDataUnsafe?.user?.language_code),
        });
      }
      if (latest.current.token) {
        try {
          await initializePlayer();
          return;
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 401) throw error;
          sessionStorage.removeItem(sessionKey);
          update({ token: null });
        }
      }
      const initData = latest.current.telegram?.initData;
      if (initData) await startSession({ initData });
    } catch (error) {
      update({ failure: error instanceof Error ? error.message : text('Сервер не смог выполнить запрос. Попробуйте ещё раз.') });
    } finally {
      update({ loading: false });
    }
  });

  useEffect(() => {
    void boot();
    return () => window.clearTimeout(toastTimer.current);
  }, []);

  async function navigate(view: View, side = latest.current.side) {
    const { room } = latest.current;
    const patch: Partial<GameState> = { view, side, reveal: false };
    if (view === 'profile') patch.me = await api<Profile>('/profile?summary=1');
    if (view === 'rooms') patch.rooms = await api<GameListItem[]>('/rooms');
    if (room && (view === 'room' || view === 'chat' || view === 'gift')) {
      const fresh = await readRoom(room.id);
      patch.room = fresh;
      if (view === 'chat') patch.chat = fresh.drawn ? await readChat(room.id, side) : null;
      if (view === 'gift') patch.gift = fresh.drawn && fresh.outcome !== 'cancelled' && opened.current.has(room.id)
        ? await api<Gift>('/rooms/' + room.id + '/gift') : null;
    }
    update(patch);
  }

  async function refreshChat(sent = false) {
    const { room, side, chat } = latest.current;
    if (!room || !chat) return;
    const fresh = await readChat(room.id, side, chat.messages.at(-1)?.id);
    const active = latest.current;
    if (active.room?.id !== room.id || active.view !== 'chat' || active.side !== side ||
        active.chat !== chat || (!sent && acting.current)) return;
    const currentRoom = fresh.outcome && fresh.outcome !== active.room.outcome
      ? { ...active.room, outcome: fresh.outcome } : active.room;
    if (fresh.canSend === chat.canSend && fresh.counterpartDeleted === chat.counterpartDeleted &&
        !fresh.messages.length && currentRoom === active.room) return;
    const messages = fresh.counterpartDeleted ? [] : [...chat.messages, ...fresh.messages].slice(-chatWindow);
    update({ room: currentRoom, chat: { ...fresh, messages } });
  }

  const refresh = useEffectEvent(async () => {
    const { view, room, side, modal } = latest.current;
    if (!room || modal || document.hidden || acting.current || polling.current) return;
    polling.current = true;
    try {
      if (view === 'chat' && room.drawn) {
        await refreshChat();
        return;
      }
      const watchingExchange = !room.outcome && (view === 'gift' || view === 'chat');
      if (view !== 'room' && !watchingExchange) return;
      const fresh = await readRoom(room.id);
      if (JSON.stringify(fresh) === JSON.stringify(room)) return;
      const chat = view === 'chat' && fresh.drawn && !room.drawn ? await readChat(room.id, side) : latest.current.chat;
      const active = latest.current;
      if (active.room !== room || active.view !== view || active.side !== side || active.modal || acting.current || document.hidden) return;
      update({ room: fresh, chat });
    } catch {
      // The next refresh retries. Explicit actions show their own errors.
    } finally {
      polling.current = false;
    }
  });

  useEffect(() => {
    const timer = window.setInterval(() => void refresh(), 4000);
    return () => window.clearInterval(timer);
  }, []);

  return {
    state, busy, toast,
    showModal, closeModal, announce,
    view: (view: View) => run(() => navigate(view)),
    side: (side: Side) => run(() => navigate('chat', side)),
    room: (id: string) => run(() => selectRoom(id)),
    demo: (demo: number) => run(() => startSession({ demo })),
    language: (locale: Language) => run(async () => {
      if (localStorage.getItem(languageKey) === locale) return;
      if (latest.current.me) await api('/profile/language', 'PUT', { locale });
      localStorage.setItem(languageKey, locale);
      setToast('');
      update({ language: locale });
    }),
    invite() {
      const room = requireRoom();
      showModal({ kind: 'invite', code: room.code, url: new URL(room.invite, location.origin).href });
    },
    join: (code: string) => run(async () => {
      const { id } = await api<{ id: string }>('/join', 'POST', { code });
      const url = new URL(location.href);
      url.searchParams.delete('invite');
      history.replaceState(null, '', url);
      await selectRoom(id);
      closeModal();
    }),
    create: (details: GameDetails) => run(async () => {
      const { id } = await api<{ id: string }>('/rooms', 'POST', details);
      await selectRoom(id);
      closeModal();
      announce('Игра создана');
    }),
    draw: () => run(async () => {
      const { id } = requireRoom();
      await api('/rooms/' + id + '/draw', 'POST');
      closeModal();
      await navigate('gift');
    }),
    finish: (outcome: GameOutcome) => run(async () => {
      const { id } = requireRoom();
      await api('/rooms/' + id + '/outcome', 'PUT', { outcome });
      await navigate('room');
      closeModal();
      announce(outcome === 'completed' ? 'Игра завершена' : 'Игра отменена');
    }),
    exclusion: (method: 'PUT' | 'DELETE', pair: Exclusion) => run(async () => {
      const { id } = requireRoom();
      await api('/rooms/' + id + '/exclusions', method, pair);
      update({ room: await readRoom(id) });
    }),
    openGift: () => run(async () => {
      const { id } = requireRoom();
      const gift = await api<Gift>('/rooms/' + id + '/gift');
      opened.current.add(id);
      update({ gift, reveal: true });
    }),
    status: (status: GiftStatus) => run(async () => {
      const { id } = requireRoom();
      await api('/rooms/' + id + '/status', 'PUT', { status });
      await navigate('gift');
      announce(status === 'bought' ? 'Покупка отмечена' : 'Получение отмечено');
    }),
    send: (value: string) => run(async () => {
      const { id } = requireRoom();
      await api(chatPath(id, latest.current.side), 'POST', { text: value });
      await refreshChat(true).catch(() => {});
    }),
    readWishlist: (personal: boolean) => run(async () => {
      const wishlist = personal
        ? (await api<{ wishlist: Wishlist }>('/profile')).wishlist
        : await api<Wishlist>('/rooms/' + requireRoom().id + '/wishlist');
      showModal({ kind: 'wishlist', wishlist, personal });
    }),
    saveWishlist: (wishlist: Wishlist, personal: boolean) => run(async () => {
      if (personal) await api('/profile/wishlist', 'PUT', wishlist);
      else {
        const { id } = requireRoom();
        await api('/rooms/' + id + '/wishlist', 'PUT', wishlist);
        update({ room: await readRoom(id) });
      }
      closeModal();
      announce('Вишлист сохранён');
    }),
    saveProfile: (profile: ProfileChanges) => run(async () => {
      await api('/profile', 'PATCH', profile);
      const { room } = latest.current;
      const [me, freshRoom] = await Promise.all([api<Profile>('/profile?summary=1'), room ? readRoom(room.id) : null]);
      update({ me, room: freshRoom, view: 'profile' });
      closeModal();
      announce('Персонаж сохранён');
    }),
    deleteProfile: () => run(async () => {
      await api('/profile', 'DELETE');
      sessionStorage.removeItem(sessionKey);
      opened.current.clear();
      update({ token: null, me: null, rooms: [], room: null, gift: null, chat: null, view: 'rooms', reveal: false });
      closeModal();
      announce('Аккаунт удалён');
    }),
    notifications() {
      const telegram = latest.current.telegram;
      if (!telegram?.requestWriteAccess || !telegram.isVersionAtLeast('6.9')) {
        announce('Откройте чат с ботом и нажмите «Старт».');
        return;
      }
      telegram.requestWriteAccess((allowed) => {
        update({ notifications: allowed });
        announce(allowed ? 'Уведомления включены' : 'Уведомления можно включить позже');
      });
    },
  };
}
