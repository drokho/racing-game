import Phaser from 'phaser';
import RundotGameAPI from '@series-inc/rundot-game-sdk/api';
import { ACTS, LEVELS } from '../game/levels';
import { recordClear, currentRank } from '../game/save';
import { DV, guardSight, isDoor, isPlate, parseLevel, simulate } from '../game/sim';
import type { Dir, Move, ParsedLevel, Pos, SimState } from '../game/sim';
import { COLORS, FONT, SERIF, makeButton, panel, starString } from '../game/ui';
import type { Button } from '../game/ui';

const PLATE_COLORS: Record<string, number> = { a: 0xff922b, b: 0xcc5de8, c: 0x20c997, d: 0xf06595 };
const ANGLE: Record<Dir, number> = { R: 0, D: Math.PI / 2, L: Math.PI, U: -Math.PI / 2 };

interface ActorSprite {
  c: Phaser.GameObjects.Container;
  nub: Phaser.GameObjects.Graphics;
  badge?: Phaser.GameObjects.Text;
  purse?: Phaser.GameObjects.Graphics;
}

export default class GameScene extends Phaser.Scene {
  private index = 0;
  private lv!: ParsedLevel;
  private echoes: Move[][] = [];
  private trails: Pos[][] = [];
  private live: Move[] = [];
  private state!: SimState;

  private T = 72;
  private ox = 0;
  private oy = 0;

  private dynG!: Phaser.GameObjects.Graphics;
  private liveS!: ActorSprite;
  private echoS: ActorSprite[] = [];
  private guardS: ActorSprite[] = [];
  private markS: ActorSprite[] = [];
  private actorLayer!: Phaser.GameObjects.Container;

  private hudTurn!: Phaser.GameObjects.Text;
  private hudEchoes!: Phaser.GameObjects.Text;
  private hudLoot!: Phaser.GameObjects.Text;
  private msg!: Phaser.GameObjects.Text;
  private rewindBtn!: Button;
  private undoBtn!: Button;
  private clearBtn!: Button;

  private modal: Phaser.GameObjects.Container | null = null;
  private pendingLoopEnd = false;

  constructor() {
    super('game');
  }

  init(data: { index: number }) {
    this.index = data.index ?? 0;
    this.echoes = [];
    this.trails = [];
    this.live = [];
    this.echoS = [];
    this.guardS = [];
    this.markS = [];
    this.modal = null;
    this.pendingLoopEnd = false;
  }

  create(): void {
    const W = this.scale.width;
    const def = LEVELS[this.index];
    this.lv = parseLevel(def);
    this.cameras.main.setBackgroundColor(COLORS.bg);

    // --- HUD ---
    this.add.text(36, 34, `ACT ${def.act + 1} · ${ACTS[def.act].toUpperCase()}`, {
      fontFamily: FONT,
      fontSize: '22px',
      color: COLORS.dim,
      fontStyle: 'bold',
    });
    this.add.text(36, 62, def.title, { fontFamily: SERIF, fontSize: '46px', color: '#ffffff', fontStyle: 'bold' });
    const statY = 132;
    this.hudTurn = this.add.text(36, statY, '', { fontFamily: FONT, fontSize: '28px', color: COLORS.text });
    this.hudLoot = this.add.text(W / 2, statY, '', { fontFamily: FONT, fontSize: '28px', color: COLORS.goldText }).setOrigin(0.5, 0);
    this.hudEchoes = this.add.text(W - 36, statY, '', { fontFamily: FONT, fontSize: '28px', color: COLORS.echoText }).setOrigin(1, 0);

    // --- Board ---
    const boardTop = 190;
    const maxBoardH = 760;
    this.T = Math.floor(Math.min(80, (W - 40) / this.lv.w, maxBoardH / this.lv.h));
    this.ox = Math.floor((W - this.T * this.lv.w) / 2);
    this.oy = boardTop + Math.floor((maxBoardH - this.T * this.lv.h) / 2);
    this.drawStaticBoard();
    this.dynG = this.add.graphics();
    this.actorLayer = this.add.container(0, 0);

    this.lv.guardStarts.forEach(() => this.guardS.push(this.makeActor(0x4c6ef5, 'guard')));
    this.lv.markStarts.forEach(() => this.markS.push(this.makeActor(0x51cf66, 'mark')));
    this.liveS = this.makeActor(COLORS.gold, 'live');

    // --- Message line ---
    this.msg = this.add
      .text(W / 2, 985, '', { fontFamily: FONT, fontSize: '27px', color: COLORS.text, align: 'center', wordWrap: { width: W - 60 } })
      .setOrigin(0.5);

    this.buildControls();
    this.setupInput();

    this.recompute(false);
    this.showIntro();
    try {
      RundotGameAPI.analytics.recordCustomEvent('level_start', { level: def.id });
    } catch {
      /* analytics is best-effort */
    }
  }

