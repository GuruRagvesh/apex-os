import { existsSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { canonicalJson } from './canonical';
import { ApprovedMapIndex, loadApprovedMaps, validateApprovedMapTargets } from './maps';
import { runDryRun } from './dry-run';
import { loadManifest, verifyTableFile } from './snapshot-reader';
import { exportSnapshot } from './export-snapshot';
import { buildCandidateMaps, loadTargetCatalogue } from './candidate-maps';

interface Arguments { command: string; snapshot?: string; maps?: string; out?: string; label?: string; catalogue?: string }

function parse(argv: string[]): Arguments {
  const [command, ...rest] = argv;
  if (!['snapshot', 'validate', 'candidate-maps', 'dry-run'].includes(command)) throw new Error('Usage: cli.ts <snapshot|validate|candidate-maps|dry-run> [options]');
  const args: Arguments = { command };
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    const value = rest[index + 1];
    if (!value || !['--snapshot', '--maps', '--out', '--label', '--catalogue'].includes(flag)) throw new Error(`Unknown or incomplete argument: ${flag}`);
    if (flag === '--snapshot') args.snapshot = value;
    if (flag === '--maps') args.maps = value;
    if (flag === '--out') args.out = value;
    if (flag === '--label') args.label = value;
    if (flag === '--catalogue') args.catalogue = value;
  }
  if (command === 'snapshot' && (!args.out || !args.label)) throw new Error('snapshot requires --out and --label');
  if (command !== 'snapshot' && !args.snapshot) throw new Error('--snapshot is required');
  if (command === 'candidate-maps' && (!args.catalogue || !args.out)) throw new Error('candidate-maps requires --catalogue and --out');
  if (command === 'dry-run' && (!args.maps || !args.catalogue || !args.out)) throw new Error('dry-run requires --maps, --catalogue and --out');
  return args;
}

async function main(): Promise<void> {
  const args = parse(process.argv.slice(2));
  if (args.command === 'snapshot') {
    const manifest = await exportSnapshot(resolve(args.out!), args.label!, process.env.SOURCE_CRM_DATABASE_URL ?? '');
    process.stdout.write(`${JSON.stringify({ completed: true, label: manifest.label, snapshotSha256: manifest.snapshotSha256, tableCount: manifest.tables.length })}\n`);
    return;
  }
  const snapshotRoot = resolve(args.snapshot!);
  const manifest = loadManifest(snapshotRoot);
  if (args.command === 'candidate-maps') {
    for (const table of manifest.tables) await verifyTableFile(snapshotRoot, table);
    const output = resolve(args.out!);
    if (existsSync(output)) throw new Error('Refusing to overwrite an existing candidate-map file');
    const candidates = await buildCandidateMaps(snapshotRoot, manifest, loadTargetCatalogue(resolve(args.catalogue!)));
    writeFileSync(output, `${canonicalJson(candidates as never)}\n`, { encoding: 'utf8', flag: 'wx' });
    process.stdout.write(`${JSON.stringify({ completed: true, output, users: candidates.users.length, departments: candidates.departments.length, teams: candidates.teams.length })}\n`);
    return;
  }
  if (args.command === 'validate') {
    for (const table of manifest.tables) await verifyTableFile(snapshotRoot, table);
    process.stdout.write(`${JSON.stringify({ valid: true, label: manifest.label, snapshotSha256: manifest.snapshotSha256, tableCount: manifest.tables.length })}\n`);
    return;
  }
  const output = resolve(args.out!);
  if (existsSync(output)) throw new Error('Refusing to overwrite an existing report');
  const approvedMaps = loadApprovedMaps(resolve(args.maps!), manifest.snapshotSha256);
  validateApprovedMapTargets(approvedMaps, loadTargetCatalogue(resolve(args.catalogue!)));
  const maps = new ApprovedMapIndex(approvedMaps);
  const report = await runDryRun(snapshotRoot, maps);
  writeFileSync(output, `${canonicalJson(report as never)}\n`, { encoding: 'utf8', flag: 'wx' });
  process.stdout.write(`${JSON.stringify({ completed: true, report: output, exceptions: report.exceptions.length, duplicates: report.duplicateCandidates.length })}\n`);
}

void main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'Migration command failed'}\n`);
  process.exitCode = 1;
});
