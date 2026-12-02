import Phaser from 'phaser';

export const FONT = '"Trebuchet MS", "Segoe UI", Roboto, sans-serif';
export const SERIF = 'Georgia, "Times New Roman", serif';

export const COLORS = {
  bg: 0x0d0f17,
  panel: 0x1b1f2e,
  panelEdge: 0x343b55,
  gold: 0xf5c542,
  echo: 0x66d9e8,
  danger: 0xe5484d,
  text: '#e9ecf5',
  dim: '#8a93b2',
  goldText: '#f5c542',
  echoText: '#66d9e8',
};

export interface Button extends Phaser.GameObjects.Container {
  setEnabled(on: boolean): Button;
  setLabel(s: string): Button;
}

export function makeButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  color: number,
  onClick: () => void,
  fontSize = 30,
): Button {
  const c = scene.add.container(x, y) as Button;
  const g = scene.add.graphics();
  const draw = (fill: number, alpha: number) => {
    g.clear();
    g.fillStyle(0x000000, 0.35);
    g.fillRoundedRect(-w / 2, -h / 2 + 5, w, h, 16);
    g.fillStyle(fill, alpha);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, 16);
    g.lineStyle(2, 0xffffff, 0.12);
    g.strokeRoundedRect(-w / 2, -h / 2, w, h, 16);
  };
  draw(color, 1);
  const t = scene.add
    .text(0, 0, label, { fontFamily: FONT, fontSize: `${fontSize}px`, color: '#ffffff', fontStyle: 'bold', align: 'center' })
    .setOrigin(0.5);
  c.add([g, t]);
  c.setSize(w, h);
  c.setInteractive({ useHandCursor: true });
  let enabled = true;
  c.on('pointerdown', () => {
    if (!enabled) return;
    scene.tweens.add({ targets: c, scale: 0.94, duration: 60, yoyo: true });
    onClick();
  });
  c.on('pointerover', () => enabled && draw(Phaser.Display.Color.ValueToColor(color).lighten(12).color, 1));
  c.on('pointerout', () => enabled && draw(color, 1));
  c.setEnabled = (on: boolean) => {
    enabled = on;
    draw(on ? color : 0x2a2f40, on ? 1 : 0.8);
    t.setAlpha(on ? 1 : 0.4);
    return c;
  };
  c.setLabel = (s: string) => {
    t.setText(s);
    return c;
  };
  return c;
}

export function panel(scene: Phaser.Scene, x: number, y: number, w: number, h: number, alpha = 0.96) {
  const g = scene.add.graphics();
  g.fillStyle(COLORS.panel, alpha);
  g.fillRoundedRect(x, y, w, h, 22);
  g.lineStyle(3, COLORS.panelEdge, 1);
  g.strokeRoundedRect(x, y, w, h, 22);
  return g;
}

export function starString(n: number, max = 3) {
  return '★'.repeat(n) + '☆'.repeat(max - n);
}