  // ---------------------------------------------------------------- drawing

  private cx(x: number) {
    return this.ox + x * this.T + this.T / 2;
  }
  private cy(y: number) {
    return this.oy + y * this.T + this.T / 2;
  }

  private drawStaticBoard() {
    const g = this.add.graphics();
    const T = this.T;
    const { w, h, tiles } = this.lv;
    g.fillStyle(0x000000, 0.5).fillRoundedRect(this.ox - 8, this.oy - 8, w * T + 16, h * T + 16, 14);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const t = tiles[y][x];
        const px = this.ox + x * T;
        const py = this.oy + y * T;
        if (t === '#') {
          g.fillStyle(0x161925, 1).fillRect(px, py, T, T);
          g.fillStyle(0x232838, 1).fillRect(px + 2, py + 2, T - 4, T * 0.3);
          continue;
        }
        g.fillStyle((x + y) % 2 ? 0x2b3048 : 0x303651, 1).fillRect(px, py, T, T);
        if (t === 'E') {
          g.fillStyle(0x2f9e44, 0.9).fillRoundedRect(px + 5, py + 5, T - 10, T - 10, 8);
          this.add
            .text(px + T / 2, py + T / 2, 'EXIT', { fontFamily: FONT, fontSize: `${Math.round(T * 0.26)}px`, color: '#eaffea', fontStyle: 'bold' })
            .setOrigin(0.5);
        }
      }
  }

  private makeActor(color: number, kind: 'live' | 'echo' | 'guard' | 'mark', label?: string): ActorSprite {
    const r = this.T * 0.34;
    const c = this.add.container(0, 0);
    const body = this.add.graphics();
    const nub = this.add.graphics();
    nub.fillStyle(kind === 'echo' ? COLORS.echo : 0xffffff, 0.95);
    nub.fillTriangle(r + 10, 0, r - 2, -9, r - 2, 9);
    if (kind === 'guard') {
      body.fillStyle(0x000000, 0.35).fillEllipse(0, r * 0.8, r * 2, r * 0.7);
      body.fillStyle(color, 1).fillCircle(0, 0, r);
      body.fillStyle(0x1c2a6b, 1).fillCircle(0, 0, r * 0.62); // hat
      body.fillStyle(0xffd43b, 1).fillCircle(0, 0, r * 0.18); // badge
    } else if (kind === 'mark') {
      body.fillStyle(0x000000, 0.35).fillEllipse(0, r * 0.8, r * 2, r * 0.7);
      body.fillStyle(color, 1).fillCircle(0, 0, r);
      body.fillStyle(0x2b8a3e, 1).fillCircle(0, 0, r * 0.55);
    } else if (kind === 'live') {
      body.fillStyle(0x000000, 0.35).fillEllipse(0, r * 0.8, r * 2, r * 0.7);
      body.fillStyle(color, 1).fillCircle(0, 0, r);
      body.lineStyle(4, 0x3b2f00, 1).strokeCircle(0, 0, r);
      body.fillStyle(0x3b2f00, 1).fillCircle(0, 0, r * 0.5); // cap
    } else {
      body.fillStyle(color, 0.45).fillCircle(0, 0, r);
      body.lineStyle(3, color, 0.9).strokeCircle(0, 0, r);
    }
    c.add([body, nub]);
    const s: ActorSprite = { c, nub };
    if (kind === 'mark') {
      const purse = this.add.graphics();
      purse.fillStyle(0xf5c542, 1).fillCircle(r * 0.7, r * 0.55, r * 0.36);
      purse.lineStyle(2, 0x6b4f00, 1).strokeCircle(r * 0.7, r * 0.55, r * 0.36);
      c.add(purse);
      s.purse = purse;
    }
    if (kind === 'guard' || label) {
      s.badge = this.add
        .text(0, kind === 'guard' ? -r - 16 : 0, label ?? '', {
          fontFamily: FONT,
          fontSize: kind === 'guard' ? '34px' : '24px',
          color: kind === 'guard' ? '#ff6b6b' : '#0d0f17',
          fontStyle: 'bold',
        })
        .setOrigin(0.5);
      c.add(s.badge);
    }
    this.actorLayer.add(c);
    return s;
  }

  private placeActor(a: ActorSprite, x: number, y: number, facing: Dir, animate: boolean) {
    const tx = this.cx(x);
    const ty = this.cy(y);
    this.tweens.killTweensOf(a.c);
    if (animate && (a.c.x !== tx || a.c.y !== ty)) {
      this.tweens.add({ targets: a.c, x: tx, y: ty, duration: 130, ease: 'Quad.easeOut' });
    } else a.c.setPosition(tx, ty);
    a.nub.setRotation(ANGLE[facing]);
  }

  private rebuildEchoSprites() {
    this.echoS.forEach((e) => e.c.destroy());
    this.echoS = this.echoes.map((_, i) => this.makeActor(COLORS.echo, 'echo', `${i + 1}`));
    // keep the live thief on top
    this.actorLayer.bringToTop(this.liveS.c);
  }

  private render(animate: boolean) {
    const s = this.state;
    const g = this.dynG;
    const T = this.T;
    g.clear();

    // Plates & doors
    for (let y = 0; y < this.lv.h; y++)
      for (let x = 0; x < this.lv.w; x++) {
        const t = this.lv.tiles[y][x];
        const px = this.ox + x * T;
        const py = this.oy + y * T;
        if (isPlate(t)) {
          const held = s.doorsOpen[t.toUpperCase()];
          g.fillStyle(PLATE_COLORS[t], held ? 0.95 : 0.45).fillRoundedRect(px + T * 0.18, py + T * 0.18, T * 0.64, T * 0.64, 8);
          g.lineStyle(3, PLATE_COLORS[t], 1).strokeRoundedRect(px + T * 0.18, py + T * 0.18, T * 0.64, T * 0.64, 8);
        } else if (isDoor(t)) {
          const col = PLATE_COLORS[t.toLowerCase()];
          if (s.doorsOpen[t]) {
            g.lineStyle(4, col, 0.6).strokeRect(px + 4, py + 4, T - 8, T - 8);
          } else {
            g.fillStyle(0x3b2414, 1).fillRect(px + 2, py + 2, T - 4, T - 4);
            g.fillStyle(col, 1);
            for (let i = 0; i < 3; i++) g.fillRect(px + 6 + i * ((T - 16) / 2), py + 4, 6, T - 8);
          }
        }
      }

    // Loot
    for (const k of s.loot) {
      const [x, y] = k.split(',').map(Number);
      g.fillStyle(0x6b4f00, 1).fillCircle(this.cx(x) + 2, this.cy(y) + 3, T * 0.24);
      g.fillStyle(COLORS.gold, 1).fillCircle(this.cx(x), this.cy(y), T * 0.24);
      g.fillStyle(0xfff3bf, 1).fillCircle(this.cx(x) - T * 0.07, this.cy(y) - T * 0.07, T * 0.07);
    }

    // Echo trails (where each echo will walk next)
    this.trails.forEach((trail, i) => {
      if (!s.echoes[i]?.alive) return;
      for (let t = s.turn + 1; t < trail.length; t++) {
        const p = trail[t];
        g.fillStyle(COLORS.echo, 0.35).fillCircle(this.cx(p.x), this.cy(p.y), 5);
      }
    });

    // Mark "front" tiles: approaching from here gets you caught.
    for (const m of s.marks) {
      if (!m.hasPurse) continue;
      const fx = m.x + DV[m.facing][0];
      const fy = m.y + DV[m.facing][1];
      if (this.lv.tiles[fy]?.[fx] && this.lv.tiles[fy][fx] !== '#')
        g.fillStyle(0xff6b6b, 0.16).fillRect(this.ox + fx * T + 3, this.oy + fy * T + 3, T - 6, T - 6);
    }

    // Guard sightlines
    for (const gd of s.guards) {
      const sight = guardSight(this.lv, s, gd);
      const col = gd.mode === 'chase' ? 0xff922b : COLORS.danger;
      sight.forEach((p, i) => {
        g.fillStyle(col, 0.36 - i * 0.05).fillRect(this.ox + p.x * T + 2, this.oy + p.y * T + 2, T - 4, T - 4);
      });
    }

    // Preview of where guards & marks step next (if you wait)
    if (!s.caught && !s.escaped) {
      const nxt = simulate(this.lv, this.echoes, [...this.live, 'W']);
      [...nxt.guards, ...nxt.marks].forEach((n, i) => {
        const cur = i < s.guards.length ? s.guards[i] : s.marks[i - s.guards.length];
        if (n.x !== cur.x || n.y !== cur.y) {
          g.lineStyle(3, 0xffffff, 0.35).strokeCircle(this.cx(n.x), this.cy(n.y), T * 0.16);
        }
      });
    }

    // Actors
    s.guards.forEach((gd, i) => {
      const a = this.guardS[i];
      this.placeActor(a, gd.x, gd.y, gd.facing, animate);
      a.badge!.setText(gd.mode === 'chase' ? '!' : gd.mode === 'search' ? '?' : '');
    });
    s.marks.forEach((m, i) => {
      const a = this.markS[i];
      this.placeActor(a, m.x, m.y, m.facing, animate);
      a.purse!.setVisible(m.hasPurse);
    });
    s.echoes.forEach((e, i) => {
      const a = this.echoS[i];
      if (!a) return;
      this.placeActor(a, e.x, e.y, e.facing, animate);
      const targetAlpha = e.alive ? 1 : 0;
      if (a.c.alpha !== targetAlpha) {
        if (animate) this.tweens.add({ targets: a.c, alpha: targetAlpha, scale: e.alive ? 1 : 1.6, duration: 260 });
        else a.c.setAlpha(targetAlpha).setScale(1);
      }
    });
    this.placeActor(this.liveS, s.live.x, s.live.y, s.live.facing, animate);
    this.liveS.c.setAlpha(!s.live.alive ? 0.15 : s.caught ? 0.5 : 1);

    // HUD
    const def = this.lv.def;
    const left = def.loopTurns - s.turn;
    this.hudTurn.setText(`◷ ${left} turns left`).setColor(left <= 5 ? '#ff6b6b' : COLORS.text);
    this.hudLoot.setText(`$ ${s.carried}/${s.totalLoot}`);
    this.hudEchoes.setText(def.maxEchoes ? `Echoes ${this.echoes.length}/${def.maxEchoes}` : '');
    this.undoBtn.setEnabled(this.live.length > 0 || this.echoes.length > 0);
    this.rewindBtn.setEnabled(def.maxEchoes > 0 && this.echoes.length < def.maxEchoes && this.live.length > 0 && !s.escaped);
    this.clearBtn.setEnabled(this.echoes.length > 0 || this.live.length > 0);
  }

  // ---------------------------------------------------------------- controls

  private buildControls() {
    const W = this.scale.width;
    const def = this.lv.def;
    const padX = 200;
    const padY = 1250;
    const S = 118;
    const pad: [Move, number, number, string][] = [
      ['U', 0, -1, '▲'],
      ['D', 0, 1, '▼'],
      ['L', -1, 0, '◀'],
      ['R', 1, 0, '▶'],
      ['W', 0, 0, 'WAIT'],
    ];
    for (const [mv, dx, dy, lbl] of pad) {
      makeButton(this, padX + dx * (S + 8), padY + dy * (S + 8), S, S, lbl, mv === 'W' ? 0x3a4160 : 0x2b3350, () => this.doMove(mv), mv === 'W' ? 26 : 42);
    }
    const bx = W - 160;
    this.rewindBtn = makeButton(this, bx, 1105, 250, 110, def.maxEchoes ? '⟲ REWIND' : '⟲ (no watch)', 0x0b7285, () => this.rewind(), 34);
    this.undoBtn = makeButton(this, bx, 1235, 250, 90, '↶ UNDO', 0x495057, () => this.undo(), 30);
    this.clearBtn = makeButton(this, bx, 1345, 250, 90, '✕ START OVER', 0x7c2d12, () => this.startOver(), 28);
    makeButton(this, bx, 1455, 250, 80, '☰ MENU', 0x2b3350, () => this.scene.start('title'), 28);
    this.add
      .text(padX, 1460, 'swipe · arrows/WASD · space=wait\nR=rewind · Z=undo', {
        fontFamily: FONT,
        fontSize: '19px',
        color: COLORS.dim,
        align: 'center',
      })
      .setOrigin(0.5);
  }

  private setupInput() {
    const kb = this.input.keyboard;
    if (kb) {
      kb.on('keydown', (e: KeyboardEvent) => {
        if (this.modal) {
          if (e.key === 'Enter' || e.key === ' ') this.modal.emit('confirm');
          return;
        }
        const k = e.key.toLowerCase();
        const map: Record<string, Move> = {
          arrowup: 'U', w: 'U', arrowdown: 'D', s: 'D', arrowleft: 'L', a: 'L', arrowright: 'R', d: 'R', ' ': 'W', '.': 'W',
        };
        if (map[k]) this.doMove(map[k]);
        else if (k === 'r') this.rewind();
        else if (k === 'z' || k === 'backspace') this.undo();
        else if (k === 'escape') this.scene.start('title');
      });
    }
    // swipe on the board area
    let start: { x: number; y: number } | null = null;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      start = p.y > 180 && p.y < 960 ? { x: p.x, y: p.y } : null;
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (!start || this.modal) return;
      const dx = p.x - start.x;
      const dy = p.y - start.y;
      start = null;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 40) return;
      this.doMove(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : dy > 0 ? 'D' : 'U');
    });
  }

  // ---------------------------------------------------------------- game flow

  private recompute(animate: boolean) {
    this.state = simulate(this.lv, this.echoes, this.live);
    this.render(animate);
  }

  private doMove(mv: Move) {
    const s = this.state;
    if (this.modal || this.pendingLoopEnd || s.escaped) return;
    if (s.caught && (!s.live.alive || !this.canKeepAsEcho())) {
      this.shakeMsg();
      return;
    }
    if (mv !== 'W') {
      const nx = s.live.x + DV[mv][0];
      const ny = s.live.y + DV[mv][1];
      if (this.lv.tiles[ny]?.[nx] === '#' || this.lv.tiles[ny]?.[nx] === undefined) {
        const hx = this.cx(s.live.x);
        const hy = this.cy(s.live.y);
        this.tweens.killTweensOf(this.liveS.c);
        this.liveS.c.setPosition(hx, hy);
        this.tweens.add({ targets: this.liveS.c, x: hx + DV[mv][0] * 6, y: hy + DV[mv][1] * 6, duration: 50, yoyo: true });
        return;
      }
    }
    this.live.push(mv);
    this.recompute(true);
    this.handleEvents();
  }

  private canKeepAsEcho() {
    return this.echoes.length < this.lv.def.maxEchoes;
  }

  private handleEvents() {
    const s = this.state;
    this.setMsg('');
    for (const ev of s.events) {
      if (ev.startsWith('pickpocket')) this.floatText(s.live.x, s.live.y, '+ PURSE', COLORS.goldText);
      else if (ev.startsWith('loot')) this.floatText(s.live.x, s.live.y, '+ $', COLORS.goldText);
      else if (ev === 'echo_dissolved') this.setMsg('An echo was caught — and dissolved into thin air.', COLORS.echoText);
      else if (ev.startsWith('alert')) this.setMsg('A guard spotted your echo and gave chase!', '#ffa94d');
      else if (ev === 'need_loot') this.setMsg(`The job isn't done — ${s.totalLoot - s.carried} loot still out there.`, COLORS.goldText);
    }
    if (s.caught) {
      if (s.events.some((e) => e.startsWith('caught') || e.startsWith('captured'))) {
        this.cameras.main.flash(250, 200, 30, 30);
        this.cameras.main.shake(200, 0.006);
        try {
          RundotGameAPI.analytics.recordCustomEvent('caught', { level: this.lv.def.id });
        } catch {
          /* best-effort */
        }
      }
      const keep = this.canKeepAsEcho();
      if (!s.live.alive) {
        this.setMsg(keep ? 'Captured. REWIND to keep this run as an echo — or UNDO.' : 'Captured! UNDO to step back, or START OVER.', '#ff6b6b');
      } else if (keep) {
        this.setMsg(`${s.caught.reason} This run is blown — but keep moving: lead them on a chase, then REWIND and it becomes your bait.`, '#ffa94d');
      } else {
        this.setMsg(`${s.caught.reason} ${this.lv.def.maxEchoes ? 'No room in the watch for another echo.' : 'No watch to save you.'} UNDO or START OVER.`, '#ff6b6b');
      }
    }
    if (s.escaped) {
      this.time.delayedCall(350, () => this.showWin());
      return;
    }
    if (s.turn >= this.lv.def.loopTurns) {
      this.pendingLoopEnd = true;
      const canEcho = this.echoes.length < this.lv.def.maxEchoes;
      this.setMsg(canEcho ? 'Time\'s up — the watch drags you back…' : 'Time\'s up! Back to the start…', COLORS.echoText);
      this.time.delayedCall(900, () => {
        this.pendingLoopEnd = false;
        if (canEcho) this.rewind(true);
        else {
          this.live = [];
          this.recompute(false);
        }
      });
    }
  }

  private rewind(forced = false) {
    const def = this.lv.def;
    if (this.modal || (!forced && this.pendingLoopEnd)) return;
    if (!def.maxEchoes) {
      this.setMsg('You don\'t have the watch yet.', COLORS.dim);
      return;
    }
    if (this.state.escaped) return;
    if (this.live.length === 0) {
      this.setMsg('Move first — then rewind to leave an echo behind.', COLORS.dim);
      return;
    }
    if (this.echoes.length >= def.maxEchoes) {
      this.setMsg('The watch can\'t hold more echoes. UNDO one, or START OVER.', COLORS.echoText);
      return;
    }
    // Record the path this run took so the echo's route can be previewed.
    const trail: Pos[] = [];
    for (let t = 0; t <= this.live.length; t++) {
      const st = simulate(this.lv, this.echoes, this.live.slice(0, t));
      trail.push({ x: st.live.x, y: st.live.y });
    }
    const moves = [...this.live];
    this.echoes.push(moves);
    this.trails.push(trail);
    this.live = [];
    this.rebuildEchoSprites();
    this.recompute(false);
    this.cameras.main.flash(300, 102, 217, 232);
    this.setMsg(`Rewound! Echo ${this.echoes.length} will repeat everything you just did.`, COLORS.echoText);
  }

  private undo() {
    if (this.modal || this.pendingLoopEnd) return;
    if (this.live.length > 0) {
      this.live.pop();
      this.recompute(false);
      this.setMsg('');
    } else if (this.echoes.length > 0) {
      // Step back through a rewind: the last echo becomes you again.
      this.live = this.echoes.pop()!;
      this.trails.pop();
      this.rebuildEchoSprites();
      this.recompute(false);
      this.setMsg('Un-rewound: you\'re back in that run.', COLORS.echoText);
    }
  }

  private startOver() {
    if (this.modal || this.pendingLoopEnd) return;
    this.live = [];
    this.echoes = [];
    this.trails = [];
    this.rebuildEchoSprites();
    this.recompute(false);
    this.setMsg('Fresh start. No echoes.', COLORS.dim);
  }

  // ---------------------------------------------------------------- feedback & modals

  private setMsg(t: string, color: string = COLORS.text) {
    this.msg.setText(t).setColor(color);
  }

  private shakeMsg() {
    const home = this.scale.width / 2;
    this.tweens.killTweensOf(this.msg);
    this.msg.x = home;
    this.tweens.add({ targets: this.msg, x: home + 8, duration: 40, yoyo: true, repeat: 2, onComplete: () => (this.msg.x = home) });
  }

  private floatText(x: number, y: number, t: string, color: string) {
    const txt = this.add
      .text(this.cx(x), this.cy(y) - 20, t, { fontFamily: FONT, fontSize: '30px', color, fontStyle: 'bold' })
      .setOrigin(0.5)
      .setShadow(0, 3, '#000', 4, true, true);
    this.tweens.add({ targets: txt, y: txt.y - 70, alpha: 0, duration: 900, ease: 'Cubic.easeOut', onComplete: () => txt.destroy() });
  }

  private openModal(h: number, build: (c: Phaser.GameObjects.Container, w: number, top: number) => void) {
    const W = this.scale.width;
    const H = this.scale.height;
    const c = this.add.container(0, 0).setDepth(100);
    const shade = this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.7).setInteractive();
    const w = W - 80;
    const top = (H - h) / 2 - 80;
    c.add([shade, panel(this, 40, top, w, h)]);
    build(c, w, top);
    c.setAlpha(0);
    this.tweens.add({ targets: c, alpha: 1, duration: 180 });
    this.modal = c;
  }

  private closeModal() {
    this.modal?.destroy();
    this.modal = null;
  }

  private showIntro() {
    const def = this.lv.def;
    const W = this.scale.width;
    const lines: string[] = [];
    const legendSeen = (c: string) => def.map.some((r) => r.includes(c));
    if (legendSeen('M')) lines.push('🟢 Mark — bump from side/behind to lift the purse. Red tile = their front.');
    if (legendSeen('G')) lines.push('🔵 Guard — red tiles are their eyeline. White ring = their next step.');
    if (/[a-d]/.test(def.map.join(''))) lines.push('🟧 Plate — holds its matching door open while you or an echo stand on it.');
    if (def.maxEchoes) lines.push(`◷ Your watch holds ${def.maxEchoes} echo${def.maxEchoes > 1 ? 'es' : ''}. Echoes can't carry loot.`);
    this.openModal(760, (c, w, top) => {
      c.add(
        this.add
          .text(W / 2, top + 50, `ACT ${def.act + 1} · ${ACTS[def.act].toUpperCase()}`, { fontFamily: FONT, fontSize: '24px', color: COLORS.dim, fontStyle: 'bold' })
          .setOrigin(0.5),
      );
      c.add(
        this.add.text(W / 2, top + 100, def.title, { fontFamily: SERIF, fontSize: '52px', color: COLORS.goldText, fontStyle: 'bold' }).setOrigin(0.5),
      );
      c.add(
        this.add
          .text(W / 2, top + 150, def.blurb, { fontFamily: FONT, fontSize: '29px', color: COLORS.text, align: 'center', wordWrap: { width: w - 70 }, lineSpacing: 6 })
          .setOrigin(0.5, 0),
      );
      c.add(
        this.add
          .text(80, top + 430, lines.join('\n\n'), { fontFamily: FONT, fontSize: '23px', color: COLORS.dim, wordWrap: { width: w - 80 } })
          .setOrigin(0, 0),
      );
      const go = makeButton(this, W / 2, top + 690, 300, 96, 'PULL THE JOB', 0xb8860b, () => this.closeModal(), 32);
      c.add(go);
      c.on('confirm', () => this.closeModal());
    });
  }

  private showWin() {
    const def = this.lv.def;
    const W = this.scale.width;
    const used = this.echoes.length;
    const stars = used <= def.parEchoes ? 3 : used <= def.parEchoes + 1 ? 2 : 1;
    const before = currentRank().idx;
    const earned = recordClear(def.id, stars);
    const after = currentRank();
    const last = this.index === LEVELS.length - 1;
    try {
      RundotGameAPI.analytics.recordCustomEvent('level_complete', { level: def.id, echoes: used, stars });
    } catch {
      /* best-effort */
    }
    this.openModal(last ? 820 : 560, (c, w, top) => {
      c.add(this.add.text(W / 2, top + 70, last ? 'THE PERFECT LOOP' : 'CLEAN GETAWAY', { fontFamily: SERIF, fontSize: '50px', color: COLORS.goldText, fontStyle: 'bold' }).setOrigin(0.5));
      const st = this.add.text(W / 2, top + 160, starString(stars), { fontFamily: FONT, fontSize: '84px', color: COLORS.goldText }).setOrigin(0.5);
      st.setScale(0.2);
      this.tweens.add({ targets: st, scale: 1, duration: 400, ease: 'Back.easeOut' });
      c.add(st);
      const echoLine = def.maxEchoes ? `Echoes used: ${used}  (par ${def.parEchoes})` : 'No watch, no problem.';
      c.add(this.add.text(W / 2, top + 240, echoLine, { fontFamily: FONT, fontSize: '28px', color: COLORS.echoText }).setOrigin(0.5));
      c.add(
        this.add
          .text(W / 2, top + 290, earned ? `+$${earned}` : 'No new stars — no new cash.', { fontFamily: FONT, fontSize: earned ? '44px' : '26px', color: earned ? COLORS.goldText : COLORS.dim, fontStyle: 'bold' })
          .setOrigin(0.5),
      );
      let y = top + 350;
      if (after.idx > before) {
        c.add(this.add.text(W / 2, y, `RANK UP: ${after.rank.name.toUpperCase()}!`, { fontFamily: FONT, fontSize: '32px', color: '#ffffff', fontStyle: 'bold' }).setOrigin(0.5));
        y += 50;
      }
      if (last) {
        c.add(
          this.add
            .text(
              W / 2,
              y + 10,
              'Beside the gold sits a note, in handwriting you know too well:\n"Same time next loop? — You"',
              { fontFamily: SERIF, fontSize: '27px', color: COLORS.text, align: 'center', fontStyle: 'italic', wordWrap: { width: w - 80 } },
            )
            .setOrigin(0.5, 0),
        );
      }
      const by = top + (last ? 720 : 470);
      if (!last) {
        const next = makeButton(this, W / 2 + 130, by, 240, 96, 'NEXT JOB ▶', 0xb8860b, () => this.scene.start('game', { index: this.index + 1 }), 30);
        const again = makeButton(this, W / 2 - 130, by, 240, 96, '↻ REPLAY', 0x2b3350, () => this.scene.restart({ index: this.index }), 30);
        c.add([again, next]);
        c.on('confirm', () => this.scene.start('game', { index: this.index + 1 }));
      } else {
        const menu = makeButton(this, W / 2, by, 300, 96, 'BACK TO TOWN', 0xb8860b, () => this.scene.start('title'), 30);
        c.add(menu);
        c.on('confirm', () => this.scene.start('title'));
      }
    });
  }
}
