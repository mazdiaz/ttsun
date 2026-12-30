import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BENCHMARK_SCHEMA_VERSION } from './constants.mjs';
import { BenchmarkError } from './errors.mjs';

export const RESULTS_FILENAME = 'results.json';
export const REPORT_FILENAME = 'report.md';
export const CSV_FILENAME = 'summary.csv';
export const WORKSHEET_FILENAME = 'manual-evaluation.md';

export function assertSafeRunId(runId) {
  if (
    typeof runId !== 'string' ||
    runId.length === 0 ||
    runId === '.' ||
    runId === '..' ||
    !/^[A-Za-z0-9._-]+$/.test(runId)
  ) {
    throw new BenchmarkError('invalid_run_id', `Invalid run ID: ${String(runId)}`);
  }
  return runId;
}

export function runDirectory(resultsDir, runId) {
  return path.join(path.resolve(resultsDir), assertSafeRunId(runId));
}

export async function writeTextAtomic(filePath, text) {
  const directory = path.dirname(filePath);
  await mkdir(directory, { recursive: true });
  const tempPath = path.join(
    directory,
    `.${path.basename(filePath)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`,
  );
  await writeFile(tempPath, text, 'utf8');
  try {
    await rename(tempPath, filePath);
  } catch (error) {
    // Windows can transiently reject replacing an open file. Fall back to
    // remove-and-rename while still cleaning up the temporary file.
    if (process.platform === 'win32' && (error.code === 'EPERM' || error.code === 'EACCES')) {
      await rm(filePath, { force: true });
      await rename(tempPath, filePath);
    } else {
      await rm(tempPath, { force: true });
      throw error;
    }
  }
}

export async function saveRun(resultsDir, run) {
  const directory = runDirectory(resultsDir, run.runId);
  await writeTextAtomic(path.join(directory, RESULTS_FILENAME), `${JSON.stringify(run, null, 2)}\n`);
  return directory;
}

export async function loadRun(resultsDir, runId) {
  const directory = runDirectory(resultsDir, runId);
  const filePath = path.join(directory, RESULTS_FILENAME);
  let text;
  try {
    text = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new BenchmarkError('run_not_found', `No benchmark run found for "${runId}" in ${path.resolve(resultsDir)}`);
    }
    throw error;
  }
  let run;
  try {
    run = JSON.parse(text.replace(/^\uFEFF/u, ''));
  } catch (error) {
    throw new BenchmarkError('invalid_run_file', `Could not parse ${filePath}: ${error.message}`);
  }
  validateRunShape(run, filePath);
  return run;
}

export function validateRunShape(run, source = 'results.json') {
  const problems = [];
  if (!run || typeof run !== 'object' || Array.isArray(run)) problems.push('run must be an object');
  if (run?.schemaVersion !== BENCHMARK_SCHEMA_VERSION) {
    problems.push(`unsupported schemaVersion (expected ${BENCHMARK_SCHEMA_VERSION})`);
  }
  if (typeof run?.runId !== 'string' || !run.runId) problems.push('runId is missing');
  if (!Array.isArray(run?.plan)) problems.push('plan must be an array');
  if (!Array.isArray(run?.records)) problems.push('records must be an array');
  if (!run?.options || typeof run.options !== 'object') problems.push('options are missing');
  if (!run?.modelConfigs || typeof run.modelConfigs !== 'object') problems.push('modelConfigs are missing');
  if (!run?.prompts || typeof run.prompts !== 'object') problems.push('prompts are missing');
  if (problems.length > 0) {
    throw new BenchmarkError('invalid_run_file', `Invalid run file ${source}: ${problems.join('; ')}`);
  }
  return run;
}

export async function resolveResumeRunId(resultsDir, target) {
  if (typeof target !== 'string' || target.length === 0) {
    throw new BenchmarkError('invalid_resume_target', '--resume requires a run ID or "latest"');
  }
  if (target !== 'latest') return assertSafeRunId(target);

  const root = path.resolve(resultsDir);
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new BenchmarkError('run_not_found', `No benchmark results directory exists at ${root}`);
    }
    throw error;
  }

  let best = null;
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      const run = await loadRun(root, entry.name);
      const time = Date.parse(run.updatedAt ?? run.createdAt ?? '') || 0;
      if (!best || time > best.time) best = { runId: run.runId, time };
    } catch {
      // Ignore unrelated or unreadable directories while looking for the
      // most recently updated valid run.
    }
  }
  if (!best) {
    throw new BenchmarkError('run_not_found', `No valid benchmark runs found in ${root}`);
  }
  return best.runId;
}

export async function writeReportFiles(runDir, files) {
  await writeTextAtomic(path.join(runDir, REPORT_FILENAME), files.report);
  await writeTextAtomic(path.join(runDir, CSV_FILENAME), files.csv);
  await writeTextAtomic(path.join(runDir, WORKSHEET_FILENAME), files.worksheet);
}
