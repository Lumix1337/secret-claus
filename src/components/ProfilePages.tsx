import type { Language } from '../../shared/i18n.ts';
import { useText } from '../locale';
import type { Config, Profile } from '../types';
import type { Theme } from '../useAppearance';
import { Icon } from './Icon';
import { Avatar, Button } from './ui';

const languages = [['ru', 'RU', 'Русский'], ['kk', 'KZ', 'Қазақша'], ['en', 'EN', 'English']] as const;
const themes = [['pine', 'Тёмная'], ['red-white', 'Красно-белая']] as const;

export function LanguagePicker({ busy, onChange }: { busy: boolean; onChange: (language: Language) => void }) {
  const { language, t } = useText();
  return <div className="language-picker" role="group" aria-label={t('Язык интерфейса')}>
    {languages.map(([code, label, name]) => <Button tone="outline" key={code} data-action="language" data-value={code}
      aria-pressed={code === language} aria-label={name} lang={code} disabled={busy} onClick={() => onChange(code)}>{label}</Button>)}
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
  onBack: () => void;
  onLanguage: (language: Language) => void;
  onTheme: (theme: Theme) => void;
  onSnow: (snow: boolean) => void;
  onDemo: (index: number) => void;
  onNotifications: () => void;
  onDelete: () => void;
}

export function SettingsPage({ config, busy, theme, snow, notifications, onBack, onLanguage, onTheme, onSnow, onDemo, onNotifications, onDelete }: SettingsProps) {
  const { t } = useText();
  return <>
    <div className="settings-title">
      <Button tone="quiet" className="back-link" onClick={onBack}><Icon name="chevron" />{t('К профилю')}</Button>
      <div className="page-title"><h1>{t('Настройки')}</h1></div>
    </div>
    <div className="settings-list">
      <section className="panel settings-panel">
        <h2>{t('Язык интерфейса')}</h2>
        <div className="setting-row"><LanguagePicker busy={busy} onChange={onLanguage} /></div>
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
          {notifications ? <span className="setting-status"><Icon name="check" />{t('Включены')}</span>
            : <Button data-action="notifications" onClick={onNotifications}>{t('Включить')}</Button>}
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
