// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical
// area; the renderer scales it to the window, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

export const PLAYER = {
  radius: 16,
  accel: 1500,
  maxSpeed: 430,
  drag: 0.9,
  fireInterval: 0.14,
  overdriveInterval: 0.07,
  bulletSpeed: 760,
  bulletLife: 0.85,
  invulnerable: 2.0,
};

export const LIVES = 3;
export const MAX_LIVES = 5;
export const EXTRA_LIFE_EVERY = 10000;

export const ENEMY = {
  shard: { radius: 22, hp: 1, speed: 95, points: 50, color: '#ff4d6d' },
  shardMini: { radius: 11, hp: 1, speed: 170, points: 25, color: '#ff7a90' },
  stinger: { radius: 15, hp: 2, speed: 235, accel: 420, points: 100, color: '#ff9f1c' },
  spitter: { radius: 18, hp: 3, speed: 120, points: 150, color: '#b388ff', fireInterval: 2.3, orbSpeed: 210 },
};

export const SCRAP = { radius: 8, points: 25, comboWindow: 4, magnetRadius: 130, pickupRadius: 26 };

export const POWERUP = {
  radius: 14,
  dropChance: 0.12,
  kinds: ['spread', 'shield', 'overdrive'],
  spreadSeconds: 12,
  overdriveSeconds: 8,
};

export const WAVE = {
  /** Seconds between the banner and the first spawn of a wave. */
  introSeconds: 2.2,
  /** Seconds of breather after a wave is cleared before the next banner. */
  clearSeconds: 2.6,
  /** Seconds between spawns at wave 1; multiplied down each wave. */
  spawnInterval: 1.15,
  spawnIntervalScale: 0.92,
  minSpawnInterval: 0.32,
  /** At most this many enemies alive at once; the rest wait in the queue. */
  maxAlive: 14,
};

export const PALETTE = {
  backdrop: '#05070f',
  grid: '#121a33',
  star: '#8fa3ff',
  player: '#37f5d3',
  playerCore: '#eafffb',
  bullet: '#aefcff',
  enemyBullet: '#ff5d8f',
  scrap: '#4de3ff',
  spread: '#ffd23f',
  shield: '#7CFC98',
  overdrive: '#ff6b35',
  panel: '#0d1330',
  panelEdge: '#2b3a6e',
  text: '#eef2ff',
  muted: '#93a0c9',
  danger: '#ff4d6d',
  gold: '#ffd23f',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
