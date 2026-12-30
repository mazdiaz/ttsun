# Ttsun AI Benchmark (standalone)

Standalone benchmark for comparing Groq-hosted AI models on two Study Mode tasks:

1. Contextual Japanese word explanation.
2. Japanese-to-English sentence translation.

This directory is independent of the Ttsun application. It does not import application code, change reader/Study Mode behavior, or touch Migaku, Jiten, or cloud sync. It uses only Node.js built-ins (native `fetch`, `node:test`, `node:fs`) and adds no dependencies.

The benchmark does not implement Study Mode AI. It produces evidence for choosing a default model and designing the later UI. **Do not declare a linguistic winner automatically**; use the generated manual evaluation worksheet.

## Requirements

- Node.js 24 LTS (repository requirement; `package.json` also allows Node 22.13+).
- Windows PowerShell 7 recommended, or Windows PowerShell 5.1 with the secure fallback below.
- A Groq API key available in the `GROQ_API_KEY` environment variable for live requests.
- No API key is needed for automated tests, and automated tests never call the network.

## Files

```text
scripts/ai-benchmark/
  benchmark.mjs             CLI entry point
  test-cases.json           20 Japanese benchmark cases
  README.md
  lib/                      Request, validation, metrics, reporting and CLI modules
  tests/
    benchmark.test.mjs      Offline automated tests with mocked API responses
  results/                  Generated runs (gitignored, created at runtime)
```

Each run writes to `scripts/ai-benchmark/results/<run-id>/`:

- `results.json` — complete machine-readable run and records
- `report.md` — readable comparison grouped by test case and task
- `summary.csv` — UTF-8 spreadsheet summary (BOM included for Excel)
- `manual-evaluation.md` — manual evaluation rubric, scoring tables, and worksheet

## Windows / PowerShell instructions

### 1. Open the repository

```powershell
Set-Location -LiteralPath 'C:\Users\diazh\OneDrive\文档\Workstation\ttsun'
node --version
pnpm --version
```

`-LiteralPath` handles spaces and non-ASCII characters. Replace the path if your checkout is elsewhere, keeping it in single quotes. No `pnpm install` is required for this benchmark if dependencies are already installed; the benchmark itself has no dependencies.

### 2. Set the API key securely for the current session

PowerShell 7 (recommended; masked input):

```powershell
$env:GROQ_API_KEY = Read-Host -MaskInput "Enter Groq API key"
```

Windows PowerShell 5.1 does not support `-MaskInput`. Secure alternative using `-AsSecureString`:

```powershell
$secureKey = Read-Host "Enter Groq API key" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try {
  $env:GROQ_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  Remove-Variable secureKey, bstr -ErrorAction SilentlyContinue
}
```

Notes:

- Set the key in the **same PowerShell session** in which you run the benchmark. A key set in another session is not inherited.
- The key is read only from `GROQ_API_KEY`. It is never accepted as a command-line argument, never printed, and never written to generated files. Do not paste it into chat, issues, or committed files.
- The environment variable is session-scoped. Clear it when finished with `Remove-Item Env:GROQ_API_KEY` or by closing the terminal.
- If the key is missing, the benchmark exits with instructions and makes no network request.

### 3. Run automated tests (no key, no network)

```powershell
pnpm test:ai-benchmark
```

Equivalent direct command:

```powershell
node --test scripts/ai-benchmark/tests/benchmark.test.mjs
```

All API responses are mocked. Do not run live requests automatically.

### 4. Run the six-request smoke test

```powershell
node scripts/ai-benchmark/benchmark.mjs --smoke
```

Defaults: test case `01` (適当), all three candidate models, both tasks = 6 primary requests. Model availability is checked first through `GET https://api.groq.com/openai/v1/models`. Requests are sequential.

The run ID and report paths are printed at the end and progress is logged without credentials.

### 5. Run the full benchmark

```powershell
node scripts/ai-benchmark/benchmark.mjs --full
```

