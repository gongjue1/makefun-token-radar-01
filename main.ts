// Launch Radar entry program (token-radar-01, model orbit-2).
//
// Reads the sealed snapshot, scores every own-product pre-token protocol
// with lib/model.ts, and writes the deliverables into the output directory:
//   board.json    the ranked board, {"rows":[...]}
//   data.js       the dashboard's dataset (window.RADAR), same rows as the board
//   dashboard/    a copy of this repository's static dashboard
//   screenshots/  a copy of this repository's screenshots, when present
//   dossier.json  buildDossier output over the copied dashboard + screenshots
//
// The program is deterministic: no clock, no randomness, no network, Node 22
// standard library only, so two runs over the same snapshot write the same
// bytes. The dossier is written only when screenshots exist to cover it;
// phase 2 of this entry ships without screenshots, so a local run reports
// the dossier as pending instead of failing, and the phase-3 run that adds
// screenshots produces it through the exact same code path.
//
// Usage:
//   node main.ts                                  (grader: /input, /output)
//   node main.ts --input <snapshot.json|dir> --output <dir>
//   MAKEFUN_OUTPUT_DIR=<dir> node main.ts --input ../input/snapshot.json

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;

function argValue(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  const at = args.indexOf('--' + name);
  if (at >= 0 && at + 1 < args.length) return args[at + 1]!;
  const eq = args.find((a) => a.startsWith('--' + name + '='));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

function resolveInput(raw: string): string {
  return raw.endsWith('.json') ? raw : join(raw, 'snapshot.json');
}

/** Copy a flat directory of regular files, skipping dotfiles; returns the names copied, sorted. */
function copyFlat(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    if (!statSync(src).isFile()) continue;
    copyFileSync(src, join(to, name));
    names.push(name);
  }
  return names;
}

function main(): number {
  const inputFile = resolveInput(argValue('input', '/input'));
  if (!existsSync(inputFile)) {
    process.stderr.write('launch-radar: no snapshot at ' + inputFile + '\n');
    return 2;
  }
  const outDir = argValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

  const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
  const { board, radar } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) {
    process.stderr.write('launch-radar: board refused by local gate check: ' + issue + '\n');
    return 1;
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'board.json'), JSON.stringify({ rows: board }) + '\n');
  writeFileSync(join(outDir, 'data.js'), dataScript(radar));

  const dashFiles = copyFlat(join(ROOT, 'dashboard'), join(outDir, 'dashboard'));
  if (!dashFiles.includes('index.html')) {
    process.stderr.write('launch-radar: dashboard/ holds no index.html to copy\n');
    return 1;
  }
  const shots = copyFlat(join(ROOT, 'screenshots'), join(outDir, 'screenshots'));

  let dossierNote: string;
  if (shots.length >= 1) {
    const dossier = buildDossier(outDir, {
      text_max_bytes: TEXT_MAX_BYTES,
      screenshots: { max: 4, max_bytes: 524_288 },
      dashboard: { max_files: 400, max_bytes: 4_194_304 },
    });
    writeFileSync(join(outDir, 'dossier.json'), dossier);
    dossierNote = 'dossier.json written (' + shots.length + ' screenshots)';
  } else {
    dossierNote = 'dossier.json pending: no screenshots in repository yet';
  }

  process.stdout.write(
    'launch-radar: ' +
      snapshot.protocols.length +
      ' protocols, ' +
      snapshot.watchlist.length +
      ' watchlist, ' +
      board.length +
      ' board rows (' +
      radar.early_size +
      ' early below the floor), ' +
      radar.live_size +
      ' live set aside\n' +
      'launch-radar: wrote board.json, data.js, dashboard/ (' +
      dashFiles.length +
      ' files), screenshots/ (' +
      shots.length +
      ' files); ' +
      dossierNote +
      '\n',
  );
  return 0;
}

process.exit(main());
