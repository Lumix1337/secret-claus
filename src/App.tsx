import { lazy, Suspense, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { translate } from '../shared/i18n.ts';
import { Locale, useText } from './locale';
import { useAppearance } from './useAppearance';
import { useGame } from './useGame';
import type { View } from './types';
import { Icon, type IconName } from './components/Icon';
import { Snow } from './components/Snow';
import { Avatar, Brand, Button, Splash } from './components/ui';
import { RoomsPage, RoomPage } from './components/GamePages';
import { ChatPage, GiftPage } from './components/ExchangePages';
import { LanguagePicker, ProfilePage, SettingsPage } from './components/ProfilePages';

const ModalView = lazy(() => import('./components/ModalView'));

type Game = ReturnType<typeof useGame>;
type Appearance = ReturnType<typeof useAppearance>;
const navigation: [View, IconName, string][] = [
  ['rooms', 'games', 'Игры'], ['room', 'room', 'Комната'], ['gift', 'mail', 'Конверт'],
  ['chat', 'chat', 'Чат'], ['profile', 'user', 'Профиль'],
];

function GoogleMark() {
  return <svg className="google-mark" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87z" />
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.94-2.91l-3.88-3c-1.08.72-2.45 1.16-4.06 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.1A12 12 0 0 0 12 24z" />
    <path fill="#FBBC05" d="M5.27 14.29a7.2 7.2 0 0 1 0-4.58v-3.1H1.29a12 12 0 0 0 0 10.78l3.98-3.1z" />
    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l3.98 3.1c.95-2.85 3.6-4.96 6.73-4.96z" />
  </svg>;
}

function SignIn({ game }: { game: Game }) {
  const { t } = useText();
  const { config, failure } = game.state;
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === 'register') void game.register(name, email, password);
    else void game.login(email, password);
  }

  return <main className="signin"><div className="signin-card panel">
    <Brand />
    {failure ? <><p>{failure}</p><a className="button secondary" href="/">{t('Открыть игру снова')}</a></> : <>
      <h1>{t('Зимняя почта')}</h1>
      {config?.demo && <>
        <p>{t('Выберите профиль, чтобы войти в демонстрационную комнату.')}</p>
        <div className="demo-options">{config.demoPlayers.map((player, index) =>
          <Button key={player.name} tone="pick" data-action="demo" data-value={index} disabled={game.busy} onClick={() => void game.demo(index)}>
            <Avatar {...player.avatar} />{player.name}
          </Button>,
        )}</div>
      </>}
      {config?.google && <button type="button" className="button google-btn" data-action="google-signin" disabled={game.busy} onClick={game.googleSignIn}>
        <GoogleMark /><span>{t('Войти через Google')}</span>
      </button>}
      {config?.google && config?.emailAuth !== false && <div className="auth-divider"><span>{t('или')}</span></div>}
      {config?.emailAuth !== false && <div className="auth-box">
        <div className="auth-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'is-active' : undefined}
            onClick={() => setMode('login')}>{t('Вход')}</button>
          <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'is-active' : undefined}
            onClick={() => setMode('register')}>{t('Регистрация')}</button>
        </div>
        <form className="auth-form" data-form={mode} onSubmit={submitEmail}>
          {mode === 'register' && <label>{t('Имя')}
            <input name="name" maxLength={40} required autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
          </label>}
          <label>{t('Почта')}
            <input name="email" type="email" maxLength={254} required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label>{t('Пароль')}
            <input name="password" type="password" minLength={6} maxLength={128} required
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              placeholder={mode === 'register' ? t('Минимум 6 символов') : undefined}
              value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <Button tone="primary" type="submit" disabled={game.busy}>
            {t(mode === 'register' ? 'Создать аккаунт' : 'Войти')}
          </Button>
        </form>
      </div>}
      {config?.botUsername && <a className="button outline telegram-signin-link" href={'https://t.me/' + config.botUsername} target="_blank" rel="noopener noreferrer">
        {t('Открыть бота в Telegram')}
      </a>}
      <div className="signin-lang">
        <LanguagePicker busy={game.busy} onChange={game.language} />
      </div>
    </>}
  </div></main>;
}

