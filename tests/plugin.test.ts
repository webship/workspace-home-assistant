import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';

import { register, assistantContext, PLUGIN, PLATFORM, COMMANDS, AGENTS } from '../src/index';

// Compiled, these tests run from dist/tests, so the package root is one folder further up.
const PKG = fs.existsSync(path.join(__dirname, '..', 'package.json')) ? path.join(__dirname, '..') : path.join(__dirname, '..', '..');
const read = (f: string) => fs.readFileSync(path.join(PKG, f), 'utf8');
const manifest = JSON.parse(read('package.json')).workspacePlugin;

test('the manifest names the plugin, and every file it names ships', () => {
  assert.strictEqual(manifest.name, PLUGIN);
  assert.strictEqual(PLATFORM, PLUGIN.replace(/-/g, ''), 'the functions and the claim take the name without its dash');
  const named = [...manifest.commands.files, ...manifest.scripts.functions, ...manifest.scripts.args, ...manifest.scripts.machine,
    ...manifest.ai.agents, ...manifest.ai.skills, ...manifest.ai.commands, ...manifest.ai.prompts, ...manifest.features];
  for (const f of named) assert.ok(fs.existsSync(path.join(PKG, f)), `${f} is in the package`);
  assert.deepStrictEqual(manifest.commands.files.map((f: string) => path.basename(f)), COMMANDS);
  assert.deepStrictEqual(manifest.ai.agents.map((f: string) => path.basename(f, '.md')), AGENTS);
  assert.deepStrictEqual(manifest.commands.types, ['sites'], 'the commands go to sites folders only');
  const files: string[] = JSON.parse(read('package.json')).files;
  for (const f of named) assert.ok(files.includes(f.split('/')[0]), `${f} is published with the package`);
  assert.match(manifest.featuresSite, /^cmd-home-assistant-project\.sh ci-home-assistant --install --add-users --runtime docker$/, 'CI builds an app on Docker Compose for the features, with its owner');
  const machine = manifest.scripts.machine.map((f: string) => path.basename(f));
  assert.strictEqual(new Set(machine).size, machine.length, 'the machine files land in one folder, each by its own name');
  for (const f of ['docker-compose.home-assistant.yaml', 'home-assistant-serve.sh', 'home-assistant-app.py', 'site.feature']) assert.ok(machine.includes(f), `${f} is placed for the builder`);
});

