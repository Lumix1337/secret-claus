import type { Look } from '../shared/character-choices.ts';

const palettes = {
  peach: ['#f7a26d', '#c46449', '#ffe0b8'],
  mint: ['#95d5b3', '#569d88', '#e1f5ce'],
  lavender: ['#b6aeef', '#776fc0', '#eae0ff'],
  gold: ['#efc679', '#b98745', '#fff0c3'],
};

const winterWear = {
  r: '#e65d57', s: '#ba434b', h: '#ff8b75', c: '#fff0c3', d: '#d7c6a5',
  b: '#29283e', v: '#8956bd', l: '#e5cafa', w: '#724735', n: '#e5a374',
  m: '#2c8276', q: '#9de6c4', g: '#f7c055',
};
const classicIcons: Partial<Record<Look['accessory'], string[]>> = {
  scarf: [
    '................',
    '................',
    '...rrrrrrrrr....',
    '..rrhhhhhhrrr...',
    '..rh.....rrr....',
    '..rr.....rrs....',
    '..rrsssssrrs....',
    '...rrrrrrrrs....',
    '.......rrrss....',
    '.......rhrs.....',
    '......rrhrs.....',
    '......rhrs......',
    '.....rrrss......',
    '.....hshs.......',
    '.....h.h........',
    '................',
  ],
  hat: [
    '................',
    '..........cc....',
    '.........cccc...',
    '.......rrcddc...',
    '......rrrsdd....',
    '.....rhrrs......',
    '....rhrrrss.....',
    '....rrrrrrs.....',
    '...rhrrrrrss....',
    '...rrrrrrrss....',
    '..ccccccccccc...',
    '..ccccccccccc...',
    '..ddddddddddd...',
    '................',
    '................',
    '................',
  ],
};

const accessories: Partial<Record<Look['accessory'], { left: number; top: number; pixels: string[]; eyeAligned?: boolean }>> = {
  scarf: { left: 4, top: 12, pixels: ['rrrrrrrr', 'rrrrrssr', '.....ss.', '.....hh.'] },
  hat: { left: 3, top: 0, pixels: ['....cc....', '..rrrrrr..', '.rrrrrrrr.', '.rrrrrrrr.', 'cccccccccc'] },
  glasses: {
    left: 1, top: 6, eyeAligned: true,
    pixels: ['..bbbb..bbbb..', '.bvvvvbbvvvvb.', '.bvllv..vlvvb.', '..bbbb..bbbb..'],
  },
  mustache: {
    left: 2, top: 9, eyeAligned: true,
    pixels: ['n..........n', 'wn...ww...nw', '.ww.nwwn.ww.', '..wwwwwwww..', '...ww..ww...'],
  },
  bow: {
    left: 3, top: 12,
    pixels: ['hh......hh', 'rrr.rr.rrr', 'srrrrrrrrs', 'ssr.rr.rss'],
  },
  earmuffs: {
    left: 0, top: 2,
    pixels: [
      '.....mmmmmm.....', '...mm......mm...', '..m..........m..', '..m..........m..',
      '.qqm........mqq.', '.qqm........mqq.', '.qqm........mqq.', '..m..........m..',
    ],
  },
  crown: {
    left: 3, top: 0,
    pixels: ['g...gg...g', 'gg..gg..gg', 'gggccccggg', '.gggrgggg.', '.dddddddd.'],
  },
};

