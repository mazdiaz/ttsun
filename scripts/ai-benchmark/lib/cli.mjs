import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANDIDATE_MODELS, DEFAULT_OPTIONS, TASKS } from './constants.mjs';
import { runBenchmark } from './benchmark.mjs';
import { BenchmarkError } from './errors.mjs';
import { defaultSleep } from './groq.mjs';
import { redactSecrets } from './redaction.mjs';

const DEFAULT_RESULTS_DIR = fileURLToPath(new URL('../results', import.meta.url));

export const USAGE = `Ttsun AI benchmark (Groq) — standalone, local, sequential

Usage:
  node scripts/ai-benchmark/benchmark.mjs --smoke [--cases 01] [options]
  node scripts/ai-benchmark/benchmark.mjs --full [filters] [options]
  node scripts/ai-benchmark/benchmark.mjs --resume <run-id|latest> [filters] [options]

Modes (choose exactly one):
  --smoke                 One test case (default 01), all 3 models, both tasks = 6 requests
  --full                  All 20 test cases, all 3 models, both tasks = 120 requests
  --resume <id|latest>    Resume an existing run; completed responses are skipped

Selection filters:
  --models <list>         Comma-separated model IDs (smoke requires all 3)
  --cases <list>          Comma-separated IDs or ranges, e.g. 01,03,05-07
  --tasks <list>          explanation,translation

Options:
  --results-dir <path>    Output root (default: scripts/ai-benchmark/results)
  --pacing-ms <n>         Delay between requests (default: ${DEFAULT_OPTIONS.pacingMs})
  --max-retries <n>       Bounded automatic retries per request, 0-10 (default: ${DEFAULT_OPTIONS.maxRetries})
  --retry-base-ms <n>     Exponential backoff base (default: ${DEFAULT_OPTIONS.retryBaseDelayMs})
  --max-retry-delay-ms <n> Maximum automatic retry wait (default: ${DEFAULT_OPTIONS.maxRetryDelayMs})
  --timeout-ms <n>        Per-attempt HTTP timeout (default: ${DEFAULT_OPTIONS.timeoutMs})
  -h, --help              Show this help

Environment:
  GROQ_API_KEY            Required for live requests. Never pass it as a CLI argument.

Examples:
  node scripts/ai-benchmark/benchmark.mjs --smoke
  node scripts/ai-benchmark/benchmark.mjs --full
  node scripts/ai-benchmark/benchmark.mjs --resume latest
  node scripts/ai-benchmark/benchmark.mjs --full --models qwen/qwen3.8-27b --cases 01-03 --tasks explanation
`;

const VALUE_OPTIONS = new Set([
  '--resume',
  '--models',
  '--cases',
  '--tasks',
  '--results-dir',
  '--pacing-ms',
  '--max-retries',
  '--retry-base-ms',
  '--max-retry-delay-ms',
  '--timeout-ms',
]);

const NUMERIC_FLAGS = new Map([
  ['--pacing-ms', { key: 'pacingMs', min: 0, max: Number.MAX_SAFE_INTEGER }],
  ['--max-retries', { key: 'maxRetries', min: 0, max: 10 }],
  ['--retry-base-ms', { key: 'retryBaseDelayMs', min: 0, max: Number.MAX_SAFE_INTEGER }],
  ['--max-retry-delay-ms', { key: 'maxRetryDelayMs', min: 0, max: Number.MAX_SAFE_INTEGER }],
  ['--timeout-ms', { key: 'timeoutMs', min: 1, max: Number.MAX_SAFE_INTEGER }],
]);

function argError(message) {
  return new BenchmarkError('invalid_arguments', message);
}

function splitCommaValues(values) {
  const result = [];
  for (const raw of values) {
    for (const part of String(raw).split(',')) {
      const trimmed = part.trim();
      if (trimmed) result.push(trimmed);
    }
  }
  return result;
}