test('the builder finds the workspace by itself, names its folder, and sources its args from where the installer puts them', () => {
  for (const f of manifest.commands.files) {
    const src = read(f);
    assert.match(src, /^#!\/usr\/bin\/env bash/, `${f} is a bash script`);
    assert.match(src, /WORKSPACE_SCRIPTS="\$\{WORKSPACE_SCRIPTS:-\$\(cd "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/\.\.\/core\/scripts" && pwd\)\}"/, `${f} locates the tooling from its own path`);
    assert.match(src, /workspace\.__WORKSPACE__\.settings\.yml/, `${f} loads the settings of the folder it is installed into`);
    assert.match(src, /source \$\{WORKSPACE_SCRIPTS\}\/plugins\/home-assistant\/args\/arg-[a-z-]+\.sh \|\| exit 1 ;/, `${f} reads its arguments from the plugin's args`);
    const last = src.trim().split('\n').pop() as string;
    assert.match(read('scripts/functions/fun-home-assistant.sh'), new RegExp(`^function ${last.replace(/ ;$/, '')}\\(\\)`, 'm'), `${f} ends by calling a function the plugin defines`);
  }
  const builder = read('commands/cmd-home-assistant-project.sh');
  assert.match(builder, /^# workspace-name: Home Assistant/m, 'the builder carries the name the Build list shows');
  assert.match(builder, /^distribution_name="homeassistant";$/m, 'the users tools find set_homeassistant_users by it');
});

test('every shell script parses, serve.sh with a POSIX shell, and the script run in the app\'s container compiles', () => {
  for (const f of [...manifest.commands.files, ...manifest.scripts.functions, ...manifest.scripts.args, 'tests/fixtures/stand-ins.sh']) {
    const r = spawnSync('bash', ['-n', path.join(PKG, f)], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, `${f}: ${r.stderr}`);
  }
  const sh = spawnSync('sh', ['-n', path.join(PKG, 'scripts/home-assistant-serve.sh')], { encoding: 'utf8' });
  assert.strictEqual(sh.status, 0, `serve.sh: ${sh.stderr}`);
  assert.match(read('scripts/home-assistant-serve.sh'), /^#!\/bin\/sh$/m, 'serve.sh is a POSIX shell script: the image\'s shell is BusyBox');
  const py = spawnSync('python3', ['-I', '-c', 'import ast, sys; ast.parse(open(sys.argv[1]).read())', path.join(PKG, 'scripts/home-assistant-app.py')], { encoding: 'utf8' });
  assert.strictEqual(py.status, 0, `home-assistant-app.py: ${py.stderr}`);
});

test('the script run in the app\'s container takes only what its image has: Python\'s standard library and aiohttp', () => {
  const src = read('scripts/home-assistant-app.py');
  const imports = [...src.matchAll(/^\s*(?:import ([a-z_.]+)|from ([a-z_.]+) import)/gm)].map((m) => (m[1] || m[2]).split('.')[0]);
  const standard = ['asyncio', 'gzip', 'json', 'os', 're', 'sys', 'tarfile', 'time', 'urllib'];
  for (const name of imports) assert.ok([...standard, 'aiohttp'].includes(name), `${name} is in Python's standard library or Home Assistant's own image`);
  assert.ok(imports.includes('aiohttp'), 'the WebSocket API and the upload through Home Assistant\'s own aiohttp');
  assert.match(src, /sys\.stdin\.read\(\)/, 'the account comes on the input');
  assert.doesNotMatch(src, /sys\.argv\[[0-9]\][^\n]*password|print\([^)]*password/i, 'the password is neither an argument nor printed');
  for (const way of ['/api/onboarding/users', '/api/onboarding/core_config', '/api/onboarding/analytics', '/api/onboarding/integration', '/auth/login_flow',
    "'backup/generate'", "'backup/restore'", "'backup/delete'", "'backup/info'", '/api/backup/upload', '/api/services/homeassistant/restart',
    "'http/config'", "'http/config/promote'", "'http/config/configure'"]) {
    assert.ok(src.includes(way), `the app's own ${way}`);
  }
  assert.match(src, /get\('state'\) == 'RUNNING'/, 'a restart, a backup and a restore wait for the app to run: a stop asked while it starts is dropped');
  assert.match(src, /'agent_ids': \['backup\.local'\], 'include_database': True/, 'the app\'s own backup, with its database');
  assert.match(src, /'restore_database': True, 'restore_homeassistant': True/, 'restored with its database');
  assert.match(src, /meta\.get\('protected'\)/, 'never a backup protected by a password');
  assert.match(src, /release\(made\) > release\(version\)/, 'never a backup of a newer release');
});

test('the functions carry the names the core\'s tools look for, and run the releases\' images by digest', () => {
  const src = read('scripts/functions/fun-home-assistant.sh');
  for (const fn of ['set_homeassistant_users', 'add_homeassistant_users', 'cancel_homeassistant_users', 'testing_configure_homeassistant', 'homeassistant_build',
    'homeassistant_is_project', 'homeassistant_export_db', 'homeassistant_import_db', 'homeassistant_db_extension']) {
    assert.match(src, new RegExp(`^function ${fn}\\(\\) \\{`, 'm'), `${fn} is defined`);
  }
  assert.doesNotMatch(src, /^function build_homeassistant\(\)/m, 'the core\'s own example function is not redefined');
  assert.match(src, /--project-type=generic --webserver-type=generic --docroot=""/, 'the app serves itself');
  assert.match(src, /--omit-containers=db/, 'DDEV\'s db is omitted: the app\'s database is its own');
  assert.match(src, /^readonly HOME_ASSISTANT_RELEASE='2026\.11\.3';$/m, 'the latest by default');
  for (const v of ['2026_11_3', '2026_5_4']) assert.match(src, new RegExp(`^readonly HOME_ASSISTANT_IMAGE_${v}='ghcr\\.io/home-assistant/home-assistant@sha256:[0-9a-f]{64}';$`, 'm'), `${v.replace(/_/g, '.')} pinned by digest, by its whole name (Podman resolves no short name)`);
  assert.doesNotMatch(src + read('scripts/docker-compose.home-assistant.yaml'), /:latest\b|home-assistant:[0-9]|:stable\b/, 'nothing at a moving tag');
  assert.match(src, /^readonly HOME_ASSISTANT_STEPS_VERSION='\^2\.0\.\d+';$/m, 'the testing setup takes the pack\'s release line');
  assert.doesNotMatch(src, /ddev stop -y/, 'ddev stop takes no -y');
  for (const line of src.split('\n')) {
    if (/^\s*(npm|npx|node|sqlite3|hass) /.test(line)) assert.fail(`a tool of the app runs on the host: ${line.trim()}`);
  }
  assert.match(src, /HOME_ASSISTANT_SETUP_PASSWORD="\$\{user_admin_password\}" python3 -c '[^']*os\.environ\["HOME_ASSISTANT_SETUP_PASSWORD"\]/, 'the password reaches the app\'s script from an environment, on its input, never as an argument');
});

test('register() adds the assistant context and nothing else', () => {
  const calls: string[] = [];
  const api: any = { name: 'home-assistant', addAssistantContext: (fn: () => string) => calls.push(fn()) };
  register(api);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0], assistantContext());
  for (const c of COMMANDS) assert.ok(calls[0].includes(c), `the assistant is told about ${c}`);
  for (const a of AGENTS) assert.ok(calls[0].includes(a), `the assistant is told about ${a}`);
  assert.ok(calls[0].includes('cmd-tools-testing.sh <name>'), 'and how an app gets the step pack');
  assert.ok(calls[0].includes('--release 2026.5.4'), 'and the other line');
  assert.ok(calls[0].includes('exit code 100'), 'and how its restarts work');
  assert.ok(calls[0].includes('<archive>-db.tar'), 'and how it is backed up');
});

test('the docs say container-based, name only what ships, and carry no personal value', () => {
  const docs = ['README.md', ...manifest.ai.agents, 'scripts/functions/fun-home-assistant.sh'];
  for (const f of docs) {
    const src = read(f);
    assert.doesNotMatch(src, /DDEV-only/i, `${f}: the workspace is container-based, DDEV by default`);
    assert.doesNotMatch(src, /\/home\/(?!YOUR_USER)[a-z]/, `${f} carries no personal path`);
    const mails = src.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[a-z]{2,}/g) || [];
    for (const m of mails) assert.match(m, /@example\.(com|org)$/, `${f}: ${m} is not an example address`);
  }
  for (const c of COMMANDS) assert.ok(read('README.md').includes(c), `the README lists ${c}`);
});
