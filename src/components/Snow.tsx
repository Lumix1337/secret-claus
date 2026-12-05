import { useEffect, useRef } from 'react';
import type { Theme } from '../useAppearance';

export function Snow({ enabled, theme }: { enabled: boolean; theme: Theme }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !enabled) return;

    const color = getComputedStyle(document.documentElement).getPropertyValue('--snow-color').trim();
    let frame = 0;
    let last = 0;
    let width = 0;
    let height = 0;
    let flakes = makeFlakes();

    function makeFlakes() {
      return Array.from({ length: Math.max(22, Math.min(68, Math.round(width / 16))) }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        radius: 0.75 + Math.random() * 1.45,
        speed: 16 + Math.random() * 28,
        opacity: 0.19 + Math.random() * 0.36,
        phase: Math.random() * 2 * Math.PI,
      }));
    }

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const resolution = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * resolution);
      canvas.height = Math.round(height * resolution);
      ctx.setTransform(resolution, 0, 0, resolution, 0, 0);
      flakes = makeFlakes();
    };

    const animate = (time: number) => {
      frame = requestAnimationFrame(animate);
      if (last && time - last < 31) return;
      const elapsed = last ? Math.min((time - last) / 1000, 0.09) : 0;
      last = time;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = color;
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
    };

    const sync = () => {
      if (document.hidden) {
        cancelAnimationFrame(frame);
        frame = 0;
        last = 0;
      } else if (!frame) {
        resize();
        frame = requestAnimationFrame(animate);
      }
    };
    const onResize = () => { if (frame) resize(); };
    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', sync);
      cancelAnimationFrame(frame);
    };
  }, [enabled, theme]);

  return <canvas ref={ref} id="snow" hidden={!enabled} aria-hidden="true" />;
}
