import { useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { useText } from '../locale';
import type { Chat, Gift, GiftStatus, GiftThanks, RevealData, Room, Side, Wishlist } from '../types';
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
  playerId: string;
  gift: Gift | null;
  reveal: boolean;
  revealData: RevealData | null;
  busy: boolean;
  loading: boolean;
  onRoom: () => void;
  onOpen: () => void;
  onMessage: () => void;
  onStatus: (status: GiftStatus) => void;
  onThank: (thanks: GiftThanks | null, santaName: string) => void;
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
    {!gift.received && gift.santaBought && gift.hasSanta && !gameClosed && <p className="santa-bought">
      <Icon name="gift" />{t('Ваш Санта уже купил подарок!')}
    </p>}
    <div className="detail-actions">{purchase}{receipt}</div>
  </section>;
}

function RevealShowcase({ revealData, playerId, busy, onThank }: {
  revealData: RevealData;
  playerId: string;
  busy: boolean;
  onThank: (thanks: GiftThanks | null, santaName: string) => void;
}) {
  const { t } = useText();
  const [run, setRun] = useState(0);
  const santaName = revealData.mySanta.deleted ? t('Игрок удалён') : revealData.mySanta.name;

  return <div className="reveal-layout">
    <section key={'santa-' + run} className="panel reveal-hero is-animating">
      <span className="reveal-hero-badge"><Icon name="sparkles" />{t('Ваш Тайный Санта')}</span>
      <div className="reveal-santa-card">
        <Avatar {...revealData.mySanta.avatar} />
        <h2>{santaName}</h2>
      </div>
      {revealData.myThanks ? <div className="reveal-my-thanks">
        <div className="reveal-thanks">
          {revealData.myThanks.photo && <img className="reveal-thanks-photo" src={revealData.myThanks.photo} alt={t('Фото подарка')} loading="lazy" />}
          <div className="reveal-thanks-copy">
            <small><Icon name="heart" />{t('Благодарность')}</small>
            <p>{revealData.myThanks.text}</p>
          </div>
        </div>
        {revealData.canThank && <Button tone="outline" data-action="thanks" disabled={busy}
          onClick={() => onThank(revealData.myThanks, santaName)}>{t('Изменить благодарность')}</Button>}
      </div> : revealData.canThank ? <Button tone="primary" data-action="thanks" disabled={busy}
        onClick={() => onThank(null, santaName)}><Icon name="heart" />{t('Поблагодарить Санту')}</Button>
        : <p>{t('Ваш Санта удалил профиль.')}</p>}
    </section>

    <section className="panel details reveal-board">
      <div className="section-head">
        <div>
          <h2><Icon name="sparkles" />{t('Кто кому дарил')}</h2>
        </div>
        <Button tone="outline" data-action="replay-reveal" onClick={() => setRun((value) => value + 1)}>
          {t('Показать анимацию снова')}
        </Button>
      </div>
      <ol key={run} className="reveal-pairs is-animating">
        {revealData.pairs.map((pair, index) => <li key={pair.giver.id + ':' + pair.recipient.id}
          className="reveal-pair" style={{ '--reveal-index': index } as CSSProperties}>
          <div className="reveal-pair-row">
            <div className="reveal-actor">
              <Avatar {...pair.giver.avatar} />
              <strong>{pair.giver.deleted ? t('Игрок удалён') : pair.giver.name}</strong>
              {pair.giver.id === playerId && <small>{t('Вы')}</small>}
            </div>
            <div className="reveal-bridge" aria-hidden="true">
              <Icon name="gift" />
              <Icon name="arrow" />
            </div>
            <div className="reveal-actor">
              <Avatar {...pair.recipient.avatar} />
              <strong>{pair.recipient.deleted ? t('Игрок удалён') : pair.recipient.name}</strong>
              {pair.recipient.id === playerId && <small>{t('Вы')}</small>}
            </div>
          </div>
          {pair.thanks && <div className="reveal-thanks">
            {pair.thanks.photo && <img className="reveal-thanks-photo" src={pair.thanks.photo} alt={t('Фото подарка')} loading="lazy" />}
            <div className="reveal-thanks-copy">
              <small><Icon name="heart" />{t('Благодарность')}</small>
              <p>{pair.thanks.text}</p>
            </div>
          </div>}
        </li>)}
      </ol>
    </section>
  </div>;
}

export function GiftPage({ room, playerId, gift, reveal, revealData, busy, loading, onRoom, onOpen, onMessage, onStatus, onThank }: GiftProps) {
  const { t, date, money } = useText();
  const [tab, setTab] = useState<'reveal' | 'envelope'>('reveal');
  const recipientName = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (reveal) recipientName.current?.focus({ preventScroll: true });
  }, [reveal]);
  const hasReveal = Boolean(room.revealed) && room.outcome !== 'cancelled';
  const showRevealTab = hasReveal && tab === 'reveal';
  const heading = <RoomHeading title={t(showRevealTab ? 'Кто кому дарил' : 'Мой конверт')} roomTitle={room.title} />;
  if (room.outcome === 'cancelled') {
    return <>{heading}<Empty title={t('Игра отменена')}>
      <Button onClick={onRoom}>{t('Вернуться в комнату')}</Button>
    </Empty></>;
  }
  const switcher = hasReveal ? <div className="gift-tabs" role="group" aria-label={t('Конверт')}>
    <Button tone={tab === 'reveal' ? 'secondary selected' : 'quiet'} data-action="gift-tab" data-value="reveal"
      aria-pressed={tab === 'reveal'} onClick={() => setTab('reveal')}><Icon name="sparkles" />{t('Кто кому дарил')}</Button>
    <Button tone={tab === 'envelope' ? 'secondary selected' : 'quiet'} data-action="gift-tab" data-value="envelope"
      aria-pressed={tab === 'envelope'} onClick={() => setTab('envelope')}><Icon name="mail" />{t('Мой конверт')}</Button>
  </div> : null;

  if (showRevealTab) {
    if (loading && !revealData) return <>{heading}{switcher}<section className="panel envelope envelope-intro">
      <p role="status">{t('Загружаем раскрытие…')}</p>
      <EnvelopeArt />
    </section></>;
    if (revealData) return <>{heading}{switcher}
      <RevealShowcase revealData={revealData} playerId={playerId} busy={busy} onThank={onThank} />
    </>;
  }
  if (loading && !gift) return <>{heading}{switcher}<section className="panel envelope envelope-intro">
    <p role="status">{t('Загружаем конверт…')}</p>
    <EnvelopeArt />
  </section></>;
  if (!gift) {
    return <>{heading}{switcher}<div className="gift-layout"><section className="panel envelope envelope-intro">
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
  return <>{heading}{switcher}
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

export function ChatPage({ room, chat, side, unread, busy, loading, onRoom, onSide, onSend }: {
  room: Room; chat: Chat | null; side: Side; unread: { giving: boolean; receiving: boolean }; busy: boolean; loading: boolean;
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
        aria-pressed={side === 'giving'} onClick={() => onSide('giving')}>
        {t('Мой получатель')}
        {unread.giving && side !== 'giving' && <span className="unread-dot" aria-label={t('Новые сообщения')} />}
      </Button>
      <Button tone={side === 'receiving' ? 'secondary selected' : 'quiet'} data-action="side" data-value="receiving"
        aria-pressed={side === 'receiving'} onClick={() => onSide('receiving')}>
        {t('Мой Санта')}
        {unread.receiving && side !== 'receiving' && <span className="unread-dot" aria-label={t('Новые сообщения')} />}
      </Button>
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
