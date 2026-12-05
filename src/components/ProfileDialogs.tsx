import { useLayoutEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { characterChoices, type CharacterGroup, type Look } from '../../shared/character-choices.ts';
import { useText } from '../locale';
import { prepareWishlistPhoto } from '../photo';
import type { GiftThanks, Profile, ProfileChanges, Wish, Wishlist } from '../types';
import { Icon } from './Icon';
import { Avatar, AvatarAccessory, AvatarSwatch, Button } from './ui';

const sections = [['hero', 'Герой'], ['color', 'Цвет'], ['accessory', 'Аксессуары']] as const;

function keys<Group extends CharacterGroup>(group: Group) {
  return Object.keys(characterChoices[group]) as (Look[Group] & string)[];
}

function pickDifferent<T>(options: T[], current: T) {
  const others = options.filter((value) => value !== current);
  return others[Math.floor(Math.random() * others.length)] ?? current;
}

function CharacterOptions<Group extends CharacterGroup>({ group, legend, hidden, value, onChange, picture }: {
  group: Group; legend: string; hidden: boolean; value: Look[Group];
  onChange: (value: Look[Group]) => void; picture: (value: Look[Group]) => ReactNode;
}) {
  const { t } = useText();
  const titles: Record<string, string> = characterChoices[group];
  return <fieldset className="character-options" data-options={group} hidden={hidden}>
    <legend>{legend}</legend><div className="character-option-grid">
      {keys(group).map((key) => <label className="character-option" key={key}>
        <input type="radio" name={group} value={key} checked={value === key} onChange={() => onChange(key)} />
        <span className="character-option-content">
          <span className="character-option-art">{hidden ? null : picture(key)}</span>
          <span className="character-option-label">{t(titles[key])}</span>
          <span className="character-option-check"><Icon name="check" /></span>
        </span>
      </label>)}
    </div>
  </fieldset>;
}

export function CharacterForm({ profile, busy, onSave }: {
  profile: Profile; busy: boolean; onSave: (values: ProfileChanges) => void;
}) {
  const { t } = useText();
  const [look, setLook] = useState(profile.avatar);
  const [section, setSection] = useState<CharacterGroup>('hero');
  const label = [
    characterChoices.hero[look.hero], characterChoices.color[look.color], characterChoices.accessory[look.accessory],
  ].map((value) => t(value)).join(', ');
  return <form className="character-editor" data-form="profile" onSubmit={(event) => {
    event.preventDefault();
    onSave({ name: String(new FormData(event.currentTarget).get('name') ?? ''), avatar: look });
  }}>
    <div className="character-editor-header">
      <div className="character-preview" role="img" aria-label={t('Предпросмотр персонажа:') + ' ' + label}><Avatar {...look} /></div>
      <div className="character-editor-name">
        <label>{t('Имя')}<input name="name" maxLength={40} required defaultValue={profile.name} /></label>
        <Button tone="outline" data-action="random-look" onClick={() => setLook((current) => ({
          hero: pickDifferent(keys('hero'), current.hero),
          color: pickDifferent(keys('color'), current.color),
          accessory: pickDifferent(keys('accessory'), current.accessory),
        }))}><Icon name="shuffle" />{t('Случайный образ')}</Button>
      </div>
    </div>
    <div className="character-sections">{sections.map(([group, text]) => <Button key={group} tone="outline"
      data-action="character-section" data-value={group} aria-pressed={section === group} onClick={() => setSection(group)}>{t(text)}</Button>)}
    </div>
    <CharacterOptions group="hero" legend={t('Герой')} hidden={section !== 'hero'} value={look.hero}
      onChange={(hero) => setLook((current) => ({ ...current, hero }))}
      picture={(hero) => <Avatar hero={hero} color={look.color} accessory="none" />} />
    <CharacterOptions group="color" legend={t('Цвет')} hidden={section !== 'color'} value={look.color}
      onChange={(color) => setLook((current) => ({ ...current, color }))} picture={(color) => <AvatarSwatch color={color} />} />
    <CharacterOptions group="accessory" legend={t('Аксессуар')} hidden={section !== 'accessory'} value={look.accessory}
      onChange={(accessory) => setLook((current) => ({ ...current, accessory }))}
      picture={(accessory) => <AvatarAccessory accessory={accessory} />} />
    <Button tone="primary" type="submit" disabled={busy}>{t('Сохранить персонажа')}</Button>
  </form>;
}

interface WishEntry {
  id: number;
  wish: Wish;
  processing: boolean;
  photoError: string;
}
type WishPatch = Partial<Pick<WishEntry, 'processing' | 'photoError'>> & { wish?: Partial<Wish> };

function WishFields({ entry, onChange, onRemove }: {
  entry: WishEntry; onChange: (patch: WishPatch) => void; onRemove: () => void;
}) {
  const { t } = useText();
  const fileInput = useRef<HTMLInputElement>(null);
  const { wish, processing, photoError } = entry;
  const field = (patch: Partial<Wish>) => onChange({ wish: patch });

  async function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    onChange({ processing: true, photoError: '' });
    try {
      const photo = await prepareWishlistPhoto(file);
      onChange({ processing: false, wish: { photo } });
    } catch (error) {
      onChange({ processing: false, photoError: error instanceof Error ? error.message : 'Не удалось уменьшить фото. Выберите другое изображение.' });
    }
  }

  return <div className="panel wish-entry" data-entry={entry.id} aria-busy={processing || undefined}>
    <div className="wish-name">
      <label>{t('Желание')}<input name="title" maxLength={100} value={wish.title}
        placeholder={t('Например, тёплые носки')} onChange={(event) => field({ title: event.currentTarget.value })} /></label>
      <button type="button" className="close" data-action="remove-wish" aria-label={t('Удалить желание')} onClick={onRemove}>
        <Icon name="close" />
      </button>
    </div>
    <div className="wish-photo-row">
      <div className="wish-photo-thumb">
        <img className="wish-preview" alt={t('Фото желания')} src={wish.photo || undefined} hidden={!wish.photo} />
        <Icon name="gift" />
      </div>
      <div className="wish-photo-actions">
        <label className="button outline photo-picker"><Icon name="photo" />
          <span className="photo-picker-text">{t(wish.photo ? 'Заменить фото' : 'Добавить фото')}</span>
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="wish-photo-input"
            disabled={processing} onChange={(event) => void selectPhoto(event)} />
        </label>
        <Button tone="quiet" className="remove-photo" data-action="remove-photo" hidden={!wish.photo} disabled={processing}
          onClick={() => { onChange({ wish: { photo: '' }, photoError: '' }); fileInput.current?.focus(); }}>{t('Убрать фото')}</Button>
      </div>
    </div>
    <p className="wish-photo-status" role="status" hidden={!processing && !photoError}>
      {processing ? t('Подготавливаем фото…') : photoError && t(photoError)}
    </p>
    <label>{t('Комментарий')}<input name="note" maxLength={350} value={wish.note ?? ''} placeholder={t('Размер, цвет или детали')}
      onChange={(event) => field({ note: event.currentTarget.value })} /></label>
    <label>{t('Ссылка')}<input type="url" name="url" maxLength={1200} value={wish.url ?? ''} placeholder="https://…"
      onChange={(event) => field({ url: event.currentTarget.value })} /></label>
  </div>;
}

