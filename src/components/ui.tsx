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

const santaPixels = [
  '.....ooooo......',
  '....orhhrrroo...',
  '...orhrrrrsowwo.',
  '..orhrrrrssowdo.',
  '..oowwwwwwwwooo.',
  '.oowwwwwwwwwddo.',
  '..ooffffffffoo..',
  '..offoffffoffo..',
  '..ofbffbbffbfo..',
  '.oowwwwwwwwwwoo.',
  '.owwwdwwwwdwwwo.',
  '..owwwwwwwwwwo..',
  '..odwwwwwwwwdo..',
  '...odwwwwwwdo...',
  '....ooddddoo....',
  '......oooo......',
];

const santaColors: Record<string, string> = {
  o: 'var(--logo-ink)',
  r: 'var(--logo-hat)',
  h: 'var(--logo-hat-hi)',
  s: 'var(--logo-hat-shadow)',
  w: 'var(--logo-white)',
  d: 'var(--logo-shade)',
  f: 'var(--logo-face)',
  b: 'var(--logo-cheek)',
};

const santaRects = santaPixels.flatMap((row, y) => {
  const spans: { x: number; y: number; width: number; fill: string }[] = [];
  for (let x = 0; x < row.length; ) {
    const ch = row[x];
    if (ch === '.') {
      x++;
      continue;
    }
    let end = x + 1;
    while (end < row.length && row[end] === ch) end++;
    spans.push({ x, y, width: end - x, fill: santaColors[ch] });
    x = end;
  }
  return spans;
});

export function SantaLogo() {
  return <svg className="santa-logo" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
    {santaRects.map((rect, index) => <rect key={index} x={rect.x} y={rect.y} width={rect.width} height={1} fill={rect.fill} />)}
  </svg>;
}

export function Brand() {
  const { t } = useText();
  return <div className="brand"><span className="brand-mark"><SantaLogo /></span><span>{t('Тайный Санта')}</span></div>;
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
