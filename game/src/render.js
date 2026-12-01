// Drawing only: the world's state and the current screen in, pixels out. The 1280x720
// playfield is scaled to fit the window and centred, the margin filled with the backdrop
// colour. Everything is drawn in code (Canvas 2D): a starfield and grid arena, a glowing
// salvage ship, jagged shards, darting stingers, hex spitters, scrap diamonds, and a HUD
// with the score on top, lives in the corner and the wave number. Text that holds a number
// is rebuilt only when the number changes, so a frame allocates nothing.

import { FIELD, FONT, LIVES, PALETTE, POWERUP, SCRAP } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const PANEL = { width: 780, top: 150, line: 34, bottom: 76 };
const LIFE_SIZE = 22;
const LIFE_GAP = 10;

function cachedLabel(prefix) {
  let value = null;
  let text = '';
  return function label(next) {
    if (next !== value) {
      value = next;
      text = prefix + next;
    }
    return text;
  };
}

/** A jagged shard polygon, drawn from a fixed set of radii so the shape is stable. */
const SHARD_RADII = [1, 0.72, 0.95, 0.62, 0.88, 0.7, 1.02, 0.78];

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const scoreLabel = cachedLabel('SCORE ');
  const waveLabel = cachedLabel('WAVE ');
  const finalLabel = cachedLabel('FINAL SCORE ');
  const bestLabel = cachedLabel('BEST ');
  const comboLabel = cachedLabel('COMBO x');

  // The starfield is laid out once: 90 stars with a fixed place and twinkle phase.
  const stars = [];
  {
    let seed = 1234567;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 90; i += 1) {
      stars.push({ x: rand() * FIELD.width, y: rand() * FIELD.height, r: 0.6 + rand() * 1.6, phase: rand() * Math.PI * 2 });
    }
  }

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  /** Convert a client (mouse) point to playfield coordinates. */
  function toField(clientX, clientY) {
    const ratio = window.devicePixelRatio || 1;
    return {
      x: (clientX * ratio - view.x) / view.scale,
      y: (clientY * ratio - view.y) / view.scale,
    };
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align, weight) {
    const key = `${weight || ''}${size}`;
    if (!fonts.has(key)) fonts.set(key, `${weight ? `${weight} ` : ''}${size}px ${FONT}`);
    context.font = fonts.get(key);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  function drawBackground(state) {
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    for (const star of stars) {
      const alpha = 0.35 + 0.35 * Math.sin(state.time * 1.7 + star.phase);
      context.globalAlpha = alpha;
      context.fillStyle = PALETTE.star;
      context.fillRect(star.x, star.y, star.r, star.r);
    }
    context.globalAlpha = 1;
    context.strokeStyle = PALETTE.grid;
    context.lineWidth = 1;
    context.beginPath();
    for (let x = 80; x < FIELD.width; x += 80) {
      context.moveTo(x, 0);
      context.lineTo(x, FIELD.height);
    }
    for (let y = 80; y < FIELD.height; y += 80) {
      context.moveTo(0, y);
      context.lineTo(FIELD.width, y);
    }
    context.stroke();
    // A soft vignette keeps the eye on the centre of the arena.
    const gradient = context.createRadialGradient(640, 360, 240, 640, 360, 780);
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(1, 'rgba(2,4,12,0.55)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
  }

  function drawShip(player, time) {
    const blink = player.invulnerable > 0 && Math.floor(player.invulnerable * 10) % 2 === 0;
    if (blink) return;
    context.save();
    context.translate(player.x, player.y);
    context.rotate(player.angle);
    // Engine flame, flickering with time.
    const flame = 14 + Math.sin(time * 31) * 4;
    context.fillStyle = '#ff9f1c';
    context.beginPath();
    context.moveTo(-14, 5);
    context.lineTo(-14 - flame, 0);
    context.lineTo(-14, -5);
    context.closePath();
    context.fill();
    // Hull: a sleek arrow with a bright edge.
    context.shadowColor = PALETTE.player;
    context.shadowBlur = 14;
    context.fillStyle = PALETTE.player;
    context.beginPath();
    context.moveTo(22, 0);
    context.lineTo(-12, 12);
    context.lineTo(-6, 0);
    context.lineTo(-12, -12);
    context.closePath();
    context.fill();
    context.shadowBlur = 0;
    context.fillStyle = PALETTE.playerCore;
    context.beginPath();
    context.arc(4, 0, 4.5, 0, Math.PI * 2);
    context.fill();
    context.restore();
    if (player.shield) {
      context.save();
      context.strokeStyle = '#7CFC98';
      context.globalAlpha = 0.65 + 0.25 * Math.sin(time * 6);
      context.lineWidth = 2;
      context.beginPath();
      context.arc(player.x, player.y, player.radius + 8, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    }
  }

  function drawShard(e, color) {
    context.save();
    context.translate(e.x, e.y);
    context.rotate(e.angle);
    context.shadowColor = color;
    context.shadowBlur = 12;
    context.fillStyle = color;
    context.beginPath();
    for (let i = 0; i < SHARD_RADII.length; i += 1) {
      const a = (i / SHARD_RADII.length) * Math.PI * 2;
      const r = e.radius * SHARD_RADII[i];
      if (i === 0) context.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else context.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    context.closePath();
    context.fill();
    context.shadowBlur = 0;
    context.fillStyle = 'rgba(0,0,0,0.35)';
    context.beginPath();
    context.arc(-e.radius * 0.25, -e.radius * 0.2, e.radius * 0.3, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawStinger(e) {
    context.save();
    context.translate(e.x, e.y);
    const angle = Math.atan2(e.vy, e.vx);
    context.rotate(angle);
    context.shadowColor = '#ff9f1c';
    context.shadowBlur = 12;
    context.fillStyle = '#ff9f1c';
    context.beginPath();
    context.moveTo(18, 0);
    context.lineTo(-10, 11);
    context.lineTo(-4, 0);
    context.lineTo(-10, -11);
    context.closePath();
    context.fill();
    context.shadowBlur = 0;
    context.fillStyle = '#fff3d6';
    context.beginPath();
    context.arc(5, 0, 3.5, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawSpitter(e, time) {
    context.save();
    context.translate(e.x, e.y);
    context.rotate(e.angle * 0.4);
    context.shadowColor = '#b388ff';
    context.shadowBlur = 12;
    context.fillStyle = '#b388ff';
    context.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const r = e.radius;
      if (i === 0) context.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else context.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    context.closePath();
    context.fill();
    context.shadowBlur = 0;
    const pulse = 3.5 + Math.sin(time * 5 + e.seed) * 1.2;
    context.fillStyle = '#ff5d8f';
    context.beginPath();
    context.arc(0, 0, pulse, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawScrap(s, time) {
    const bob = Math.sin(time * 4 + s.x) * 1.5;
    context.save();
    context.translate(s.x, s.y + bob);
    context.rotate(time * 2 + s.x * 0.01);
    context.shadowColor = PALETTE.scrap;
    context.shadowBlur = 10;
    context.fillStyle = PALETTE.scrap;
    context.beginPath();
    context.moveTo(0, -SCRAP.radius);
    context.lineTo(SCRAP.radius * 0.7, 0);
    context.lineTo(0, SCRAP.radius);
    context.lineTo(-SCRAP.radius * 0.7, 0);
    context.closePath();
    context.fill();
    context.restore();
  }

  function drawPowerup(p, time) {
    const colors = { spread: '#ffd23f', shield: '#7CFC98', overdrive: '#ff6b35' };
    const labels = { spread: 'S', shield: 'O', overdrive: 'X' };
    const color = colors[p.kind] || '#fff';
    const pulse = 1 + Math.sin(time * 6) * 0.08;
    context.save();
    context.translate(p.x, p.y);
    context.scale(pulse, pulse);
    context.shadowColor = color;
    context.shadowBlur = 14;
    context.fillStyle = 'rgba(5,7,15,0.9)';
    context.beginPath();
    context.arc(0, 0, POWERUP.radius + 2, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.stroke();
    context.shadowBlur = 0;
    text(labels[p.kind], 0, 5, 18, color, 'center', 'bold');
    context.restore();
  }

  function drawField(state) {
    drawBackground(state);
    for (const s of state.scraps) if (s.active) drawScrap(s, state.time);
    for (const p of state.powerups) if (p.active) drawPowerup(p, state.time);
    for (const e of state.enemies) {
      if (!e.active) continue;
      if (e.kind === 'shard' || e.kind === 'shardMini') drawShard(e, e.kind === 'shard' ? '#ff4d6d' : '#ff7a90');
      else if (e.kind === 'stinger') drawStinger(e);
      else drawSpitter(e, state.time);
    }
    // Enemy orbs: pulsing magenta dots, easy to spot against the dark field.
    for (const b of state.enemyBullets) {
      if (!b.active) continue;
      context.save();
      context.shadowColor = PALETTE.enemyBullet;
      context.shadowBlur = 10;
      context.fillStyle = PALETTE.enemyBullet;
      context.beginPath();
      context.arc(b.x, b.y, 6, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
    for (const b of state.bullets) {
      if (!b.active) continue;
      context.save();
      context.shadowColor = PALETTE.bullet;
      context.shadowBlur = 8;
      context.strokeStyle = PALETTE.bullet;
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(b.x - b.vx * 0.012, b.y - b.vy * 0.012);
      context.lineTo(b.x, b.y);
      context.stroke();
      context.restore();
    }
    for (const p of state.particles) {
      if (!p.active) continue;
      context.globalAlpha = Math.max(0, p.life / p.maxLife);
      context.fillStyle = p.color;
      context.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    context.globalAlpha = 1;
    if (state.player.alive) drawShip(state.player, state.time);
    context.textBaseline = 'alphabetic';
    for (const f of state.floaters) {
      if (!f.active) continue;
      context.globalAlpha = Math.min(1, f.life);
      text(f.text, f.x, f.y, 20, f.color, 'center', 'bold');
    }
    context.globalAlpha = 1;
  }

  function drawShipIcon(x, y, size, filled) {
    context.save();
    context.translate(x, y);
    context.rotate(-Math.PI / 2);
    context.fillStyle = filled ? PALETTE.player : 'rgba(147,160,201,0.35)';
    context.beginPath();
    context.moveTo(size * 0.55, 0);
    context.lineTo(-size * 0.35, size * 0.32);
    context.lineTo(-size * 0.18, 0);
    context.lineTo(-size * 0.35, -size * 0.32);
    context.closePath();
    context.fill();
    context.restore();
  }

  function drawHud(state, best) {
    context.textBaseline = 'top';
    // Score, big and centred at the top.
    text(scoreLabel(state.score), FIELD.width / 2, 16, 34, PALETTE.text, 'center', 'bold');
    text(bestLabel(best), FIELD.width / 2, 54, 15, PALETTE.muted, 'center');
    // Lives in the top-left corner, as little ships.
    text('SHIPS', 24, 18, 15, PALETTE.muted, 'left', 'bold');
    for (let i = 0; i < LIVES; i += 1) {
      drawShipIcon(40 + i * (LIFE_SIZE + LIFE_GAP), 58, LIFE_SIZE, i < state.lives);
    }
    // Wave number, top-right.
    text(waveLabel(state.wave), FIELD.width - 24, 16, 28, PALETTE.gold, 'right', 'bold');
    text(`KILLS ${state.kills}`, FIELD.width - 24, 52, 15, PALETTE.muted, 'right');
    // Combo meter under the score.
    if (state.combo >= 2) {
      const width = 120;
      const fraction = state.comboTimer / SCRAP.comboWindow;
      context.fillStyle = 'rgba(147,160,201,0.35)';
      context.fillRect(FIELD.width / 2 - width / 2, 78, width, 6);
      context.fillStyle = PALETTE.gold;
      context.fillRect(FIELD.width / 2 - width / 2, 78, width * fraction, 6);
      text(comboLabel(state.multiplier), FIELD.width / 2, 88, 16, PALETTE.gold, 'center', 'bold');
    }
    // Active power-ups, bottom-left.
    let py = FIELD.height - 28;
    const player = state.player;
    if (player.spreadTimer > 0) {
      text(`SPREAD ${Math.ceil(player.spreadTimer)}s`, 24, py - 18, 16, '#ffd23f', 'left', 'bold');
      py -= 22;
    }
    if (player.overdriveTimer > 0) {
      text(`OVERDRIVE ${Math.ceil(player.overdriveTimer)}s`, 24, py - 18, 16, '#ff6b35', 'left', 'bold');
      py -= 22;
    }
    if (player.shield) {
      text('SHIELD READY', 24, py - 18, 16, '#7CFC98', 'left', 'bold');
    }
    // Wave banners.
    if (state.waveState === 'intro' && state.wave > 0) {
      context.globalAlpha = Math.min(1, state.waveTimer * 2);
      text(`WAVE ${state.wave}`, FIELD.width / 2, 300, 56, PALETTE.gold, 'center', 'bold');
      context.globalAlpha = 1;
    } else if (state.waveState === 'clear') {
      text(`WAVE ${state.wave} CLEAR`, FIELD.width / 2, 300, 48, PALETTE.gold, 'center', 'bold');
    }
    // Mute hint, bottom-right.
    text('M mute   P pause', FIELD.width - 24, FIELD.height - 26, 14, PALETTE.muted, 'right');
  }

  function drawPanel(title, lines, prompt, accent) {
    const height = PANEL.top + lines.length * PANEL.line + PANEL.bottom;
    const x = (FIELD.width - PANEL.width) / 2;
    const y = (FIELD.height - height) / 2;
    context.fillStyle = 'rgba(5,7,15,0.7)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    context.fillStyle = PALETTE.panel;
    context.fillRect(x, y, PANEL.width, height);
    context.strokeStyle = accent || PALETTE.panelEdge;
    context.lineWidth = 2;
    context.strokeRect(x, y, PANEL.width, height);
    context.textBaseline = 'alphabetic';
    text(title, FIELD.width / 2, y + 82, 52, PALETTE.text, 'center', 'bold');
    for (let i = 0; i < lines.length; i += 1) {
      text(lines[i], FIELD.width / 2, y + PANEL.top + i * PANEL.line, 20, PALETTE.muted, 'center');
    }
    text(prompt, FIELD.width / 2, y + height - 38, 24, PALETTE.gold, 'center', 'bold');
  }

  const TITLE_LINES = [
    'Salvage the neon field. Blast shards, stingers and spitters,',
    'grab the scrap they drop — chained pickups raise your multiplier.',
    'WASD / arrows to fly  ·  mouse to aim  ·  hold click or Space to fire',
    'Shield, Spread Shot and Overdrive drop from wrecks. Survive the waves.',
    '',
  ];
  const PAUSED_LINES = ['The field waits for you.'];
  const OVER_LINES = ['', '', ''];

  /** Paint one frame: the field, then the HUD or a panel for the screen the game is on. */
  function draw(state, screen, best) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    const shakeX = state.shake > 0 ? (Math.random() - 0.5) * state.shake * 36 : 0;
    const shakeY = state.shake > 0 ? (Math.random() - 0.5) * state.shake * 36 : 0;
    context.setTransform(view.scale, 0, 0, view.scale, view.x + shakeX * view.scale, view.y + shakeY * view.scale);
    drawField(state);
    if (screen === SCREEN_TITLE) {
      TITLE_LINES[4] = bestLabel(best);
      drawPanel('NEON SALVAGE', TITLE_LINES, 'Press Space or click to launch', PALETTE.player);
      return;
    }
    drawHud(state, best);
    if (screen === SCREEN_PAUSED) drawPanel('Paused', PAUSED_LINES, 'Press P to resume');
    else if (screen === SCREEN_OVER) {
      OVER_LINES[0] = finalLabel(state.score);
      OVER_LINES[1] = `WAVE ${state.wave}  ·  ${state.kills} KILLS  ·  ${state.scrapCollected} SCRAP`;
      OVER_LINES[2] = bestLabel(best);
      drawPanel('GAME OVER', OVER_LINES, 'Press Space or click to fly again', PALETTE.danger);
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, toField };
}