Defaults: 20 test cases × 3 models × 2 tasks = **120 primary requests**. Default pacing is 1500 ms between requests. The full run is not started by the automated tests or by the smoke test.

Useful filtered examples:

```powershell
# One model, cases 01-03, explanation only
node scripts/ai-benchmark/benchmark.mjs --full --models qwen/qwen3.8-27b --cases 01-03 --tasks explanation

# Custom output directory; quote paths with spaces or non-ASCII characters
node scripts/ai-benchmark/benchmark.mjs --full --results-dir 'C:\Users\diazh\Documents\benchmark results\結果'

# Slower pacing for a tighter free-tier budget
node scripts/ai-benchmark/benchmark.mjs --full --pacing-ms 3000
```

### 6. Resume an interrupted or halted benchmark

If the key is still in the same session, simply resume. If you opened a new terminal, set `GROQ_API_KEY` again first (step 2).

```powershell
# Most recently updated valid run in scripts/ai-benchmark/results
node scripts/ai-benchmark/benchmark.mjs --resume latest

# Or a specific run ID printed by the previous run
node scripts/ai-benchmark/benchmark.mjs --resume 2026-12-17T12-00-00-000Z-full-abc123
```

If the original run used a custom `--results-dir`, pass the same `--results-dir` with `--resume` so the run can be found.

Resume behavior:

- Completed final responses (`status = ok` or `status = invalid_response`) are never requested again.
- Missing requests and earlier API errors (auth, quota, rate limit, network, 5xx, 4xx failures) are retried once per resume attempt.
- Data is saved atomically to `results.json` after every request, so a hard interruption loses at most the in-flight request.
- Pressing `Ctrl+C` once finishes the current request, saves, writes reports, and stops gracefully. Pressing it twice exits immediately; resume later.
- Resume requires the same test-case dataset (checked by hash). If the dataset changed, start a new run.
- Optional `--models`, `--cases`, and `--tasks` filters narrow which planned requests a resume session processes; the rest stay in the run as `not run`.
- If nothing is pending, reports are refreshed without needing an API key or network.

### 7. Locate the generated reports

```powershell
Get-ChildItem -LiteralPath .\scripts\ai-benchmark\results |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 5 Name, LastWriteTime
```

For a run ID printed by the benchmark:

```powershell
$runId = '2026-12-17T12-00-00-000Z-full-abc123'
Get-ChildItem -LiteralPath ".\scripts\ai-benchmark\results\$runId"
```

Open `report.md` for comparison, `manual-evaluation.md` for scoring, `summary.csv` for spreadsheet analysis, and `results.json` for the complete record. The results directory, CSV files, and generated reports are excluded from Git.

## CLI reference

```text
node scripts/ai-benchmark/benchmark.mjs --smoke [--cases 01] [options]
node scripts/ai-benchmark/benchmark.mjs --full [filters] [options]
node scripts/ai-benchmark/benchmark.mjs --resume <run-id|latest> [filters] [options]
```

| Option | Meaning |
|---|---|
| `--smoke` | One test case (default `01`), all three models, both tasks = 6 requests. `--cases` may select one different case; model/task subsets are rejected in smoke mode. |
| `--full` | Defaults to all 20 cases, all three models, both tasks = 120 requests. Filters below are allowed. |
| `--resume <id\|latest>` | Resume an existing run. Mutually exclusive with `--smoke`/`--full`. |
| `--models <list>` | Comma-separated model IDs from the three candidates. |
| `--cases <list>` | Comma-separated two-digit IDs and/or ranges, e.g. `01,03,05-07` or `5`. |
| `--tasks <list>` | `explanation`, `translation` (comma-separated). |
| `--results-dir <path>` | Output root. Defaults to `scripts/ai-benchmark/results` relative to this script, not the current directory. A relative custom path is resolved from the current directory. |
| `--pacing-ms <n>` | Delay between primary requests. Default `1500`. Use `0` only for deliberate no-delay runs. |
| `--max-retries <n>` | Automatic retries per request, `0`–`10`. Default `3` (bounded, so at most 4 attempts). |
| `--retry-base-ms <n>` | Exponential backoff base. Default `2000`. |
| `--max-retry-delay-ms <n>` | Maximum automatic retry wait. Default `60000`. |
| `--timeout-ms <n>` | Per-attempt HTTP timeout. Default `60000`. |
| `-h`, `--help` | Show help. |

