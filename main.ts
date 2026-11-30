// Token Radar: the entrypoint.
//
// Reads the sealed DefiLlama snapshot, scores every protocol with the
// market-calibrated model in lib/model.ts, and writes the graded outputs:
//   board.json    the ranked board (the watchlist, then the early ones)
//   data.js       the same board as a script the dashboard page reads
//   dashboard/    a copy of the dashboard page
//   screenshots/  a copy of the three screenshots
//   dossier.json  the judge's dossier, built from the files above
//
// Run it from the repository root:
//   node main.ts --input <snapshot.json|directory> [--output <dir>]
// The grader runs it with no flags: the snapshot is /input/snapshot.json
// and the outputs go to /output. Locally, MAKEFUN_OUTPUT_DIR overrides
// the output directory, so `MAKEFUN_OUTPUT_DIR=out node main.ts --input
// ../kit/input/snapshot.json` writes everything under out/.
//
// The program is deterministic: the same snapshot in gives the same
// bytes out, so the grader's two runs agree byte for byte.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, boardIssue, buildRadar, dataScript, liveRows, marketMultiple, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const DEFAULT_INPUT = '/input/snapshot.json';
const DEFAULT_OUTPUT = '/output';
const DOSSIER_TEXT_MAX_BYTES = 65536;

function fail(message: string, code: number): never {
  console.error(message);
  process.exit(code);
}

function flagValue(argv: string[], name: string): string | null {
  const at = argv.indexOf(name);
  if (at < 0 || at + 1 >= argv.length) return null;
  return argv[at + 1];
}

function countFiles(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    total += entry.isDirectory() ? countFiles(join(dir, entry.name)) : 1;
  }
  return total;
}

function withTrailingNewline(text: string): string {
  return text.endsWith('\n') ? text : text + '\n';
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('usage: node main.ts [--input <snapshot.json|directory>] [--output <dir>]');
    console.log('  defaults: --input /input/snapshot.json, output /output (or $MAKEFUN_OUTPUT_DIR)');
    return;
  }

  const here = dirname(fileURLToPath(import.meta.url));
  const inputRaw = flagValue(argv, '--input') ?? DEFAULT_INPUT;
  const snapshotPath = existsSync(inputRaw) && statSync(inputRaw).isDirectory()
    ? join(inputRaw, 'snapshot.json')
    : inputRaw;
  if (!existsSync(snapshotPath)) {
    fail(`token radar: no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
  }

  const outputDir = flagValue(argv, '--output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? DEFAULT_OUTPUT;

  let snapshot;
  try {
    snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
  } catch (error) {
    fail(`token radar: cannot read ${snapshotPath}: ${error instanceof Error ? error.message : String(error)}`, 2);
  }

  const { board, radar } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) {
    fail(`token radar: board failed its own check: ${issue}`, 1);
  }

  const calibration = marketMultiple(snapshot, MODEL);
  const live = liveRows(snapshot);
  const early = board.length - snapshot.watchlist.length;
  console.log(`token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${early} early, ${live.length} live set aside)`);
  console.log(`token radar: market multiple ${calibration.multiple} measured from ${calibration.n} live-token protocols`);

  mkdirSync(outputDir, { recursive: true });
  writeFileSync(join(outputDir, 'board.json'), JSON.stringify({ rows: board }) + '\n', 'utf8');
  writeFileSync(join(outputDir, 'data.js'), withTrailingNewline(dataScript(radar)), 'utf8');

  const dashboardDir = join(here, 'dashboard');
  const screenshotsDir = join(here, 'screenshots');
  cpSync(dashboardDir, join(outputDir, 'dashboard'), { recursive: true });
  cpSync(screenshotsDir, join(outputDir, 'screenshots'), { recursive: true });
  const dashboardFiles = countFiles(dashboardDir);
  const screenshotFiles = countFiles(screenshotsDir);

  const dossier = buildDossier(outputDir, { text_max_bytes: DOSSIER_TEXT_MAX_BYTES });
  writeFileSync(join(outputDir, 'dossier.json'), dossier);

  console.log(`token radar: wrote ${join(outputDir, 'board.json')}, ${join(outputDir, 'data.js')}, ${join(outputDir, 'dashboard')} (${dashboardFiles} files), ${join(outputDir, 'screenshots')} (${screenshotFiles} images) and ${join(outputDir, 'dossier.json')}`);
}

main();
