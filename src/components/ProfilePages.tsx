import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { Language } from '../../shared/i18n.ts';
import { useText } from '../locale';
import type { Config, NotificationPrefs, Profile } from '../types';
import type { Theme } from '../useAppearance';
import { Icon } from './Icon';
import { Avatar, Button } from './ui';

const languages = [
  ['ru', 'Русский'],
  ['kk', 'Қазақша'],
  ['en', 'English'],
] as const;
const themes = [['pine', 'Тёмная'], ['red-white', 'Красно-белая']] as const;

export function LanguagePicker({ busy, onChange }: { busy: boolean; onChange: (language: Language) => void }) {
  const { language, t } = useText();
  const track = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ x: number; pointerId: number } | null>(null);
  const didDrag = useRef(false);
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const activeIndex = Math.max(0, languages.findIndex(([code]) => code === language));
  const thumbPosition = dragOffset ?? activeIndex;
  const highlightedIndex = Math.round(thumbPosition);

  function offsetFromClientX(clientX: number) {
    const rect = track.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return activeIndex;
    const raw = ((clientX - rect.left) / rect.width) * languages.length - 0.5;
    return Math.min(languages.length - 1, Math.max(0, raw));
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (busy || event.button !== 0) return;
    dragStart.current = { x: event.clientX, pointerId: event.pointerId };
    didDrag.current = false;
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!dragStart.current || dragStart.current.pointerId !== event.pointerId) return;
    if (!didDrag.current && Math.abs(event.clientX - dragStart.current.x) < 10) return;
    if (!didDrag.current) {
      didDrag.current = true;
      track.current?.setPointerCapture?.(event.pointerId);
    }
    setDragOffset(offsetFromClientX(event.clientX));
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>, commit: boolean) {
    if (!dragStart.current || dragStart.current.pointerId !== event.pointerId) return;
    const wasDragging = didDrag.current;
    dragStart.current = null;
    if (wasDragging) {
      const targetIndex = Math.round(offsetFromClientX(event.clientX));
      setDragOffset(null);
      if (commit) {
        const nextCode = languages[targetIndex][0];
        if (nextCode !== language) onChange(nextCode);
      }
      window.setTimeout(() => { didDrag.current = false; }, 0);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % languages.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + languages.length) % languages.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = languages.length - 1;
    else return;
    event.preventDefault();
    const [nextCode] = languages[next];
    track.current?.querySelector<HTMLButtonElement>(`[data-value="${nextCode}"]`)?.focus();
    if (nextCode !== language) onChange(nextCode);
  }

  return <div
    ref={track}
    className={'language-picker' + (dragOffset !== null ? ' is-dragging' : '')}
    role="radiogroup"
    aria-label={t('Язык интерфейса')}
    style={{ '--lang-index': thumbPosition } as CSSProperties}
    onPointerDown={onPointerDown}
    onPointerMove={onPointerMove}
    onPointerUp={(event) => finishDrag(event, true)}
    onPointerCancel={(event) => finishDrag(event, false)}
  >
    <span className="language-thumb" aria-hidden="true" />
    {languages.map(([code, name], index) => {
      const selected = code === language;
      const highlighted = index === highlightedIndex;
      return <button
        type="button"
        key={code}
        role="radio"
        className={'language-option' + (highlighted ? ' is-active' : '')}
        data-action="language"
        data-value={code}
        aria-checked={selected}
        lang={code}
        tabIndex={selected ? 0 : -1}
        disabled={busy}
        onKeyDown={(event) => onKeyDown(event, index)}
        onClick={() => { if (!didDrag.current && !selected) onChange(code); }}
      >
        <span className="language-name">{name}</span>
      </button>;
    })}
  </div>;
}

export function ProfilePage({ profile, busy, onCharacter, onWishlist, onSettings }: {
  profile: Profile; busy: boolean; onCharacter: () => void; onWishlist: () => void; onSettings: () => void;
}) {
  const { t } = useText();
  return <div className="profile-home">
    <div className="page-title"><h1>{t('Профиль')}</h1></div>
    <section className="panel profile-hero">
      <div className="profile-avatar"><Avatar {...profile.avatar} /></div>
      <div className="profile-identity"><h2>{profile.name}</h2>
        <Button tone="primary" data-action="profile" onClick={onCharacter}>{t('Редактировать персонажа')}</Button>
      </div>
    </section>
    <div className="panel profile-links">
      <button type="button" className="setting-row setting-link" data-action="defaults" disabled={busy} onClick={onWishlist}>
        <span className="setting-icon"><Icon name="list" /></span>
        <span className="setting-copy"><strong>{t('Личный вишлист')}</strong><small>{t('Желания, ссылки и фото подарков')}</small></span>
        <Icon name="chevron" />
      </button>
      <button type="button" className="setting-row setting-link" data-action="view" data-value="settings" onClick={onSettings}>
        <span className="setting-icon"><Icon name="settings" /></span>
        <span className="setting-copy"><strong>{t('Настройки')}</strong><small>{t('Оформление и данные аккаунта')}</small></span>
        <Icon name="chevron" />
      </button>
    </div>
  </div>;
}

interface SettingsProps {
  config: Config;
  busy: boolean;
  theme: Theme;
  snow: boolean;
  notifications: boolean;
  notificationPrefs: NotificationPrefs;
  onBack: () => void;
  onLanguage: (language: Language) => void;
  onTheme: (theme: Theme) => void;
  onSnow: (snow: boolean) => void;
  onDemo: (index: number) => void;
  onNotifications: () => void;
  onNotificationPrefs: (prefs: NotificationPrefs) => void;
  onDelete: () => void;
}

