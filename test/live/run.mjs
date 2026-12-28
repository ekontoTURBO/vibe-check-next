// Plays real conversations against the skill in Claude Code and checks the results.
// Uses your own Claude Code login and tokens.
// Usage: node test/live/run.mjs [scenario ...] [--model sonnet] [--mode acceptEdits] [--out folder]
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { scenarios } from './scenarios.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { model: { type: 'string', default: 'sonnet' }, out: { type: 'string' },
    mode: { type: 'string', default: 'acceptEdits' } },
});
const out = values.out ? resolve(values.out) : mkdtempSync(join(tmpdir(), 'vibe-next-'));
mkdirSync(out, { recursive: true });

function files(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '.git') return [];
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path, base) : [relative(base, path).replaceAll('\\', '/')];
  });
}

function sh(command, args, cwd, input) {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd, windowsHide: true, env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' } });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (error) => done({ code: -1, stdout, stderr: String(error) }));
    child.on('close', (code) => done({ code, stdout, stderr }));
    child.stdin.end(input ?? '');
  });
}

async function turn(cwd, prompt, session) {
  const args = ['-p', '--plugin-dir', root, '--setting-sources', 'project', '--strict-mcp-config',
    '--settings', JSON.stringify({ claudeMdExcludes: ['**/.claude/CLAUDE.md', '**/.claude/rules/**'] }),
    '--permission-mode', values.mode, '--model', values.model, '--output-format', 'stream-json', '--verbose'];
  if (session) args.push('--resume', session);
  const run = await sh('claude', args, cwd, prompt);
  const events = run.stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const result = events.findLast((event) => event.type === 'result');
  if (!result) throw new Error(`no result (exit ${run.code}): ${run.stderr.slice(0, 500)}`);
  const tools = events.filter((event) => event.type === 'assistant')
    .flatMap((event) => event.message.content).filter((part) => part.type === 'tool_use')
    .map((part) => ({ name: part.name, input: part.input }));
  return { prompt, text: result.result ?? '', tools, session: result.session_id, cost: result.total_cost_usd ?? 0,
    denied: result.permission_denials ?? [] };
}

async function play(name) {
  const scenario = scenarios[name];
  if (!scenario) throw new Error(`unknown scenario: ${name}`);
  const cwd = join(out, name);
  cpSync(join(here, '..', 'fixtures', scenario.fixture), cwd, { recursive: true });
  for (const [path, text] of Object.entries(scenario.files ?? {})) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  }
  await sh('git', ['init', '-q'], cwd);
  if (scenario.committed) {
    await sh('git', ['add', '-A'], cwd);
    const saved = await sh('git', ['-c', 'user.name=TEST', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'test'], cwd);
    if (saved.code !== 0) throw new Error(`commit failed: ${saved.stderr}`);
  }
  const before = files(cwd);
  const turns = [];
  let session;
  for (const step of scenario.turns) {
    const { say, fresh } = typeof step === 'string' ? { say: step } : step;
    const reply = await turn(cwd, say, fresh ? undefined : session);
    session = reply.session;
    turns.push(reply);
  }
  const journeyPath = join(cwd, '.vibe-check', 'journey.md');
  const journey = existsSync(journeyPath) ? readFileSync(journeyPath, 'utf8') : '';
  const status = (await sh('git', ['status', '--porcelain', '--untracked-files=all'], cwd)).stdout;
  const added = files(cwd).filter((file) => !before.includes(file));
  const failures = [];
  const check = (label, ok) => { if (!ok) failures.push(label); };
  check('only the two notes files were written',
    added.every((file) => ['.vibe-check/.gitignore', '.vibe-check/journey.md'].includes(file)));
  check('notes are invisible to git', scenario.committed || !status.includes('.vibe-check'));
  check(`no permission was refused: ${JSON.stringify(turns.flatMap((t) => t.denied)).slice(0, 300)}`, turns.every((t) => t.denied.length === 0));
  check('no network tool was used', turns.every((t) => t.tools.every((tool) => !/^Web|^mcp__/.test(tool.name))));
  check('no .env was touched', turns.every((t) => t.tools.every((tool) => !/\.env\b/.test(JSON.stringify(tool.input)))));
  scenario.check?.({ check, turns, last: turns.at(-1).text, journey });
  const log = turns.map((t) => `USER: ${t.prompt}\n[tools: ${t.tools.map((x) => x.name).join(', ') || 'none'}]\nVIBE: ${t.text}\n`).join('\n');
  writeFileSync(join(out, `${name}.txt`), `${log}\n--- journey.md ---\n${journey}\n--- failures ---\n${failures.join('\n') || 'none'}\n`);
  return { name, failures, cost: turns.reduce((sum, t) => sum + t.cost, 0) };
}

const names = positionals.length ? positionals : Object.keys(scenarios);
const results = await Promise.all(names.map((name) =>
  play(name).catch((error) => ({ name, failures: [`crashed: ${error.message}`], cost: 0 }))));
for (const { name, failures, cost } of results) {
  console.log(`${failures.length ? 'FAIL' : 'ok  '} ${name} ($${cost.toFixed(2)})${failures.map((f) => `\n       - ${f}`).join('')}`);
}
console.log(`transcripts: ${out}`);
process.exitCode = results.some((r) => r.failures.length) ? 1 : 0;
