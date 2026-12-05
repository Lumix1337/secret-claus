import { useState } from 'react';
import { useText } from '../locale';
import type { GameListItem, GameOutcome, Room, View } from '../types';
import { Icon, type IconName } from './Icon';
import { Avatar, Button, Empty, WinterCanvas } from './ui';

function gameStage({ outcome, drawn, revealed }: Pick<Room | GameListItem, 'outcome' | 'drawn' | 'revealed'>) {
  if (outcome === 'completed') return 'Игра завершена';
  if (outcome === 'cancelled') return 'Игра отменена';
  if (revealed) return 'Пары раскрыты';
  return drawn ? 'Жеребьёвка прошла' : 'Подготовка';
}

interface RoomsProps {
  rooms: GameListItem[];
  busy: boolean;
  onJoin: () => void;
  onCreate: () => void;
  onRoom: (id: string) => void;
}

export function RoomsPage({ rooms, busy, onJoin, onCreate, onRoom }: RoomsProps) {
  const { t, money, count } = useText();
  return <>
    <div className="page-title">
      <div><h1>{t('Мои игры')}</h1></div>
      <div className="page-actions">
        <Button tone="outline" data-action="join" onClick={onJoin}>{t('Вступить по коду')}</Button>
        {rooms.length > 0 && <Button tone="primary" data-action="create" onClick={onCreate}><Icon name="plus" />{t('Новая игра')}</Button>}
      </div>
    </div>
    {rooms.length ? <div className="room-list">
      {rooms.map((room) => <button key={room.id} type="button" className="game-card panel" data-action="room"
        data-value={room.id} disabled={busy} onClick={() => onRoom(room.id)}>
        <span className="game-icon"><Icon name="gift" /></span>
        <span><strong>{room.title}</strong><small>
          {t('Игроков: {count}', { count: count(room.count) })} · {money(room)} · {t(gameStage(room))}
        </small></span>
        <span className="game-arrow"><Icon name="arrow" /></span>
      </button>)}
    </div> : <Empty title={t('У вас пока нет игр')} description={t('Создайте комнату и пригласите друзей.')}>
      <Button tone="primary" data-action="create" onClick={onCreate}>{t('Создать игру')}</Button>
    </Empty>}
  </>;
}

interface RoomProps {
  room: Room;
  playerId: string;
  busy: boolean;
  onView: (view: View) => void;
  onInvite: () => void;
  onDraw: () => void;
  onEdit: () => void;
  onReveal: () => void;
  onWish: () => void;
  onExclusions: () => void;
  onOutcome: (outcome: GameOutcome) => void;
  onDelete: () => void;
}

