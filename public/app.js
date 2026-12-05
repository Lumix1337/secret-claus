import { paint } from './art.js';
import { characterChoices } from './character-choices.js';
import { icon } from './icons.js';
import { setSnow, setSnowColor, snowEnabled } from './snow.js';
import { prepareWishlistPhoto } from './wishlist-photo.js';
import { formatGameDate, normalizeLanguage, translate } from './i18n.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const query = new URLSearchParams(location.search);
const languageKey = 'santa.language';
const themeKey = 'santa.theme';
const chatWindow = 100;
const themes = [['pine', 'Тёмная'], ['red-white', 'Красно-белая']];
let savedLanguage = localStorage.getItem(languageKey);
let language = normalizeLanguage(savedLanguage);
const t = (text, values) => translate(language, text, values);
const languages = [['ru', 'RU', 'Русский'], ['kk', 'KZ', 'Қазақша'], ['en', 'EN', 'English']];
const state = {
  token: sessionStorage.getItem('santa.session'), me: null, rooms: [], room: null,
  view: 'room', gift: null, side: 'giving', chat: null, opened: new Set(),
};
const esc = (value = '') => String(value).replace(/[&<>"']/g, (symbol) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[symbol]);
const avatar = (look, extra = '') => '<canvas class="avatar ' + extra + '" width="128" height="112" aria-hidden="true" data-character="' + esc(JSON.stringify(look)) + '"></canvas>';
const count = (value) => new Intl.NumberFormat(language).format(value);
const money = (room) => new Intl.NumberFormat(language, {
  style: 'currency', currency: room.currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0,
}).format(room.budget);
const date = (iso, day) => formatGameDate(language, iso, day);
const button = (action, label, theme = 'secondary', value = '') =>
  '<button type="button" class="button ' + theme + '" data-action="' + action + '" data-value="' + esc(value) + '">' + label + '</button>';
const empty = (title, message, action = '') =>
  '<div class="empty panel"><span class="empty-mark">' + icon('gift') + '</span><h2>' + title + '</h2><p>' + message + '</p>' + action + '</div>';

let toastTimer;
function announce(message) {
  toast.textContent = message;
  toast.classList.add('shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('shown'), 4300);
}

async function api(path, method = 'GET', body) {
  const headers = { 'X-Santa-Language': language };
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  let data;
  try {
    response = await fetch('/api' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    data = await response.json();
  } catch {
    throw new Error(t('Не удалось подключиться к игре. Проверьте интернет и попробуйте ещё раз.'));
  }
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
  return data;
}

const brand = () => '<div class="brand"><span class="brand-mark">' + icon('gift') + '</span><span>' + t('Тайный Санта') + '</span></div>';
const navigation = [
  ['rooms', 'games', 'Игры'],
  ['room', 'room', 'Комната'],
  ['gift', 'mail', 'Конверт'],
  ['chat', 'chat', 'Чат'],
  ['profile', 'user', 'Профиль'],
];

function applyLanguage(value) {
  language = normalizeLanguage(value);
  document.documentElement.lang = language;
  document.title = t('Тайный Санта');
  const loading = app.querySelector('.splash-status p');
  if (loading) loading.textContent = t('Загружаем Тайного Санту…');
}

function languagePicker() {
  return '<div class="language-picker" role="group" aria-label="' + t('Язык интерфейса') + '">' + languages.map(([code, label, name]) =>
    '<button type="button" class="button outline" data-action="language" data-value="' + code +
    '" aria-pressed="' + (code === language) + '" aria-label="' + name + '" lang="' + code + '">' + label + '</button>').join('') + '</div>';
}

function syncThemeColors() {
  const colors = getComputedStyle(document.documentElement);
  const background = colors.getPropertyValue('--bg').trim();
  const panel = colors.getPropertyValue('--side').trim();
  document.querySelector('meta[name="theme-color"]').content = panel;
  setSnowColor(colors.getPropertyValue('--snow-color').trim());

  const telegram = state.telegram;
  if (telegram?.isVersionAtLeast('6.1')) telegram.setBackgroundColor(background);
  if (telegram?.isVersionAtLeast('7.0')) telegram.setHeaderColor(panel);
  if (telegram?.isVersionAtLeast('7.10')) telegram.setBottomBarColor(panel);
}

function applyTheme(value) {
  const theme = themes.some(([key]) => key === value) ? value : 'pine';
  document.documentElement.dataset.theme = theme;
  const selected = app.querySelector('.theme-picker input[value="' + theme + '"]');
  if (selected) selected.checked = true;
  syncThemeColors();
}

function themePicker() {
  return '<fieldset class="theme-picker"><legend>' + t('Тема') + '</legend><div class="theme-options">' +
    themes.map(([key, label]) => '<label class="theme-option"><input type="radio" name="theme" value="' + key +
      '"' + (document.documentElement.dataset.theme === key ? ' checked' : '') +
      '><span class="theme-option-face"><span class="theme-swatch" data-palette="' + key + '" aria-hidden="true"></span>' +
      '<span class="theme-option-caption"><span>' + t(label) + '</span><span class="theme-radio" aria-hidden="true">' +
      icon('check') + '</span></span></span></label>').join('') + '</div></fieldset>';
}

function render(revealGift = false) {
  if (!state.me) {
    app.innerHTML = '<main class="signin"><div class="signin-card panel">' + brand() +
      '<h1>' + t('Зимняя почта') + '</h1>' + (state.config?.demo
        ? '<p>' + t('Выберите профиль, чтобы войти в демонстрационную комнату.') + '</p><div class="demo-options">' +
          state.config.demoPlayers.map((player, index) => button('demo', avatar(player.avatar) + esc(player.name), 'pick', index)).join('') + '</div>'
        : '<p>' + t('Откройте игру через бота в Telegram, чтобы войти.') + '</p>') + languagePicker() + '</div></main>';
    paint(app);
    return;
  }
  const { room, view, config } = state;
  const tabs = navigation.map(([key, symbol, label]) => {
    const current = view === key ? 'page' : key === 'profile' && view === 'settings' ? 'location' : null;
    const unavailable = !room && ['room', 'gift', 'chat'].includes(key);
    return '<button type="button" class="nav-button" data-action="view" data-value="' + key + '"' +
      (current ? ' aria-current="' + current + '"' : '') + (unavailable ? ' disabled' : '') +
      '><span class="nav-icon">' + icon(symbol) + '</span><span>' + t(label) + '</span></button>';
  }).join('');
  let main;
  if (view === 'profile') main = profilePage();
  else if (view === 'settings') main = settingsPage();
  else if (view === 'rooms' || !room) main = roomsPage();
  else if (view === 'room') main = roomPage(room);
  else if (view === 'gift') main = giftPage(room, revealGift);
  else main = chatPage(room);
  app.innerHTML = '<div class="shell"><aside class="sidebar">' + brand() + '<nav aria-label="' + t('Основная навигация') + '">' + tabs + '</nav>' +
    '<div class="side-footer">' + (config.demo ? '<span class="demo-pill"><i></i> ' + t('Локальное демо') + '</span>' : '') + '</div></aside>' +
    '<main class="main" tabindex="-1"><div class="content">' + main + '</div></main></div>';
  paint(app);
}

function roomsPage() {
  return '<div class="page-title"><div><h1>' + t('Мои игры') + '</h1></div><div class="page-actions">' +
    button('join', t('Вступить по коду'), 'outline') +
    (state.rooms.length ? button('create', icon('plus') + t('Новая игра'), 'primary') : '') + '</div></div>' + (state.rooms.length
      ? '<div class="room-list">' + state.rooms.map((room) =>
        '<button class="game-card panel" data-action="room" data-value="' + esc(room.id) + '"><span class="game-icon">' + icon('gift') + '</span><span><strong>' +
        esc(room.title) + '</strong><small>' + t('Игроков: {count}', { count: count(room.count) }) + ' · ' + money(room) + ' · ' + (room.drawn ? t('Жеребьёвка прошла') : t('Подготовка')) +
        '</small></span><span class="game-arrow">' + icon('arrow') + '</span></button>').join('') + '</div>'
      : empty(t('У вас пока нет игр'), t('Создайте комнату и пригласите друзей.'), button('create', t('Создать игру'), 'primary')));
}

function roomPage(room) {
  const activePlayers = room.participants.filter((player) => !player.deleted);
  const ready = activePlayers.filter((player) => player.ready).length;
  const ownWishlistReady = activePlayers.some((player) => player.id === state.me.id && player.ready);
  const stage = room.drawn ? t('Жеребьёвка прошла') : t('Подготовка');
  const canDraw = !room.drawn && room.host && activePlayers.length >= 3;
  const nextAction = room.drawn
    ? button('view', icon('mail') + t('Мой конверт'), 'primary', 'gift')
    : (canDraw ? button('draw', icon('shuffle') + t('Провести жеребьёвку'), 'primary') : '') +
      button('invite', icon('link') + t('Пригласить друзей'), canDraw ? 'hero-secondary' : 'primary');
  const facts = [
    ['gift', t('Бюджет подарка'), money(room)],
    ['calendar', t('Жеребьёвка'), date(room.drawAt, room.drawDay)],
    ['calendar', t('Вручение'), date(room.giftAt, room.giftDay)],
  ];
  const organizer = !room.drawn && room.host
    ? '<section class="panel details"><h2>' + t('Управление игрой') + '</h2><div class="detail-actions">' +
      (canDraw ? '' :
        '<p class="field-note">' + t('Для жеребьёвки нужны хотя бы три игрока.') + '</p>') +
      button('exclusions', t('Исключения') + (room.exclusions.length ? ' · ' + room.exclusions.length : ''), 'outline') + '</div></section>'
    : '';
  const progress = room.progress ? '<section class="panel details progress"><h2>' + t('Прогресс обмена') + '</h2><dl><div><dt>' + t('Куплено') + '</dt><dd>' +
      t('{done} из {total}', { done: count(room.progress.bought), total: count(room.progress.total) }) + '</dd></div><div><dt>' + t('Получено') + '</dt><dd>' +
      t('{done} из {total}', { done: count(room.progress.received), total: count(room.progress.total) }) + '</dd></div></dl></section>' : '';
  return '<section class="hero"><canvas id="winter" width="800" height="390" aria-hidden="true"></canvas><div class="hero-copy">' +
    '<span class="stage"><i></i>' + stage + '</span><h1>' + esc(room.title) + '</h1><div class="hero-actions">' + nextAction + '</div></div></section>' +
    '<dl class="panel room-facts">' + facts.map(([symbol, label, value]) => '<div><span class="room-fact-icon">' + icon(symbol) +
      '</span><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>' +
    '<div class="room-grid' + (organizer || progress ? ' with-aside' : '') + '"><div class="room-main">' +
    '<section class="panel room-wishlist"><span class="room-wish-icon">' + icon('list') + '</span><div><h2>' + t('Мой вишлист') + '</h2><p>' +
      (ownWishlistReady ? t('Вишлист заполнен') : t('Подскажите Санте, что вас порадует.')) + '</p></div>' +
      button('wishlist', ownWishlistReady ? t('Редактировать') : t('Заполнить'), ownWishlistReady ? 'secondary' : 'primary') + '</section>' +
    '<section class="panel roster"><div class="section-head"><div><h2>' + t('Участники') + ' <span class="count">' +
      count(activePlayers.length) + '</span></h2><p>' + t('Готовые вишлисты: {ready} из {total}', { ready: count(ready), total: count(activePlayers.length) }) +
      '</p></div>' + button('view', t('Мой персонаж'), 'outline', 'profile') + '</div><div class="people">' + room.participants.map((player) => {
        const role = player.deleted ? t('Покинул игру') : player.id === room.hostId
          ? (player.id === state.me.id ? t('Вы') + ' · ' : '') + t('Организатор')
          : player.id === state.me.id ? t('Вы') : t('Участник');
        return '<div class="person"><div class="player-art">' + avatar(player.avatar) +
          (player.ready && !player.deleted ? '<span class="person-ready" role="img" aria-label="' + t('Вишлист заполнен') + '">' + icon('check') + '</span>' : '') +
          '</div><strong>' + (player.deleted ? t('Игрок удалён') : esc(player.name)) + '</strong><small>' + role + '</small></div>';
      }).join('') + '</div></section></div>' +
    (organizer || progress ? '<aside class="room-aside">' + organizer + progress + '</aside>' : '') + '</div>';
}

function profilePage() {
  return '<div class="profile-home"><div class="page-title"><h1>' + t('Профиль') + '</h1></div><section class="panel profile-hero">' +
    '<div class="profile-avatar">' + avatar(state.me.avatar) + '</div><div class="profile-identity"><h2>' + esc(state.me.name) + '</h2>' +
    button('profile', t('Редактировать персонажа'), 'primary') + '</div></section>' +
    '<div class="panel profile-links"><button type="button" class="setting-row setting-link" data-action="defaults">' +
    '<span class="setting-icon">' + icon('list') + '</span><span class="setting-copy"><strong>' + t('Личный вишлист') + '</strong>' +
    '<small>' + t('Желания, ссылки и фото подарков') + '</small></span>' + icon('chevron') + '</button>' +
    '<button type="button" class="setting-row setting-link" data-action="view" data-value="settings">' +
    '<span class="setting-icon">' + icon('settings') + '</span><span class="setting-copy"><strong>' + t('Настройки') + '</strong>' +
    '<small>' + t('Оформление и данные аккаунта') + '</small></span>' + icon('chevron') + '</button></div></div>';
}

function settingsPage() {
  const { config, notifications } = state;
  const switcher = '<label class="switch" for="snow-setting"><input id="snow-setting" type="checkbox" role="switch"' +
    ' aria-labelledby="snow-title" aria-describedby="snow-description"' + (snowEnabled() ? ' checked' : '') + '><span aria-hidden="true"></span></label>';
  return '<div class="settings-title">' + button('view', icon('chevron') + t('К профилю'), 'quiet back-link', 'profile') +
    '<div class="page-title"><h1>' + t('Настройки') + '</h1></div></div><div class="settings-list">' +
    '<section class="panel settings-panel"><h2>' + t('Язык интерфейса') + '</h2><div class="setting-row">' + languagePicker() + '</div></section>' +
    '<section class="panel settings-panel"><h2>' + t('Оформление') + '</h2>' + themePicker() +
    '<div class="setting-row"><div class="setting-icon">' + icon('snow') +
    '</div><div class="setting-copy"><strong id="snow-title">' + t('Снег на фоне') + '</strong><p id="snow-description">' + t('Настройка сохраняется на этом устройстве.') + '</p></div>' + switcher +
    '</div></section>' + (config.telegram
      ? '<section class="panel settings-panel"><h2>' + t('Уведомления') + '</h2><div class="setting-row"><div class="setting-icon">' + icon('bell') +
        '</div><div class="setting-copy"><strong>Telegram</strong><p>' + t('Жеребьёвка, сообщения и напоминания о вручении.') + '</p></div>' +
        (notifications ? '<span class="setting-status">' + icon('check') + ' ' + t('Включены') + '</span>' : button('notifications', t('Включить'))) + '</div></section>'
      : '') + (config.demo
      ? '<section class="panel settings-panel"><h2>' + t('Локальное демо') + '</h2><div class="setting-row"><label class="setting-copy" for="demo-profile">' +
        '<strong>' + t('Тестовый игрок') + '</strong><small>' + t('Смените профиль, чтобы увидеть игру глазами другого участника.') + '</small></label>' +
        '<select id="demo-profile"><option value="">' + t('Сменить игрока') + '</option>' +
        config.demoPlayers.map(({ name }, index) => '<option value="' + index + '">' + esc(name) + '</option>').join('') + '</select></div></section>'
      : '') + '<section class="panel settings-panel"><h2>' + t('Данные аккаунта') + '</h2><div class="setting-row"><div class="setting-copy">' +
    '<strong>' + t('Удаление аккаунта') + '</strong><p>' + t('Игровой профиль, вишлисты и переписки будут удалены.') + '</p></div>' + button('delete', t('Удалить аккаунт'), 'danger') +
    '</div></section></div>';
}

function roomHeading(title, room) {
  return '<div class="page-title"><div><h1>' + title + '</h1><p class="room-caption">' + icon('room') +
    '<span>' + esc(room.title) + '</span></p></div></div>';
}

function wishesView(wishlist) {
  const items = wishlist?.items ?? [];
  return (items.length ? '<ul class="wish-list">' + items.map((item) => '<li class="panel wish-card">' +
      '<div class="wish-card-media">' + (item.photo ? '<img src="' + esc(item.photo) + '" alt="" loading="lazy">' : icon('gift')) + '</div>' +
      '<div class="wish-card-copy"><h3>' + esc(item.title) + '</h3>' +
      (item.note ? '<p>' + esc(item.note) + '</p>' : '') +
      (item.url ? '<a href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer">' + t('Открыть ссылку ↗') + '</a>' : '') + '</div></li>').join('') +
      '</ul>' : '<p class="wishlist-empty">' + t('У получателя пока нет желаний в списке.') + '</p>') +
    (wishlist?.avoid ? '<p class="avoid"><strong>' + t('Что не дарить') + '</strong> ' + esc(wishlist.avoid) + '</p>' : '');
}

function envelopeArt(card = '', reveal = false) {
  return '<span class="envelope-art' + (card ? ' is-open' : '') + (reveal ? ' is-opening' : '') + '">' +
    '<span class="envelope-back" aria-hidden="true"></span>' + card + '<span class="envelope-pocket" aria-hidden="true"></span>' +
    '<span class="envelope-flap" aria-hidden="true"></span><span class="envelope-seal" aria-hidden="true">' + icon('gift') + '</span></span>';
}

function giftPage(room, reveal) {
  const heading = roomHeading(t('Мой конверт'), room);
  if (!state.opened.has(room.id)) {
    const intro = room.drawn
      ? '<h2>' + t('Ваш конверт готов') + '</h2><p>' + t('Откройте его, чтобы узнать, кому вы дарите подарок.') + '</p>' +
        '<button type="button" class="envelope-trigger" data-action="open-gift">' + envelopeArt() +
        '<span class="button primary">' + t('Открыть конверт') + '</span></button>'
      : '<h2>' + t('Конверт ещё закрыт') + '</h2><p>' + t('Он появится здесь после жеребьёвки.') + '</p>' + envelopeArt() +
        button('view', t('Вернуться в комнату'), 'secondary', 'room');
    return heading + '<div class="gift-layout"><section class="panel envelope envelope-intro">' + intro + '</section></div>';
  }
  const { recipient, wishlist, bought, received, hasSanta } = state.gift;
  const card = '<span class="panel envelope-card">' + avatar(recipient.avatar) + '<span class="envelope-card-label">' + t('Вы дарите подарок') +
    '</span><span class="envelope-recipient" tabindex="-1" role="heading" aria-level="2">' +
    (recipient.deleted ? t('Игрок удалён') : esc(recipient.name)) + '</span></span>';
  return heading + '<div class="gift-layout' + (reveal ? ' is-revealing' : '') + '"><section class="panel envelope envelope-result">' + envelopeArt(card, reveal) + '<p>' +
    money(room) + ' · ' + date(room.giftAt, room.giftDay) + '</p>' +
    (recipient.deleted ? '<p>' + t('Получатель удалил профиль.') + '</p>' : button('side', t('Написать получателю'), 'primary', 'giving')) +
    '</section><div class="gift-support">' +
    '<section class="panel details gift-details"><h2>' + t('Вишлист получателя') + '</h2>' + wishesView(wishlist) + '</section>' +
    '<section class="panel details gift-details"><h2>' + t('Статусы подарков') + '</h2><div class="detail-actions">' +
    (bought ? '<div class="complete">✓ ' + t('Подарок куплен') + '</div>' : recipient.deleted ? '' : button('status', t('Отметить покупку'), 'secondary', 'bought')) +
    (received ? '<div class="complete">✓ ' + t('Подарок получен') + '</div>' : hasSanta ? button('status', t('Отметить получение'), 'secondary', 'received')
      : '<p>' + t('Ваш Санта удалил профиль.') + '</p>') + '</div></section></div></div>';
}

function messageRows(messages) {
  return messages.map((message) =>
    '<div class="bubble ' + (message.mine ? 'mine' : '') + '"><p>' + esc(message.text) + '</p><small>' +
      new Date(message.sentAt).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' }) + '</small></div>').join('');
}

function chatPage(room) {
  const heading = roomHeading(t('Сообщения'), room);
  if (!room.drawn) return heading + empty(t('Сообщения откроются после жеребьёвки'), t('Здесь можно уточнить детали подарка у получателя или ответить своему Санте.'),
    button('view', t('Вернуться в комнату'), 'secondary', 'room'));
  const { canSend, messages } = state.chat;
  return heading + '<div class="panel chat">' +
    '<div class="chat-tabs">' + button('side', t('Мой получатель'), state.side === 'giving' ? 'secondary selected' : 'quiet', 'giving') +
    button('side', t('Мой Санта'), state.side === 'receiving' ? 'secondary selected' : 'quiet', 'receiving') + '</div>' +
    '<div class="messages" aria-live="polite">' + (messageRows(messages) ||
      '<p class="chat-empty">' + t('Здесь пока тихо. Можно начать с вопроса о подарке.') + '</p>') + '</div>' +
    (canSend ? '<form class="send" data-form="chat"><input name="text" aria-label="' + t('Сообщение') + '" required maxlength="1500" placeholder="' + t('Сообщение…') + '">' +
    '<button class="button primary" type="submit">' + t('Отправить') + '</button></form>' : '<p class="chat-closed">' + t('Участник удалил профиль.') + '</p>') + '</div>';
}

function modal(title, contents) {
  dialog.innerHTML = '<div class="dialog-head"><h2 id="dialog-title">' + title + '</h2><button class="close" data-action="close" aria-label="' + t('Закрыть') + '">' + icon('close') + '</button></div>' +
    contents + '<p class="form-error" role="alert" hidden></p>';
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  if (!dialog.open) dialog.showModal();
  paint(dialog);
}

function localInput(date) {
  const local = new Date(+date - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function wishRow(item = {}) {
  return '<div class="panel wish-entry"><div class="wish-name"><label>' + t('Желание') + '<input name="title" maxlength="100" value="' + esc(item.title) +
    '" placeholder="' + t('Например, тёплые носки') + '"></label><button type="button" class="close" data-action="remove-wish" aria-label="' + t('Удалить желание') + '">' + icon('close') + '</button></div>' +
    '<div class="wish-photo-row"><div class="wish-photo-thumb"><img class="wish-preview" alt="' + t('Фото желания') + '"' +
    (item.photo ? ' src="' + esc(item.photo) + '"' : ' hidden') + '>' + icon('gift') + '</div>' +
    '<div class="wish-photo-actions"><label class="button outline photo-picker">' + icon('photo') +
    '<span class="photo-picker-text">' + (item.photo ? t('Заменить фото') : t('Добавить фото')) + '</span>' +
    '<input type="file" class="wish-photo-input" accept="image/jpeg,image/png,image/webp"></label>' +
    '<button type="button" class="button quiet remove-photo" data-action="remove-photo"' + (item.photo ? '' : ' hidden') +
    '>' + t('Убрать фото') + '</button></div></div><p class="wish-photo-status" role="status" hidden></p>' +
    '<label>' + t('Комментарий') + '<input name="note" maxlength="350" value="' + esc(item.note) + '" placeholder="' + t('Размер, цвет или детали') + '"></label>' +
    '<label>' + t('Ссылка') + '<input type="url" name="url" maxlength="1200" value="' + esc(item.url) + '" placeholder="https://…"></label></div>';
}

function wishlistModal(wishlist, personal) {
  const { items = [], avoid = '' } = wishlist;
  modal(personal ? t('Личный вишлист') : t('Вишлист для этой игры'), '<form class="wishlist-form" data-form="' + (personal ? 'defaults' : 'wishlist') + '">' +
    (personal ? '<p>' + t('Предлагается при заполнении вишлиста для новой игры.') + '</p>' : '<p>' + t('После жеребьёвки этот список увидит ваш Санта.') + '</p>') +
    '<div class="wish-entries">' + (items.length ? items.map(wishRow).join('') : wishRow()) + '</div>' +
    button('add-wish', icon('plus') + t('Добавить желание'), 'outline') + '<label>' + t('Что не дарить') + '<textarea name="avoid" maxlength="350" rows="2">' +
    esc(avoid) + '</textarea></label><button class="button primary" type="submit">' + t('Сохранить вишлист') + '</button></form>');
}

function characterOptions(name, legend, selected, graphic) {
  const tiles = Object.entries(characterChoices[name]).map(([value, label]) =>
    '<label class="character-option"><input type="radio" name="' + name + '" value="' + value + '"' +
    (value === selected ? ' checked' : '') + '><span class="character-option-content">' +
    '<span class="character-option-art">' + graphic(value) + '</span><span class="character-option-label">' + t(label) +
    '</span><span class="character-option-check">' + icon('check') + '</span></span></label>').join('');
  return '<fieldset class="character-options" data-options="' + name + '"' + (name === 'hero' ? '' : ' hidden') + '><legend>' + legend + '</legend>' +
    '<div class="character-option-grid">' + tiles + '</div></fieldset>';
}

function profileModal(profile) {
  const { hero, color, accessory } = profile.avatar;
  const sections = [['hero', t('Герой')], ['color', t('Цвет')], ['accessory', t('Аксессуары')]];
  modal(t('Настроить персонажа'), '<form class="character-editor" data-form="profile"><div class="character-editor-header">' +
    '<div class="character-preview" role="img" aria-label="' + t('Предпросмотр персонажа') + '">' + avatar(profile.avatar) + '</div><div class="character-editor-name">' +
    '<label>' + t('Имя') + '<input name="name" maxlength="40" required value="' + esc(profile.name) + '"></label>' +
    button('random-look', icon('shuffle') + t('Случайный образ'), 'outline') + '</div></div>' +
    '<div class="character-sections">' + sections.map(([key, label]) =>
      '<button type="button" class="button outline" data-action="character-section" data-value="' + key + '" aria-pressed="' +
      (key === 'hero') + '">' + label + '</button>').join('') + '</div>' +
    characterOptions('hero', t('Герой'), hero, (value) => avatar({ hero: value, color, accessory: 'none' })) +
    characterOptions('color', t('Цвет'), color, (value) =>
      '<canvas width="80" height="62" data-swatch="' + value + '" aria-hidden="true"></canvas>') +
    characterOptions('accessory', t('Аксессуар'), accessory, (value) => value === 'none' ? icon('none') :
      '<canvas width="96" height="96" data-accessory="' + value + '" aria-hidden="true"></canvas>') +
    '<button class="button primary" type="submit">' + t('Сохранить персонажа') + '</button></form>');
}

function exclusionsModal() {
  const { participants, exclusions } = state.room;
  const options = participants.map(({ id, name }) => '<option value="' + esc(id) + '">' + esc(name) + '</option>').join('');
  const person = (id) => esc(participants.find((player) => player.id === id)?.name);
  modal(t('Исключения'), '<p>' + t('Выберите двух участников, которые не должны дарить подарки друг другу.') + '</p>' +
    (exclusions.length ? '<ul class="exclusion-list">' + exclusions.map(({ first, second }) =>
      '<li>' + person(first) + ' ↔ ' + person(second) + button('remove-exclusion', t('Удалить'), 'quiet', first + ':' + second) + '</li>').join('') + '</ul>' : '') +
    (participants.length >= 2 ? '<form data-form="exclusions"><div class="fields"><label>' + t('Первый игрок') + '<select name="first">' + options +
      '</select></label><label>' + t('Второй игрок') + '<select name="second">' + options + '</select></label></div><button class="button primary" type="submit">' + t('Добавить исключение') + '</button></form>'
      : '<p>' + t('Сначала пригласите ещё одного игрока.') + '</p>'));
}

async function loadRoom(id) {
  const room = await api('/rooms/' + id + '?summary=1');
  state.room = room;
}

const loadChat = (id, side, after = 0) => api('/rooms/' + id + '/chat?side=' + side + '&sync=1&after=' + after);

async function setView(view, side = state.side) {
  const changed = state.view !== view;
  if (view === 'profile') state.me = await api('/profile?summary=1');
  if (view === 'rooms') state.rooms = await api('/rooms');
  if (state.room?.drawn && view === 'chat') state.chat = await loadChat(state.room.id, side);
  if (state.room?.drawn && view === 'gift' && state.opened.has(state.room.id)) {
    state.gift = await api('/rooms/' + state.room.id + '/gift');
  }
  state.view = view;
  state.side = side;
  render();
  if (changed) {
    window.scrollTo(0, 0);
    app.querySelector('.main').focus({ preventScroll: true });
  }
  if (view === 'chat') scrollMessages();
}

async function selectRoom(id) {
  await loadRoom(id);
  state.gift = null;
  state.side = 'giving';
  state.chat = null;
  sessionStorage.setItem('santa.room', id);
  await setView('room');
}

async function startSession(data) {
  const session = await api('/session', 'POST', { ...data, locale: savedLanguage || undefined });
  state.token = session.token;
  sessionStorage.setItem('santa.session', state.token);
  await initializePlayer();
}

async function initializePlayer() {
  state.me = await api('/profile?summary=1');
  if (!savedLanguage && state.me.locale) applyLanguage(state.me.locale);
  state.rooms = await api('/rooms');
  state.room = null;
  state.gift = null;
  state.chat = null;
  state.opened.clear();
  const start = state.telegram?.initDataUnsafe?.start_param ?? query.get('tgWebAppStartParam') ?? '';
  const invite = query.get('invite') ?? (start.startsWith('i_') ? start.slice(2) : '');
  const linked = query.get('room') ?? (start.startsWith('g_') ? start.slice(2) : sessionStorage.getItem('santa.room'));
  const firstRoom = state.rooms.find((room) => room.id === linked) ?? state.rooms[0];
  if (firstRoom) await selectRoom(firstRoom.id);
  else await setView('rooms');
  if (invite) joinModal(invite);
}

function joinModal(code = '') {
  modal(t('Вступить в игру'), '<form data-form="join"><label>' + t('Код приглашения') + '<input name="code" maxlength="30" required value="' +
    esc(code) + '" placeholder="' + t('Например, SNOW26') + '"></label><button class="button primary" type="submit">' + t('Вступить') + '</button></form>');
}

function createModal() {
  const day = new Date();
  const today = localInput(day);
  day.setDate(day.getDate() + 1);
  const drawDate = localInput(day);
  day.setDate(day.getDate() + 6);
  const giftDate = localInput(day);
  modal(t('Новая игра'), '<form class="create-form" data-form="create" data-step="1" novalidate>' +
    '<div class="create-progress" aria-hidden="true"><span></span><span></span></div>' +
    '<section class="create-step" data-create-step="1"><div class="create-step-head"><p>' + t('Шаг 1 из 2') + '</p><h3 tabindex="-1">' + t('Название и бюджет') + '</h3></div>' +
    '<label class="create-field">' + t('Название игры') + '<input name="title" maxlength="70" required placeholder="' + t('Например, Семейный Санта') + '"></label>' +
    '<div class="create-budget"><label class="create-field">' + t('Бюджет на подарок') + '<input name="budget" inputmode="numeric" maxlength="12" required placeholder="' + count(10000) + '" aria-describedby="budget-help"></label>' +
    '<label class="create-field">' + t('Валюта') + '<select name="currency"><option value="KZT">₸ KZT</option><option value="RUB">₽ RUB</option>' +
    '<option value="USD">$ USD</option><option value="EUR">€ EUR</option></select></label></div>' +
    '<p class="create-hint" id="budget-help">' + t('Сколько может потратить один участник.') + '</p>' +
    '<p class="create-error" role="alert" hidden></p>' +
    '<button class="button primary create-primary" type="submit">' + t('Далее: выбрать даты') + icon('arrow') + '</button></section>' +
    '<section class="create-step" data-create-step="2" hidden><div class="create-step-head"><p>' + t('Шаг 2 из 2') + '</p><h3 tabindex="-1">' + t('Когда играем?') + '</h3></div>' +
    '<div class="create-field create-date"><div class="create-date-label"><label for="create-draw">' + t('Дата жеребьёвки') +
    '</label><output for="create-draw" id="create-draw-display">' + date(null, drawDate) + '</output></div><small id="draw-help">' +
    t('День, когда вы планируете распределить получателей.') + '</small><input id="create-draw" aria-describedby="draw-help" type="date" name="drawAt" min="' +
    today + '" required value="' + drawDate + '"></div>' +
    '<div class="create-field create-date"><div class="create-date-label"><label for="create-gift">' + t('Дата вручения') +
    '</label><output for="create-gift" id="create-gift-display">' + date(null, giftDate) + '</output></div><small id="gift-help">' +
    t('Когда будете обмениваться подарками.') + '</small><input id="create-gift" aria-describedby="gift-help" type="date" name="giftAt" min="' +
    today + '" required value="' + giftDate + '"></div>' +
    '<p class="create-error" role="alert" hidden></p><div class="create-actions">' +
    button('create-back', t('Назад'), 'outline') + '<button class="button primary create-primary" type="submit">' + t('Создать игру') + icon('check') +
    '</button></div></section></form>');
}

function showCreateStep(form, step) {
  form.dataset.step = step;
  for (const section of form.querySelectorAll('[data-create-step]')) section.hidden = section.dataset.createStep !== step;
  dialog.querySelector('.form-error').hidden = true;
  form.querySelector('[data-create-step="' + step + '"] h3').focus();
  dialog.scrollTop = 0;
}

function createError(form, input, message) {
  const error = form.querySelector('.create-step:not([hidden]) .create-error');
  error.textContent = message;
  error.hidden = false;
  input.setAttribute('aria-invalid', 'true');
  input.focus();
}

function scrollMessages() {
  const messages = app.querySelector('.messages');
  if (messages) messages.scrollTop = messages.scrollHeight;
}

function previewCharacter(form) {
  const { hero, color, accessory } = Object.fromEntries(new FormData(form));
  const preview = form.querySelector('.character-preview');
  preview.querySelector('canvas').dataset.character = JSON.stringify({ hero, color, accessory });
  preview.setAttribute('aria-label', t('Предпросмотр персонажа:') + ' ' +
    [characterChoices.hero[hero], characterChoices.color[color], characterChoices.accessory[accessory]].map((label) => t(label)).join(', '));
  for (const tile of form.querySelectorAll('[data-options="hero"] canvas')) {
    const look = JSON.parse(tile.dataset.character);
    tile.dataset.character = JSON.stringify({ ...look, color });
  }
  paint(form);
}

function showWishPhoto(entry, photo) {
  const image = entry.querySelector('.wish-preview');
  if (photo) image.src = photo;
  else image.removeAttribute('src');
  image.hidden = !photo;
  entry.querySelector('.remove-photo').hidden = !photo;
  entry.querySelector('.photo-picker-text').textContent = photo ? t('Заменить фото') : t('Добавить фото');
}

async function selectWishPhoto(input) {
  const file = input.files[0];
  if (!file) return;
  const entry = input.closest('.wish-entry');
  const status = entry.querySelector('.wish-photo-status');
  input.disabled = true;
  entry.setAttribute('aria-busy', 'true');
  status.hidden = false;
  status.textContent = t('Подготавливаем фото…');
  try {
    showWishPhoto(entry, await prepareWishlistPhoto(file));
    status.hidden = true;
  } catch (error) {
    status.textContent = t(error.message);
  } finally {
    input.value = '';
    input.disabled = false;
    entry.removeAttribute('aria-busy');
  }
}

async function handleClick(control) {
  const { action, value } = control.dataset;
  const room = state.room;
  const route = '/rooms/' + room?.id;
  switch (action) {
    case 'close': dialog.close(); break;
    case 'demo': await startSession({ demo: Number(value) }); break;
    case 'view': await setView(value); break;
    case 'language':
      if (savedLanguage === value) break;
      if (state.me) await api('/profile/language', 'PUT', { locale: value });
      savedLanguage = value;
      localStorage.setItem(languageKey, value);
      applyLanguage(value);
      toast.classList.remove('shown');
      toast.textContent = '';
      render();
      app.querySelector('[data-action="language"][aria-pressed="true"]')?.focus({ preventScroll: true });
      break;
    case 'room': await selectRoom(value); break;
    case 'create': createModal(); break;
    case 'create-back': showCreateStep(control.form, '1'); break;
    case 'join': joinModal(); break;
    case 'profile': profileModal(state.me); break;
    case 'defaults': wishlistModal((await api('/profile')).wishlist, true); break;
    case 'wishlist': wishlistModal(await api(route + '/wishlist'), false); break;
    case 'delete':
      modal(t('Удалить аккаунт?'), '<p>' + t('Имя, персонаж, вишлисты и переписки будут удалены. Если жеребьёвка уже прошла, вашему Санте и получателю будет видно, что профиль удалён.') + '</p>' +
        '<form data-form="delete"><button class="button danger" type="submit">' + t('Удалить аккаунт') + '</button></form>');
      break;
    case 'invite': {
      const link = new URL(room.invite, location.origin).href;
      modal(t('Пригласить друзей'), '<p>' + t('Отправьте ссылку или передайте код игры.') + '</p><label>' + t('Код приглашения') + '<input value="' +
        esc(room.code) + '" readonly></label><label>' + t('Ссылка') + '<input value="' + esc(link) + '" readonly></label>' +
        button('copy', t('Скопировать ссылку'), 'primary', link));
      break;
    }
    case 'copy':
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(value);
        announce(t('Ссылка скопирована'));
      } else {
        const input = dialog.querySelector('label:last-of-type input');
        input.focus();
        input.select();
        if (document.execCommand('copy')) announce(t('Ссылка скопирована'));
        else announce(t('Скопируйте выделенную ссылку из поля.'));
      }
      break;
    case 'draw':
      modal(t('Запустить жеребьёвку?'), '<p>' + t('После запуска каждый получит один конверт. Состав комнаты и исключения будут зафиксированы.') + '</p>' +
        '<form data-form="draw"><button class="button primary" type="submit">' + t('Запустить жеребьёвку') + '</button></form>');
      break;
    case 'exclusions': exclusionsModal(); break;
    case 'remove-exclusion': {
      const [first, second] = value.split(':');
      await api(route + '/exclusions', 'DELETE', { first, second });
      await loadRoom(room.id);
      exclusionsModal();
      break;
    }
    case 'open-gift':
      state.gift = await api(route + '/gift');
      state.opened.add(room.id);
      render(true);
      app.querySelector('.envelope-recipient').focus({ preventScroll: true });
      break;
    case 'status':
      await api(route + '/status', 'PUT', { status: value });
      await setView('gift');
      announce(value === 'bought' ? t('Покупка отмечена') : t('Получение отмечено'));
      break;
    case 'side': await setView('chat', value); break;
    case 'add-wish': {
      const entries = dialog.querySelector('.wish-entries');
      if (entries.children.length >= 12) throw new Error(t('Можно добавить до 12 желаний.'));
      entries.insertAdjacentHTML('beforeend', wishRow());
      entries.lastElementChild.querySelector('input').focus();
      break;
    }
    case 'remove-wish': control.closest('.wish-entry').remove(); break;
    case 'remove-photo': {
      const entry = control.closest('.wish-entry');
      if (entry.hasAttribute('aria-busy')) break;
      showWishPhoto(entry, '');
      entry.querySelector('.wish-photo-status').hidden = true;
      entry.querySelector('.wish-photo-input').focus();
      break;
    }
    case 'character-section': {
      for (const section of control.form.querySelectorAll('.character-options')) section.hidden = section.dataset.options !== value;
      for (const item of control.form.querySelectorAll('[data-action="character-section"]')) {
        item.setAttribute('aria-pressed', String(item === control));
      }
      break;
    }
    case 'random-look': {
      const form = control.form;
      for (const group of form.querySelectorAll('.character-options')) {
        const remaining = group.querySelectorAll('input:not(:checked)');
        remaining[Math.floor(Math.random() * remaining.length)].checked = true;
      }
      previewCharacter(form);
      break;
    }
    case 'notifications':
      if (!state.telegram?.requestWriteAccess || !state.telegram.isVersionAtLeast('6.9')) {
        announce(t('Откройте чат с ботом и нажмите «Старт».'));
      } else state.telegram.requestWriteAccess((allowed) => {
        state.notifications = allowed;
        announce(allowed ? t('Уведомления включены') : t('Уведомления можно включить позже'));
        if (allowed) render();
      });
      break;
  }
}

async function handleSubmit(form) {
  const fields = Object.fromEntries(new FormData(form));
  const room = state.room;
  const route = '/rooms/' + room?.id;
  switch (form.dataset.form) {
    case 'join': {
      const { id } = await api('/join', 'POST', { code: fields.code });
      const url = new URL(location.href);
      url.searchParams.delete('invite');
      history.replaceState(null, '', url);
      query.delete('invite');
      dialog.close();
      await selectRoom(id);
      break;
    }
    case 'create': {
      const { title, budget: amount, currency, drawAt, giftAt } = fields;
      const compact = amount.replace(/\s/g, '');
      const digits = language === 'en' && /^\d{1,3}(,\d{3})+$/.test(compact) ? compact.replaceAll(',', '') : compact;
      const budget = Number(digits);
      if (form.dataset.step === '1') {
        if (!title.trim()) return createError(form, form.elements.title, t('Введите название игры.'));
        if (!/^\d+$/.test(digits) || budget < 1 || budget > 10000000) {
          return createError(form, form.elements.budget, t('Введите целую сумму от 1 до 10 000 000.'));
        }
        showCreateStep(form, '2');
        break;
      }
      if (drawAt.length !== 10 || !form.elements.drawAt.validity.valid) {
        return createError(form, form.elements.drawAt, t('Выберите сегодняшнюю или более позднюю дату.'));
      }
      if (giftAt.length !== 10 || !form.elements.giftAt.validity.valid || giftAt < drawAt) {
        return createError(form, form.elements.giftAt, t('Выберите дату вручения в день жеребьёвки или позже.'));
      }
      const { id } = await api('/rooms', 'POST', {
        title, budget, currency, drawAt: new Date(drawAt + 'T00:00:00').toISOString(),
        giftAt: new Date(giftAt + 'T23:59:59').toISOString(), drawDay: drawAt, giftDay: giftAt,
      });
      dialog.close();
      await selectRoom(id);
      announce(t('Игра создана'));
      break;
    }
    case 'profile': {
      const { name, hero, color, accessory } = fields;
      await api('/profile', 'PATCH', { name, avatar: { hero, color, accessory } });
      if (room) await loadRoom(room.id);
      dialog.close();
      await setView('profile');
      announce(t('Персонаж сохранён'));
      break;
    }
    case 'defaults':
    case 'wishlist': {
      if (form.querySelector('.wish-entry[aria-busy]')) throw new Error(t('Дождитесь обработки фото и сохраните вишлист.'));
      const items = [...form.querySelectorAll('.wish-entry')].map((entry) => ({
        ...Object.fromEntries([...entry.querySelectorAll('input[name]')].map(({ name, value }) => [name, value])),
        photo: entry.querySelector('.wish-preview').getAttribute('src') ?? '',
      }));
      const wishlist = { items, avoid: fields.avoid };
      if (form.dataset.form === 'defaults') {
        await api('/profile/wishlist', 'PUT', wishlist);
      } else {
        await api(route + '/wishlist', 'PUT', wishlist);
        await loadRoom(room.id);
      }
      dialog.close();
      render();
      announce(t('Вишлист сохранён'));
      break;
    }
    case 'draw':
      await api(route + '/draw', 'POST');
      await loadRoom(room.id);
      dialog.close();
      await setView('gift');
      break;
    case 'exclusions':
      await api(route + '/exclusions', 'PUT', fields);
      await loadRoom(room.id);
      exclusionsModal();
      break;
    case 'chat':
      await api(route + '/chat?side=' + state.side, 'POST', fields);
      form.reset();
      await refreshThread(true);
      form.elements.text.focus();
      break;
    case 'delete':
      await api('/profile', 'DELETE');
      sessionStorage.removeItem('santa.session');
      state.token = null;
      state.me = null;
      state.room = null;
      state.gift = null;
      state.chat = null;
      dialog.close();
      render();
      announce(t('Аккаунт удалён'));
      break;
  }
}

function showError(error) {
  if (dialog.open) {
    const target = dialog.querySelector('.form-error');
    target.hidden = false;
    target.textContent = error.message;
  } else announce(error.message);
}

let acting = false;
async function act(task, control) {
  if (acting) return;
  acting = true;
  try {
    if (control) control.disabled = true;
    await task();
  } catch (error) {
    showError(error);
  } finally {
    if (control) control.disabled = false;
    acting = false;
  }
}

document.addEventListener('click', (event) => {
  const control = event.target.closest('[data-action]');
  if (control) void act(() => handleClick(control), control);
});
document.addEventListener('submit', (event) => {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  void act(() => handleSubmit(form), event.submitter);
});
document.addEventListener('input', (event) => {
  const field = event.target;
  const step = field.closest('.create-step');
  if (step && field.type === 'date') {
    const output = step.querySelector('output[for="' + field.id + '"]');
    output.value = field.value.length === 10 ? date(null, field.value) : '';
  }
  if (step && field.hasAttribute('aria-invalid')) {
    field.removeAttribute('aria-invalid');
    step.querySelector('.create-error').hidden = true;
  }
});
document.addEventListener('change', (event) => {
  if (event.target.matches('.wish-photo-input')) void selectWishPhoto(event.target);
  if (event.target.id === 'snow-setting') setSnow(event.target.checked);
  if (event.target.matches('.theme-picker input:checked')) {
    localStorage.setItem(themeKey, event.target.value);
    applyTheme(event.target.value);
  }
  if (event.target.id === 'demo-profile' && event.target.value !== '') {
    void act(() => startSession({ demo: Number(event.target.value) }));
  }
  const editor = event.target.closest('[data-form="profile"]');
  if (editor && event.target.matches('input[type="radio"]')) previewCharacter(editor);
});

window.addEventListener('storage', (event) => {
  if (event.key === themeKey || event.key === null) applyTheme(localStorage.getItem(themeKey));
});

async function refreshThread(sent = false) {
  const roomId = state.room.id;
  const { side, chat } = state;
  const fresh = await loadChat(roomId, side, chat.messages.at(-1)?.id);
  if (state.room?.id !== roomId || state.view !== 'chat' || state.side !== side || state.chat !== chat || (!sent && acting)) return;
  if (fresh.canSend !== chat.canSend) {
    state.chat = fresh;
    render();
    scrollMessages();
    return;
  }
  if (!fresh.messages.length) return;
  state.chat = { canSend: fresh.canSend, messages: [...chat.messages, ...fresh.messages].slice(-chatWindow) };
  const container = app.querySelector('.messages');
  if (container) {
    const follow = sent || container.scrollHeight - container.scrollTop - container.clientHeight < 48;
    container.querySelector('.chat-empty')?.remove();
    container.insertAdjacentHTML('beforeend', messageRows(fresh.messages));
    while (container.childElementCount > chatWindow) container.firstElementChild.remove();
    if (follow) scrollMessages();
  }
}

let refreshing = false;
setInterval(async () => {
  if (!state.room || document.hidden || dialog.open || acting || refreshing) return;
  refreshing = true;
  try {
    const { room, view, side } = state;
    if (view === 'chat' && room.drawn) {
      await refreshThread();
      return;
    }
    const waitingForDraw = !room.drawn && ['gift', 'chat'].includes(view);
    if (view !== 'room' && !waitingForDraw) return;
    const fresh = await api('/rooms/' + room.id + '?summary=1');
    if (JSON.stringify(fresh) === JSON.stringify(room)) return;
    const showChat = view === 'chat' && fresh.drawn;
    const chat = showChat ? await loadChat(room.id, side) : state.chat;
    if (state.room !== room || state.view !== view || state.side !== side || acting || dialog.open || document.hidden) return;
    state.room = fresh;
    state.chat = chat;
    render();
    if (showChat) scrollMessages();
  } catch {
    // Retry on the next refresh. User actions show errors directly.
  } finally {
    refreshing = false;
  }
}, 4000);

async function boot() {
  applyTheme(localStorage.getItem(themeKey));
  applyLanguage(language);
  state.config = await api('/config');
  if (state.config.telegram) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://telegram.org/js/telegram-web-app.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error(t('Не удалось загрузить Telegram Mini App. Откройте игру ещё раз.')));
      document.head.append(script);
    });
    state.telegram = window.Telegram?.WebApp;
    if (!savedLanguage) applyLanguage(state.telegram?.initDataUnsafe?.user?.language_code);
    syncThemeColors();
    state.telegram?.ready();
    state.telegram?.expand();
    state.notifications = state.telegram?.initDataUnsafe?.user?.allows_write_to_pm;
  }
  if (state.token) {
    try {
      await initializePlayer();
      return;
    } catch (error) {
      if (error.status !== 401) throw error;
      sessionStorage.removeItem('santa.session');
      state.token = null;
      state.me = null;
    }
  }
  if (state.telegram?.initData) await startSession({ initData: state.telegram.initData });
  else render();
}

boot().catch((error) => {
  app.innerHTML = '<main class="signin"><div class="signin-card panel">' + brand() + '<p>' + esc(error.message) +
    '</p><a class="button secondary" href="/">' + t('Открыть игру снова') + '</a></div></main>';
});
