import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { normalizeLanguage, translate, type Language } from '../shared/i18n.ts';
import { API_ORIGIN, ApiError, apiUrl, request } from './api';
import { chatSeenStorageKey, inviteUrlForClient, parseDeepLink, reconcileOpenedGift, toGameListItem, unreadChatSides, upsertRoomSummary } from './game-state';
import { closeAuthBrowser, isNativeApp, listenAppUrlOpen, listenHardwareBack, openExternalAuth, triggerNativeHaptic } from './native';
import { loadTelegram, triggerHaptic, type TelegramWebApp } from './telegram-webapp';
import type { Chat, Config, Exclusion, GameDetails, GameListItem, GameModal, GameOutcome, Gift, GiftStatus, Profile, ProfileChanges, RevealData, Room, Side, View, Wishlist } from './types';

const languageKey = 'santa.language';
const sessionKey = 'santa.session';
const persistedSessionKey = 'santa.session.persist';
const sessionContextKey = 'santa.session.context';
const roomKey = 'santa.room';
const pendingInviteKey = 'santa.pending-invite';
const chatWindow = 100;

const roomPath = (id: string) => '/rooms/' + id;
const isMissingRoom = (error: unknown) => error instanceof ApiError && error.status === 404;
const isRoomView = (view: View) => view === 'room' || view === 'gift' || view === 'chat';