Exit codes: `0` completed, `1` halted/error (reports and partial results preserved), `2` invalid CLI arguments, `130` interrupted.

## Candidate models and effective configuration

| Model | Task | Temperature | Max completion tokens | Stream | Response format | Provider-specific parameter |
|---|---|---:|---:|---|---|---|
| `qwen/qwen3.8-27b` | explanation | 0.3 | 1024 | false | `{"type":"json_object"}` | `reasoning_format: "hidden"` |
| `qwen/qwen3.8-27b` | translation | 0.2 | 512 | false | `{"type":"json_object"}` | `reasoning_format: "hidden"` |
| `openai/gpt-oss-120b` | explanation | 0.3 | 1024 | false | `{"type":"json_object"}` | `include_reasoning: false` |
| `openai/gpt-oss-120b` | translation | 0.2 | 512 | false | `{"type":"json_object"}` | `include_reasoning: false` |
| `openai/gpt-oss-20b` | explanation | 0.3 | 1024 | false | `{"type":"json_object"}` | `include_reasoning: false` |
| `openai/gpt-oss-20b` | translation | 0.2 | 512 | false | `{"type":"json_object"}` | `include_reasoning: false` |

Why the provider-specific difference exists:

- All models use JSON object mode plus local strict schema validation, keeping the response-format mode identical across candidates. `json_schema` structured outputs were not applied uniformly because support differs across models. Schema compliance is therefore measured as part of the benchmark.
- Qwen supports `reasoning_format`; `"hidden"` keeps reasoning out of the final content.
- GPT-OSS models do not support `reasoning_format`; `include_reasoning: false` suppresses their separate reasoning field instead. This does not silently change temperature, completion-token limits, or reasoning effort.
- Reasoning content is never used as the final response. Only `choices[0].message.content` is parsed. Reasoning tokens are recorded separately whenever usage exposes `completion_tokens_details.reasoning_tokens`, `output_tokens_details.reasoning_tokens`, or `reasoning_tokens`.
- Model availability is checked against `/models` before any generation request. Parameter compatibility is defined by the documented per-model registry in `lib/constants.mjs`, because `/models` does not advertise per-parameter support. Unknown models or parameters are not auto-substituted; genuine model configuration or availability errors (such as unsupported parameters) are recorded, block further requests for that model, and other models continue. Request-specific JSON generation failures are handled separately as retryable errors.

Comparability note: temperatures, max completion tokens, streaming, JSON mode, prompts, and test inputs are identical. The only per-model difference is how hidden reasoning output is suppressed. GPT-OSS still spends completion-token budget on internal reasoning, so the 512-token translation cap may truncate some responses. That is recorded as `finish_reason = "length"` and `truncated = true`; the configured limit is not silently raised.

## Test dataset

`test-cases.json` contains 20 cases covering polysemy, slang, idioms, grammar, compound verbs, mimetic adverbs, pragmatics, and emotional nuance found in novels and light novels.

Fields per case:

- `id` — stable sequential ID (`01`–`20`)
- `targetWord` — target Japanese word/expression
- `sentence` — original Japanese sentence
- `category` — linguistic category
- `focus` — benchmark focus label
- `evaluationNotes` — reference evaluation guidance for the human evaluator
- `acceptableInterpretations` — acceptable contextual senses (not exhaustive)
- `commonIncorrectInterpretations` — interpretations to watch for
- `referenceTranslations` — one or more acceptable translations (not the only valid translations)

