import { lazy, Suspense, useLayoutEffect, useRef } from 'react';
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

function SignIn({ game }: { game: Game }) {
  const { t } = useText();
  const { config, failure } = game.state;
  return <main className="signin"><div className="signin-card panel">
    <Brand />
    {failure ? <><p>{failure}</p><a className="button secondary" href="/">{t('Открыть игру снова')}</a></> : <>
      <h1>{t('Зимняя почта')}</h1>
      {config?.demo ? <>
        <p>{t('Выберите профиль, чтобы войти в демонстрационную комнату.')}</p>
        <div className="demo-options">{config.demoPlayers.map((player, index) =>
          <Button key={player.name} tone="pick" data-action="demo" data-value={index} disabled={game.busy} onClick={() => void game.demo(index)}>
            <Avatar {...player.avatar} />{player.name}
          </Button>,
        )}</div>
      </> : <>
        <p>{t('Откройте игру через бота в Telegram, чтобы войти.')}</p>
        {config?.botUsername && <a className="button primary" href={'https://t.me/' + config.botUsername} target="_blank" rel="noopener noreferrer">
          {t('Открыть бота в Telegram')}
        </a>}
      </>}
      <LanguagePicker busy={game.busy} onChange={game.language} />
    </>}
  </div></main>;
}

function MainView({ game, appearance }: { game: Game; appearance: Appearance }) {
  const { config, me, room, view, viewLoading, rooms, side, gift, reveal, revealData, chat, notifications } = game.state;
  if (view === 'profile' && me) return <ProfilePage profile={me} busy={game.busy}
    onCharacter={() => game.showModal({ kind: 'character', profile: me })}
    onWishlist={() => void game.readWishlist(true)} onSettings={() => void game.view('settings')} />;
  if (view === 'settings' && config) return <SettingsPage config={config} theme={appearance.theme} snow={appearance.snow} notifications={notifications}
    notificationPrefs={me?.notifications ?? { draw: true, chat: true, gift: true }}
    busy={game.busy} onBack={() => void game.view('profile')} onLanguage={game.language} onSnow={appearance.changeSnow}
    onTheme={appearance.changeTheme} onDemo={game.demo} onNotifications={game.notifications}
    onNotificationPrefs={game.notificationPrefs} onDelete={() => game.showModal({ kind: 'delete' })} />;
  if (view === 'rooms' || !room || !me) return <RoomsPage rooms={rooms} busy={game.busy}
    onCreate={() => game.showModal({ kind: 'create' })} onJoin={() => game.showModal({ kind: 'join' })} onRoom={game.room} />;
  if (view === 'room') return <RoomPage key={room.id} room={room} playerId={me.id} busy={game.busy} onView={game.view}
    onInvite={game.invite} onDraw={() => game.showModal({ kind: 'draw' })}
    onEdit={() => game.showModal({ kind: 'edit-room' })}
    onReveal={() => game.showModal({ kind: 'reveal-pairs' })}
    onWish={() => void game.readWishlist(false)} onExclusions={() => game.showModal({ kind: 'exclusions' })}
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
