import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useText } from '../locale';
import type { Chat, Gift, GiftStatus, Room, Side, Wishlist } from '../types';
import { Icon } from './Icon';
import { Avatar, Button, Empty, RoomHeading } from './ui';

function Wishes({ wishlist }: { wishlist: Wishlist }) {
  const { t } = useText();
  const items = wishlist.items ?? [];
  return <>
    {items.length ? <ul className="wish-list">
      {items.map((item, index) => <li className="panel wish-card" key={index}>
        <div className="wish-card-media">
          {item.photo ? <img src={item.photo} alt="" loading="lazy" /> : <Icon name="gift" />}
        </div>
        <div className="wish-card-copy">
          <h3>{item.title}</h3>
          {item.note && <p>{item.note}</p>}
          {item.url && <a href={item.url} target="_blank" rel="noopener noreferrer">{t('Открыть ссылку ↗')}</a>}
        </div>
      </li>)}
    </ul> : <p className="wishlist-empty">{t('У получателя пока нет желаний в списке.')}</p>}
    {wishlist.avoid && <p className="avoid"><strong>{t('Что не дарить')}</strong> {wishlist.avoid}</p>}
  </>;
}

function EnvelopeArt({ card, reveal = false }: { card?: ReactNode; reveal?: boolean }) {
  return <span className={'envelope-art' + (card ? ' is-open' : '') + (reveal ? ' is-opening' : '')}>
    <span className="envelope-back" aria-hidden="true" />
    {card}
    <span className="envelope-pocket" aria-hidden="true" />
    <span className="envelope-flap" aria-hidden="true" />
    <span className="envelope-seal" aria-hidden="true"><Icon name="gift" /></span>
  </span>;
}

interface GiftProps {
  room: Room;
  gift: Gift | null;
  reveal: boolean;
  busy: boolean;
  loading: boolean;
  onRoom: () => void;
  onOpen: () => void;
  onMessage: () => void;
  onStatus: (status: GiftStatus) => void;
}

function GiftStatuses({ gift, gameClosed, busy, onStatus }: Pick<GiftProps, 'busy' | 'onStatus'> & {
  gift: Gift;
  gameClosed: boolean;
}) {
  const { t } = useText();
  let purchase;
  if (gift.bought) {
    purchase = <div className="complete">✓ {t('Подарок куплен')}</div>;
  } else if (gameClosed) {
    purchase = <p>{t('Покупка не отмечена')}</p>;
  } else if (!gift.recipient.deleted) {
    purchase = <Button data-action="status" data-value="bought" disabled={busy}
      onClick={() => onStatus('bought')}>{t('Отметить покупку')}</Button>;
  }

  let receipt;
  if (gift.received) {
    receipt = <div className="complete">✓ {t('Подарок получен')}</div>;
  } else if (gameClosed) {
    receipt = <p>{t('Получение не отмечено')}</p>;
  } else if (gift.hasSanta) {
    receipt = <Button data-action="status" data-value="received" disabled={busy}
      onClick={() => onStatus('received')}>{t('Я получил подарок')}</Button>;
  } else {
    receipt = <p>{t('Ваш Санта удалил профиль.')}</p>;
  }

  return <section className="panel details gift-details">
    <h2>{t('Статусы подарков')}</h2>
    <div className="detail-actions">{purchase}{receipt}</div>
  </section>;
}

export function GiftPage({ room, gift, reveal, busy, loading, onRoom, onOpen, onMessage, onStatus }: GiftProps) {
  const { t, date, money } = useText();
  const recipientName = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (reveal) recipientName.current?.focus({ preventScroll: true });
  }, [reveal]);
  const heading = <RoomHeading title={t('Мой конверт')} roomTitle={room.title} />;
  if (room.outcome === 'cancelled') {
    return <>{heading}<Empty title={t('Игра отменена')}>
      <Button onClick={onRoom}>{t('Вернуться в комнату')}</Button>
    </Empty></>;
  }
  if (loading && !gift) return <>{heading}<section className="panel envelope envelope-intro">
    <p role="status">{t('Загружаем конверт…')}</p>
    <EnvelopeArt />
  </section></>;
  if (!gift) {
    return <>{heading}<div className="gift-layout"><section className="panel envelope envelope-intro">
      {room.drawn ? <>
        <h2>{t(room.outcome === 'completed' ? 'Игра завершена' : 'Ваш конверт готов')}</h2>
        {!room.outcome && <p>{t('Откройте его, чтобы узнать, кому вы дарите подарок.')}</p>}
        <button type="button" className="envelope-trigger" data-action="open-gift" disabled={busy} onClick={onOpen}>
          <EnvelopeArt /><span className="button primary">{t('Открыть конверт')}</span>
        </button>
      </> : <>
        <h2>{t('Конверт ещё закрыт')}</h2><p>{t('Он появится здесь после жеребьёвки.')}</p>
        <EnvelopeArt /><Button onClick={onRoom}>{t('Вернуться в комнату')}</Button>
      </>}
    </section></div></>;
  }
  const { recipient, wishlist } = gift;
  let recipientNote;
  if (room.outcome) recipientNote = 'Игра завершена';
  else if (recipient.deleted) recipientNote = 'Получатель удалил профиль.';

  const card = <span className="panel envelope-card">
    <Avatar {...recipient.avatar} />
    <span className="envelope-card-label">{t('Вы дарите подарок')}</span>
    <span ref={recipientName} className="envelope-recipient" tabIndex={-1} role="heading" aria-level={2}>
      {recipient.deleted ? t('Игрок удалён') : recipient.name}
    </span>
  </span>;
  return <>{heading}
    <div className={'gift-layout' + (reveal ? ' is-revealing' : '')}>
      <section className="panel envelope envelope-result">
        <EnvelopeArt card={card} reveal={reveal} />
        <p>{money(room)} · {date(room.giftAt, room.giftDay)}</p>
        {recipientNote ? <p>{t(recipientNote)}</p>
          : <Button tone="primary" data-action="side" data-value="giving" onClick={onMessage}>{t('Написать получателю')}</Button>}
      </section>
      <div className="gift-support">
        {!recipient.deleted && <section className="panel details gift-details"><h2>{t('Вишлист получателя')}</h2><Wishes wishlist={wishlist} /></section>}
        <GiftStatuses gift={gift} gameClosed={Boolean(room.outcome)} busy={busy} onStatus={onStatus} />
      </div>
    </div>
  </>;
}