export function RoomPage({ room, playerId, busy, onView, onInvite, onDraw, onEdit, onReveal, onWish, onExclusions, onOutcome, onDelete }: RoomProps) {
  const { t, date, money, count } = useText();
  const reminderKey = 'santa.keep-open.' + room.id;
  const [reminderDismissed, setReminderDismissed] = useState(() => sessionStorage.getItem(reminderKey) === '1');
  const { drawn, outcome, progress, revealed } = room;
  const activePlayers = room.participants.filter((player) => !player.deleted);
  const readyCount = activePlayers.filter((player) => player.ready).length;
  const ownWishlistReady = activePlayers.some((player) => player.id === playerId && player.ready);
  const canManage = room.host && !outcome;
  const canReveal = room.host && drawn && outcome !== 'cancelled' && !revealed;
  const acceptsInvites = !drawn && !outcome;
  const canDraw = canManage && !drawn && activePlayers.length >= 3;
  const everyoneReceived = progress && progress.total > 0 && progress.received === progress.total;
  const showFinishPrompt = canManage && everyoneReceived && !reminderDismissed;
  const showAside = room.host || progress;
  const facts: [IconName, string, string][] = [
    ['gift', t('Бюджет подарка'), money(room)],
    ['calendar', t('Жеребьёвка'), date(room.drawAt, room.drawDay)],
    ['calendar', t('Вручение'), date(room.giftAt, room.giftDay)],
  ];

  return <>
    <section className="hero">
      <WinterCanvas />
      <div className="hero-copy">
        <span className="stage">{t(gameStage(room))}</span>
        <h1>{room.title}</h1>
        <div className="hero-actions">
          {drawn && outcome !== 'cancelled' && (revealed ? <Button tone="primary" data-action="view" data-value="gift" onClick={() => onView('gift')}>
            <Icon name="sparkles" />{t('Кто кому дарил')}
          </Button> : <Button tone="primary" data-action="view" data-value="gift" onClick={() => onView('gift')}>
            <Icon name="mail" />{t('Мой конверт')}
          </Button>)}
          {acceptsInvites && <>
            {canDraw && <Button tone="primary" data-action="draw" onClick={onDraw}><Icon name="shuffle" />{t('Провести жеребьёвку')}</Button>}
            <Button tone={canDraw ? 'hero-secondary' : 'primary'} data-action="invite" onClick={onInvite}>
              <Icon name="link" />{t('Пригласить друзей')}
            </Button>
          </>}
        </div>
      </div>
    </section>
    <dl className="panel room-facts">
      {facts.map(([symbol, label, value]) => <div key={label}>
        <span className="room-fact-icon"><Icon name={symbol} /></span><dt>{label}</dt><dd>{value}</dd>
      </div>)}
    </dl>
    {showFinishPrompt && <section className="panel exchange-ready">
      <span className="room-wish-icon"><Icon name="check" /></span>
      <h2>{t('Все получили подарки. Завершить игру?')}</h2>
      <div className="page-actions">
        {canReveal && <Button tone="secondary" data-action="reveal-pairs" disabled={busy} onClick={onReveal}>
          <Icon name="sparkles" />{t('Раскрыть пары')}
        </Button>}
        <Button tone="primary" onClick={() => onOutcome('completed')}>{t('Завершить игру')}</Button>
        <Button tone="outline" onClick={() => {
          sessionStorage.setItem(reminderKey, '1');
          setReminderDismissed(true);
        }}>{t('Оставить открытой')}</Button>
      </div>
    </section>}
    <div className={'room-grid' + (showAside ? ' with-aside' : '')}>
      <div className="room-main">
        {!outcome && <section className="panel room-wishlist">
          <span className="room-wish-icon"><Icon name="list" /></span>
          <div>
            <h2>{t('Мой вишлист')}</h2>
            <p>{t(ownWishlistReady ? 'Вишлист заполнен' : 'Подскажите Санте, что вас порадует.')}</p>
          </div>
          <Button tone={ownWishlistReady ? 'secondary' : 'primary'} data-action="wishlist" disabled={busy} onClick={onWish}>
            {t(ownWishlistReady ? 'Редактировать' : 'Заполнить')}
          </Button>
        </section>}
        <section className="panel roster">
          <div className="section-head">
            <div>
              <h2>{t('Участники')} <span className="count">{count(activePlayers.length)}</span></h2>
              <p>{t('Готовые вишлисты: {ready} из {total}', { ready: count(readyCount), total: count(activePlayers.length) })}</p>
            </div>
            <Button tone="outline" data-action="view" data-value="profile" onClick={() => onView('profile')}>{t('Мой персонаж')}</Button>
          </div>
          <div className="people">{room.participants.map((player) => {
            const isCurrentPlayer = player.id === playerId;
            let role;
            if (player.deleted) {
              role = t('Покинул игру');
            } else if (player.id === room.hostId) {
              role = (isCurrentPlayer ? t('Вы') + ' · ' : '') + t('Организатор');
            } else {
              role = t(isCurrentPlayer ? 'Вы' : 'Участник');
            }
            return <div className="person" key={player.id}>
              <div className="player-art">
                <Avatar {...player.avatar} />
                {player.ready && !player.deleted && <span className="person-ready" role="img" aria-label={t('Вишлист заполнен')}><Icon name="check" /></span>}
              </div>
              <strong>{player.deleted ? t('Игрок удалён') : player.name}</strong><small>{role}</small>
            </div>;
          })}</div>
        </section>
      </div>
      {showAside && <aside className="room-aside">
        {room.host && <section className="panel details">
          <h2>{t('Управление игрой')}</h2>
          <div className="detail-actions">
            {canReveal && <Button tone="secondary" data-action="reveal-pairs" disabled={busy} onClick={onReveal}>
              <Icon name="sparkles" />{t('Раскрыть пары')}
            </Button>}
            {canManage && <>
              {!drawn && !canDraw && <p className="field-note">{t('Для жеребьёвки нужны хотя бы три игрока.')}</p>}
              {!drawn && <Button tone="outline" data-action="edit-room" disabled={busy} onClick={onEdit}>{t('Изменить игру')}</Button>}
              {!drawn && <Button tone="outline" data-action="exclusions" onClick={onExclusions}>
                {t('Исключения')}{room.exclusions.length ? ' · ' + count(room.exclusions.length) : ''}
              </Button>}
              {drawn && !showFinishPrompt && <Button tone="primary" onClick={() => onOutcome('completed')}>{t('Завершить игру')}</Button>}
              <Button tone="danger" onClick={() => onOutcome('cancelled')}>{t('Отменить игру')}</Button>
            </>}
            <Button tone={outcome ? 'danger' : 'outline'} data-action="delete-room" disabled={busy} onClick={onDelete}>
              {t('Удалить игру')}
            </Button>
          </div>
        </section>}
        {progress && <section className="panel details progress"><h2>{t('Прогресс обмена')}</h2><dl>
          <div><dt>{t('Куплено')}</dt><dd>{t('{done} из {total}', { done: count(progress.bought), total: count(progress.total) })}</dd></div>
          <div><dt>{t('Получено')}</dt><dd>{t('{done} из {total}', { done: count(progress.received), total: count(progress.total) })}</dd></div>
        </dl></section>}
      </aside>}
    </div>
  </>;
}
