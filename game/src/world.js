// The game's rules and state, with no drawing and no browser in it: the salvage ship, its
// bolts, three enemy kinds, scrap, power-ups, waves, collisions, combo scoring and lives.
// step() advances one fixed step and returns what happened as bit flags, so the caller can
// react (sound, announcements) without the world knowing about screens or audio. Pools are
// allocated once at boot; nothing here allocates while playing.

import { ENEMY, EXTRA_LIFE_EVERY, FIELD, LIVES, MAX_LIVES, PLAYER, POWERUP, SCRAP, WAVE } from './config.js';
import { pick, range } from './random.js';

export const EVENT_SHOOT = 1;
export const EVENT_KILL = 2;
export const EVENT_SCRAP = 4;
export const EVENT_HIT = 8;
export const EVENT_OVER = 16;
export const EVENT_WAVE_CLEAR = 32;
export const EVENT_POWERUP = 64;
export const EVENT_EXTRA_LIFE = 128;
export const EVENT_SHIELD_BLOCK = 256;

const BULLET_POOL = 96;
const ENEMY_BULLET_POOL = 64;
const ENEMY_POOL = 40;
const SCRAP_POOL = 48;
const POWERUP_POOL = 8;
const PARTICLE_POOL = 160;
const FLOATER_POOL = 12;