export function ChatPage({ room, chat, side, busy, loading, onRoom, onSide, onSend }: {
  room: Room; chat: Chat | null; side: Side; busy: boolean; loading: boolean;
  onRoom: () => void; onSide: (side: Side) => void; onSend: (text: string) => Promise<boolean>;
}) {
  const { t, language } = useText();
  const [draft, setDraft] = useState('');
  const container = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const follow = useRef(true);
  const messages = chat?.messages;

  useLayoutEffect(() => {
    if (container.current && follow.current) container.current.scrollTop = container.current.scrollHeight;
  }, [messages]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sent = String(new FormData(event.currentTarget).get('text') ?? '');
    follow.current = true;
    if (await onSend(sent)) {
      setDraft((value) => value === draft ? '' : value);
      field.current?.focus();
    }
  }

  const heading = <RoomHeading title={t('Сообщения')} roomTitle={room.title} />;
  if (!room.drawn) {
    const cancelledBeforeDraw = Boolean(room.outcome);
    return <>{heading}
      <Empty title={t(cancelledBeforeDraw ? 'Игра отменена' : 'Сообщения откроются после жеребьёвки')}
        description={cancelledBeforeDraw ? undefined : t('Здесь можно уточнить детали подарка у получателя или ответить своему Санте.')}>
        <Button onClick={onRoom}>{t('Вернуться в комнату')}</Button>
      </Empty>
    </>;
  }
  const clock = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' });
  return <>{heading}<div className="panel chat">
    <div className="chat-tabs">
      <Button tone={side === 'giving' ? 'secondary selected' : 'quiet'} data-action="side" data-value="giving"
        aria-pressed={side === 'giving'} onClick={() => onSide('giving')}>{t('Мой получатель')}</Button>
      <Button tone={side === 'receiving' ? 'secondary selected' : 'quiet'} data-action="side" data-value="receiving"
        aria-pressed={side === 'receiving'} onClick={() => onSide('receiving')}>{t('Мой Санта')}</Button>
    </div>
    <div className="messages" ref={container} aria-live="polite" onScroll={(event) => {
      const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
      follow.current = scrollHeight - scrollTop - clientHeight < 48;
    }}>
      {!chat ? <p className="chat-empty">{t(loading ? 'Загружаем сообщения…' : 'Не удалось загрузить сообщения.')}</p>
        : chat.messages.length ? chat.messages.map((message) => <div key={message.id} className={message.mine ? 'bubble mine' : 'bubble'}>
        <p>{message.text}</p><small>{clock.format(new Date(message.sentAt))}</small>
      </div>) : <p className="chat-empty">{t('Здесь пока тихо. Можно начать с вопроса о подарке.')}</p>}
    </div>
    {chat && (chat.canSend && !room.outcome ? <form className="send" data-form="chat" onSubmit={submit}>
      <input ref={field} name="text" aria-label={t('Сообщение')} required maxLength={1500} placeholder={t('Сообщение…')}
        value={draft} onChange={(event) => setDraft(event.currentTarget.value)} />
      <Button tone="primary" type="submit" disabled={busy}>{t('Отправить')}</Button>
    </form> : <p className="chat-closed">{t(room.outcome ? 'Чат доступен только для чтения.' : 'Участник удалил профиль.')}</p>)}
    {!chat && !loading && <Button onClick={() => onSide(side)}>{t('Повторить загрузку')}</Button>}
  </div></>;
}
