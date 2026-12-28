import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const json = (path) => JSON.parse(read(path));
const manifests = ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', 'plugin.json'];
const skill = read('skills/next/SKILL.md');
const [, head, body] = skill.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
const fields = Object.fromEntries(head.split('\n').map((line) => {
  const at = line.indexOf(': ');
  return [line.slice(0, at), line.slice(at + 2)];
}));
const tracked = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter(Boolean);

test('every manifest has the same name, version and description', () => {
  const [first, ...rest] = manifests.map(json);
  for (const other of rest) {
    for (const key of ['name', 'version', 'description']) assert.equal(other[key], first[key], key);
  }
  assert.equal(json('package.json').version, first.version);
});

test('the marketplace points at this plugin', () => {
  const [plugin, ...others] = json('.claude-plugin/marketplace.json').plugins;
  assert.equal(others.length, 0);
  assert.equal(plugin.name, json('.claude-plugin/plugin.json').name);
  assert.equal(plugin.source, './');
});

test('skill header follows the Agent Skills standard', () => {
  assert.deepEqual(Object.keys(fields), ['name', 'description']);
  assert.equal(fields.name, 'next');
  assert.ok(fields.description.length <= 1024);
  assert.ok(!fields.description.includes(': '), 'an unquoted ": " breaks the YAML header');
  assert.match(fields.description, /^[A-Za-z]/);
});

test('the skill runs nothing when it loads', () => {
  assert.doesNotMatch(body, /!`|```!/);
  assert.ok(body.split('\n').length < 200);
});

test('the row in ambient/ is the only program shipped, and only Claude Code loads it', () => {
  const shipped = tracked.filter((file) => !file.startsWith('test/'));
  assert.deepEqual(shipped.filter((file) => /\.(m?js|tsx?|py|sh|ps1|cmd|bat|exe)$|hooks|mcp/i.test(file)).sort(), [
    'ambient/coach.ts', 'ambient/glitch.tsx', 'ambient/hooks.json', 'ambient/journey.ts', 'ambient/link.ts', 'ambient/nudge.ts', 'ambient/register.tsx', 'ambient/scout.ts',
    'ambient/vendor/locks.d.ts', 'ambient/vendor/locks.js', 'ambient/vendor/qr.d.ts', 'ambient/vendor/qr.js', 'types/index.d.ts',
  ]);
  assert.deepEqual(json('ambient/hooks.json'), { modules: ['./register.tsx'] });
  assert.equal(json(manifests[0]).hooks, './ambient/hooks.json');
  for (const path of manifests) {
    for (const key of ['mcpServers', 'lspServers', 'agents', 'commands']) assert.ok(!(key in json(path)), `${path}: ${key}`);
  }
  for (const path of manifests.slice(1)) assert.ok(!('hooks' in json(path)), path);
});

test('the row talks only to our server, and cannot run programs, delete files or read the conversation', () => {
  const code = ['coach.ts', 'glitch.tsx', 'journey.ts', 'link.ts', 'nudge.ts', 'register.tsx', 'scout.ts', 'vendor/locks.js', 'vendor/qr.js'].map((file) => read(`ambient/${file}`)).join('\n');
  const used = new Set([...code.matchAll(/\$\.([a-z]+\.[a-zA-Z]+)/g)].map(([, call]) => call));
  assert.deepEqual([...used].sort(), [
    'agent.register', 'agent.spawn', 'clock.every', 'clock.now', 'clock.sleep', 'command.register', 'fs.exists', 'fs.list', 'fs.read', 'fs.stat', 'fs.write', 'http.fetch', 'model.complete',
    'plugin.root', 'store.delete', 'store.get', 'store.set', 'ui.copy', 'ui.focus', 'ui.open', 'ui.resolve', 'ui.toast',
  ]);
  assert.deepEqual([...new Set([...code.matchAll(/fs\.write\(at\((\w+)\)/g)].map(([, file]) => file))].sort(), ['IGNORE', 'NOTES']);
  assert.equal([...code.matchAll(/fs\.write\(/g)].length, [...code.matchAll(/fs\.write\(at\(/g)].length);
  // Our server gets only what link.ts has locked. Google Maps is asked only with the person's own key.
  assert.match(code, /if \(!key \|\| !place\) return ''/);
  assert.match(code, /tools: \['WebSearch', 'WebFetch'\],/);
  assert.deepEqual([...code.matchAll(/\bfetch\(([^,]*)/g)].map(([, to]) => to), ['`${SERVICE}/box`', "'https://places.googleapis.com/v1/places:searchText'"]);
  assert.deepEqual([...code.matchAll(/https?:\/\/[\w.-]+/g)].map(([url]) => url), ['https://api.vibecheck.cognitra.pl', 'https://places.googleapis.com']);
  assert.doesNotMatch(code, /\beval\b|\bimport\(|\.env\b/);
});

test('README install commands match the manifests', () => {
  const readme = read('README.md');
  const { name } = json('.claude-plugin/plugin.json');
  const market = json('.claude-plugin/marketplace.json').name;
  for (const line of [
    '/plugin marketplace add ekontoTURBO/vibe-check-next', `/plugin install ${name}@${market}`,
    'codex plugin marketplace add ekontoTURBO/vibe-check-next', `codex plugin add ${name}@${market}`,
    'agy plugin install https://github.com/ekontoTURBO/vibe-check-next',
  ]) assert.ok(readme.includes(line), line);
});

test('text files use LF and contain no keys', () => {
  for (const file of tracked.filter((name) => !name.endsWith('.png'))) {
    const text = read(file);
    assert.ok(!text.includes('\r'), `${file} has CRLF`);
    assert.doesNotMatch(text, /sk-[A-Za-z0-9]{16}|AIza[\w-]{30}|gh[pousr]_\w{30}|-{5}BEGIN/, file);
  }
});