const newEntry = (id: number, wish: Wish = { title: '' }): WishEntry => ({ id, wish, processing: false, photoError: '' });

export function WishlistForm({ wishlist, personal, busy, onSave }: {
  wishlist: Wishlist; personal: boolean; busy: boolean; onSave: (wishlist: Wishlist, personal: boolean) => void;
}) {
  const { t } = useText();
  const [entries, setEntries] = useState(() => wishlist.items?.length ? wishlist.items.map((wish, id) => newEntry(id, wish)) : [newEntry(0)]);
  const [error, setError] = useState('');
  const nextId = useRef(entries.length);
  const focusId = useRef<number | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const processing = entries.some((entry) => entry.processing);

  useLayoutEffect(() => {
    if (focusId.current === null) return;
    container.current?.querySelector<HTMLInputElement>('[data-entry="' + focusId.current + '"] input[name="title"]')?.focus();
    focusId.current = null;
  }, [entries]);

  function add() {
    if (entries.length >= 12) {
      setError('Можно добавить до 12 желаний.');
      return;
    }
    const id = nextId.current++;
    focusId.current = id;
    setEntries((items) => [...items, newEntry(id)]);
    setError('');
  }

  return <form className="wishlist-form" data-form={personal ? 'defaults' : 'wishlist'} onSubmit={(event) => {
    event.preventDefault();
    if (processing) {
      setError('Дождитесь обработки фото и сохраните вишлист.');
      return;
    }
    onSave({ items: entries.map(({ wish }) => wish), avoid: String(new FormData(event.currentTarget).get('avoid') ?? '') }, personal);
  }}>
    <p>{t(personal ? 'Предлагается при заполнении вишлиста для новой игры.' : 'После жеребьёвки этот список увидит ваш Санта.')}</p>
    <div className="wish-entries" ref={container}>
      {entries.map((entry) => <WishFields key={entry.id} entry={entry}
        onChange={(patch) => setEntries((items) => items.map((item) =>
          item.id === entry.id ? { ...item, ...patch, wish: { ...item.wish, ...patch.wish } } : item))}
        onRemove={() => { setEntries((items) => items.filter((item) => item.id !== entry.id)); setError(''); }} />)}
    </div>
    <Button tone="outline" data-action="add-wish" onClick={add}><Icon name="plus" />{t('Добавить желание')}</Button>
    <label>{t('Что не дарить')}<textarea name="avoid" maxLength={350} rows={2} defaultValue={wishlist.avoid ?? ''} /></label>
    {error && <p className="field-note" role="alert">{t(error)}</p>}
    <Button tone="primary" type="submit" disabled={busy || processing}>{t('Сохранить вишлист')}</Button>
  </form>;
}

