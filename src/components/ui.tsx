import { memo, useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { Look } from '../../shared/character-choices.ts';
import { paintAccessory, paintCharacter, paintSwatch, paintWinter } from '../art';
import { useText } from '../locale';
import { Icon } from './Icon';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: string;
}

export function Button({ tone = 'secondary', className = '', type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={('button ' + tone + ' ' + className).trim()} {...props} />;
}

export function Brand() {
  const { t } = useText();
  return <div className="brand"><span className="brand-mark"><Icon name="gift" /></span><span>{t('Тайный Санта')}</span></div>;
}

export function Empty({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <div className="empty panel"><span className="empty-mark"><Icon name="gift" /></span>
    <h2>{title}</h2>{description && <p>{description}</p>}{children}
  </div>;
}

export function RoomHeading({ title, roomTitle }: { title: string; roomTitle: string }) {
  return <div className="page-title"><div><h1>{title}</h1>
    <p className="room-caption"><Icon name="room" /><span>{roomTitle}</span></p>
  </div></div>;
}

export const Avatar = memo(function Avatar({ hero, color, accessory }: Look) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (canvas.current) paintCharacter(canvas.current, { hero, color, accessory });
  }, [hero, color, accessory]);
  return <canvas ref={canvas} className="avatar" width={128} height={112} aria-hidden="true" />;
});

export function AvatarSwatch({ color }: { color: Look['color'] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (canvas.current) paintSwatch(canvas.current, color);
  }, [color]);
  return <canvas ref={canvas} width={80} height={62} aria-hidden="true" />;
}

export function AvatarAccessory({ accessory }: { accessory: Look['accessory'] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (canvas.current) paintAccessory(canvas.current, accessory);
  }, [accessory]);
  if (accessory === 'none') return <Icon name="none" />;
  return <canvas ref={canvas} width={96} height={96} aria-hidden="true" />;
}

export function WinterCanvas() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (canvas.current) paintWinter(canvas.current);
  }, []);
  return <canvas ref={canvas} id="winter" width={800} height={390} aria-hidden="true" />;
}

export function Splash() {
  const { t } = useText();
  return <main className="splash">
    <div className="splash-status" role="status">
      <span className="lollipop" aria-hidden="true"><span className="lollipop-stick" /><span className="lollipop-candy" /></span>
      <p>{t('Загружаем Тайного Санту…')}</p>
    </div>
  </main>;
}
