// Neon Salvage — the hand-in program for the best-arcade-game bounty.
//
// What this does, in one breath: it takes the finished game (the static files
// under game/, a canvas shooter you fly with WASD + mouse, score at the top,
// ships in a corner, wave number, game over with a final score) and the four
// screenshots of it under screenshots/, stages both into the output directory
// the grader reads, and writes dossier.json there with the make.fun library
// (vendor/makefun-game.ts, the kit's copy, untouched).
//
// Run it with Node 22, no flags, no build, no install:
//
//   MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Outside the grader's container MAKEFUN_OUTPUT_DIR stands in for /output;
// inside it, leave the variable unset and the entry lands in /output. The
// run is deterministic: same game/ and screenshots/ in, same dossier.json
// out, byte for byte, every time. If the library refuses the entry it says
// so on stderr and this program exits 1, after printing its own audit of
// every cap the entry breaks, so the reason is visible before submitting.

import {
  closeSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  INDEX_HTML_MAX_BYTES,
  type DossierCaps,
} from './vendor/makefun-game.ts';

// The game this hands in, and where it lives.
const GAME_TITLE = 'Neon Salvage';
const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps, taken from the bounty gate: the text budget shapes the
// dossier's bytes, the rest refuse an entry the scorer would refuse — more
// than 4 screenshots or one over 256 KiB, more than 993 entries or 48 MiB
// under game/, a path under game/ over 1000 bytes.
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/** A human-readable count, so the audit reads like a sentence. */
function counted(n: number): string {
  return n.toLocaleString('en-US');
}

