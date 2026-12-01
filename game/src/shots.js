// The screenshot scenes behind ?shot=start|play|wave|end. Each one plays the real rules
// forward from a fresh world for a fixed number of steps, steered by a simple autopilot, so
// the frame is what a short game really looks like and the same seed always gives the same
// frame. The autopilot chases the nearest enemy, fires at it, and keeps clear of the rest;
// the end scene's pilot never fires and drifts, so it is caught out, as a hurried player is.

import { FIELD, STEP } from './config.js';
import { EVENT_OVER } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 6;
const PLAY_SECONDS = 30;
const WAVE_LIMIT_SECONDS = 120;
const END_LIMIT_SECONDS = 600;

/** The autopilot's steering: toward the nearest scrap or enemy, away from close threats. */
function autopilot(state, firing) {
  const player = state.player;
  const input = { move: { x: 0, y: 0 }, aim: { x: player.x + 100, y: player.y }, firing };
  let target = null;
  let targetDistance = Infinity;
  for (const s of state.scraps) {
    if (!s.active) continue;
    const d = Math.hypot(s.x - player.x, s.y - player.y);
    if (d < targetDistance) {
      targetDistance = d;
      target = s;
    }
  }
  let enemy = null;
  let enemyDistance = Infinity;
  for (const e of state.enemies) {
    if (!e.active) continue;
    const d = Math.hypot(e.x - player.x, e.y - player.y);
    if (d < enemyDistance) {
      enemyDistance = d;
      enemy = e;
    }
  }
  if (enemy) {
    input.aim = { x: enemy.x, y: enemy.y };
  }
  // Chase scrap when it is close, otherwise close on the nearest enemy but keep a little range.
  let tx = player.x;
  let ty = player.y;
  if (target && targetDistance < 320) {
    tx = target.x;
    ty = target.y;
  } else if (enemy) {
    const want = 190;
    const d = enemyDistance || 1;
    const nx = (player.x - enemy.x) / d;
    const ny = (player.y - enemy.y) / d;
    tx = enemy.x + nx * want;
    ty = enemy.y + ny * want;
  }
  let mx = tx - player.x;
  let my = ty - player.y;
  // Flee anything about to touch the ship.
  for (const e of state.enemies) {
    if (!e.active) continue;
    const dx = player.x - e.x;
    const dy = player.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < 110) {
      mx += (dx / d) * (110 - d) * 3;
      my += (dy / d) * (110 - d) * 3;
    }
  }
  for (const b of state.enemyBullets) {
    if (!b.active) continue;
    const dx = player.x - b.x;
    const dy = player.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < 90) {
      mx += (dx / d) * (90 - d) * 3;
      my += (dy / d) * (90 - d) * 3;
    }
  }
  const length = Math.hypot(mx, my) || 1;
  input.move = { x: mx / length, y: my / length };
  return input;
}

function countAlive(pool) {
  let n = 0;
  for (const item of pool) if (item.active) n += 1;
  return n;
}

/**
 * Set `world` to the named scene (start, play, wave or end; any other name is start) and
 * return the screen to draw over it and the best score to show.
 */
export function stageShot(name, world) {
  world.reset();
  if (name === 'start') {
    world.seedAmbient(10);
    for (let i = 0; i < START_SECONDS / STEP; i += 1) {
      world.step(STEP, { move: { x: 0, y: 0 }, aim: { x: FIELD.width / 2, y: 100 }, firing: false }, true);
    }
    return { screen: SCREEN_TITLE, best: 0 };
  }
  if (name === 'play') {
    // Play until the field is busy: points on the board and a few enemies alive.
    const limit = Math.round(PLAY_SECONDS / STEP);
    for (let i = 0; i < limit; i += 1) {
      const events = world.step(STEP, autopilot(world.state, true), false);
      if (events & EVENT_OVER) break;
      if (world.state.score > 0 && world.state.waveState === 'active' && countAlive(world.state.enemies) >= 3) break;
    }
    return { screen: SCREEN_PLAY, best: world.state.score };
  }
  if (name === 'wave') {
    // Play into wave 2 until its field is busy: the wave number, the ship and a crowd
    // of enemies in one frame.
    const limit = Math.round(WAVE_LIMIT_SECONDS / STEP);
    for (let i = 0; i < limit; i += 1) {
      const events = world.step(STEP, autopilot(world.state, true), false);
      if (events & EVENT_OVER) break;
      if (world.state.wave >= 2 && world.state.waveState === 'active' && countAlive(world.state.enemies) >= 4) break;
    }
    return { screen: SCREEN_PLAY, best: world.state.score };
  }
  // end: a passive pilot that never fires, so the field overwhelms it.
  const limit = Math.round(END_LIMIT_SECONDS / STEP);
  for (let i = 0; i < limit; i += 1) {
    const events = world.step(STEP, { move: { x: 0.2, y: 0.1 }, aim: { x: FIELD.width / 2, y: 100 }, firing: false }, false);
    if (events & EVENT_OVER) break;
  }
  return { screen: SCREEN_OVER, best: world.state.score };
}