export function parseCaseTokens(tokens) {
  const result = [];
  for (const token of splitCommaValues(tokens)) {
    let match = /^(\d{1,2})$/.exec(token);
    if (match) {
      const value = Number(match[1]);
      if (value < 1 || value > 99) {
        throw argError(`Invalid test case ID: ${token}`);
      }
      result.push(String(value).padStart(2, '0'));
      continue;
    }
    match = /^(\d{1,2})-(\d{1,2})$/.exec(token);
    if (match) {
      const start = Number(match[1]);
      const end = Number(match[2]);
      if (start < 1 || end < 1 || start > 99 || end > 99 || start > end) {
        throw argError(`Invalid test case range: ${token}`);
      }
      for (let value = start; value <= end; value += 1) {
        result.push(String(value).padStart(2, '0'));
      }
      continue;
    }
    throw argError(`Invalid test case selector "${token}". Use IDs like 01 or ranges like 01-05.`);
  }
  return [...new Set(result)];
}

function parseNonNegativeInteger(flag, value, min, max) {
  if (!/^\d+$/.test(value)) {
    throw argError(`${flag} must be an integer`);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw argError(`${flag} must be between ${min} and ${max}`);
  }
  return number;
}

function sameSet(a, b) {
  return a.length === b.length && a.every((value) => b.includes(value));
}

export function parseCliArgs(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    return { help: true };
  }
  const options = {};
  const modelTokens = [];
  const caseTokens = [];
  const taskTokens = [];
  let smoke = false;
  let full = false;
  let resume = null;

  for (let index = 0; index < argv.length; index += 1) {
    const rawArg = argv[index];
    if (!rawArg.startsWith('-')) {
      throw argError(`Unexpected positional argument: ${rawArg}`);
    }
    let flag = rawArg;
    let inlineValue;
    const equalsIndex = rawArg.indexOf('=');
    if (equalsIndex > 0) {
      flag = rawArg.slice(0, equalsIndex);
      inlineValue = rawArg.slice(equalsIndex + 1);
    }

    if (flag === '--smoke' || flag === '--full') {
      if (inlineValue !== undefined) throw argError(`${flag} does not take a value`);
      if (flag === '--smoke') smoke = true;
      else full = true;
      continue;
    }

    if (!VALUE_OPTIONS.has(flag)) {
      throw argError(`Unknown option: ${flag}`);
    }

    let value = inlineValue;
    if (value === undefined) {
      if (index + 1 >= argv.length) throw argError(`${flag} requires a value`);
      value = argv[index + 1];
      index += 1;
    }
    if (value === '') throw argError(`${flag} requires a non-empty value`);

    if (flag === '--models') {
      modelTokens.push(value);
    } else if (flag === '--cases') {
      caseTokens.push(value);
    } else if (flag === '--tasks') {
      taskTokens.push(value);
    } else if (flag === '--resume') {
      resume = value;
    } else if (flag === '--results-dir') {
      options.resultsDir = value;
    } else if (NUMERIC_FLAGS.has(flag)) {
      const spec = NUMERIC_FLAGS.get(flag);
      options[spec.key] = parseNonNegativeInteger(flag, value, spec.min, spec.max);
    }
  }

  const modeCount = Number(smoke) + Number(full) + Number(resume !== null);
  if (modeCount === 0) {
    throw argError('Choose a mode: --smoke, --full, or --resume <run-id|latest>.');
  }
  if (modeCount > 1) {
    throw argError('Choose only one mode: --smoke, --full, or --resume.');
  }

  if (modelTokens.length > 0) options.models = splitCommaValues(modelTokens);
  if (caseTokens.length > 0) options.caseIds = parseCaseTokens(caseTokens);
  if (taskTokens.length > 0) {
    const tasks = splitCommaValues(taskTokens).map((task) => task.toLowerCase());
    options.tasks = [...new Set(tasks)];
    const unknown = options.tasks.filter((task) => !TASKS.includes(task));
    if (unknown.length > 0) {
      throw argError(`Unknown task(s): ${unknown.join(', ')}. Use: ${TASKS.join(', ')}`);
    }
  }
  if (options.models) {
    for (const model of options.models) {
      if (!CANDIDATE_MODELS.includes(model)) {
        throw argError(`Unknown model: ${model}. Use: ${CANDIDATE_MODELS.join(', ')}`);
      }
    }
    options.models = CANDIDATE_MODELS.filter((model) => options.models.includes(model));
  }

  if (smoke) {
    options.mode = 'smoke';
    if (options.models && !sameSet(options.models, CANDIDATE_MODELS)) {
      throw argError('Smoke mode runs all three candidate models. Use --full for a custom model subset.');
    }
    if (options.tasks && !sameSet(options.tasks, TASKS)) {
      throw argError('Smoke mode runs both tasks. Use --full for a custom task subset.');
    }
    if (options.caseIds && options.caseIds.length !== 1) {
      throw argError('Smoke mode runs exactly one test case. Pass a single case with --cases.');
    }
  } else if (full) {
    options.mode = 'full';
  } else {
    options.mode = 'resume';
    options.resumeTarget = resume;
  }

  return options;
}