export function ThanksForm({ thanks, santaName, busy, onSave }: {
  thanks: GiftThanks | null;
  santaName: string;
  busy: boolean;
  onSave: (payload: { text: string; photo?: string }) => void;
}) {
  const { t } = useText();
  const [message, setMessage] = useState(thanks?.text ?? '');
  const [photo, setPhoto] = useState(thanks?.photo ?? '');
  const [processing, setProcessing] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  async function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    setProcessing(true);
    setPhotoError('');
    try {
      setPhoto(await prepareWishlistPhoto(file));
    } catch (cause) {
      setPhotoError(cause instanceof Error ? cause.message : 'Не удалось уменьшить фото. Выберите другое изображение.');
    } finally {
      setProcessing(false);
    }
  }

  return <form className="thanks-form" data-form="thanks" onSubmit={(event) => {
    event.preventDefault();
    if (processing) {
      setError('Дождитесь обработки фото и отправьте благодарность.');
      return;
    }
    if (!message.trim()) {
      setError('Напишите несколько слов благодарности.');
      return;
    }
    setError('');
    onSave(photo ? { text: message, photo } : { text: message });
  }}>
    <p><strong>{t('Ваш Тайный Санта')}: {santaName}</strong></p>
    <p>{t('Скажите спасибо дарителю и при желании добавьте фото подарка.')}</p>
    <label>{t('Слова благодарности')}
      <textarea name="text" maxLength={500} rows={3} required value={message}
        placeholder={t('Спасибо за чудесный подарок!')}
        onChange={(event) => { setMessage(event.currentTarget.value); if (error) setError(''); }} />
    </label>
    <div className="wish-photo-row" aria-busy={processing || undefined}>
      <div className="wish-photo-thumb">
        <img className="wish-preview" alt={t('Фото подарка')} src={photo || undefined} hidden={!photo} />
        <Icon name="gift" />
      </div>
      <div className="wish-photo-actions">
        <label className="button outline photo-picker"><Icon name="photo" />
          <span className="photo-picker-text">{t(photo ? 'Заменить фото' : 'Добавить фото')}</span>
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="wish-photo-input"
            disabled={processing} onChange={(event) => void selectPhoto(event)} />
        </label>
        <Button tone="quiet" className="remove-photo" data-action="remove-photo" hidden={!photo} disabled={processing}
          onClick={() => { setPhoto(''); setPhotoError(''); fileInput.current?.focus(); }}>{t('Убрать фото')}</Button>
      </div>
    </div>
    <p className="wish-photo-status" role="status" hidden={!processing && !photoError}>
      {processing ? t('Подготавливаем фото…') : photoError && t(photoError)}
    </p>
    {error && <p className="field-note" role="alert">{t(error)}</p>}
    <Button tone="primary" type="submit" disabled={busy || processing}>{t('Отправить благодарность')}</Button>
  </form>;
}