const faces = {
  fox: [
    '................', '..d..........d..', '..dd........dd..', '..dcd......dcd..',
    '..dccddddddccd..', '..dccaaaaaaccd..', '..daaaaaaaaaad..', '.daaaaaaaaaaaad.',
    '.daakaaaaaakaad.', '.dcaaccccccaacd.', '..dcccckkccccd..', '...dccccccccd...',
    '....ddaaaadd....', '....daaaaaad....', '...ddadaadadd...', '....dd....dd....',
  ],
  bear: [
    '................', '...ddd....ddd...', '..dccddddddccd..', '..dcdaaaaaadcd..',
    '..ddaaaaaaaadd..', '..daaaaaaaaaad..', '..daaaaaaaaaad..', '..daakaaaakaad..',
    '..daaccccccaad..', '..dacckkccad...', '...dccccccccd...',
    '....ddaaaadd....', '....daaaaaad....', '...ddaccccadd...', '...daaccccaad...', '....dd....dd....',
  ],
  penguin: [
    '................', '................', '......dddd......', '....ddaaaadd....',
    '...daaaaaaaad...', '...daaaaaaaad...', '..daaccccccaad..', '..dacakckcacad..',
    '..daccggcccad...', '..dccccccccccd..', '..dacccccccad...', '...dacccccad....',
    '...dacccccad....', '...ddacccadd....', '....ggddddgg....', '...ggg....ggg...',
  ],
  rabbit: [
    '....dd....dd....', '...dpad..dapd...', '...dpad..dapd...', '...dpad..dapd...',
    '...daaddddaad...', '...daaaaaaaad...', '..daaaaaaaaaad..', '..daaaaaaaaaad..',
    '..daakaaaakaad..', '..dppccppccppd..', '...dccccccccd...', '....ddaaaadd....',
    '....daaccaad....', '...ddaccccadd...', '...daaccccaad...', '....dd....dd....',
  ],
  cat: [
    '................', '..d..........d..', '..dd........dd..', '..dpa......apd..',
    '..dpaaddddaapd..', '..daaaaaaaaaad..', '.daaaaaaaaaaaad.', '.daaaaaaaaaaaad.',
    '.daakaaaaaakaad.', 'kdaaaacppcaaaadk', '.kdaaccccccaadk.', '...dccccccccd...',
    '....ddaaaadd....', '....daaccaad....', '...ddaccccadd...', '....dd....dd....',
  ],
  deer: [
    '..w.w......w.w..', '..www......www..', '...w........w...', '...ww......ww...',
    '.dddwddddddwddd.', '.daadaaaaaadaad.', '..ddacaaaacadd..', '...dakaaaakad...',
    '...daaaccaaad...', '...daacrrcaad...', '....daccccad....', '.....ddaadd.....',
    '....daaaaaad....', '...ddaccccadd...', '....daaccaad....', '....ww....ww....',
  ],
  owl: [
    '................', '..dd........dd..', '..dad......dad..', '..daaddddddaad..',
    '..dacccaacccad..', '..dccccaaccccd..', '..dcckccckcccd..', '..dcckcggkcccd..',
    '..dccccgcccccd..', '...daccccccad...', '...daccdccad....', '...dcccccccd....',
    '..dacdccccdcad..', '...dcccccccd....', '....dcccccd.....', '....gg...gg.....',
  ],
};

function paintSprite(ctx: CanvasRenderingContext2D, sprite: string[], colors: Record<string, string>, x: number, y: number, unit: number) {
  sprite.forEach((row, r) => Array.from(row).forEach((value, c) => {
    if (!colors[value]) return;
    ctx.fillStyle = colors[value];
    ctx.fillRect(x + c * unit, y + r * unit, unit, unit);
  }));
}

function character(ctx: CanvasRenderingContext2D, avatar: Look, x: number, y: number, unit: number) {
  const [main, dark, cream] = palettes[avatar.color] ?? palettes.peach;
  const colors = { a: main, d: dark, c: cream, k: '#1b2534', g: '#f4ac55', p: '#e7978c', w: '#785040', r: '#c9504f' };
  paintSprite(ctx, faces[avatar.hero] ?? faces.fox, colors, x, y, unit);
  const accessory = accessories[avatar.accessory];
  if (!accessory) return;
  const eyeOffset = accessory.eyeAligned && ['fox', 'rabbit', 'cat'].includes(avatar.hero) ? 1 : 0;
  paintSprite(ctx, accessory.pixels, winterWear, x + accessory.left * unit, y + (accessory.top + eyeOffset) * unit, unit);
}

export function paintCharacter(canvas: HTMLCanvasElement, look: Look) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  character(ctx, look, 16, 10, 6);
}

