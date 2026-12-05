import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createRequestId } from '../game-state';
import { useText } from '../locale';
import { isNativeApp, shareInviteLink } from '../native';
import type { TelegramWebApp } from '../telegram-webapp';
import type { Currency, Exclusion, GameDetails, Room } from '../types';
import { Icon } from './Icon';
import { Button } from './ui';

export function Dialog({ title, error, busy, onClose, children }: {
  title: string; error: string; busy: boolean; onClose: () => void; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} id="dialog" aria-labelledby="dialog-title" onCancel={(event) => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <div className="dialog-head">
      <h2 id="dialog-title">{title}</h2>
      <CloseButton busy={busy} onClose={onClose} />
    </div>
    {children}
    <p className="form-error" role="alert" hidden={!error}>{error}</p>
  </dialog>;
}

function CloseButton({ busy, onClose }: { busy: boolean; onClose: () => void }) {
  const { t } = useText();
  return <button type="button" className="close" data-action="close" aria-label={t('Закрыть')} disabled={busy} onClick={onClose}>
    <Icon name="close" />
  </button>;
}

export function JoinForm({ code, busy, onJoin }: { code?: string; busy: boolean; onJoin: (code: string) => void }) {
  const { t } = useText();
  return <form data-form="join" onSubmit={(event) => {
    event.preventDefault();
    onJoin(String(new FormData(event.currentTarget).get('code') ?? ''));
  }}>
    <label>{t('Код приглашения')}<input name="code" maxLength={30} required defaultValue={code}
      autoCorrect="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="done"
      placeholder={t('Например, SNOW26')} /></label>
    <Button tone="primary" type="submit" disabled={busy}>{t('Вступить')}</Button>
  </form>;
}

const localDay = (date: Date) => new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function initialDates() {
  const day = new Date();
  const today = localDay(day);
  day.setDate(day.getDate() + 1);
  const draw = localDay(day);
  day.setDate(day.getDate() + 6);
  return { today, draw, gift: localDay(day) };
}

function drawIso(day: string, today: string) {
  return new Date(day + (day === today ? 'T23:59:00' : 'T12:00:00')).toISOString();
}

function openNativePicker(input: HTMLInputElement) {
  try {
    input.showPicker?.();
  } catch {
    // Mobile browsers and Safari open the native picker on click directly.
  }
}

type InvalidField = 'title' | 'budget' | 'drawAt' | 'giftAt';

export function CreateForm({ busy, onCreate }: { busy: boolean; onCreate: (details: GameDetails) => void }) {
  const { t, count, fullDate, language } = useText();
  const [defaults] = useState(initialDates);
  const [requestId] = useState(createRequestId);
  const [draw, setDraw] = useState(defaults.draw);
  const [gift, setGift] = useState(defaults.gift);
  const [autoDraw, setAutoDraw] = useState(true);
  const [step, setStep] = useState(1);
  const [error, setError] = useState<{ field: InvalidField; message: string } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const moved = useRef(false);

  useLayoutEffect(() => {
    if (!moved.current || !form.current) return;
    form.current.querySelector<HTMLElement>('.create-step:not([hidden]) h3')?.focus();
    const dialog = form.current.closest('dialog');
    if (dialog) dialog.scrollTop = 0;
  }, [step]);

  function move(next: number) {
    moved.current = true;
    setError(null);
    setStep(next);
  }

  function invalid(field: InvalidField, message: string) {
    setError({ field, message });
    form.current?.querySelector<HTMLElement>('[name="' + field + '"]')?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const title = String(data.get('title') ?? '');
    const amount = String(data.get('budget') ?? '').replace(/\s/g, '');
    const digits = language === 'en' && /^\d{1,3}(,\d{3})+$/.test(amount) ? amount.replaceAll(',', '') : amount;
    const budget = Number(digits);
    if (!title.trim()) {
      if (step !== 1) move(1);
      invalid('title', 'Введите название игры.');
      return;
    }
    if (!/^\d+$/.test(digits) || budget < 1 || budget > 10000000) {
      if (step !== 1) move(1);
      invalid('budget', 'Введите целую сумму от 1 до 10 000 000.');
      return;
    }
    if (step === 1) return move(2);
    const drawDay = String(data.get('drawAt') ?? '');
    const giftDay = String(data.get('giftAt') ?? '');
    if (drawDay.length !== 10 || !form.current?.querySelector<HTMLInputElement>('#create-draw')?.validity.valid) {
      return invalid('drawAt', 'Выберите сегодняшнюю или более позднюю дату.');
    }
    if (giftDay.length !== 10 || !form.current?.querySelector<HTMLInputElement>('#create-gift')?.validity.valid || giftDay < drawDay) {
      return invalid('giftAt', 'Выберите дату вручения в день жеребьёвки или позже.');
    }
    onCreate({
      title, budget, currency: data.get('currency') as Currency,
      drawAt: drawIso(drawDay, defaults.today),
      giftAt: new Date(giftDay + 'T23:59:59').toISOString(), drawDay, giftDay, autoDraw, requestId,
    });
  }

  const giftMin = draw.length === 10 && draw >= defaults.today ? draw : defaults.today;

  return <form ref={form} className="create-form" data-form="create" data-step={step} noValidate onSubmit={submit}
    onInput={(event) => { if (event.target instanceof HTMLInputElement && event.target.name === error?.field) setError(null); }}>
    <div className="create-progress" aria-hidden="true"><span /><span /></div>
    <section className="create-step" data-create-step="1" hidden={step !== 1}>
      <div className="create-step-head"><p>{t('Шаг 1 из 2')}</p><h3 tabIndex={-1}>{t('Название и бюджет')}</h3></div>
      <label className="create-field">{t('Название игры')}<input name="title" maxLength={70} required enterKeyHint="next"
        aria-invalid={error?.field === 'title' || undefined} placeholder={t('Например, Семейный Санта')} /></label>
      <div className="create-budget">
        <label className="create-field">{t('Бюджет на подарок')}<input name="budget" inputMode="numeric" maxLength={12} required enterKeyHint="next"
          aria-invalid={error?.field === 'budget' || undefined} placeholder={count(10000)} aria-describedby="budget-help" /></label>
        <label className="create-field">{t('Валюта')}<select name="currency">
          <option value="KZT">₸ KZT</option><option value="RUB">₽ RUB</option>
          <option value="USD">$ USD</option><option value="EUR">€ EUR</option>
        </select></label>
      </div>
      <p className="create-hint" id="budget-help">{t('Сколько может потратить один участник.')}</p>
      <p className="create-error" role="alert" hidden={!error}>{error && step === 1 ? t(error.message) : ''}</p>
      <Button tone="primary" className="create-primary" type="submit">{t('Далее: выбрать даты')}<Icon name="arrow" /></Button>
    </section>
    <section className="create-step" data-create-step="2" hidden={step !== 2}>
      <div className="create-step-head"><p>{t('Шаг 2 из 2')}</p><h3 tabIndex={-1}>{t('Когда играем?')}</h3></div>
      <div className="create-field create-date">
        <label htmlFor="create-draw">{t('Дата жеребьёвки')}</label>
        <small id="draw-help">{t('День, когда вы планируете распределить получателей.')}</small>
        <div className="date-picker-box">
          <span className="date-picker-value" aria-hidden="true">
            <span>{draw.length === 10 ? fullDate(draw) : t('Выберите дату')}</span>
            <Icon name="calendar" />
          </span>
          <input id="create-draw" className="date-picker-native" aria-describedby="draw-help"
            aria-invalid={error?.field === 'drawAt' || undefined} type="date" name="drawAt" min={defaults.today} required
            value={draw} onClick={(event) => openNativePicker(event.currentTarget)} onChange={(event) => {
              const next = event.currentTarget.value;
              setDraw(next);
              if (next.length === 10 && gift.length === 10 && gift < next) setGift(next);
            }} />
        </div>
      </div>
      <div className="create-field create-date">
        <label htmlFor="create-gift">{t('Дата вручения')}</label>
        <small id="gift-help">{t('Когда будете обмениваться подарками.')}</small>
        <div className="date-picker-box">
          <span className="date-picker-value" aria-hidden="true">
            <span>{gift.length === 10 ? fullDate(gift) : t('Выберите дату')}</span>
            <Icon name="calendar" />
          </span>
          <input id="create-gift" className="date-picker-native" aria-describedby="gift-help"
            aria-invalid={error?.field === 'giftAt' || undefined} type="date" name="giftAt" min={giftMin} required
            value={gift} onClick={(event) => openNativePicker(event.currentTarget)} onChange={(event) => setGift(event.currentTarget.value)} />
        </div>
      </div>
      <div className="setting-row create-autodraw">
        <div className="setting-copy"><strong id="autodraw-title">{t('Автожеребьёвка')}</strong>
          <small id="autodraw-help">{t('Запустить жеребьёвку автоматически в назначенную дату.')}</small>
        </div>
        <label className="switch" htmlFor="create-autodraw">
          <input id="create-autodraw" type="checkbox" role="switch" aria-labelledby="autodraw-title" aria-describedby="autodraw-help"
            checked={autoDraw} onChange={(event) => setAutoDraw(event.currentTarget.checked)} />
          <span aria-hidden="true" />
        </label>
      </div>
      <p className="create-error" role="alert" hidden={!error}>{error && step === 2 ? t(error.message) : ''}</p>
      <div className="create-actions">
        <Button tone="outline" data-action="create-back" disabled={busy} onClick={() => move(1)}>{t('Назад')}</Button>
        <Button tone="primary" className="create-primary" type="submit" disabled={busy}>{t('Создать игру')}<Icon name="check" /></Button>
      </div>
    </section>
  </form>;
}

export function EditRoomForm({ room, busy, onSave }: { room: Room; busy: boolean; onSave: (details: GameDetails) => void }) {
  const { t, count, fullDate, language } = useText();
  const [today] = useState(() => localDay(new Date()));
  const initialDraw = room.drawDay ?? localDay(new Date(room.drawAt));
  const [draw, setDraw] = useState(initialDraw);
  const [gift, setGift] = useState(room.giftDay ?? localDay(new Date(room.giftAt)));
  const [autoDraw, setAutoDraw] = useState(Boolean(room.autoDraw));
  const [error, setError] = useState<{ field: InvalidField; message: string } | null>(null);
  const form = useRef<HTMLFormElement>(null);

  function invalid(field: InvalidField, message: string) {
    setError({ field, message });
    form.current?.querySelector<HTMLElement>('[name="' + field + '"]')?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const title = String(data.get('title') ?? '');
    const amount = String(data.get('budget') ?? '').replace(/\s/g, '');
    const digits = language === 'en' && /^\d{1,3}(,\d{3})+$/.test(amount) ? amount.replaceAll(',', '') : amount;
    const budget = Number(digits);
    if (!title.trim()) return invalid('title', 'Введите название игры.');
    if (!/^\d+$/.test(digits) || budget < 1 || budget > 10000000) return invalid('budget', 'Введите целую сумму от 1 до 10 000 000.');
    const drawDay = String(data.get('drawAt') ?? '');
    const giftDay = String(data.get('giftAt') ?? '');
    if (drawDay.length !== 10 || !form.current?.querySelector<HTMLInputElement>('#edit-draw')?.validity.valid) {
      return invalid('drawAt', 'Выберите сегодняшнюю или более позднюю дату.');
    }
    if (giftDay.length !== 10 || !form.current?.querySelector<HTMLInputElement>('#edit-gift')?.validity.valid || giftDay < drawDay) {
      return invalid('giftAt', 'Выберите дату вручения в день жеребьёвки или позже.');
    }
    onSave({
      title, budget, currency: data.get('currency') as Currency,
      drawAt: drawIso(drawDay, today),
      giftAt: new Date(giftDay + 'T23:59:59').toISOString(), drawDay, giftDay, autoDraw,
    });
  }

  const drawMin = initialDraw.length === 10 && initialDraw < today ? initialDraw : today;
  const giftMin = draw.length === 10 && draw >= today ? draw : today;

  return <form ref={form} className="create-form" data-form="edit-room" noValidate onSubmit={submit}
    onInput={(event) => { if (event.target instanceof HTMLInputElement && event.target.name === error?.field) setError(null); }}>
    <label className="create-field">{t('Название игры')}<input name="title" maxLength={70} required defaultValue={room.title}
      aria-invalid={error?.field === 'title' || undefined} placeholder={t('Например, Семейный Санта')} /></label>
    <div className="create-budget">
      <label className="create-field">{t('Бюджет на подарок')}<input name="budget" inputMode="numeric" maxLength={12} required defaultValue={String(room.budget)}
        aria-invalid={error?.field === 'budget' || undefined} placeholder={count(10000)} /></label>
      <label className="create-field">{t('Валюта')}<select name="currency" defaultValue={room.currency}>
        <option value="KZT">₸ KZT</option><option value="RUB">₽ RUB</option>
        <option value="USD">$ USD</option><option value="EUR">€ EUR</option>
      </select></label>
    </div>
    <div className="create-field create-date">
      <label htmlFor="edit-draw">{t('Дата жеребьёвки')}</label>
      <div className="date-picker-box">
        <span className="date-picker-value" aria-hidden="true">
          <span>{draw.length === 10 ? fullDate(draw) : t('Выберите дату')}</span>
          <Icon name="calendar" />
        </span>
        <input id="edit-draw" className="date-picker-native" aria-invalid={error?.field === 'drawAt' || undefined}
          type="date" name="drawAt" min={drawMin} required value={draw}
          onClick={(event) => openNativePicker(event.currentTarget)} onChange={(event) => {
            const next = event.currentTarget.value;
            setDraw(next);
            if (next.length === 10 && gift.length === 10 && gift < next) setGift(next);
          }} />
      </div>
    </div>
    <div className="create-field create-date">
      <label htmlFor="edit-gift">{t('Дата вручения')}</label>
      <div className="date-picker-box">
        <span className="date-picker-value" aria-hidden="true">
          <span>{gift.length === 10 ? fullDate(gift) : t('Выберите дату')}</span>
          <Icon name="calendar" />
        </span>
        <input id="edit-gift" className="date-picker-native" aria-invalid={error?.field === 'giftAt' || undefined}
          type="date" name="giftAt" min={giftMin} required value={gift}
          onClick={(event) => openNativePicker(event.currentTarget)} onChange={(event) => setGift(event.currentTarget.value)} />
      </div>
    </div>
    <div className="setting-row create-autodraw">
      <div className="setting-copy"><strong id="edit-autodraw-title">{t('Автожеребьёвка')}</strong>
        <small id="edit-autodraw-help">{t('Запустить жеребьёвку автоматически в назначенную дату.')}</small>
      </div>
      <label className="switch" htmlFor="edit-autodraw">
        <input id="edit-autodraw" type="checkbox" role="switch" aria-labelledby="edit-autodraw-title" aria-describedby="edit-autodraw-help"
          checked={autoDraw} onChange={(event) => setAutoDraw(event.currentTarget.checked)} />
        <span aria-hidden="true" />
      </label>
    </div>
    <p className="create-error" role="alert" hidden={!error}>{error ? t(error.message) : ''}</p>
    <Button tone="primary" className="create-primary" type="submit" disabled={busy}>{t('Сохранить изменения')}<Icon name="check" /></Button>
  </form>;
}

export function InviteDialog({ code, url, title, telegram, onNotice }: {
  code: string; url: string; title: string; telegram?: TelegramWebApp; onNotice: (message: string) => void;
}) {
  const { t } = useText();
  const link = useRef<HTMLInputElement>(null);
  const canShareTelegram = url.startsWith('https://');
  const inviteText = t('Присоединяйся к нашей игре в Тайного Санту «{title}»!', { title });
  const shareUrl = 'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(inviteText);
  const native = isNativeApp();
  async function copy() {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        onNotice('Ссылка скопирована');
        return;
      }
    } catch {
      // Some Telegram webviews block the Clipboard API.
    }
    link.current?.focus();
    link.current?.select();
    onNotice(document.execCommand('copy') ? 'Ссылка скопирована' : 'Скопируйте выделенную ссылку из поля.');
  }
  async function share() {
    if (native) {
      await shareInviteLink(title, inviteText, url).catch(() => {});
      return;
    }
    if (telegram?.openTelegramLink) telegram.openTelegramLink(shareUrl);
    else window.open(shareUrl, '_blank', 'noopener,noreferrer');
  }
  return <>
    <p>{t('Отправьте ссылку или передайте код игры.')}</p>
    <label>{t('Код приглашения')}<input value={code} readOnly /></label>
    <label>{t('Ссылка')}<input value={url} ref={link} readOnly /></label>
    <div className="invite-actions">
      {(native || canShareTelegram) && <Button tone="primary" data-action="share-telegram" onClick={() => void share()}>
        <Icon name="share" />{t(native ? 'Поделиться ссылкой' : 'Поделиться в Telegram')}
      </Button>}
      <Button tone={(native || canShareTelegram) ? 'outline' : 'primary'} data-action="copy" onClick={() => void copy()}>
        {t('Скопировать ссылку')}
      </Button>
    </div>
  </>;
}