Only `targetWord` (for the explanation task) and `sentence` are sent to a model. Evaluation notes, interpretations, and reference translations are never included in API requests. Dataset validation checks the count, sequential IDs, required fields, non-empty arrays, and target-word presence (allowing ordinary Japanese inflection such as `やり過ごす` → `やり過ごした`).

Prompts are the exact system prompts from the specification and are stored in each run's `results.json` for reproducibility.

## Execution, validation and error handling

- Primary requests are sequential by default. There are no automatic parallel requests.
- Each record contains run ID, timestamp, model, test case ID, task, effective request config, raw final response text, parsed response, JSON validation status and errors, latency (ms), prompt/completion/total tokens, reasoning tokens (or `null`), finish reason, retry count, HTTP status, and error details when applicable.
- Strict response validation:
  - Explanation: JSON object with exactly `meaning`, `usage`, `nuance`; all strings; `meaning` and `usage` non-empty after trimming; `nuance` may be empty.
  - Translation: JSON object with exactly `translation`; non-empty string.
- Latency is measured around the final HTTP attempt (including reading the response body); retry waits are excluded. Token averages use only records where usage was reported. P95 uses nearest-rank.
- Automated retries are bounded (default 3 retries, 4 attempts) and use exponential backoff. `Retry-After` (seconds or HTTP-date) is honored first; otherwise `x-ratelimit-reset-tokens`/`x-ratelimit-reset-requests` are used when present.
- Rate limit `429`: temporary limits retry after the server-directed or backoff delay when within `--max-retry-delay-ms`; daily/monthly quota messages or waits longer than the maximum stop the run instead of retrying. Any final `429` stops the run gracefully with results preserved.
- `HTTP 400` JSON generation failures (`"Failed to generate JSON. Please adjust your prompt..."` or provider code `json_validate_failed`) are request-specific: they retry with the same bounded backoff mechanism, and never block the model. If retries are exhausted, the request is recorded as `api_error` with `code = "json_generation_failed"`, `retryable = true`, and `blockModel = false`; the run continues with subsequent cases. Resume retries that failed request and executes any skipped requests. Existing successful records are preserved.
- `401`/`403` authentication failures stop immediately with no retries. `402` stops with no retries. Other permanent `400`/`404`/`405`/`413`/`415`/`422` errors (for example unsupported parameters or unavailable models) are not retried, block only that model for the session, and allow other models to continue.
- Transient `408`, `425`, `5xx`, network failures, and timeouts retry with backoff; after the retry budget they are recorded as failed and the run can continue.
- Invalid model output (non-JSON, wrong shape, missing content, truncation to invalid JSON) is a completed request: recorded as `invalid_response`, not automatically retried, and counted against JSON validation success.
- API keys, authorization headers, and secrets are never stored in results or printed. Known keys, `gsk_...` tokens, bearer tokens, and authorization values are redacted from error messages before persistence/logging.
- All generated files are written as UTF-8. Node decodes the HTTP body itself, avoiding the PowerShell pipeline corruption seen in the preliminary manual test. The CSV includes a UTF-8 BOM so Excel on Windows displays Japanese and Unicode punctuation correctly.

### Run and resume statuses

- `completed`: no halt reason; every planned combination has a record (individual records may still be API failures or invalid responses; check the report).
- `halted`: stopped early by `--resume` interruption, authentication/quota/rate-limit error, or a model-blocking client error. Existing results are preserved.
- Resume skips `ok` and `invalid_response` records. It re-attempts missing combinations and `api_error` records. Invalid responses are not resampled automatically; start a new run to get new samples for those.
- `--resume latest` chooses the most recently updated valid run under the results directory.
- The dataset hash and stored prompts/configs are reused on resume so a run stays internally consistent. Changing `test-cases.json` requires a new run.

## Manual evaluation

The automated code never computes linguistic quality scores from keywords or exact translation matching. `manual-evaluation.md` provides:

