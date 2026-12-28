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

test('no hooks, servers or programs are shipped outside test/', () => {
  const shipped = tracked.filter((file) => !file.startsWith('test/'));
  assert.deepEqual(shipped.filter((file) => /\.(m?js|ts|py|sh|ps1|cmd|bat|exe)$|hooks|mcp/i.test(file)), []);
  for (const path of manifests) {
    for (const key of ['hooks', 'mcpServers', 'lspServers', 'agents', 'commands']) assert.ok(!(key in json(path)), `${path}: ${key}`);
  }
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