function distanceSquared(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function createWorld(random) {
  const player = {
    x: FIELD.width / 2, y: FIELD.height / 2, vx: 0, vy: 0, angle: -Math.PI / 2,
    radius: PLAYER.radius, invulnerable: 0, fireTimer: 0,
    spreadTimer: 0, overdriveTimer: 0, shield: false, alive: true,
  };
  const bullets = [];
  for (let i = 0; i < BULLET_POOL; i += 1) bullets.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0 });
  const enemyBullets = [];
  for (let i = 0; i < ENEMY_BULLET_POOL; i += 1) enemyBullets.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0 });
  const enemies = [];
  for (let i = 0; i < ENEMY_POOL; i += 1) {
    enemies.push({ active: false, kind: 'shard', x: 0, y: 0, vx: 0, vy: 0, hp: 1, radius: 10, angle: 0, spin: 0, fireTimer: 0, seed: 0 });
  }
  const scraps = [];
  for (let i = 0; i < SCRAP_POOL; i += 1) scraps.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0 });
  const powerups = [];
  for (let i = 0; i < POWERUP_POOL; i += 1) powerups.push({ active: false, kind: 'spread', x: 0, y: 0, vx: 0, vy: 0, life: 0 });
  const particles = [];
  for (let i = 0; i < PARTICLE_POOL; i += 1) particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 2, color: '#fff' });
  const floaters = [];
  for (let i = 0; i < FLOATER_POOL; i += 1) floaters.push({ active: false, x: 0, y: 0, text: '', life: 0, color: '#fff' });

  const state = {
    player, bullets, enemyBullets, enemies, scraps, powerups, particles, floaters,
    score: 0, lives: LIVES, wave: 0, kills: 0, scrapCollected: 0,
    combo: 0, comboTimer: 0, multiplier: 1,
    waveState: 'intro', waveTimer: WAVE.introSeconds, spawnQueue: [], spawnTimer: 0,
    elapsed: 0, shake: 0, nextExtraLifeAt: EXTRA_LIFE_EVERY, time: 0,
  };

  function free(pool) {
    for (let i = 0; i < pool.length; i += 1) if (!pool[i].active) return pool[i];
    return null;
  }

  function aliveCount(pool) {
    let n = 0;
    for (let i = 0; i < pool.length; i += 1) if (pool[i].active) n += 1;
    return n;
  }

  function burst(x, y, color, count, speed) {
    for (let i = 0; i < count; i += 1) {
      const p = free(particles);
      if (!p) return;
      const angle = random() * Math.PI * 2;
      const v = range(random, speed * 0.3, speed);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * v;
      p.vy = Math.sin(angle) * v;
      p.maxLife = range(random, 0.3, 0.7);
      p.life = p.maxLife;
      p.size = range(random, 2, 4.5);
      p.color = color;
    }
  }

  function floater(x, y, text, color) {
    const f = free(floaters);
    if (!f) return;
    f.active = true;
    f.x = x;
    f.y = y;
    f.text = text;
    f.life = 1.2;
    f.color = color;
  }

  function reset() {
    player.x = FIELD.width / 2;
    player.y = FIELD.height / 2;
    player.vx = 0;
    player.vy = 0;
    player.angle = -Math.PI / 2;
    player.invulnerable = 0;
    player.fireTimer = 0;
    player.spreadTimer = 0;
    player.overdriveTimer = 0;
    player.shield = false;
    player.alive = true;
    for (const pool of [bullets, enemyBullets, enemies, scraps, powerups, particles, floaters]) {
      for (const item of pool) item.active = false;
    }
    state.score = 0;
    state.lives = LIVES;
    state.wave = 0;
    state.kills = 0;
    state.scrapCollected = 0;
    state.combo = 0;
    state.comboTimer = 0;
    state.multiplier = 1;
    state.spawnQueue = [];
    state.spawnTimer = 0;
    state.elapsed = 0;
    state.shake = 0;
    state.nextExtraLifeAt = EXTRA_LIFE_EVERY;
    state.time = 0;
    startWave(1);
  }

  /** Scatter drifting shards for the title screen's backdrop (harmless stepping only). */
  function seedAmbient(count) {
    for (let i = 0; i < count; i += 1) spawnEnemy('shard');
  }

  /** Wave n's roster: shards always, stingers from wave 2, spitters from wave 3. */
  function buildWave(n) {
    const queue = [];
    const shards = 4 + 2 * n;
    const stingers = n >= 2 ? 2 + n : 0;
    const spitters = n >= 3 ? n - 1 : 0;
    for (let i = 0; i < shards; i += 1) queue.push('shard');
    for (let i = 0; i < stingers; i += 1) queue.push('stinger');
    for (let i = 0; i < spitters; i += 1) queue.push('spitter');
    // Shuffle, but keep the first two spawns shards so a wave never opens on a shooter.
    for (let i = queue.length - 1; i > 2; i -= 1) {
      const j = 3 + Math.floor(random() * (i - 2));
      const tmp = queue[i];
      queue[i] = queue[j];
      queue[j] = tmp;
    }
    return queue;
  }

  function startWave(n) {
    state.wave = n;
    state.spawnQueue = buildWave(n);
    state.waveState = 'intro';
    state.waveTimer = WAVE.introSeconds;
    state.spawnTimer = 0.4;
  }

  function spawnPoint() {
    // An edge point at least 320 px from the ship, so nothing appears on top of the player.
    for (let tries = 0; tries < 12; tries += 1) {
      const edge = Math.floor(random() * 4);
      let x = 0;
      let y = 0;
      if (edge === 0) { x = random() * FIELD.width; y = -30; }
      else if (edge === 1) { x = FIELD.width + 30; y = random() * FIELD.height; }
      else if (edge === 2) { x = random() * FIELD.width; y = FIELD.height + 30; }
      else { x = -30; y = random() * FIELD.height; }
      if (distanceSquared(x, y, player.x, player.y) > 320 * 320) return { x, y };
    }
    return { x: FIELD.width / 2, y: -30 };
  }

  function spawnEnemy(kind) {
    const e = free(enemies);
    if (!e) return;
    const def = ENEMY[kind];
    const point = spawnPoint();
    e.active = true;
    e.kind = kind;
    e.x = point.x;
    e.y = point.y;
    e.hp = def.hp;
    e.radius = def.radius;
    e.angle = random() * Math.PI * 2;
    e.spin = range(random, -2, 2);
    e.fireTimer = range(random, 1, def.fireInterval || 2);
    e.seed = random() * Math.PI * 2;
    if (kind === 'shard' || kind === 'shardMini') {
      const a = Math.atan2(player.y - point.y, player.x - point.x) + range(random, -0.5, 0.5);
      const speed = def.speed * range(random, 0.85, 1.2);
      e.vx = Math.cos(a) * speed;
      e.vy = Math.sin(a) * speed;
    } else {
      e.vx = 0;
      e.vy = 0;
    }
  }

  function dropScrap(x, y, count) {
    for (let i = 0; i < count; i += 1) {
      const s = free(scraps);
      if (!s) return;
      const angle = random() * Math.PI * 2;
      const speed = range(random, 40, 130);
      s.active = true;
      s.x = x;
      s.y = y;
      s.vx = Math.cos(angle) * speed;
      s.vy = Math.sin(angle) * speed;
      s.life = 9;
    }
  }

  function dropPowerup(x, y) {
    const p = free(powerups);
    if (!p) return;
    p.active = true;
    p.kind = pick(random, POWERUP.kinds);
    p.x = x;
    p.y = y;
    p.vx = range(random, -30, 30);
    p.vy = range(random, -30, 30);
    p.life = 10;
  }

  function addScore(points) {
    state.score += points;
    if (state.score >= state.nextExtraLifeAt) {
      state.nextExtraLifeAt += EXTRA_LIFE_EVERY;
      if (state.lives < MAX_LIVES) {
        state.lives += 1;
        floater(player.x, player.y - 30, 'EXTRA SHIP!', '#7CFC98');
        return EVENT_EXTRA_LIFE;
      }
    }
    return 0;
  }

  function killEnemy(e) {
    e.active = false;
    state.kills += 1;
    const def = ENEMY[e.kind];
    burst(e.x, e.y, def.color, e.kind === 'shard' ? 22 : 14, 260);
    let events = EVENT_KILL;
    events |= addScore(def.points * state.multiplier);
    floater(e.x, e.y, `+${def.points * state.multiplier}`, '#eef2ff');
    if (e.kind === 'shard') {
      dropScrap(e.x, e.y, 2);
      // Big shards split into two minis from wave 3 on: the field gets busier, not emptier.
      if (state.wave >= 3) {
        for (let i = 0; i < 2; i += 1) {
          const mini = free(enemies);
          if (!mini) break;
          const a = random() * Math.PI * 2;
          mini.active = true;
          mini.kind = 'shardMini';
          mini.x = e.x;
          mini.y = e.y;
          mini.hp = 1;
          mini.radius = ENEMY.shardMini.radius;
          mini.angle = random() * Math.PI * 2;
          mini.spin = range(random, -4, 4);
          mini.fireTimer = 0;
          mini.seed = random() * Math.PI * 2;
          mini.vx = Math.cos(a) * ENEMY.shardMini.speed;
          mini.vy = Math.sin(a) * ENEMY.shardMini.speed;
        }
      }
    } else if (e.kind === 'stinger') {
      dropScrap(e.x, e.y, 2);
    } else if (e.kind === 'spitter') {
      dropScrap(e.x, e.y, 3);
    }
    if (random() < POWERUP.dropChance) dropPowerup(e.x, e.y);
    return events;
  }

  function fireBullet(angle) {
    const b = free(bullets);
    if (!b) return;
    b.active = true;
    b.x = player.x + Math.cos(angle) * (player.radius + 6);
    b.y = player.y + Math.sin(angle) * (player.radius + 6);
    b.vx = Math.cos(angle) * PLAYER.bulletSpeed + player.vx * 0.4;
    b.vy = Math.sin(angle) * PLAYER.bulletSpeed + player.vy * 0.4;
    b.life = PLAYER.bulletLife;
  }

  function hurtPlayer() {
    if (player.shield) {
      player.shield = false;
      player.invulnerable = 1.2;
      burst(player.x, player.y, '#7CFC98', 18, 240);
      return EVENT_SHIELD_BLOCK;
    }
    state.lives -= 1;
    state.combo = 0;
    state.multiplier = 1;
    state.comboTimer = 0;
    player.invulnerable = PLAYER.invulnerable;
    state.shake = 0.35;
    burst(player.x, player.y, '#ff4d6d', 26, 320);
    // A hit clears nearby enemy fire: every death has a visible, fair cause.
    for (const b of enemyBullets) {
      if (b.active && distanceSquared(b.x, b.y, player.x, player.y) < 260 * 260) b.active = false;
    }
    if (state.lives <= 0) {
      player.alive = false;
      burst(player.x, player.y, '#37f5d3', 40, 380);
      return EVENT_HIT | EVENT_OVER;
    }
    return EVENT_HIT;
  }

  /**
   * One fixed step. `input` is { move: {x, y}, aim: {x, y}, firing: boolean }.
   * With `harmless` set (the title screen's backdrop) the world drifts but nothing
   * scores and the ship cannot be hurt.
   */
  function step(dt, input, harmless) {
    let events = 0;
    state.time += dt;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);
    if (!harmless) state.elapsed += dt;

    // Combo: pickups within the window raise the multiplier; a hit resets it.
    if (state.comboTimer > 0) {
      state.comboTimer -= dt;
      if (state.comboTimer <= 0) {
        state.combo = 0;
        state.multiplier = 1;
      }
    }

    // --- waves ---
    if (!harmless) {
      if (state.waveState === 'intro') {
        state.waveTimer -= dt;
        if (state.waveTimer <= 0) state.waveState = 'active';
      } else if (state.waveState === 'active') {
        if (state.spawnQueue.length > 0 && aliveCount(enemies) < WAVE.maxAlive) {
          state.spawnTimer -= dt;
          if (state.spawnTimer <= 0) {
            spawnEnemy(state.spawnQueue.shift());
            const interval = Math.max(WAVE.minSpawnInterval, WAVE.spawnInterval * Math.pow(WAVE.spawnIntervalScale, state.wave - 1));
            state.spawnTimer = interval * range(random, 0.7, 1.3);
          }
        } else if (state.spawnQueue.length === 0 && aliveCount(enemies) === 0) {
          state.waveState = 'clear';
          state.waveTimer = WAVE.clearSeconds;
          const bonus = 100 * state.wave;
          events |= EVENT_WAVE_CLEAR;
          events |= addScore(bonus);
          floater(FIELD.width / 2, FIELD.height / 2 - 60, `WAVE ${state.wave} CLEAR  +${bonus}`, '#ffd23f');
        }
      } else if (state.waveState === 'clear') {
        state.waveTimer -= dt;
        if (state.waveTimer <= 0) startWave(state.wave + 1);
      }
    }

    // --- player ---
    if (player.alive && !harmless) {
      const move = input.move;
      const length = Math.hypot(move.x, move.y);
      if (length > 0) {
        const nx = move.x / Math.max(1, length);
        const ny = move.y / Math.max(1, length);
        player.vx += nx * PLAYER.accel * dt;
        player.vy += ny * PLAYER.accel * dt;
      }
      const damp = Math.pow(PLAYER.drag, dt * 60);
      player.vx *= damp;
      player.vy *= damp;
      const speed = Math.hypot(player.vx, player.vy);
      if (speed > PLAYER.maxSpeed) {
        player.vx = (player.vx / speed) * PLAYER.maxSpeed;
        player.vy = (player.vy / speed) * PLAYER.maxSpeed;
      }
      player.x += player.vx * dt;
      player.y += player.vy * dt;
      // The arena wraps: flying off one edge returns on the other.
      if (player.x < -player.radius) player.x = FIELD.width + player.radius;
      else if (player.x > FIELD.width + player.radius) player.x = -player.radius;
      if (player.y < -player.radius) player.y = FIELD.height + player.radius;
      else if (player.y > FIELD.height + player.radius) player.y = -player.radius;

      player.angle = Math.atan2(input.aim.y - player.y, input.aim.x - player.x);
      if (player.invulnerable > 0) player.invulnerable = Math.max(0, player.invulnerable - dt);
      if (player.spreadTimer > 0) player.spreadTimer = Math.max(0, player.spreadTimer - dt);
      if (player.overdriveTimer > 0) player.overdriveTimer = Math.max(0, player.overdriveTimer - dt);

      player.fireTimer -= dt;
      if (input.firing && player.fireTimer <= 0) {
        const interval = player.overdriveTimer > 0 ? PLAYER.overdriveInterval : PLAYER.fireInterval;
        player.fireTimer = interval;
        if (player.spreadTimer > 0) {
          fireBullet(player.angle - 0.17);
          fireBullet(player.angle);
          fireBullet(player.angle + 0.17);
        } else {
          fireBullet(player.angle);
        }
        events |= EVENT_SHOOT;
      }
    }

    // --- bullets ---
    for (const b of bullets) {
      if (!b.active) continue;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < -20 || b.x > FIELD.width + 20 || b.y < -20 || b.y > FIELD.height + 20) b.active = false;
    }
    for (const b of enemyBullets) {
      if (!b.active) continue;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < -20 || b.x > FIELD.width + 20 || b.y < -20 || b.y > FIELD.height + 20) b.active = false;
    }

    // --- enemies ---
    for (const e of enemies) {
      if (!e.active) continue;
      e.angle += e.spin * dt;
      if (e.kind === 'stinger' && player.alive && !harmless) {
        const dx = player.x - e.x;
        const dy = player.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        e.vx += (dx / d) * ENEMY.stinger.accel * dt;
        e.vy += (dy / d) * ENEMY.stinger.accel * dt;
        const speed = Math.hypot(e.vx, e.vy);
        const cap = ENEMY.stinger.speed * (1 + 0.05 * (state.wave - 1));
        if (speed > cap) {
          e.vx = (e.vx / speed) * cap;
          e.vy = (e.vy / speed) * cap;
        }
      } else if (e.kind === 'spitter' && player.alive && !harmless) {
        // Keep a firing distance: drift toward a 260 px ring around the ship, strafing.
        const dx = player.x - e.x;
        const dy = player.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        const want = d > 300 ? 1 : d < 220 ? -1 : 0;
        e.vx += (dx / d) * want * 260 * dt + Math.cos(state.time * 1.3 + e.seed) * 90 * dt;
        e.vy += (dy / d) * want * 260 * dt + Math.sin(state.time * 1.3 + e.seed) * 90 * dt;
        const speed = Math.hypot(e.vx, e.vy);
        if (speed > ENEMY.spitter.speed) {
          e.vx = (e.vx / speed) * ENEMY.spitter.speed;
          e.vy = (e.vy / speed) * ENEMY.spitter.speed;
        }
        e.fireTimer -= dt;
        if (e.fireTimer <= 0 && d < 520) {
          e.fireTimer = ENEMY.spitter.fireInterval * range(random, 0.85, 1.2);
          const orb = free(enemyBullets);
          if (orb) {
            orb.active = true;
            orb.x = e.x;
            orb.y = e.y;
            orb.vx = (dx / d) * ENEMY.spitter.orbSpeed;
            orb.vy = (dy / d) * ENEMY.spitter.orbSpeed;
            orb.life = 4;
          }
        }
      }
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      // Drifters wrap the arena; hunters bounce off the walls instead of leaving.
      if (e.kind === 'shard' || e.kind === 'shardMini') {
        if (e.x < -40) e.x = FIELD.width + 40;
        else if (e.x > FIELD.width + 40) e.x = -40;
        if (e.y < -40) e.y = FIELD.height + 40;
        else if (e.y > FIELD.height + 40) e.y = -40;
      } else {
        if (e.x < e.radius) { e.x = e.radius; e.vx = Math.abs(e.vx); }
        else if (e.x > FIELD.width - e.radius) { e.x = FIELD.width - e.radius; e.vx = -Math.abs(e.vx); }
        if (e.y < e.radius) { e.y = e.radius; e.vy = Math.abs(e.vy); }
        else if (e.y > FIELD.height - e.radius) { e.y = FIELD.height - e.radius; e.vy = -Math.abs(e.vy); }
      }
    }

    // --- bullet vs enemy ---
    for (const b of bullets) {
      if (!b.active) continue;
      for (const e of enemies) {
        if (!e.active) continue;
        const rr = e.radius + 5;
        if (distanceSquared(b.x, b.y, e.x, e.y) < rr * rr) {
          b.active = false;
          e.hp -= 1;
          burst(b.x, b.y, '#aefcff', 4, 140);
          if (e.hp <= 0) events |= killEnemy(e);
          break;
        }
      }
    }

    // --- scrap drift, magnet and pickup ---
    for (const s of scraps) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) { s.active = false; continue; }
      if (player.alive && !harmless) {
        const d2 = distanceSquared(s.x, s.y, player.x, player.y);
        if (d2 < SCRAP.magnetRadius * SCRAP.magnetRadius) {
          const d = Math.sqrt(d2) || 1;
          const pull = 900 * (1 - d / SCRAP.magnetRadius) + 200;
          s.vx += ((player.x - s.x) / d) * pull * dt;
          s.vy += ((player.y - s.y) / d) * pull * dt;
        }
        if (d2 < SCRAP.pickupRadius * SCRAP.pickupRadius) {
          s.active = false;
          state.scrapCollected += 1;
          state.combo += 1;
          state.comboTimer = SCRAP.comboWindow;
          state.multiplier = Math.min(5, 1 + Math.floor(state.combo / 5));
          events |= EVENT_SCRAP;
          events |= addScore(SCRAP.points);
          burst(s.x, s.y, SCRAP.scrap, 6, 160);
          continue;
        }
      }
      s.vx *= Math.pow(0.4, dt);
      s.vy *= Math.pow(0.4, dt);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.x < 8) { s.x = 8; s.vx = Math.abs(s.vx); }
      else if (s.x > FIELD.width - 8) { s.x = FIELD.width - 8; s.vx = -Math.abs(s.vx); }
      if (s.y < 8) { s.y = 8; s.vy = Math.abs(s.vy); }
      else if (s.y > FIELD.height - 8) { s.y = FIELD.height - 8; s.vy = -Math.abs(s.vy); }
    }

    // --- power-ups ---
    for (const p of powerups) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (player.alive && !harmless && distanceSquared(p.x, p.y, player.x, player.y) < (player.radius + POWERUP.radius) * (player.radius + POWERUP.radius)) {
        p.active = false;
        events |= EVENT_POWERUP;
        if (p.kind === 'spread') {
          player.spreadTimer = POWERUP.spreadSeconds;
          floater(player.x, player.y - 30, 'SPREAD SHOT!', '#ffd23f');
        } else if (p.kind === 'shield') {
          player.shield = true;
          floater(player.x, player.y - 30, 'SHIELD UP!', '#7CFC98');
        } else {
          player.overdriveTimer = POWERUP.overdriveSeconds;
          floater(player.x, player.y - 30, 'OVERDRIVE!', '#ff6b35');
        }
      }
    }

    // --- enemy / orb vs player ---
    if (player.alive && !harmless && player.invulnerable === 0) {
      for (const e of enemies) {
        if (!e.active) continue;
        const rr = e.radius + player.radius - 4;
        if (distanceSquared(e.x, e.y, player.x, player.y) < rr * rr) {
          events |= killEnemy(e);
          events |= hurtPlayer();
          break;
        }
      }
      if (player.alive && player.invulnerable === 0) {
        for (const b of enemyBullets) {
          if (!b.active) continue;
          const rr = 6 + player.radius - 4;
          if (distanceSquared(b.x, b.y, player.x, player.y) < rr * rr) {
            b.active = false;
            events |= hurtPlayer();
            break;
          }
        }
      }
    }

    // --- particles and floaters ---
    for (const p of particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(0.2, dt);
      p.vy *= Math.pow(0.2, dt);
    }
    for (const f of floaters) {
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) f.active = false;
      else f.y -= 34 * dt;
    }

    return events;
  }

  reset();
  return { state, reset, step, startWave, seedAmbient };
}