const notificationOptions: [keyof NotificationPrefs, string, string][] = [
  ['draw', 'Жеребьёвка и раскрытие', 'Когда пройдут жеребьёвка или раскрытие пар.'],
  ['chat', 'Сообщения и благодарности', 'Новые сообщения в анонимном чате и отзывы о подарке.'],
  ['gift', 'Напоминание о вручении', 'За сутки до назначенной даты вручения.'],
];

export function SettingsPage({ config, busy, theme, snow, notifications, notificationPrefs, onBack, onLanguage, onTheme, onSnow, onDemo, onNotifications, onNotificationPrefs, onDelete }: SettingsProps) {
  const { t } = useText();
  const anyNotificationOn = notificationPrefs.draw || notificationPrefs.chat || notificationPrefs.gift;
  return <>
    <div className="settings-title">
      <Button tone="quiet" className="back-link" onClick={onBack}><Icon name="chevron" />{t('К профилю')}</Button>
      <div className="page-title"><h1>{t('Настройки')}</h1></div>
    </div>
    <div className="settings-list">
      <section className="panel settings-panel">
        <h2>{t('Язык интерфейса')}</h2>
        <div className="language-setting">
          <LanguagePicker busy={busy} onChange={onLanguage} />
          <p className="field-note">{t('Язык интерфейса, ответов бота и уведомлений в Telegram.')}</p>
        </div>
      </section>
      <section className="panel settings-panel">
        <h2>{t('Оформление')}</h2>
        <fieldset className="theme-picker"><legend>{t('Тема')}</legend><div className="theme-options">
          {themes.map(([key, label]) => <label className="theme-option" key={key}>
            <input type="radio" name="theme" value={key} checked={key === theme} onChange={() => onTheme(key)} />
            <span className="theme-option-face">
              <span className="theme-swatch" data-palette={key} aria-hidden="true" />
              <span className="theme-option-caption"><span>{t(label)}</span><span className="theme-radio" aria-hidden="true"><Icon name="check" /></span></span>
            </span>
          </label>)}
        </div></fieldset>
        <div className="setting-row">
          <div className="setting-icon"><Icon name="snow" /></div>
          <div className="setting-copy"><strong id="snow-title">{t('Снег на фоне')}</strong>
            <p id="snow-description">{t('Настройка сохраняется на этом устройстве.')}</p>
          </div>
          <label className="switch" htmlFor="snow-setting">
            <input id="snow-setting" type="checkbox" role="switch" aria-labelledby="snow-title" aria-describedby="snow-description"
              checked={snow} onChange={(event) => onSnow(event.currentTarget.checked)} />
            <span aria-hidden="true" />
          </label>
        </div>
      </section>
      {config.telegram && <section className="panel settings-panel"><h2>{t('Уведомления')}</h2>
        <div className="setting-row">
          <div className="setting-icon"><Icon name="bell" /></div>
          <div className="setting-copy"><strong>Telegram</strong><p>{t('Жеребьёвка, сообщения и напоминания о вручении.')}</p></div>
          {notifications ? <span className={'setting-status' + (anyNotificationOn ? '' : ' is-muted')}>
            {anyNotificationOn && <Icon name="check" />}{t(anyNotificationOn ? 'Включены' : 'Выключены')}
          </span> : <Button data-action="notifications" onClick={onNotifications}>{t('Включить')}</Button>}
        </div>
        <div className="notify-prefs">
          {notificationOptions.map(([key, title, description]) => {
            const id = 'notify-' + key;
            return <div className="setting-row" key={key}>
              <div className="setting-copy">
                <strong id={id + '-title'}>{t(title)}</strong>
                <p id={id + '-desc'}>{t(description)}</p>
              </div>
              <label className="switch" htmlFor={id}>
                <input id={id} type="checkbox" role="switch" data-action="notify-pref" data-value={key}
                  aria-labelledby={id + '-title'} aria-describedby={id + '-desc'}
                  disabled={busy} checked={notificationPrefs[key]}
                  onChange={(event) => onNotificationPrefs({ ...notificationPrefs, [key]: event.currentTarget.checked })} />
                <span aria-hidden="true" />
              </label>
            </div>;
          })}
        </div>
      </section>}
      {config.demo && <section className="panel settings-panel"><h2>{t('Локальное демо')}</h2>
        <div className="setting-row">
          <label htmlFor="demo-profile" className="setting-copy"><strong>{t('Тестовый игрок')}</strong>
            <small>{t('Смените профиль, чтобы увидеть игру глазами другого участника.')}</small>
          </label>
          <select id="demo-profile" value="" disabled={busy} onChange={(event) => {
            if (event.currentTarget.value !== '') onDemo(Number(event.currentTarget.value));
          }}>
            <option value="">{t('Сменить игрока')}</option>
            {config.demoPlayers.map(({ name }, index) => <option key={name} value={index}>{name}</option>)}
          </select>
        </div>
      </section>}
      <section className="panel settings-panel"><h2>{t('Данные аккаунта')}</h2>
        <div className="setting-row">
          <div className="setting-copy"><strong>{t('Удаление аккаунта')}</strong><p>{t('Игровой профиль, вишлисты и переписки будут удалены.')}</p></div>
          <Button tone="danger" data-action="delete" onClick={onDelete}>{t('Удалить аккаунт')}</Button>
        </div>
      </section>
    </div>
  </>;
}