export function paintAccessory(canvas: HTMLCanvasElement, key: Look['accessory']) {
  const ctx = canvas.getContext('2d');
  const sprite = classicIcons[key] ?? accessories[key]?.pixels;
  if (!ctx || !sprite) return;
  const width = Math.max(...sprite.map((row) => row.length));
  paintSprite(ctx, sprite, winterWear, Math.floor((16 - width) / 2) * 6, Math.floor((16 - sprite.length) / 2) * 6, 6);
}

export function paintSwatch(canvas: HTMLCanvasElement, color: Look['color']) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const [main, dark, light] = palettes[color];
  ctx.fillStyle = dark;
  ctx.fillRect(14, 18, 44, 36);
  ctx.fillStyle = main;
  ctx.fillRect(21, 10, 44, 36);
  ctx.fillStyle = light;
  ctx.fillRect(29, 16, 15, 5);
}

export function paintWinter(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const width = canvas.width;
  const height = canvas.height;
  const fill = (color: string | CanvasGradient, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const path = (color: string, points: [number, number][]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
    ctx.closePath();
    ctx.fill();
  };
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#430b04');
  sky.addColorStop(0.62, '#714139');
  sky.addColorStop(1, '#a98571');
  fill(sky, 0, 0, width, height);
  ctx.fillStyle = '#e9d1a7';
  ctx.beginPath();
  ctx.arc(540, 109, 46, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 80; i++) {
    const x = (i * 211 + 19) % width;
    const y = (i * 79 + 12) % 290;
    const size = i % 11 === 0 ? 4 : 2;
    fill(i % 5 === 0 ? '#e1c788' : '#ba8c73', x, y, size, size);
  }
  path('#5b5047', [[0,270],[143,221],[239,247],[382,182],[550,251],[645,200],[800,250],[800,390],[0,390]]);
  path('#776858', [[0,284],[152,275],[279,227],[405,292],[533,238],[677,267],[800,238],[800,390],[0,390]]);
  function pine(x: number, y: number, scale: number, dark: string, light: string) {
    for (let i = 0; i < 4; i++) {
      const top = y + i * scale * 0.43;
      const radius = scale * (0.35 + i * 0.14);
      const bottom = top + scale * 0.77;
      path(dark, [[x,top],[x-radius,bottom],[x+radius,bottom]]);
      path(light, [[x,top],[x-radius,bottom],[x,bottom-scale*.1]]);
    }
  }
  [31, 74, 113, 181, 228, 696, 743, 790].forEach((x,i) =>
    pine(x, 177 - (i * 19) % 60, 43 + (i * 13) % 34, '#214c4a', '#3e6360'));
  path('#b9aa8c', [[0,320],[129,302],[231,318],[348,300],[445,314],[590,289],[710,308],[800,302],[800,390],[0,390]]);
  path('#d7c6a5', [[0,354],[115,335],[274,356],[362,329],[490,346],[637,326],[800,346],[800,390],[0,390]]);
  pine(722, 151, 88, '#133637', '#356360');
  pine(665, 192, 66, '#24504e', '#52796e');
  pine(179, 200, 64, '#24504e', '#52796e');
  const party: [number, number, number, Look][] = [
    [248, 238, 6, { hero: 'bear', color: 'mint', accessory: 'hat' }],
    [345, 194, 9, { hero: 'fox', color: 'peach', accessory: 'scarf' }],
    [488, 236, 6, { hero: 'penguin', color: 'lavender', accessory: 'scarf' }],
  ];
  for (const [x, y, unit, avatar] of party) {
    ctx.beginPath();
    ctx.fillStyle = '#ac9e81';
    ctx.ellipse(x + 8 * unit, y + 16 * unit, 8 * unit, 1.2 * unit, 0, 0, Math.PI * 2);
    ctx.fill();
    character(ctx, avatar, x, y, unit);
  }
  fill('#cf6355', 577, 310, 39, 28);
  fill('#f4856e', 574, 306, 44, 10);
  fill('#f5d688', 594, 301, 6, 37);
  fill('#f5d688', 585, 297, 23, 5);
  fill('#eac77d', 263, 332, 22, 16);
  fill('#f4dd97', 261, 329, 26, 7);
  fill('#b96659', 271, 327, 5, 21);
}
