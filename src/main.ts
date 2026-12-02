import Phaser from 'phaser';
import RundotGameAPI from '@series-inc/rundot-game-sdk/api';
import TitleScene from './scenes/TitleScene';
import GameScene from './scenes/GameScene';
import { loadProgress } from './game/save';
import './style.css';

const safeEvent = (name: string) => {
  try {
    RundotGameAPI.analytics.recordCustomEvent(name);
  } catch {
    /* analytics is best-effort */
  }
};

RundotGameAPI.lifecycles.onPause(() => safeEvent('game_paused'));
RundotGameAPI.lifecycles.onResume(() => safeEvent('game_resumed'));
RundotGameAPI.lifecycles.onSleep(() => safeEvent('game_sleep'));
RundotGameAPI.lifecycles.onQuit(() => safeEvent('game_quit'));

async function bootstrap(): Promise<void> {
  await loadProgress();
  new Phaser.Game({
    type: Phaser.AUTO,
    width: 720,
    height: 1560,
    parent: 'app',
    backgroundColor: '#0d0f17',
    scene: [TitleScene, GameScene],
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
  });
  safeEvent('game_loaded');
  try {
    RundotGameAPI.analytics.trackFunnelStep(1, 'game_loaded', 'boot', 1);
  } catch {
    /* best-effort */
  }
}

bootstrap().catch((e) => console.error('[Main] Bootstrap error:', e));
