import { useEffect, useRef } from 'react';
import { usePrefs } from '../state/PrefsContext';

const GLYPHS =
  'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ<>/\\[]{}#$%&*+=';
const FONT_SIZE = 16;

export function MatrixRain() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { theme, motion } = usePrefs();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const animated = motion === 'full' || motion === 'balanced';
    let width = window.innerWidth;
    let height = window.innerHeight;
    let columns = Math.max(1, Math.floor(width / FONT_SIZE));
    let drops: number[] = [];
    let frame = 0;
    let lastDraw = 0;
    const fps = motion === 'full' ? 24 : 12;
    const trail = theme === 'dark' ? 'rgba(3, 7, 5, 0.12)' : 'rgba(244, 255, 248, 0.16)';
    const glyphColor = theme === 'dark' ? '57, 255, 136' : '7, 120, 76';

    const resize = (): void => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      columns = Math.max(1, Math.floor(width / FONT_SIZE));
      drops = Array.from({ length: columns }, () => Math.random() * (height / FONT_SIZE));
      context.clearRect(0, 0, width, height);
    };

    const draw = (timestamp: number): void => {
      if (!animated) return;
      if (timestamp - lastDraw < 1000 / fps) {
        frame = requestAnimationFrame(draw);
        return;
      }
      lastDraw = timestamp;
      context.fillStyle = trail;
      context.fillRect(0, 0, width, height);
      context.font = `${FONT_SIZE}px ui-monospace, Consolas, monospace`;

      for (let column = 0; column < columns; column += 1) {
        const glyph = GLYPHS.charAt(Math.floor(Math.random() * GLYPHS.length));
        const x = column * FONT_SIZE;
        const y = (drops[column] ?? 0) * FONT_SIZE;
        const alpha = 0.12 + Math.random() * 0.5;
        context.fillStyle = `rgba(${glyphColor}, ${alpha})`;
        context.fillText(glyph, x, y);
        if (y > height && Math.random() > 0.975) {
          drops[column] = 0;
        } else {
          drops[column] = (drops[column] ?? 0) + 1;
        }
      }
      frame = requestAnimationFrame(draw);
    };

    resize();

    if (animated) {
      frame = requestAnimationFrame(draw);
    }

    const onResize = (): void => {
      resize();
    };
    const onVisibility = (): void => {
      if (document.hidden) {
        cancelAnimationFrame(frame);
        return;
      }
      if (animated) {
        lastDraw = 0;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(draw);
      }
    };

    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [motion, theme]);

  return <canvas ref={canvasRef} className="matrix-rain" aria-hidden="true" />;
}