export async function runCli(argv, deps = {}) {
  const stdout = deps.stdout ?? ((line) => console.log(line));
  const stderr = deps.stderr ?? ((line) => console.error(line));
  let args;
  try {
    args = parseCliArgs(argv);
  } catch (error) {
    stderr(`Error: ${error.message}`);
    stderr('');
    stderr(USAGE);
    return 2;
  }
  if (args.help) {
    stdout(USAGE);
    return 0;
  }

  const env = deps.env ?? process.env;
  const apiKey = typeof env.GROQ_API_KEY === 'string' ? env.GROQ_API_KEY.trim() : '';
  const resultsDir = args.resultsDir
    ? path.resolve(deps.cwd ?? process.cwd(), args.resultsDir)
    : DEFAULT_RESULTS_DIR;

  let interrupted = false;
  const handleSignals = deps.handleSignals !== false;
  const onSigint = () => {
    if (!interrupted) {
      interrupted = true;
      stderr(
        'Interrupted: finishing the current request, saving results, and stopping. Press Ctrl+C again to exit immediately.',
      );
    } else {
      process.exit(130);
    }
  };
  if (handleSignals) process.on('SIGINT', onSigint);

  try {
    const result = await runBenchmark({
      mode: args.mode,
      resumeTarget: args.resumeTarget,
      resultsDir,
      apiKey,
      models: args.models,
      caseIds: args.caseIds,
      tasks: args.tasks,
      pacingMs: args.pacingMs,
      maxRetries: args.maxRetries,
      retryBaseDelayMs: args.retryBaseDelayMs,
      maxRetryDelayMs: args.maxRetryDelayMs,
      timeoutMs: args.timeoutMs,
      fetchImpl: deps.fetchImpl ?? globalThis.fetch,
      sleep: deps.sleep ?? defaultSleep,
      logger: {
        info: (message) => stdout(message),
        warn: (message) => stderr(`Warning: ${message}`),
        error: (message) => stderr(message),
      },
      shouldStop: () => interrupted,
    });

    const { run, runDir } = result;
    const okCount = run.records.filter((record) => record.status === 'ok').length;
    stdout('');
    stdout(`Run ID: ${run.runId}`);
    stdout(`Results directory: ${runDir}`);
    stdout(
      `Result: ${run.status}${run.stopReason ? ` (${run.stopReason})` : ''}; valid responses ${okCount}/${run.records.length}; planned ${run.plan.length}.`,
    );
    stdout(`Markdown report: ${path.join(runDir, 'report.md')}`);
    stdout(`CSV summary: ${path.join(runDir, 'summary.csv')}`);
    stdout(`Manual evaluation worksheet: ${path.join(runDir, 'manual-evaluation.md')}`);
    stdout(`Machine-readable results: ${path.join(runDir, 'results.json')}`);
    if (run.status === 'completed') return 0;
    return run.stopReason === 'interrupted' ? 130 : 1;
  } catch (error) {
    if (error instanceof BenchmarkError && error.code === 'missing_api_key') {
      stderr('Error: GROQ_API_KEY is not set in this PowerShell session.');
      stderr('Set it securely in the SAME session, then rerun the command:');
      stderr('  PowerShell 7:');
      stderr('    $env:GROQ_API_KEY = Read-Host -MaskInput "Enter Groq API key"');
      stderr('  Windows PowerShell 5.1 (secure fallback):');
      stderr('    $secureKey = Read-Host "Enter Groq API key" -AsSecureString');
      stderr('    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)');
      stderr('    try { $env:GROQ_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr); Remove-Variable secureKey, bstr -ErrorAction SilentlyContinue }');
      stderr('See scripts/ai-benchmark/README.md for full PowerShell instructions.');
      return 1;
    }
    const message = error instanceof Error ? error.message : String(error);
    stderr(`Error: ${redactSecrets(message, apiKey ? [apiKey] : [])}`);
    return 1;
  } finally {
    if (handleSignals) process.removeListener('SIGINT', onSigint);
  }
}
