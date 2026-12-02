import Phaser from 'phaser';
import { ACTS, LEVELS, RANKS } from '../game/levels';
import { currentRank, getProgress, isUnlocked } from '../game/save';
import { COLORS, FONT, SERIF, makeButton, panel, starString } from '../game/ui';

export default class TitleScene extends Phaser.Scene {
  constructor() {
    super('title');
  }

  create(): void {
    const W = this.scale.width;
    this.cameras.main.setBackgroundColor(COLORS.bg);
    this.drawSkyline();

    // Title
    this.add
      .text(W / 2, 120, 'ECHO HEIST', { fontFamily: SERIF, fontSize: '92px', color: COLORS.goldText, fontStyle: 'bold' })
      .setOrigin(0.5)
      .setShadow(0, 6, '#000000', 8, true, true);
    const sub = this.add
      .text(W / 2, 205, 'Every rewind leaves a ghost.\nYou are your own crew.', {
        fontFamily: FONT,
        fontSize: '30px',
        color: COLORS.echoText,
        align: 'center',
        lineSpacing: 6,
      })
      .setOrigin(0.5);
    this.tweens.add({ targets: sub, alpha: 0.55, duration: 1600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

    // Rank card
    const p = getProgress();
    const { idx, rank, next } = currentRank();
    panel(this, 40, 280, W - 80, 150);
    this.add.text(70, 300, 'RANK', { fontFamily: FONT, fontSize: '22px', color: COLORS.dim, fontStyle: 'bold' });
    this.add.text(70, 328, rank.name, { fontFamily: SERIF, fontSize: '44px', color: '#ffffff', fontStyle: 'bold' });
    this.add
      .text(W - 70, 300, `$${p.cash}`, { fontFamily: FONT, fontSize: '40px', color: COLORS.goldText, fontStyle: 'bold' })
      .setOrigin(1, 0);
    const barX = 70;
    const barW = W - 140;
    const g = this.add.graphics();
    g.fillStyle(0x0d0f17, 1).fillRoundedRect(barX, 390, barW, 18, 9);
    const frac = next ? (p.cash - rank.minCash) / (next.minCash - rank.minCash) : 1;
    g.fillStyle(COLORS.gold, 1).fillRoundedRect(barX, 390, Math.max(18, barW * Math.min(1, frac)), 18, 9);
    this.add
      .text(W - 70, 352, next ? `next: ${next.name} at $${next.minCash}` : 'the city is yours', {
        fontFamily: FONT,
        fontSize: '20px',
        color: COLORS.dim,
      })
      .setOrigin(1, 0);
    // rank ladder pips
    RANKS.forEach((_, i) => {
      g.fillStyle(i <= idx ? COLORS.gold : 0x3a4160, 1).fillCircle(barX + (barW * i) / (RANKS.length - 1), 399, 7);
    });

    // Levels
    let y = 470;
    let levelIndex = 0;
    ACTS.forEach((act, a) => {
      const inAct = LEVELS.filter((l) => l.act === a);
      this.add.text(50, y, `ACT ${a + 1} · ${act.toUpperCase()}`, {
        fontFamily: FONT,
        fontSize: '24px',
        color: COLORS.dim,
        fontStyle: 'bold',
      });
      y += 42;
      inAct.forEach((lvl) => {
        const i = levelIndex++;
        const unlocked = isUnlocked(i);
        const stars = p.stars[lvl.id] ?? 0;
        const label = unlocked ? `${i + 1}. ${lvl.title}` : `${i + 1}. ???`;
        const btn = makeButton(
          this,
          W / 2,
          y + 38,
          W - 100,
          76,
          '',
          unlocked ? (stars ? 0x2b3350 : 0x3d3360) : 0x1f2333,
          () => this.scene.start('game', { index: i }),
        );
        btn.setEnabled(unlocked);
        if (!unlocked) btn.disableInteractive();
        const t1 = this.add
          .text(-(W - 100) / 2 + 28, 0, label, { fontFamily: FONT, fontSize: label.length > 22 ? '25px' : '30px', color: unlocked ? '#ffffff' : '#555c75', fontStyle: 'bold' })
          .setOrigin(0, 0.5);
        const right = unlocked
          ? `${starString(stars)}  ${lvl.maxEchoes ? '◷'.repeat(lvl.maxEchoes) : ''}`
          : '🔒';
        const t2 = this.add
          .text((W - 100) / 2 - 24, 0, right, { fontFamily: FONT, fontSize: '28px', color: stars ? COLORS.goldText : COLORS.dim })
          .setOrigin(1, 0.5);
        btn.add([t1, t2]);
        y += 88;
      });
      y += 14;
    });

    this.add
      .text(W / 2, y + 30, '◷ = echoes the watch can hold   ★ = fewer echoes used', {
        fontFamily: FONT,
        fontSize: '21px',
        color: COLORS.dim,
      })
      .setOrigin(0.5);
  }

  private drawSkyline() {
    const W = this.scale.width;
    const H = this.scale.height;
    const g = this.add.graphics();
    const rng = new Phaser.Math.RandomDataGenerator(['echo-heist']);
    let x = 0;
    while (x < W) {
      const bw = rng.between(50, 110);
      const bh = rng.between(140, 360);
      g.fillStyle(0x151a28, 1).fillRect(x, H - bh, bw, bh);
      for (let wy = H - bh + 20; wy < H - 20; wy += 34)
        for (let wx = x + 12; wx < x + bw - 16; wx += 26)
          if (rng.frac() < 0.22) g.fillStyle(0xf5c542, rng.realInRange(0.15, 0.5)).fillRect(wx, wy, 10, 14);
      x += bw + 4;
    }
    g.fillStyle(0xf5e6b8, 0.9).fillCircle(W - 48, 36, 22);
    g.fillStyle(COLORS.bg, 1).fillCircle(W - 38, 29, 20);
  }
}