function readSeenChat(playerId: string | undefined, id: string, side: Side) {
  if (!playerId) return 0;
  const value = Number(localStorage.getItem(chatSeenStorageKey(playerId, id, side)) ?? 0);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function clearChatSeenForRoom(playerId: string | undefined, id: string) {
  if (!playerId) return;
  localStorage.removeItem(chatSeenStorageKey(playerId, id, 'giving'));
  localStorage.removeItem(chatSeenStorageKey(playerId, id, 'receiving'));
}

function clearChatSeenForPlayer(playerId: string | undefined) {
  if (!playerId) return;
  const prefix = 'santa.chat.seen.' + playerId + '.';
  for (let index = localStorage.length - 1; index >= 0; index--) {
    const key = localStorage.key(index);
    if (key?.startsWith(prefix)) localStorage.removeItem(key);
  }
}

async function telegramSessionContext(initData: string | undefined) {
  if (!initData || !globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(initData));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function forgetSession() {
  sessionStorage.removeItem(sessionKey);
  sessionStorage.removeItem(sessionContextKey);
  localStorage.removeItem(persistedSessionKey);
}

function saveSessionToken(token: string, telegramContext: string | null) {
  sessionStorage.setItem(sessionKey, token);
  if (telegramContext) {
    sessionStorage.setItem(sessionContextKey, telegramContext);
    localStorage.removeItem(persistedSessionKey);
  } else {
    sessionStorage.removeItem(sessionContextKey);
    localStorage.setItem(persistedSessionKey, token);
  }
}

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
  viewLoading: boolean;
  side: Side;
  gift: Gift | null;
  reveal: boolean;
  revealData: RevealData | null;
  chat: Chat | null;
  modal: GameModal | null;
  modalError: string;
  loading: boolean;
  failure: string;
}

function initialState(): GameState {
  return {
    token: sessionStorage.getItem(sessionKey) ?? localStorage.getItem(persistedSessionKey),
    language: normalizeLanguage(localStorage.getItem(languageKey)),
    config: null, notifications: false, me: null, rooms: [], room: null, view: 'rooms', viewLoading: false,
    gift: null, reveal: false, revealData: null, side: 'giving', chat: null, modal: null, modalError: '', loading: true, failure: '',
  };
}

export function useGame() {
  const [state, setState] = useState(initialState);
  // Requests and timers need the updated state before React renders it.
  const currentState = useRef(state);
  const [busy, setBusy] = useState(false);
  const actionInProgress = useRef(false);
  const navigation = useRef<AbortController | null>(null);
  const pollInProgress = useRef(false);
  const openedEnvelopes = useRef(new Set<string>());
  const pendingCreatedRoom = useRef<{ requestId: string; id: string } | null>(null);
  const [seenVersion, setSeenVersion] = useState(0);
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number>(0);

  function markChatSeen(id: string, side: Side, messages: Chat['messages'], head = 0) {
    const playerId = currentState.current.me?.id;
    if (!playerId) return;
    let latest = head;
    for (const message of messages) {
      if (!message.mine && message.id > latest) latest = message.id;
    }
    if (latest > readSeenChat(playerId, id, side)) {
      localStorage.setItem(chatSeenStorageKey(playerId, id, side), String(latest));
      setSeenVersion((value) => value + 1);
    }
  }

  function update(patch: Partial<GameState>) {
    const next = { ...currentState.current, ...patch };
    currentState.current = next;
    setState(next);
  }

  const text = (value: string) => translate(currentState.current.language, value);
  const api = <T,>(path: string, method?: string, body?: object, signal?: AbortSignal) => {
    const { token, language } = currentState.current;
    return request<T>(path, token, language, method, body, signal);
  };
  const readRoom = (id: string, signal?: AbortSignal) => api<Room>(roomPath(id) + '?summary=1', 'GET', undefined, signal);
  const chatPath = (id: string, side: Side) => roomPath(id) + '/chat?side=' + side;
  const readChat = (id: string, side: Side, after = 0, signal?: AbortSignal) =>
    api<Chat>(chatPath(id, side) + '&sync=1&after=' + after, 'GET', undefined, signal);

  function cancelNavigation() {
    navigation.current?.abort();
    navigation.current = null;
  }

  function announce(message: string) {
    setToast(text(message));
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 4300);
  }

  function showModal(modal: GameModal) {
    update({ modal, modalError: '' });
  }

  function closeModal() {
    pendingCreatedRoom.current = null;
    update({ modal: null, modalError: '' });
  }

  function forgetRoom(id: string) {
    const { me, rooms, room, view } = currentState.current;
    const remaining = rooms.filter((game) => game.id !== id);
    openedEnvelopes.current.delete(id);
    clearChatSeenForRoom(me?.id, id);
    sessionStorage.removeItem('santa.keep-open.' + id);
    if (sessionStorage.getItem(roomKey) === id) sessionStorage.removeItem(roomKey);
    if (room?.id !== id) {
      update({ rooms: remaining });
      return;
    }
    update({
      rooms: remaining, room: null, viewLoading: false, gift: null, chat: null, reveal: false, revealData: null, side: 'giving',
      ...(isRoomView(view) ? { view: 'rooms', modal: null, modalError: '' } : {}),
    });
  }

  function expireSession() {
    cancelNavigation();
    forgetSession();
    openedEnvelopes.current.clear();
    pendingCreatedRoom.current = null;
    update({ token: null, me: null, rooms: [], room: null, gift: null, chat: null, view: 'rooms',
      reveal: false, revealData: null, modal: null, modalError: '', viewLoading: false, failure: text('Войдите в игру ещё раз.') });
  }

  async function runAction(task: () => void | Promise<void>) {
    if (actionInProgress.current) return false;
    const { token } = currentState.current;
    if (navigation.current) {
      cancelNavigation();
      update({ viewLoading: false });
    }
    actionInProgress.current = true;
    setBusy(true);
    if (currentState.current.modalError) update({ modalError: '' });
    try {
      await task();
      return true;
    } catch (error) {
      if (token && token === currentState.current.token && error instanceof ApiError && error.status === 401) {
        expireSession();
        return false;
      }
      const message = error instanceof Error ? error.message : text('Сервер не смог выполнить запрос. Попробуйте ещё раз.');
      if (currentState.current.modal) update({ modalError: message });
      else announce(message);
      return false;
    } finally {
      actionInProgress.current = false;
      setBusy(false);
    }
  }

  function requireRoom() {
    const room = currentState.current.room;
    if (!room) throw new Error(text('Игра не найдена.'));
    return room;
  }

  async function selectRoom(id: string) {
    try {
      const room = await readRoom(id);
      sessionStorage.setItem(roomKey, id);
      update({
        room,
        rooms: upsertRoomSummary(currentState.current.rooms, toGameListItem(room)),
        view: 'room', gift: null, reveal: false, revealData: null, side: 'giving', chat: null,
      });
    } catch (error) {
      if (isMissingRoom(error)) forgetRoom(id);
      throw error;
    }
  }

  async function initializePlayer() {
    const [me, rooms] = await Promise.all([api<Profile>('/profile?summary=1'), api<GameListItem[]>('/rooms')]);
    const query = new URLSearchParams(location.search);
    const startParam = currentState.current.telegram?.initDataUnsafe?.start_param ?? query.get('tgWebAppStartParam') ?? '';
    const pendingInvite = sessionStorage.getItem(pendingInviteKey) ?? '';
    if (pendingInvite) sessionStorage.removeItem(pendingInviteKey);
    const invite = query.get('invite') ?? (startParam.startsWith('i_') ? startParam.slice(2) : pendingInvite);
    const linked = query.get('room') ?? (startParam.startsWith('g_') ? startParam.slice(2) : sessionStorage.getItem(roomKey));
    const firstRoom = rooms.find(({ id }) => id === linked) ?? rooms[0];
    const room = firstRoom ? await readRoom(firstRoom.id).catch((error: unknown) => {
      if (isMissingRoom(error)) return null;
      throw error;
    }) : null;
    if (room) sessionStorage.setItem(roomKey, room.id);
    else sessionStorage.removeItem(roomKey);
    openedEnvelopes.current.clear();
    update({
      me, rooms: firstRoom && !room ? rooms.filter(({ id }) => id !== firstRoom.id) : rooms,
      room, view: room ? 'room' : 'rooms', gift: null, reveal: false, revealData: null, side: 'giving', chat: null,
      language: !localStorage.getItem(languageKey) && me.locale ? normalizeLanguage(me.locale) : currentState.current.language,
      modal: invite ? { kind: 'join', code: invite } : null, modalError: '',
    });
  }

  function haptic(kind: 'light' | 'medium' | 'success') {
    triggerHaptic(currentState.current.telegram, kind);
    triggerNativeHaptic(kind);
  }

  async function startSession(data: { demo: number } | { initData: string } | { authCode: string }, context: string | null = null) {
    const locale = localStorage.getItem(languageKey) || undefined;
    const { token } = await api<{ token: string }>('/session', 'POST', { ...data, locale });
    saveSessionToken(token, context);
    update({ token, failure: '' });
    await initializePlayer();
  }

  async function startEmailAuth(endpoint: '/auth/register' | '/auth/login', payload: { name?: string; email: string; password: string }) {
    const locale = localStorage.getItem(languageKey) || undefined;
    const { token } = await api<{ token: string }>(endpoint, 'POST', { ...payload, locale });
    saveSessionToken(token, null);
    update({ token, failure: '' });
    await initializePlayer();
  }

  async function initializeTelegram() {
    if (isNativeApp()) return;
    const telegram = await loadTelegram(text);
    telegram?.ready();
    telegram?.expand();
    const user = telegram?.initDataUnsafe?.user;
    update({
      telegram,
      notifications: Boolean(user?.allows_write_to_pm),
      language: localStorage.getItem(languageKey) ? currentState.current.language : normalizeLanguage(user?.language_code),
    });
  }

  async function restoreSession() {
    try {
      await initializePlayer();
      return true;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      forgetSession();
      update({ token: null });
      return false;
    }
  }

  const handleDeepLink = useEffectEvent(async (rawUrl: string) => {
    const parsed = parseDeepLink(rawUrl);
    if (!parsed) return;
    const { authCode, authError, invite } = parsed;
    if (authCode || authError) {
      await closeAuthBrowser();
    }
    if (authError) {
      announce(authError === 'cancelled' ? 'Вход через Google отменён' : 'Не удалось войти через Google. Попробуйте ещё раз.');
      return;
    }
    if (authCode) {
      await runAction(async () => {
        await startSession({ authCode }, null);
        if (invite) showModal({ kind: 'join', code: invite });
      });
      return;
    }
    if (invite) {
      if (currentState.current.me) showModal({ kind: 'join', code: invite });
      else sessionStorage.setItem(pendingInviteKey, invite);
    }
  });

  const boot = useEffectEvent(async () => {
    try {
      const config = await api<Config>('/config');
      update({ config });
      if (config.telegram && !isNativeApp()) await initializeTelegram();
      const initData = currentState.current.telegram?.initData;
      const context = initData ? await telegramSessionContext(initData) : null;
      const savedTelegramContext = sessionStorage.getItem(sessionContextKey);
      // A Telegram WebView session may survive a change of Telegram account.
      if (initData) {
        if (!context || savedTelegramContext !== context) {
          forgetSession();
          update({ token: null });
        }
      } else if (savedTelegramContext) {
        forgetSession();
        update({ token: null });
      }

      const query = new URLSearchParams(location.search);
      const authCode = query.get('authCode');
      const authError = query.get('authError');
      if (authCode || authError) {
        const cleanUrl = new URL(location.href);
        cleanUrl.searchParams.delete('authCode');
        cleanUrl.searchParams.delete('authError');
        history.replaceState(null, '', cleanUrl);
      }
      if (authError) {
        announce(authError === 'cancelled' ? 'Вход через Google отменён' : 'Не удалось войти через Google. Попробуйте ещё раз.');
      }
      if (authCode) {
        await startSession({ authCode }, null);
        return;
      }

      if (currentState.current.token && await restoreSession()) return;

      if (initData) await startSession({ initData }, context);
    } catch (error) {
      update({ failure: error instanceof Error ? error.message : text('Сервер не смог выполнить запрос. Попробуйте ещё раз.') });
    } finally {
      update({ loading: false });
    }
  });

  useEffect(() => {
    void boot();
    const stopLinks = listenAppUrlOpen((url) => void handleDeepLink(url));
    return () => {
      stopLinks();
      cancelNavigation();
      window.clearTimeout(toastTimer.current);
    };
  }, []);

  async function readView(view: View, room: Room | null, side: Side, signal?: AbortSignal): Promise<Partial<GameState>> {
    if (view === 'profile') return { me: await api<Profile>('/profile?summary=1', 'GET', undefined, signal) };
    if (view === 'rooms') return { rooms: await api<GameListItem[]>('/rooms', 'GET', undefined, signal) };
    if (!room || view === 'settings') return {};
    if (view === 'chat' && room.drawn) {
      const chat = await readChat(room.id, side, 0, signal);
      markChatSeen(room.id, side, chat.messages, room.chatHeads?.[side] ?? 0);
      const otherSide: Side = side === 'giving' ? 'receiving' : 'giving';
      const nextOtherHead = chat.otherHead ?? 0;
      const nextChatHeads = room.chatHeads
        ? { ...room.chatHeads, [otherSide]: nextOtherHead }
        : { giving: 0, receiving: 0, [otherSide]: nextOtherHead };
      return { chat, room: { ...room, ...(chat.outcome ? { outcome: chat.outcome } : {}), chatHeads: nextChatHeads } };
    }
    const updatedRoom = await readRoom(room.id, signal);
    const patch: Partial<GameState> = {
      room: updatedRoom,
      rooms: upsertRoomSummary(currentState.current.rooms, toGameListItem(updatedRoom)),
    };
    if (view === 'chat') {
      const chat = updatedRoom.drawn ? await readChat(room.id, side, 0, signal) : null;
      if (chat) markChatSeen(room.id, side, chat.messages, updatedRoom.chatHeads?.[side] ?? 0);
      patch.chat = chat;
    }
    if (view === 'gift') {
      const showOpenedEnvelope = updatedRoom.drawn && updatedRoom.outcome !== 'cancelled' && openedEnvelopes.current.has(room.id);
      const showReveal = Boolean(updatedRoom.revealed) && updatedRoom.outcome !== 'cancelled';
      const [gift, revealData] = await Promise.all([
        showOpenedEnvelope ? api<Gift>(roomPath(room.id) + '/gift', 'GET', undefined, signal) : Promise.resolve(null),
        showReveal ? api<RevealData>(roomPath(room.id) + '/reveal', 'GET', undefined, signal) : Promise.resolve(null),
      ]);
      patch.gift = gift;
      patch.revealData = revealData;
    }
    return patch;
  }

  async function navigate(view: View) {
    const { room, side } = currentState.current;
    const patch = await readView(view, room, side);
    update({ ...patch, view, reveal: false });
  }

  async function visit(view: View, side = currentState.current.side) {
    if (actionInProgress.current) return;
    const previous = currentState.current;
    if (navigation.current && previous.view === view && previous.side === side) return;
    cancelNavigation();
    if (view === 'settings') {
      update({ view, side, reveal: false, viewLoading: false });
      return;
    }

    const controller = new AbortController();
    navigation.current = controller;
    const switchingChat = view === 'chat' && (previous.view !== 'chat' || previous.side !== side);
    const returningToEnvelope = view === 'gift' && previous.room?.drawn &&
      previous.room.outcome !== 'cancelled' && openedEnvelopes.current.has(previous.room.id);
    const loadingReveal = view === 'gift' && Boolean(previous.room?.revealed) && previous.room?.outcome !== 'cancelled';
    update({
      view, side, reveal: false, viewLoading: view === 'chat' || Boolean(returningToEnvelope) || loadingReveal,
      ...(switchingChat ? { chat: null } : {}),
      ...(view === 'gift' && previous.view !== 'gift' ? { gift: null, revealData: null } : {}),
    });
    try {
      const patch = await readView(view, previous.room, side, controller.signal);
      if (navigation.current !== controller) return;
      const roomId = previous.room?.id;
      if (roomId && patch.rooms && !patch.rooms.some(({ id }) => id === roomId)) forgetRoom(roomId);
      update({ ...patch, viewLoading: false });
    } catch (error) {
      if (navigation.current !== controller) return;
      if (error instanceof ApiError && error.status === 401) expireSession();
      else {
        if (previous.room && isRoomView(view) && isMissingRoom(error)) forgetRoom(previous.room.id);
        announce(error instanceof Error ? error.message : 'Сервер не смог выполнить запрос. Попробуйте ещё раз.');
      }
    } finally {
      if (navigation.current === controller) {
        navigation.current = null;
        if (currentState.current.viewLoading) update({ viewLoading: false });
      }
    }
  }

  async function refreshChat({ afterSend = false } = {}) {
    const { room, side, chat } = currentState.current;
    if (!room) return;
    const chatUpdate = await readChat(room.id, side, chat?.messages.at(-1)?.id);
    // The player may have switched conversations while the request was in flight.
    const active = currentState.current;
    if (active.room?.id !== room.id || active.view !== 'chat' || active.side !== side || active.chat !== chat) return;
    if (!afterSend && (actionInProgress.current || navigation.current)) return;

    const { outcome } = chatUpdate;
    const otherSide: Side = side === 'giving' ? 'receiving' : 'giving';
    const nextOtherHead = chatUpdate.otherHead ?? 0;
    const outcomeChanged = outcome !== undefined && outcome !== active.room.outcome;
    const otherHeadChanged = nextOtherHead !== (active.room.chatHeads?.[otherSide] ?? 0);
    const sendAccessChanged = chatUpdate.canSend !== chat?.canSend || chatUpdate.counterpartDeleted !== chat?.counterpartDeleted;
    if (!sendAccessChanged && !chatUpdate.messages.length && !outcomeChanged && !otherHeadChanged) return;

    const nextChatHeads = otherHeadChanged
      ? { giving: active.room.chatHeads?.giving ?? 0, receiving: active.room.chatHeads?.receiving ?? 0, [otherSide]: nextOtherHead }
      : active.room.chatHeads;
    const updatedRoom = outcomeChanged || otherHeadChanged
      ? { ...active.room, ...(outcomeChanged ? { outcome } : {}), chatHeads: nextChatHeads }
      : active.room;
    const messages = chatUpdate.counterpartDeleted ? [] : [...(chat?.messages ?? []), ...chatUpdate.messages].slice(-chatWindow);
    markChatSeen(room.id, side, messages, updatedRoom.chatHeads?.[side] ?? 0);
    update({
      room: updatedRoom,
      ...(outcomeChanged ? { rooms: upsertRoomSummary(active.rooms, toGameListItem(updatedRoom)) } : {}),
      chat: { ...chatUpdate, messages },
    });
  }

  const poll = useEffectEvent(async () => {
    const { view, room, side, modal, token, gift, revealData } = currentState.current;
    if (!room || modal || document.hidden || actionInProgress.current || navigation.current || pollInProgress.current) return;
    pollInProgress.current = true;
    try {
      if (view === 'chat' && room.drawn) {
        await refreshChat();
        return;
      }
      if (!isRoomView(view)) return;
      const updatedRoom = await readRoom(room.id);
      if (JSON.stringify(updatedRoom) === JSON.stringify(room)) return;
      const drawJustFinished = updatedRoom.drawn && !room.drawn;
      const chat = view === 'chat' && drawJustFinished ? await readChat(room.id, side) : currentState.current.chat;
      let nextGift = gift;
      if (view === 'gift' && gift) {
        if (!updatedRoom.drawn || updatedRoom.outcome === 'cancelled') {
          nextGift = null;
        } else {
          nextGift = await api<Gift>(roomPath(room.id) + '/gift')
            .catch(() => reconcileOpenedGift(updatedRoom, gift));
        }
      } else if (gift) {
        nextGift = reconcileOpenedGift(updatedRoom, gift);
      }
      let nextRevealData = revealData;
      if (view === 'gift') {
        if (updatedRoom.revealed && updatedRoom.outcome !== 'cancelled') {
          nextRevealData = await api<RevealData>(roomPath(room.id) + '/reveal').catch(() => revealData);
        } else {
          nextRevealData = null;
        }
      } else if (updatedRoom.outcome === 'cancelled') {
        nextRevealData = null;
      }
      const active = currentState.current;
      if (active.room !== room || active.view !== view || active.side !== side || active.gift !== gift || active.revealData !== revealData) return;
      if (active.modal || actionInProgress.current || navigation.current || document.hidden) return;
      update({
        room: updatedRoom,
        rooms: upsertRoomSummary(active.rooms, toGameListItem(updatedRoom)),
        chat,
        ...(nextGift !== gift ? { gift: nextGift, reveal: false } : {}),
        ...(nextRevealData !== revealData ? { revealData: nextRevealData } : {}),
      });
    } catch (error) {
      const active = currentState.current;
      if (token && token === active.token && !actionInProgress.current) {
        if (error instanceof ApiError && error.status === 401) expireSession();
        else if (active.room === room && active.view === view && !active.modal && !navigation.current && isMissingRoom(error)) {
          forgetRoom(room.id);
          announce('Игра не найдена.');
        }
      }
      // The next refresh retries. Explicit actions show their own errors.
    } finally {
      pollInProgress.current = false;
    }
  });

  useEffect(() => {
    const timer = window.setInterval(() => void poll(), 4000);
    return () => window.clearInterval(timer);
  }, []);

  const handleBack = useEffectEvent(() => {
    if (actionInProgress.current) return;
    if (currentState.current.modal) closeModal();
    else if (currentState.current.view === 'settings') void visit('profile');
  });

  const handleHardwareBack = useEffectEvent(() => {
    if (actionInProgress.current) return true;
    const { modal, view } = currentState.current;
    if (modal) {
      closeModal();
      return true;
    }
    if (view === 'settings') {
      void visit('profile');
      return true;
    }
    if (view === 'gift' || view === 'chat') {
      void visit('room');
      return true;
    }
    if (view === 'room') {
      void visit('rooms');
      return true;
    }
    return false;
  });

  useEffect(() => listenHardwareBack(() => handleHardwareBack()), []);

  useEffect(() => {
    const back = state.telegram?.BackButton;
    if (!back) return;
    if (!state.modal && state.view !== 'settings') {
      back.hide();
      return;
    }
    back.onClick(handleBack);
    back.show();
    return () => {
      back.offClick(handleBack);
      back.hide();
    };
  }, [state.telegram, state.modal, state.view]);

  void seenVersion;
  const unread = unreadChatSides(state.room, (side) => state.room ? readSeenChat(state.me?.id, state.room.id, side) : 0);

  return {
    state, busy, toast, unread,
    showModal, closeModal, announce,
    view: (view: View) => visit(view),
    side: (side: Side) => visit('chat', side),
    room: (id: string) => currentState.current.room?.id === id ? visit('room') : runAction(() => selectRoom(id)),
    demo: (demo: number) => runAction(() => startSession({ demo })),
    register: (name: string, email: string, password: string) => runAction(() => startEmailAuth('/auth/register', { name, email, password })),
    login: (email: string, password: string) => runAction(() => startEmailAuth('/auth/login', { email, password })),
    googleSignIn: () => {
      const invite = new URLSearchParams(location.search).get('invite') ?? sessionStorage.getItem(pendingInviteKey) ?? '';
      const params = new URLSearchParams({ platform: isNativeApp() ? 'app' : 'web' });
      if (invite) params.set('invite', invite);
      void openExternalAuth(apiUrl('/auth/google/start?' + params.toString()));
    },
    logout: () => runAction(async () => {
      try {
        await api('/auth/logout', 'POST');
      } catch {
        // Always clear local session even if the server token already expired.
      }
      cancelNavigation();
      forgetSession();
      sessionStorage.removeItem(roomKey);
      openedEnvelopes.current.clear();
      pendingCreatedRoom.current = null;
      update({ token: null, me: null, rooms: [], room: null, gift: null, chat: null, view: 'rooms', reveal: false, revealData: null, modal: null, modalError: '' });
      announce('Вы вышли из аккаунта');
    }),
    language: (locale: Language) => runAction(async () => {
      if (localStorage.getItem(languageKey) === locale) return;
      if (currentState.current.me) await api('/profile/language', 'PUT', { locale });
      localStorage.setItem(languageKey, locale);
      setToast('');
      haptic('light');
      update({ language: locale });
    }),
    invite() {
      const room = requireRoom();
      const baseOrigin = API_ORIGIN || location.origin;
      const inTelegram = Boolean(currentState.current.telegram?.initData);
      showModal({ kind: 'invite', code: room.code, url: inviteUrlForClient(room, baseOrigin, inTelegram), title: room.title });
    },
    join: (code: string) => runAction(async () => {
      const { id } = await api<{ id: string }>('/join', 'POST', { code });
      const url = new URL(location.href);
      url.searchParams.delete('invite');
      history.replaceState(null, '', url);
      await selectRoom(id);
      closeModal();
    }),
    create: (details: GameDetails) => runAction(async () => {
      let id = details.requestId && pendingCreatedRoom.current?.requestId === details.requestId
        ? pendingCreatedRoom.current.id
        : null;
      if (!id) {
        ({ id } = await api<{ id: string }>('/rooms', 'POST', details));
        if (details.requestId) pendingCreatedRoom.current = { requestId: details.requestId, id };
        update({
          rooms: upsertRoomSummary(currentState.current.rooms, {
            id,
            title: details.title,
            budget: details.budget,
            currency: details.currency,
            drawAt: details.drawAt,
            giftAt: details.giftAt,
            drawDay: details.drawDay,
            giftDay: details.giftDay,
            drawn: false,
            outcome: null,
            count: 1,
          }),
        });
      }
      try {
        await selectRoom(id);
      } catch (error) {
        if (isMissingRoom(error)) pendingCreatedRoom.current = null;
        throw error;
      }
      pendingCreatedRoom.current = null;
      closeModal();
      haptic('light');
      announce('Игра создана');
    }),
    editRoom: (details: GameDetails) => runAction(async () => {
      const { id } = requireRoom();
      await api(roomPath(id), 'PATCH', details);
      const updatedRoom = await readRoom(id);
      update({
        room: updatedRoom,
        rooms: upsertRoomSummary(currentState.current.rooms, toGameListItem(updatedRoom)),
      });
      closeModal();
      haptic('light');
      announce('Изменения сохранены');
    }),
    draw: () => runAction(async () => {
      const { id } = requireRoom();
      await api(roomPath(id) + '/draw', 'POST');
      closeModal();
      await navigate('gift');
      haptic('success');
    }),
    revealPairs: () => runAction(async () => {
      const { id } = requireRoom();
      await api(roomPath(id) + '/reveal', 'POST');
      closeModal();
      await navigate('gift');
      haptic('success');
      announce('Пары раскрыты');
    }),
    saveThanks: (payload: { text: string; photo?: string }) => runAction(async () => {
      const { id } = requireRoom();
      await api(roomPath(id) + '/thanks', 'PUT', payload);
      const [updatedRoom, revealData] = await Promise.all([
        readRoom(id),
        api<RevealData>(roomPath(id) + '/reveal'),
      ]);
      update({
        room: updatedRoom,
        rooms: upsertRoomSummary(currentState.current.rooms, toGameListItem(updatedRoom)),
        revealData,
      });
      closeModal();
      haptic('success');
      announce('Благодарность отправлена');
    }),
    finish: (outcome: GameOutcome) => runAction(async () => {
      const { id } = requireRoom();
      await api(roomPath(id) + '/outcome', 'PUT', { outcome });
      await navigate('room');
      closeModal();
      announce(outcome === 'completed' ? 'Игра завершена' : 'Игра отменена');
    }),
    deleteRoom: () => runAction(async () => {
      const { id } = requireRoom();
      try {
        await api(roomPath(id), 'DELETE');
      } catch (error) {
        if (!isMissingRoom(error)) throw error;
      }
      forgetRoom(id);
      announce('Игра удалена');
    }),
    exclusion: (method: 'PUT' | 'DELETE', pair: Exclusion) => runAction(async () => {
      const { id } = requireRoom();
      await api(roomPath(id) + '/exclusions', method, pair);
      update({ room: await readRoom(id) });
    }),
    openGift: () => runAction(async () => {
      const { id } = requireRoom();
      const gift = await api<Gift>(roomPath(id) + '/gift');
      openedEnvelopes.current.add(id);
      haptic('medium');
      update({ gift, reveal: true });
    }),
    status: (status: GiftStatus) => runAction(async () => {
      const { id } = requireRoom();
      await api(roomPath(id) + '/status', 'PUT', { status });
      await navigate('gift');
      haptic('success');
      announce(status === 'bought' ? 'Покупка отмечена' : 'Получение отмечено');
    }),
    send: (value: string) => runAction(async () => {
      const { id } = requireRoom();
      await api(chatPath(id, currentState.current.side), 'POST', { text: value });
      haptic('light');
      await refreshChat({ afterSend: true }).catch(() => {});
    }),
    readWishlist: () => runAction(async () => {
      const wishlist = await api<Wishlist>(roomPath(requireRoom().id) + '/wishlist');
      showModal({ kind: 'wishlist', wishlist });
    }),
    saveWishlist: (wishlist: Wishlist) => runAction(async () => {
      const { id } = requireRoom();
      await api(roomPath(id) + '/wishlist', 'PUT', wishlist);
      update({ room: await readRoom(id) });
      closeModal();
      announce('Вишлист сохранён');
    }),
    saveProfile: (profile: ProfileChanges) => runAction(async () => {
      await api('/profile', 'PATCH', profile);
      const { room } = currentState.current;
      const [me, freshRoom] = await Promise.all([api<Profile>('/profile?summary=1'), room ? readRoom(room.id) : null]);
      update({ me, room: freshRoom, view: 'profile' });
      closeModal();
      announce('Персонаж сохранён');
    }),
    deleteProfile: () => runAction(async () => {
      const playerId = currentState.current.me?.id;
      await api('/profile', 'DELETE');
      forgetSession();
      clearChatSeenForPlayer(playerId);
      openedEnvelopes.current.clear();
      pendingCreatedRoom.current = null;
      update({ token: null, me: null, rooms: [], room: null, gift: null, chat: null, view: 'rooms', reveal: false, revealData: null });
      closeModal();
      announce('Аккаунт удалён');
    }),
    notifications() {
      const telegram = currentState.current.telegram;
      if (!telegram?.requestWriteAccess || !telegram.isVersionAtLeast('6.9')) {
        announce('Откройте чат с ботом и нажмите «Старт».');
        return;
      }
      telegram.requestWriteAccess((allowed) => {
        update({ notifications: allowed });
        if (allowed && currentState.current.me?.notificationsEnabled === false) {
          void runAction(async () => {
            await api('/profile/notifications', 'PUT', { enabled: true });
            const me = currentState.current.me;
            if (me) update({ me: { ...me, notificationsEnabled: true } });
            announce('Уведомления включены');
          });
          return;
        }
        announce(allowed ? 'Уведомления включены' : 'Уведомления можно включить позже');
      });
    },
    toggleNotifications: (enabled: boolean) => runAction(async () => {
      await api('/profile/notifications', 'PUT', { enabled });
      const me = currentState.current.me;
      if (me) update({ me: { ...me, notificationsEnabled: enabled } });
      haptic('light');
      announce(enabled ? 'Уведомления включены' : 'Уведомления выключены');
    }),
  };
}