/** Whether a path is a plain directory (a missing path or anything else: no). */
function isPlainDir(path: string): boolean {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Stage one tree (game/ or screenshots/) from the repo into the output dir,
 * replacing whatever an earlier run left there so stale files can never
 * sneak into the entry.
 */
function stageTree(name: 'game' | 'screenshots'): void {
  const from = join(repoRoot, name);
  const to = join(outputDir, name);
  if (!existsSync(from)) throw new Error(`${GAME_TITLE}: ${name}/ is missing from the repository`);
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
}

/** Read a directory's entries, or note that it cannot be read. */
function readDir(path: string, shown: string, problems: string[]): { name: string; isDir: boolean }[] {
  let entries;
  try {
    entries = readdirSync(path, { withFileTypes: true });
  } catch {
    problems.push(`${shown} cannot be read`);
    return [];
  }
  return entries.map((e) => ({ name: e.name, isDir: e.isDirectory() }));
}

/**
 * Walk game/ the way the library does and collect every problem with it:
 * a missing tree, a symlink or special file, a count or byte total past its
 * cap, a path too long, a missing or oversized index.html. Returns [] when
 * the tree is clean. This only explains a refusal — buildDossier decides.
 */
function auditGameTree(dir: string): string[] {
  const problems: string[] = [];
  const treeRoot = join(dir, 'game');
  const maxEntries = CAPS.game_max_files ?? Infinity;
  const maxBytes = CAPS.game_max_bytes ?? Infinity;
  const maxPath = CAPS.game_path_max_bytes ?? GAME_PATH_MAX_BYTES;
  if (!isPlainDir(treeRoot)) {
    problems.push('game/ is missing or not a directory (it holds the static files, index.html at its root)');
    return problems;
  }
  let entries = 0;
  let totalBytes = 0;
  let indexBytes: number | null = null;
  let indexIsDir = false;
  const overlong: string[] = [];
  const walk = (rel: string): void => {
    const at = rel === '' ? treeRoot : join(treeRoot, rel);
    for (const entry of readDir(at, rel === '' ? 'game/' : `game/${rel}/`, problems)) {
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (Buffer.byteLength(path) > maxPath) overlong.push(path);
      entries++;
      let stat;
      try {
        stat = lstatSync(join(treeRoot, path));
      } catch {
        problems.push(`game/${path} cannot be read`);
        continue;
      }
      if (stat.isDirectory()) {
        if (path === 'index.html') indexIsDir = true;
        walk(path);
      } else if (stat.isFile()) {
        totalBytes += stat.size;
        if (path === 'index.html') indexBytes = stat.size;
      } else {
        problems.push(`game/${path} is a symbolic link or special file (game/ holds plain files and directories only)`);
      }
    }
  };
  walk('');
  for (const path of overlong.slice(0, 5)) {
    problems.push(`game/${path} is a path of ${counted(Buffer.byteLength(path))} bytes (max ${counted(maxPath)})`);
  }
  if (overlong.length > 5) problems.push(`... and ${counted(overlong.length - 5)} more paths under game/ over ${counted(maxPath)} bytes`);
  if (entries > maxEntries) problems.push(`game/ holds ${counted(entries)} files and directories (max ${counted(maxEntries)})`);
  if (totalBytes > maxBytes) problems.push(`game/'s files come to ${counted(totalBytes)} bytes (max ${counted(maxBytes)})`);
  if (indexIsDir) problems.push('game/index.html is a directory, not the page');
  else if (indexBytes === null) problems.push('game/index.html is missing (the page a browser opens, at game/\'s root)');
  else if (indexBytes > INDEX_HTML_MAX_BYTES) problems.push(`game/index.html is ${counted(indexBytes)} bytes (max ${counted(INDEX_HTML_MAX_BYTES)})`);
  return problems;
}

/** The first 8 bytes of a file, or null when it cannot be opened. */
function headBytes(path: string): Buffer | null {
  let fd: number;
  try {
    fd = openSync(path, 'r');
  } catch {
    return null;
  }
  const head = Buffer.alloc(8);
  try {
    readSync(fd, head, 0, 8, 0);
  } finally {
    closeSync(fd);
  }
  return head;
}

/**
 * Every problem with screenshots/: none at all, too many, a bad name, one
 * over the byte cap, or one that is neither PNG nor JPEG. The first by name
 * is the cover, so the order here is name order, like the library's.
 */
function auditScreenshots(dir: string): string[] {
  const problems: string[] = [];
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(CAPS.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(CAPS.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isPlainDir(shotsDir)) {
    problems.push('screenshots/ is missing or not a directory (it holds the PNG or JPEG screenshots, the first by name the cover)');
    return problems;
  }
  const names = readDir(shotsDir, 'screenshots/', problems)
    .filter((e) => !e.isDir && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();
  if (names.length === 0) problems.push('screenshots/ holds no image (the first by name is the cover)');
  if (names.length > maxShots) {
    problems.push(`screenshots/ has ${counted(names.length)} files (max ${counted(maxShots)}): ${names.join(', ')}`);
  }
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const name of names) {
    const path = join(shotsDir, name);
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
      problems.push(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
    }
    let size = 0;
    try {
      size = lstatSync(path).size;
    } catch {
      problems.push(`screenshots/${name} cannot be read`);
      continue;
    }
    if (size > maxShotBytes) problems.push(`screenshots/${name} is ${counted(size)} bytes (max ${counted(maxShotBytes)})`);
    const head = headBytes(path);
    const isPng = head !== null && head.equals(pngMagic);
    const isJpeg = head !== null && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (!isPng && !isJpeg) problems.push(`screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images)`);
  }
  return problems;
}

/** Hand the entry in: stage the trees, write the dossier, report the result. */
function handIn(): void {
  mkdirSync(outputDir, { recursive: true });
  stageTree('game');
  stageTree('screenshots');
  let dossier: Uint8Array;
  try {
    dossier = buildDossier(outputDir, CAPS);
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    const problems = [...auditGameTree(outputDir), ...auditScreenshots(outputDir)];
    const lines =
      problems.length === 0
        ? [`${GAME_TITLE}: no dossier.json written: ${err.message}`]
        : [
            `${GAME_TITLE}: no dossier.json written: the entry breaks ${problems.length === 1 ? '1 rule' : `${problems.length} rules`}:`,
            ...problems.map((p) => `  - ${p}`),
            `(the library stopped at the first it met: ${err.message})`,
          ];
    console.error(lines.join('\n'));
    process.exitCode = 1;
    return;
  }
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(
    `${GAME_TITLE}: handed in ${counted(dossier.length)} bytes of dossier.json ` +
      `(game/ + 4 screenshots staged in ${outputDir})`,
  );
}

handIn();
