const key = 'santa.snow';
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = document.querySelector('#snow');
const ctx = canvas.getContext('2d');
let preference = localStorage.getItem(key);
let frame = 0;
let last = 0;
let width;
let height;
let flakes = [];
let snowColor = '#fff2dc';

export function snowEnabled() {
  return preference === null ? !motion.matches : preference === 'on';
}

export function setSnow(enabled) {
  preference = enabled ? 'on' : 'off';
  localStorage.setItem(key, preference);
  syncAnimation();
}

export function setSnowColor(color) {
  snowColor = color;
}

function resize() {
  width = window.innerWidth;
  height = window.innerHeight;
  const resolution = Math.min(window.devicePixelRatio || 1, 1.5);
  canvas.width = Math.round(width * resolution);
  canvas.height = Math.round(height * resolution);
  ctx.setTransform(resolution, 0, 0, resolution, 0, 0);
  const count = Math.max(22, Math.min(68, Math.round(width / 16)));
  flakes = Array.from({ length: count }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    radius: 0.75 + Math.random() * 1.45,
    speed: 16 + Math.random() * 28,
    opacity: 0.19 + Math.random() * 0.36,
    phase: Math.random() * 2 * Math.PI,
  }));
}

function animate(time) {
  frame = requestAnimationFrame(animate);
  if (last && time - last < 31) return;
  const elapsed = last ? Math.min((time - last) / 1000, 0.09) : 0;
  last = time;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = snowColor;
  for (const flake of flakes) {
    flake.x += Math.sin(time / 1400 + flake.phase) * 11 * elapsed;
    flake.y += flake.speed * elapsed;
    if (flake.y > height + 3) {
      flake.y = -3;
      flake.x = Math.random() * width;
    }
    ctx.globalAlpha = flake.opacity;
    ctx.beginPath();
    ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function syncAnimation() {
  canvas.hidden = !snowEnabled() || document.hidden;
  if (canvas.hidden && frame) {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
  } else if (!canvas.hidden && !frame) {
    resize();
    frame = requestAnimationFrame(animate);
  }
  const toggle = document.querySelector('#snow-setting');
  if (toggle) toggle.checked = snowEnabled();
}

window.addEventListener('resize', () => { if (frame) resize(); });
window.addEventListener('storage', (event) => {
  if (event.key !== key && event.key !== null) return;
  preference = localStorage.getItem(key);
  syncAnimation();
});
document.addEventListener('visibilitychange', syncAnimation);
motion.addEventListener('change', syncAnimation);
syncAnimation();