| Criterion | Weight |
|---|---:|
| Contextual accuracy | 35% |
| Explanation quality | 25% |
| Translation naturalness | 20% |
| Output consistency | 10% |
| Response speed | 5% |
| Token efficiency | 5% |

The worksheet documents the complete method. In summary:

- Manual criteria are scored 0–5 per applicable response. Do not treat blanks as zero; a weighted score is only computed after required scores exist.
- Failed or schema-invalid responses count as 0 on all applicable criteria.
- Not-run combinations are excluded from averages and flagged; resume an incomplete run before final comparison.
- Response speed and token efficiency are normalized within each test case/task among valid responses: the fastest/lowest-usage valid response gets 5, others get `min(5, 5 × best / own)`, rounded to two decimals; failed/invalid responses get 0.
- Model weighted score = `0.35 × avg contextual accuracy + 0.25 × avg explanation quality + 0.20 × avg translation naturalness + 0.10 × avg output consistency + 0.05 × avg speed + 0.05 × avg token efficiency`.
- Latency and token metrics are also reported independently in `report.md`. Do not declare a linguistic winner until manual scoring is complete.

## Automated test coverage

`tests/benchmark.test.mjs` uses mocked `fetch` responses only and requires no API key. It covers:

- Dataset validation and Unicode preservation
- JSON response parsing, invalid JSON, wrong shapes, missing/extra fields and empty values
- UTF-8 preservation through records, Markdown and CSV
- Reasoning output kept separate from final content
- Model-specific request configuration and prompt/reference isolation
- CLI parsing and smoke/full/mock CLI execution
- Retry-After, HTTP-date Retry-After, reset headers, quota limits, bounded exponential retries and non-retryable errors
- HTTP 400 JSON generation failures: bounded retry recovery, exhausted per-request failure without model blocking, continuation to later cases, and legacy halted-run resume
- Incremental result persistence, interruption, `--resume latest`, quota-halt resume, no-op resume and changed-dataset rejection
- Secret redaction in errors, logs and all generated files
- Aggregate metrics, percentiles, word counts, truncation and report escaping

Run them with:

```powershell
pnpm test:ai-benchmark
# or
node --test scripts/ai-benchmark/tests/benchmark.test.mjs
```

## Assumptions, deviations and known limitations

- **No live API requests were run during implementation.** The live smoke and full benchmarks are intentionally left for the user to execute manually to control free-tier usage. Mocked tests verify protocol and file behavior, not current live model quality.
- **Provider compatibility is documented in code.** JSON object mode, `reasoning_format` for Qwen, and `include_reasoning` for GPT-OSS are applied per model. If Groq changes supported parameters, a 400 error is recorded and the affected model is blocked rather than silently reconfigured. Use the report to decide whether to revise the documented config in a new run.
- **Reasoning token budget can cause truncation.** GPT-OSS may spend completion tokens on hidden reasoning, especially under the 512-token translation limit. Truncation is measured, not hidden or fixed by changing settings mid-run.
- **Manual evaluation is required.** Reference interpretations and translations are authored examples, not authoritative answer keys. No keyword-based linguistic score or automatic winner is produced.
- **Invalid responses are not retried automatically.** They are treated as completed model responses so retry behavior does not bias latency/token comparisons; resample by starting a new run if needed.
- **Default pacing is conservative but not a quota guarantee.** Free-tier limits vary by account/model. If a quota or rate limit hits, the run halts gracefully and can be resumed later.
- **CSV is a summary.** Raw response text is the last CSV column; use `results.json` and `report.md` as the authoritative complete outputs. Treat model-generated text in CSV as untrusted data. Spreadsheet applications may interpret cells starting with formula characters; inspect before enabling macros/formulas.
- **Not modified:** reader components, Study Mode, Migaku, Jiten, cloud sync, deployment configuration, or production environment variables. No new dependencies were added. Generated results are ignored by Git.
