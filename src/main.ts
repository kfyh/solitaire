import { Application } from 'pixi.js';
import { SkinManager } from './skins/SkinManager';
import { SolitaireApp } from './ui/SolitaireApp';

async function bootstrap(): Promise<void> {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ignore SW registration errors in unsupported/dev environments
      });
    });
  }

  const root = document.getElementById('app');
  if (!root) return;

  try {
    const app = new Application();
    await app.init({
      resizeTo: window,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 3),
      antialias: true,
      backgroundColor: 0x0b5d2a,
    });

    root.appendChild(app.canvas);

    const params = new URLSearchParams(window.location.search);
    const skinName = params.get('skin') || 'classic';

    const skin = new SkinManager();
    await skin.load(skinName);

    new SolitaireApp(app, skin);
    app.resize();
    app.render();
  } catch (err) {
    console.error('Failed to initialize Solitaire:', err);
  }
}

bootstrap();