function MainView({ game, appearance }: { game: Game; appearance: Appearance }) {
  const { config, me, room, view, viewLoading, rooms, side, gift, reveal, revealData, chat, notifications } = game.state;
  if (view === 'profile' && me) return <ProfilePage profile={me} busy={game.busy}
    onCharacter={() => game.showModal({ kind: 'character', profile: me })}
    onSettings={() => void game.view('settings')} />;
  if (view === 'settings' && config) return <SettingsPage config={config} theme={appearance.theme} snow={appearance.snow} notifications={notifications}
    notificationsEnabled={me?.notificationsEnabled ?? true} inTelegram={Boolean(game.state.telegram?.initData)}
    busy={game.busy} onBack={() => void game.view('profile')} onLanguage={game.language} onSnow={appearance.changeSnow}
    onTheme={appearance.changeTheme} onDemo={game.demo} onNotifications={game.notifications}
    onToggleNotifications={game.toggleNotifications} onLogout={() => void game.logout()} onDelete={() => game.showModal({ kind: 'delete' })} />;
  if (view === 'rooms' || !room || !me) return <RoomsPage rooms={rooms} busy={game.busy}
    onCreate={() => game.showModal({ kind: 'create' })} onJoin={() => game.showModal({ kind: 'join' })} onRoom={game.room} />;
  if (view === 'room') return <RoomPage key={room.id} room={room} playerId={me.id} busy={game.busy} onView={game.view}
    onInvite={game.invite} onDraw={() => game.showModal({ kind: 'draw' })}
    onEdit={() => game.showModal({ kind: 'edit-room' })}
    onReveal={() => game.showModal({ kind: 'reveal-pairs' })}
    onWish={() => void game.readWishlist()} onExclusions={() => game.showModal({ kind: 'exclusions' })}
    onOutcome={(outcome) => game.showModal({ kind: 'outcome', outcome })}
    onDelete={() => game.showModal({ kind: 'delete-room' })} />;
  if (view === 'gift') return <GiftPage key={room.id} room={room} playerId={me.id} gift={gift} reveal={reveal}
    revealData={revealData} busy={game.busy} loading={viewLoading}
    onRoom={() => void game.view('room')} onOpen={game.openGift} onMessage={() => void game.side('giving')} onStatus={game.status}
    onThank={(thanks, santaName) => game.showModal({ kind: 'thanks', thanks, santaName })} />;
  return <ChatPage key={room.id + ':' + side} room={room} chat={chat} side={side} unread={game.unread} busy={game.busy} loading={viewLoading}
    onRoom={() => void game.view('room')} onSide={game.side} onSend={game.send} />;
}

function Shell({ game, appearance }: { game: Game; appearance: Appearance }) {
  const { t } = useText();
  const { view, room, config } = game.state;
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [view, room?.id]);
  return <div className="shell">
    <aside className="sidebar">
      <Brand />
      <nav aria-label={t('Основная навигация')}>{navigation.map(([key, symbol, label]) => <button key={key} type="button"
        className="nav-button" data-action="view" data-value={key}
        aria-current={view === key ? 'page' : key === 'profile' && view === 'settings' ? 'location' : undefined}
        disabled={!room && ['room', 'gift', 'chat'].includes(key)} onClick={() => void game.view(key)}>
        <span className="nav-icon">
          <Icon name={symbol} />
          {key === 'chat' && game.unread.any && <span className="unread-dot" aria-label={t('Новые сообщения')} />}
        </span><span>{t(label)}</span>
      </button>)}</nav>
      <div className="side-footer">{config?.demo && <span className="demo-pill"><i /> {t('Локальное демо')}</span>}</div>
    </aside>
    <main className="main" tabIndex={-1} ref={main}><div className="content"><MainView game={game} appearance={appearance} /></div></main>
  </div>;
}

export function App() {
  const game = useGame();
  const { language, loading, me, failure, telegram } = game.state;
  const appearance = useAppearance(telegram);
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.title = translate(language, 'Тайный Санта');
  }, [language]);

  return <Locale.Provider value={language}>
    <Snow enabled={appearance.snow} theme={appearance.theme} />
    {loading ? <Splash /> : me && !failure ? <Shell game={game} appearance={appearance} /> : <SignIn game={game} />}
    {game.state.modal && <Suspense fallback={null}><ModalView game={game} /></Suspense>}
    <div id="toast" role="status" aria-live="polite" className={game.toast ? 'shown' : undefined}>{game.toast}</div>
  </Locale.Provider>;
}