export function ExclusionsForm({ room, busy, onChange }: {
  room: Room; busy: boolean; onChange: (method: 'PUT' | 'DELETE', exclusion: Exclusion) => void;
}) {
  const { t } = useText();
  const people = room.participants.filter((person) => !person.deleted);
  const name = (id: string) => room.participants.find((person) => person.id === id)?.name;
  const options = people.map(({ id, name }) => <option value={id} key={id}>{name}</option>);
  return <>
    <p>{t('Выберите двух участников, которые не должны дарить подарки друг другу.')}</p>
    {room.exclusions.length > 0 && <ul className="exclusion-list">
      {room.exclusions.map((pair) => <li key={pair.first + ':' + pair.second}>
        {name(pair.first)} ↔ {name(pair.second)} <Button tone="quiet" data-action="remove-exclusion" disabled={busy}
          onClick={() => onChange('DELETE', pair)}>{t('Удалить')}</Button>
      </li>)}
    </ul>}
    {people.length >= 2 ? <form data-form="exclusions" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      onChange('PUT', { first: String(fields.get('first')), second: String(fields.get('second')) });
    }}>
      <div className="fields">
        <label>{t('Первый игрок')}<select name="first" defaultValue={people[0]?.id}>{options}</select></label>
        <label>{t('Второй игрок')}<select name="second" defaultValue={people[1]?.id}>{options}</select></label>
      </div>
      <Button tone="primary" type="submit" disabled={busy}>{t('Добавить исключение')}</Button>
    </form> : <p>{t('Сначала пригласите ещё одного игрока.')}</p>}
  </>;
}
