import test from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { spawn, spawnSync } from 'child_process';

// Compiled, these tests run from dist/tests, so the package root is one folder further up.
const PKG = fs.existsSync(path.join(__dirname, '..', 'package.json')) ? path.join(__dirname, '..') : path.join(__dirname, '..', '..');
const FUNCTIONS = path.join(PKG, 'scripts', 'functions', 'fun-home-assistant.sh');
const STAND_INS = path.join(PKG, 'tests', 'fixtures', 'stand-ins.sh');
const read = (f: string) => fs.readFileSync(path.join(PKG, f), 'utf8');
const tmp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `home-assistant-${name}-`));
const IMAGE_11 = 'ghcr.io/home-assistant/home-assistant@sha256:24e541ddae5818bf8eb27898b9ba00d0c344a655aa5097e9e9bd4b19356be847';
const IMAGE_5 = 'ghcr.io/home-assistant/home-assistant@sha256:ceb1202133a5a036e8b03e20a10eb113186cc2f871968323c6fc6c3fc4205716';
const MACHINE = ['docker-compose.home-assistant.yaml', 'home-assistant-serve.sh', 'home-assistant-app.py'];

// The cucumber.js webship-js 2.0.20 scaffolds (bin/init-webship.js), as far as the testing hook reads it.
const SCAFFOLD = `module.exports = {
  default: {
    timeout: 30000,
    requireModule: ['tsx/cjs'],
    require: [
      'node_modules/webship-js/tests/step-definitions/**/*.js',          // Webship-js core step definitions.
      'tests/step-definitions/**/*.js',                                  // Your custom step definitions.
    ],
    paths: ['tests/features/**/*.feature'],
    worldParameters: {
      launchUrl: process.env.LAUNCH_URL || 'http://localhost:8080',
    },
  },
};
`;

/** Run bash with the stand-ins and the plugin's functions sourced; every call of a stand-in is written to LOG. */
function bash(script: string, env: Record<string, string> = {}) {
  const dir = tmp('run');
  const log = path.join(dir, 'calls.log');
  const r = spawnSync('bash', ['-c', `source ${STAND_INS}\nsource ${FUNCTIONS}\n${script}`], { encoding: 'utf8', cwd: env.CWD || dir, env: { ...process.env, LOG: log, ...env } });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls, dir };
}

/** The tooling folder the installer would have filled: the plugin's machine files in core/scripts/plugins/home-assistant. */
function tooling(root: string) {
  const scripts = path.join(root, 'core', 'scripts');
  fs.mkdirSync(path.join(scripts, 'plugins', 'home-assistant'), { recursive: true });
  for (const f of MACHINE) fs.copyFileSync(path.join(PKG, 'scripts', f), path.join(scripts, 'plugins', 'home-assistant', f));
  fs.copyFileSync(path.join(PKG, 'testing', 'site.feature'), path.join(scripts, 'plugins', 'home-assistant', 'site.feature'));
  return scripts;
}

/** A project folder with the testing stack scaffolded. */
function project(kind: 'app' | 'drupal', webship = '^2.0.19') {
  const root = tmp('plugin');
  const dir = path.join(root, 'dev', 'home');
  fs.mkdirSync(path.join(dir, '.ddev'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.ddev', 'config.yaml'), `name: home\ntype: ${kind === 'drupal' ? 'drupal11' : 'generic'}\n`);
  if (kind === 'app') fs.writeFileSync(path.join(dir, '.ddev', 'config.home-assistant.yaml'), '# A Home Assistant app in this project.\n');
  fs.writeFileSync(path.join(dir, 'cucumber.js'), SCAFFOLD);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'home', devDependencies: { 'webship-js': webship } }, null, 2));
  return { root, dir, scripts: tooling(root) };
}

/** An app's folder as the builder leaves it: config/ with its configuration, and the builder's own folder. */
function appFolder(release = '2026.11.3') {
  const root = tmp('app');
  const dir = path.join(root, 'dev', 'home');
  fs.mkdirSync(path.join(dir, 'config', '.storage'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.webship-home-assistant'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.webship-home-assistant', 'release'), `${release}\n`);
  fs.writeFileSync(path.join(dir, 'config', 'configuration.yaml'), 'default_config:\n\ndemo:\n');
  fs.writeFileSync(path.join(dir, 'config', 'state'), 'the live configuration\n');
  return { root, dir, scripts: tooling(root) };
}

/** A tar of Home Assistant's backups: backup.json and homeassistant.tar.gz, as `tar` writes them. */
function backupTar(where: string, name: string, opts: { json?: boolean } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'home-assistant-tar-'));
  if (opts.json !== false) fs.writeFileSync(path.join(d, 'backup.json'), JSON.stringify({ slug: '90b41bcb', homeassistant: { version: '2026.11.3' }, protected: false }));
  fs.writeFileSync(path.join(d, 'homeassistant.tar.gz'), zlib.gzipSync('the configuration of the backup\n'));
  const file = path.join(where, name);
  const r = spawnSync('tar', ['-cf', file, '-C', d, ...fs.readdirSync(d).map((f) => `./${f}`)], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  return file;
}

function loadConfig(file: string, env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(require(process.argv[1])))', file], { encoding: 'utf8', env: { ...process.env, ...env } });
  assert.strictEqual(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('the owner: admin, "Webship admin", with the workspace\'s password', () => {
  const r = bash('set_homeassistant_users ; echo "${users[*]}|${user_admin_name}|${user_admin_role}|${user_admin_password}|${user_admin_full_name}"');
  assert.strictEqual(r.stdout.trim(), 'admin|admin|owner|dD.123123ddd|Webship admin');
});

test('the plugin\'s own settings: the demo on and analytics off unless its settings file says otherwise', () => {
  const config = tmp('config');
  const ask = (key: string, def: string) => bash(`homeassistant_setting ${key} ${def}`, { WORKSPACE_CONFIG: config }).stdout.trim();
  assert.deepStrictEqual([ask('demo', 'on'), ask('analytics', 'off')], ['on', 'off'], 'with no settings file, the defaults');
  fs.copyFileSync(path.join(PKG, 'config', 'plugin.home-assistant.settings.yml'), path.join(config, 'plugin.home-assistant.settings.yml'));
  assert.deepStrictEqual([ask('demo', 'on'), ask('analytics', 'off')], ['on', 'off'], 'the template says the same');
  fs.writeFileSync(path.join(config, 'plugin.home-assistant.settings.yml'), 'home_assistant:\n  demo: "off"   # no devices\n  analytics: "on"\n');
  assert.deepStrictEqual([ask('demo', 'on'), ask('analytics', 'off')], ['off', 'on']);
});

test('the account reaches the app\'s script as JSON from the environment of one python3, with the settings', () => {
  const config = tmp('config');
  fs.writeFileSync(path.join(config, 'plugin.home-assistant.settings.yml'), 'home_assistant:\n  analytics: "on"\n');
  const a = appFolder();
  const r = bash('homeassistant_account', { WORKSPACE_CONFIG: config, CWD: a.dir });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(r.stdout), { username: 'admin', password: 'dD.123123ddd', name: 'Webship admin', analytics: true, demo: true });
});

test('the testing hook adds the step pack, the webship-js it needs, the account, the app\'s address and a first feature, once', () => {
  const p = project('app');
  const run = () => bash(`PROJECT_NAME=home testing_configure_homeassistant ${p.dir}`, { WORKSPACE_SCRIPTS: p.scripts });
  const r = run();
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const pkg = JSON.parse(fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.devDependencies['@webship-js/home-assistant-steps'], '^2.0.0');
  assert.strictEqual(pkg.devDependencies['webship-js'], '^2.0.20', 'the scaffold\'s older webship-js raised to the one the pack needs');
  assert.match(r.stdout, /webship-js \^2\.0\.20 \(the pack needs it; it was \^2\.0\.19\)/);
  const src = fs.readFileSync(path.join(p.dir, 'cucumber.js'), 'utf8');
  assert.ok(src.indexOf("'node_modules/@webship-js/home-assistant-steps/tests/step-definitions/**/*.js',") > src.indexOf("'node_modules/webship-js/tests/step-definitions/**/*.js'"), 'the pack\'s steps after webship-js\'s own');
  const wp = loadConfig(path.join(p.dir, 'cucumber.js')).default.worldParameters;
  assert.deepStrictEqual(wp.users, { admin: { username: 'admin', password: 'dD.123123ddd' } });
  assert.strictEqual(loadConfig(path.join(p.dir, 'cucumber.js'), { HA_ADMIN_PASSWORD: 'another' }).default.worldParameters.users.admin.password, 'another');
  assert.strictEqual(wp.launchUrl, 'https://home.ddev.site', 'the app\'s address where the scaffold had its placeholder');
  assert.strictEqual(loadConfig(path.join(p.dir, 'cucumber.js'), { LAUNCH_URL: 'http://127.0.0.1:43210' }).default.worldParameters.launchUrl, 'http://127.0.0.1:43210', 'LAUNCH_URL still wins');
  assert.strictEqual(fs.readFileSync(path.join(p.dir, 'tests', 'features', 'site.feature'), 'utf8'), read('testing/site.feature'));
  const before = fs.readFileSync(path.join(p.dir, 'cucumber.js'), 'utf8') + fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8');
  const again = run();
  assert.strictEqual(again.status, 0, again.stderr);
  assert.strictEqual(fs.readFileSync(path.join(p.dir, 'cucumber.js'), 'utf8') + fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8'), before, 'a second run changes nothing');
  const newer = project('app', '^2.0.21');
  bash(`PROJECT_NAME=home testing_configure_homeassistant ${newer.dir}`, { WORKSPACE_SCRIPTS: newer.scripts });
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(newer.dir, 'package.json'), 'utf8')).devDependencies['webship-js'], '^2.0.21', 'a newer webship-js is kept');
});

test('the testing hook waits for the testing stack, and leaves any other project alone', () => {
  const p = project('app');
  fs.rmSync(path.join(p.dir, 'cucumber.js'));
  const r = bash(`testing_configure_homeassistant ${p.dir}`, { WORKSPACE_SCRIPTS: p.scripts });
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout, /cucumber\.js is not here yet — run the testing setup again once webship-js is scaffolded/);
  const d = project('drupal');
  const before = fs.readFileSync(path.join(d.dir, 'cucumber.js'), 'utf8') + fs.readFileSync(path.join(d.dir, 'package.json'), 'utf8');
  const other = bash(`testing_configure_homeassistant ${d.dir}`, { WORKSPACE_SCRIPTS: d.scripts });
  assert.strictEqual(other.status, 0);
  assert.strictEqual(other.stdout, '');
  assert.strictEqual(fs.readFileSync(path.join(d.dir, 'cucumber.js'), 'utf8') + fs.readFileSync(path.join(d.dir, 'package.json'), 'utf8'), before);
});

test('on DDEV: the app\'s service from the plugin\'s compose file, its image by digest, and the builder\'s mark', () => {
  const root = tmp('ddev');
  const scripts = path.join(root, 'scripts');
  fs.mkdirSync(path.join(scripts, 'plugins', 'home-assistant'), { recursive: true });
  const missing = bash(`homeassistant_write_ddev_config ${root}/p ${IMAGE_11} 2026.11.3`, { WORKSPACE_SCRIPTS: scripts });
  assert.strictEqual(missing.status, 1);
  assert.match(missing.stdout, /docker-compose\.home-assistant\.yaml is not in .*: install the plugin \(plugins\.sh --install home-assistant\)\./);
  fs.copyFileSync(path.join(PKG, 'scripts', 'docker-compose.home-assistant.yaml'), path.join(scripts, 'plugins', 'home-assistant', 'docker-compose.home-assistant.yaml'));
  const r = bash(`homeassistant_write_ddev_config ${root}/p ${IMAGE_11} 2026.11.3`, { WORKSPACE_SCRIPTS: scripts });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const ddev = path.join(root, 'p', '.ddev');
  assert.strictEqual(fs.readFileSync(path.join(ddev, 'docker-compose.home-assistant.yaml'), 'utf8'), read('scripts/docker-compose.home-assistant.yaml'));
  assert.strictEqual(fs.readFileSync(path.join(ddev, '.env'), 'utf8'), `HOME_ASSISTANT_IMAGE=${IMAGE_11}\n`);
  assert.match(fs.readFileSync(path.join(ddev, 'config.home-assistant.yaml'), 'utf8'), /^# A Home Assistant app in this project \(Home Assistant 2026\.11\.3\)/m);
});

test('the compose file: the app as the project\'s user without s6, its configuration in the project, restarted on a crash, the address sent to it', () => {
  const y = read('scripts/docker-compose.home-assistant.yaml');
  assert.match(y, /^ {2}home-assistant:\n {4}image: "\$\{HOME_ASSISTANT_IMAGE\}"$/m);
  assert.match(y, /^ {4}user: "\$\{DDEV_UID\}:\$\{DDEV_GID\}"$/m, 'the files it writes are the project\'s own');
  assert.match(y, /^ {6}- \$\{DDEV_APPROOT\}:\/var\/www\/html$/m, 'the project where the web container has it on every runtime');
  assert.match(y, /^ {4}restart: on-failure$/m, 'a crash brings the container back');
  assert.match(y, /^ {4}init: true$/m, 'an init passes a stop on to serve.sh');
  assert.match(y, /^ {4}entrypoint: \[\]\n {4}command: \["sh", "\/var\/www\/html\/\.webship-home-assistant\/serve\.sh"\]$/m, 'without the image\'s s6: the builder\'s serve.sh');
  assert.match(y, /VIRTUAL_HOST: \$\{DDEV_HOSTNAME\}\n {6}HTTP_EXPOSE: "80:8123"\n {6}HTTPS_EXPOSE: "443:8123"/);
  assert.match(y, /test: \["CMD-SHELL", "curl -fsS -o \/dev\/null http:\/\/127\.0\.0\.1:8123\/manifest\.json"\]/, 'ready once it serves its pages');
  assert.match(y, /- HTTP_EXPOSE=8093:80,8025:8025\n {6}- HTTPS_EXPOSE=8457:80,8026:8025/, 'the web container leaves 80 and 443 to the app, and keeps the mail catcher');
  assert.doesNotMatch(y, /^volumes:/m, 'no volume of its own: the configuration is the project\'s');
  assert.doesNotMatch(y, /:latest\b/, 'nothing by a moving tag');
});

/**
 * serve.sh, run with a stand-in python3 as the app: `codes` are the app's exit codes, one a start ("wait" stays up
 * until a TERM, then exits 0). Its paths are the test's folder.
 */
function serve(codes: string[], opts: { config?: boolean } = {}) {
  const root = tmp('serve');
  const config = path.join(root, 'config');
  const own = path.join(root, '.webship-home-assistant');
  fs.mkdirSync(own, { recursive: true });
  if (opts.config) { fs.mkdirSync(config); fs.writeFileSync(path.join(config, 'configuration.yaml'), 'default_config:\n# the app\'s own\n'); }
  fs.writeFileSync(path.join(own, 'configuration.yaml'), '\nhttp:\n  use_x_forwarded_for: true\n');
  fs.writeFileSync(path.join(root, 'codes'), codes.join('\n') + '\n');
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'python3'), `#!/bin/sh
case "$*" in
  *"--script ensure_config"*) echo "ensure_config" >> ${root}/runs ; printf 'default_config:\\n' > ${config}/configuration.yaml ; exit 0 ;;
esac
n=$(( $(cat ${root}/count 2> /dev/null || echo 0) + 1 )) ; echo $n > ${root}/count
code=$(sed -n "\${n}p" ${root}/codes)
echo "start $n: $*" >> ${root}/runs
if [ "$code" = wait ] ; then
  trap 'echo "TERM $n" >> ${root}/runs ; exit 0' TERM
  echo up > ${root}/up
  while : ; do sleep 0.05 ; done
fi
exit "$code"
`, { mode: 0o755 });
  const script = path.join(root, 'serve.sh');
  fs.writeFileSync(script, read('scripts/home-assistant-serve.sh').replace(/\/var\/www\/html/g, root));
  return { root, config, script, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } };
}

const runsOf = (root: string) => (fs.existsSync(path.join(root, 'runs')) ? fs.readFileSync(path.join(root, 'runs'), 'utf8') : '');

test('serve.sh starts the app again only when it asks for a restart (exit code 100), and passes its own exit code out', () => {
  const restarted = serve(['100', '100', '0'], { config: true });
  let r = spawnSync('sh', [restarted.script], { encoding: 'utf8', env: restarted.env, timeout: 20000 });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(runsOf(restarted.root).split('\n').filter((l) => l.startsWith('start ')).length, 3, 'two restarts, then its own end');
  assert.strictEqual((r.stdout.match(/Home Assistant asked for a restart \(exit code 100\): it starts again\./g) || []).length, 2);
  assert.match(runsOf(restarted.root), /^start 1: -P -m homeassistant --config .*\/config$/m, 'as the image\'s s6 runs it');
  const failed = serve(['3', '0'], { config: true });
  r = spawnSync('sh', [failed.script], { encoding: 'utf8', env: failed.env, timeout: 20000 });
  assert.strictEqual(r.status, 3, 'any other end of it ends the container, with its exit code');
  assert.strictEqual(runsOf(failed.root).split('\n').filter((l) => l.startsWith('start ')).length, 1, 'and it is not started again');
});

test('serve.sh writes the app\'s own default configuration at its first start, then the builder\'s additions, once', () => {
  const s = serve(['0', '0']);
  spawnSync('sh', [s.script], { encoding: 'utf8', env: s.env, timeout: 20000 });
  assert.strictEqual(fs.readFileSync(path.join(s.config, 'configuration.yaml'), 'utf8'), 'default_config:\n\nhttp:\n  use_x_forwarded_for: true\n', 'Home Assistant\'s own, then the additions');
  spawnSync('sh', [s.script], { encoding: 'utf8', env: s.env, timeout: 20000 });
  assert.strictEqual((runsOf(s.root).match(/ensure_config/g) || []).length, 1, 'a configuration that is there is left as it is');
  assert.strictEqual((fs.readFileSync(path.join(s.config, 'configuration.yaml'), 'utf8').match(/^http:/gm) || []).length, 1, 'the additions once');
});

test('serve.sh passes a stop on to the app once, waits for it, and never starts it again after it', async () => {
  const s = serve(['100', 'wait', '0'], { config: true });
  const child = spawn('sh', [s.script], { env: s.env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  for (let i = 0; i < 200 && !fs.existsSync(path.join(s.root, 'up')); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(fs.existsSync(path.join(s.root, 'up')), 'the app is up after its restart');
  child.kill('SIGTERM');
  child.kill('SIGTERM');
  const code = await new Promise<number | null>((resolve) => child.on('exit', (c) => resolve(c)));
  assert.strictEqual(code, 0, 'the app\'s own exit code, 0 after a stop');
  assert.strictEqual((runsOf(s.root).match(/^TERM /gm) || []).length, 1, 'one TERM for the app, though the shell got two');
  assert.strictEqual(runsOf(s.root).split('\n').filter((l) => l.startsWith('start ')).length, 2, 'not started again after the stop');
  assert.match(out, /Home Assistant is asked to stop: it shuts down\.\nHome Assistant stopped \(exit code 0\)\./);
});

/** The core's runtime layer, as far as the builder asks it. */
const layer = (rt: string, url: string) => [
  `runtime_of() { echo ${rt} ; }`,
  `rt_url() { echo ${url} ; }`,
  'rt_is_platform() { [ "$2" = homeassistant ] ; }',
  'rt_claim() { echo "rt_claim $*" >> "${LOG}" ; }',
  'rt_stack() { echo "rt_stack $*" >> "${LOG}" ; }',
  'rt_web_build() { echo "rt_web_build $1: $(grep -v \'^#\' | tr \'\\n\' \' \')" >> "${LOG}" ; }',
  'rt_serve() { echo "rt_serve $1" >> "${LOG}" ; printf "%s\\n" "$2" > "${LOG%/*}/serve.txt" ; }',
].join('\n');

/** A build of "home" in a fresh workspace folder with the stand-ins; `layer` stands for the core's runtime layer. */
function build(opts: { layer?: string; env?: Record<string, string> } = {}) {
  const root = tmp('build');
  fs.mkdirSync(path.join(root, 'dev'), { recursive: true });
  const scripts = tooling(root);
  const r = bash(`${opts.layer || ''}\nPROJECT_NAME=\${NAME:-home}\nhomeassistant_build`, { WORKSPACE_ROOT: root, WORKSPACE_SCRIPTS: scripts, WORKSPACE_CONFIG: path.join(root, 'core', 'config'), doc_name: 'dev', RUNTIME: '_none_', RELEASE: '2026.11.3', INSTALL: 'yes', ADD_USERS: 'yes', LAUNCH: '', ...(opts.env || {}) });
  const serveLine = path.join(r.dir, 'serve.txt');
  return { ...r, root, project: path.join(root, 'dev', 'home'), serve: fs.existsSync(serveLine) ? fs.readFileSync(serveLine, 'utf8') : '' };
}

test('a new app on DDEV: its service, its configuration folder, its own folder, started and checked, its owner made by its onboarding', () => {
  const b = build();
  assert.strictEqual(b.status, 0, b.stderr + b.stdout);
  assert.ok(fs.statSync(path.join(b.project, 'config')).isDirectory(), 'the configuration folder is the project\'s');
  assert.match(b.calls, /^ddev config --project-type=generic --webserver-type=generic --docroot= --project-name=home --omit-containers=db --auto$/m);
  assert.ok(fs.existsSync(path.join(b.project, '.ddev', 'docker-compose.home-assistant.yaml')));
  assert.strictEqual(fs.readFileSync(path.join(b.project, '.ddev', '.env'), 'utf8'), `HOME_ASSISTANT_IMAGE=${IMAGE_11}\n`);
  const own = path.join(b.project, '.webship-home-assistant');
  assert.strictEqual(fs.statSync(own).mode & 0o777, 0o700, 'the builder\'s own folder is only yours to read');
  assert.strictEqual(fs.readFileSync(path.join(own, 'release'), 'utf8'), '2026.11.3\n');
  assert.strictEqual(fs.readFileSync(path.join(own, 'serve.sh'), 'utf8'), read('scripts/home-assistant-serve.sh'), 'serve.sh in the project, where its container has it');
  assert.strictEqual(fs.readFileSync(path.join(own, 'home-assistant-app.py'), 'utf8'), read('scripts/home-assistant-app.py'));
  const additions = fs.readFileSync(path.join(own, 'configuration.yaml'), 'utf8');
  assert.match(additions, /^# Added by the Home Assistant builder of the Webship Workspace at the app's first start: the project's address\n# through DDEV's router[^\n]*\nhttp:\n {2}use_x_forwarded_for: true\n {2}trusted_proxies:\n {4}- 127\.0\.0\.1\n {4}- "::1"\n {4}- 10\.0\.0\.0\/8\n {4}- 172\.16\.0\.0\/12\n {4}- 192\.168\.0\.0\/16$/m, 'the address through DDEV\'s router, under the comment the app\'s script finds the lines by');
  const lines = spawnSync('python3', ['-I', '-c', `import re, sys\nsrc = open(sys.argv[1]).read()\nm = re.search(r'^HTTP_LINES = re.compile\\(r"(.*)"\\)$', src, re.M)\nprint(re.sub(m.group(1), '', 'default_config:\\n' + open(sys.argv[2]).read(), count=1))`, path.join(PKG, 'scripts', 'home-assistant-app.py'), path.join(own, 'configuration.yaml')], { encoding: 'utf8' });
  assert.strictEqual(lines.status, 0, lines.stderr);
  assert.doesNotMatch(lines.stdout, /http:|trusted_proxies|X-Forwarded-For/, 'the app\'s script takes the builder\'s http: lines out whole');
  assert.match(lines.stdout, /^demo:$/m, 'and leaves the demo');
  assert.match(additions, /^demo:$/m, 'the demo, as the settings say by default');
  assert.match(b.calls, /^ddev start -y$/m);
  assert.match(b.calls, /^ddev exec -s home-assistant -d \/var\/www\/html curl -s -o \/dev\/null -w '%\{http_code\}' http:\/\/127\.0\.0\.1:8123\/manifest\.json$/m);
  assert.match(b.calls, /^ddev exec -s home-assistant -d \/var\/www\/html python3 -I \/var\/www\/html\/\.webship-home-assistant\/home-assistant-app\.py onboard$/m);
  assert.match(b.calls, /^ddev exec -s home-assistant -d \/var\/www\/html python3 -I \/var\/www\/html\/\.webship-home-assistant\/home-assistant-app\.py http$/m, 'the builder\'s HTTP configuration kept where the release keeps it');
  assert.match(b.calls, /^ddev exec -s home-assistant -d \/var\/www\/html python3 -I \/var\/www\/html\/\.webship-home-assistant\/home-assistant-app\.py ready$/m);
  assert.match(b.calls, /^app onboard \{"username": "admin", "password": "dD\.123123ddd", "name": "Webship admin", "analytics": false, "demo": true\}$/m, 'the account on the script\'s input');
  assert.doesNotMatch(b.calls, /^ddev [^\n]*dD\.123123ddd/m, 'never on a command line');
  assert.doesNotMatch(b.stdout + b.stderr, /dD\.123123ddd/, 'and never printed');
  assert.match(b.stdout, /^ {2}admin: made, the owner of the app$/m);
  assert.match(b.stdout, /^ {2}the onboarding is done: analytics off \(core\/config\/plugin\.home-assistant\.settings\.yml\)$/m);
  const order = ['drop_database', 'ddev config', 'ddev start -y', 'manifest.json', 'app.py onboard', 'app.py http', 'app.py ready'].map((s) => b.calls.indexOf(s));
  assert.ok(order.every((i) => i >= 0), b.calls);
  assert.deepStrictEqual([...order].sort((x, y) => x - y), order, 'in order');
  assert.match(b.stdout, /^Starting the app: Home Assistant 2026\.11\.3 on ddev, its configuration in config\/ \(demo on\)\.$/m);
  assert.match(b.stdout, /^dev home is served: Home Assistant 2026\.11\.3, its configuration in config\/\.$/m);
  assert.match(b.stdout, /^Go to https:\/\/home\.ddev\.site$/m);
});

test('--release 2026.5.4 runs the line six months before, from its own image by digest; demo "off" leaves the demo out', () => {
  const b = build({ env: { RELEASE: '2026.5.4' } });
  assert.strictEqual(b.status, 0, b.stderr + b.stdout);
  assert.strictEqual(fs.readFileSync(path.join(b.project, '.ddev', '.env'), 'utf8'), `HOME_ASSISTANT_IMAGE=${IMAGE_5}\n`);
  assert.strictEqual(fs.readFileSync(path.join(b.project, '.webship-home-assistant', 'release'), 'utf8'), '2026.5.4\n');
  assert.match(b.stdout, /is served: Home Assistant 2026\.5\.4/);
  const root = tmp('nodemo');
  fs.mkdirSync(path.join(root, 'core', 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'core', 'config', 'plugin.home-assistant.settings.yml'), 'home_assistant:\n  demo: "off"\n');
  const off = build({ env: { WORKSPACE_CONFIG: path.join(root, 'core', 'config') } });
  assert.strictEqual(off.status, 0, off.stderr + off.stdout);
  assert.doesNotMatch(fs.readFileSync(path.join(off.project, '.webship-home-assistant', 'configuration.yaml'), 'utf8'), /^demo:/m);
  assert.match(off.calls, /"demo": false/);
});

test('an app whose owner is there: it says so; one whose password differs fails; without --add-users or --install less is done', () => {
  const there = build({ env: { SETUP: 'there' } });
  assert.strictEqual(there.status, 0, there.stderr + there.stdout);
  assert.match(there.stdout, /The app has its owner already\.\n {2}admin: signs in with the workspace's password/);
  const refused = build({ env: { SETUP: 'refused' } });
  assert.strictEqual(refused.status, 1, 'an app whose owner the workspace\'s password does not sign in fails the build');
  assert.match(refused.stderr, /does not sign "admin" in/);
  const install = build({ env: { ADD_USERS: '' } });
  assert.strictEqual(install.status, 0, install.stderr + install.stdout);
  assert.match(install.calls, /manifest\.json/);
  assert.doesNotMatch(install.calls, /app\.py onboard/, 'no owner is made');
  assert.match(install.stdout, /Its owner is made on its first page \(its onboarding\), or with: bash cmd-tools-add-users\.sh home homeassistant/);
  assert.match(install.stdout, /Home Assistant 2026\.11\.3 tries the builder's HTTP configuration \(the project's address through DDEV's router\) for 5 minutes\n {2}from its first start: keep it when the app asks after its onboarding, or let cmd-tools-add-users\.sh keep it\./);
  const older = build({ env: { ADD_USERS: '', RELEASE: '2026.5.4' } });
  assert.doesNotMatch(older.stdout, /tries the builder's HTTP configuration/, '2026.5 takes the lines in configuration.yaml');
  const b = build({ env: { INSTALL: '', ADD_USERS: '' } });
  assert.strictEqual(b.status, 0, b.stderr + b.stdout);
  assert.doesNotMatch(b.calls, /^ddev start|ddev exec/m, 'nothing is started');
  assert.match(b.stdout, /Serve it with: cd home && ddev start/);
});

test('a bad name, a release it does not run, an unproven runtime, a workspace without the runtimes or the database hook stop the build first', () => {
  for (const [env, layerOf, message] of [
    [{ NAME: 'Home_1' }, '', /The project name Home_1 must be small letters, digits and dashes/],
    [{ RELEASE: '2025.1.0' }, '', /Home Assistant 2025\.1\.0 is not a release this builder runs: --release 2026\.11\.3 or 2026\.5\.4\. Nothing was changed\./],
    [{ RUNTIME: 'docker' }, '', /--runtime docker needs a Webship Workspace with the container runtimes \(webship\/workspace#694\)/],
    [{}, layer('lando', 'http://127.0.0.1:43212'), /builds on DDEV, Docker Compose, Podman and Kubernetes for now \(--runtime ddev, docker, podman or kubernetes\), not on lando/],
    [{}, 'runtime_of() { echo docker ; }', /Home Assistant on docker needs a Webship Workspace whose runtimes take an application's own image \(webship\/workspace#841\)/],
    [{}, 'unset -f export_project_db', /it needs Webship Workspace 1\.0\.42 or newer \(webship\/workspace#937\)\. Update the workspace\. Nothing was changed\./],
  ] as Array<[Record<string, string>, string, RegExp]>) {
    const b = build({ env, layer: layerOf });
    assert.strictEqual(b.status, 1, JSON.stringify(env) + b.stdout);
    assert.match(b.stdout, message);
    assert.strictEqual(b.calls, '', `nothing ran: ${JSON.stringify(env)}`);
    assert.ok(!fs.existsSync(b.project), 'no project folder was made');
  }
});

for (const [rt, url] of [['docker', 'http://127.0.0.1:43210'], ['podman', 'http://127.0.0.1:43211'], ['kubernetes', 'http://172.18.0.2:30080']]) {
  test(`on ${rt}: the app's image as the stack without its s6, serve.sh as the web container's server; never a ddev.site`, () => {
    const b = build({ layer: layer(rt, url), env: { RUNTIME: rt } });
    assert.strictEqual(b.status, 0, b.stderr + b.stdout);
    assert.match(b.calls, /^rt_claim homeassistant$/m);
    assert.ok(b.calls.includes(`\nrt_stack image ${IMAGE_11}\n`), b.calls);
    assert.match(b.calls, /^rt_web_build home-assistant: ENTRYPOINT \[\] $/m, 'the image\'s s6 is not its init: the runtime\'s start runs as it is');
    assert.ok(b.calls.indexOf('rt_stack image') < b.calls.indexOf('rt_web_build'), 'after the stack');
    assert.match(b.calls, /^rt_serve 8123$/m);
    assert.strictEqual(b.serve, 'export TZ=Etc/UTC && exec sh /var/www/html/.webship-home-assistant/serve.sh\n');
    assert.ok(b.calls.indexOf('ddev config') < b.calls.indexOf('rt_claim'), 'the claim after the runtime\'s files are written');
    assert.match(b.calls, /^ddev exec -s web -d \/var\/www\/html python3 -I \/var\/www\/html\/\.webship-home-assistant\/home-assistant-app\.py onboard$/m, 'the onboarding in the web container');
    assert.ok(!fs.existsSync(path.join(b.project, '.ddev', 'docker-compose.home-assistant.yaml')), 'no DDEV file');
    assert.doesNotMatch(fs.readFileSync(path.join(b.project, '.webship-home-assistant', 'configuration.yaml'), 'utf8'), /^http:/m, 'no router in front of the app: no http: lines');
    assert.match(fs.readFileSync(path.join(b.project, '.webship-home-assistant', 'configuration.yaml'), 'utf8'), /^demo:$/m);
    assert.match(b.stdout, new RegExp(`^Go to ${url.replace(/[.:/]/g, '\\$&')}$`, 'm'));
    assert.doesNotMatch(b.stdout, /ddev\.site/);
  });
}

test('a project of the builder is known by DDEV\'s file, else by the core\'s rt_is_platform', () => {
  const p = project('app');
  assert.strictEqual(bash(`homeassistant_is_project ${p.dir}`).status, 0);
  fs.rmSync(path.join(p.dir, '.ddev', 'config.home-assistant.yaml'));
  assert.strictEqual(bash(`homeassistant_is_project ${p.dir}`).status, 1);
  assert.strictEqual(bash(`rt_is_platform() { [ "$1" = ${p.dir} ] && [ "$2" = homeassistant ] ; } ; homeassistant_is_project ${p.dir}`).status, 0);
});

test('the users tools: add-users does the onboarding or says the owner is there; cancel-users changes nothing', () => {
  const a = appFolder();
  fs.mkdirSync(path.join(a.dir, '.ddev'), { recursive: true });
  fs.writeFileSync(path.join(a.dir, '.ddev', 'config.home-assistant.yaml'), '#\n');
  const env = { WORKSPACE_ROOT: a.root, WORKSPACE_SCRIPTS: a.scripts, doc_name: 'dev' };
  const add = bash('PROJECT_NAME=home ; add_homeassistant_users', { ...env, SETUP: 'there' });
  assert.strictEqual(add.status, 0, add.stderr + add.stdout);
  assert.match(add.stdout, /User name: admin \(Webship admin\)\n.*User role: owner \(made by the app's onboarding\)\n.*User password: the workspace's \(set_homeassistant_users\), not printed/);
  assert.doesNotMatch(add.stdout, /dD\.123123ddd/);
  assert.match(add.calls, /app\.py onboard[\s\S]*app\.py http[\s\S]*app\.py ready/, 'then the HTTP configuration is kept, and the app is checked');
  const refused = bash('PROJECT_NAME=home ; add_homeassistant_users', { ...env, SETUP: 'refused' });
  assert.notStrictEqual(refused.status, 0);
  const cancel = bash('PROJECT_NAME=home ; cancel_homeassistant_users', env);
  assert.strictEqual(cancel.status, 0);
  assert.match(cancel.stdout, /admin: the owner of a Home Assistant app can be neither removed nor kept from signing in\. Nothing was changed\./);
  assert.strictEqual(cancel.calls, '', 'nothing ran');
});

test('Backup: one of Home Assistant\'s own backups, copied out of config/backups, taken out of its list; gzipped under a .gz name', () => {
  const a = appFolder();
  for (const name of ['a.tar', 'before-remove.sql.gz']) {
    const r = bash(`homeassistant_export_db ${a.root}/${name}`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts });
    assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    const raw = fs.readFileSync(path.join(a.root, name));
    const copy = (name.endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString();
    assert.strictEqual(copy, 'the backup of the live configuration\n', 'the app\'s own backup of its live configuration');
    assert.match(r.calls, /^ddev exec -s home-assistant -d \/var\/www\/html python3 -I \/var\/www\/html\/\.webship-home-assistant\/home-assistant-app\.py backup$/m);
    assert.match(r.calls, /^app delete 90b41bcb /m, 'taken out of the app\'s own list again');
    assert.deepStrictEqual(fs.readdirSync(path.join(a.dir, 'config', 'backups')), [], 'no backup piles up in the project');
    assert.doesNotMatch(r.calls, /^ddev (start|stop)/m, 'a running app is left running');
    assert.match(r.stdout, new RegExp(`The configuration and the database of home \\(Home Assistant 2026\\.11\\.3\\) are in ${a.root}/${name.replace(/\./g, '\\.')}: one of its own backups \\(.+, with its database\\)\\.`));
  }
  assert.strictEqual(bash('homeassistant_db_extension').stdout.trim(), '.tar');
});

test('Backup of a stopped app starts it for the backup and stops it again; a backup that fails leaves no file', () => {
  const a = appFolder();
  let r = bash(`homeassistant_export_db ${a.root}/s.tar`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts, STOPPED: 'yes' });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /The app of home is not running: it is started for its backup, and stopped again after\./);
  const at = ['ddev start -y', 'app.py backup', 'ddev stop'].map((s) => r.calls.indexOf(s));
  assert.ok(at.every((i) => i >= 0) && at[0] < at[1] && at[1] < at[2], r.calls);
  r = bash(`homeassistant_export_db ${a.root}/f.tar`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts, FAIL: 'backup' });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /The app's backup failed: the disk is full\nThe app of home could not make its backup\./);
  assert.ok(!fs.existsSync(path.join(a.root, 'f.tar')), 'no file is left');
  fs.rmSync(path.join(a.dir, 'config', '.storage'), { recursive: true });
  r = bash(`homeassistant_export_db ${a.root}/n.tar`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /home has no configuration yet \(config\/\.storage\)/);
});

test('Restore: the backup checked by the app\'s script, said what it replaces, restored by Home Assistant\'s own restore, the copy gone', () => {
  const a = appFolder();
  for (const gz of [false, true]) {
    let file = backupTar(a.root, 'b.tar');
    if (gz) { fs.writeFileSync(`${file}.gz`, zlib.gzipSync(fs.readFileSync(file))); file = `${file}.gz`; }
    const r = bash(`homeassistant_import_db ${file}`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts });
    assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    const steps = ['app.py check /var/www/html/.webship-home-assistant/restore-', 'app.py restore /var/www/html/.webship-home-assistant/restore-'];
    const at = steps.map((s) => r.calls.indexOf(s));
    assert.ok(at.every((i) => i >= 0) && at[0] < at[1], r.calls);
    assert.match(r.calls, /app\.py check \/var\/www\/html\/\.webship-home-assistant\/restore-\d+\.tar 2026\.11\.3$/m, 'checked for the app\'s release');
    assert.match(fs.readFileSync(path.join(a.dir, 'config', 'state'), 'utf8'), /backup\.json/, 'the app was given the backup as a plain tar');
    assert.match(r.stdout, /This replaces the configuration and the database of home \(Home Assistant 2026\.11\.3: config\/, but for its backups\) with b\.tar(\.gz)?, a backup of Home Assistant 2026\.11\.3 made 2026-11-28 06:18 UTC/);
    assert.match(r.stdout, /The configuration and the database of home are now b\.tar(\.gz)?'s\./);
    assert.deepStrictEqual(fs.readdirSync(path.join(a.dir, '.webship-home-assistant')).filter((f) => f.startsWith('restore-')), [], 'the copy is gone');
    assert.doesNotMatch(r.calls, /^ddev (start|stop)/m, 'a running app is left running: it restarts itself to restore');
  }
});

test('Restore refuses what is not one of Home Assistant\'s backups, or one the app\'s script refuses, and changes nothing', () => {
  const a = appFolder('2026.5.4');
  const live = () => fs.readFileSync(path.join(a.dir, 'config', 'state'), 'utf8');
  const before = live();
  fs.writeFileSync(path.join(a.root, 'notes.tar'), 'not a tar');
  backupTar(a.root, 'nojson.tar', { json: false });
  fs.writeFileSync(path.join(a.root, 'sql.sql.gz'), zlib.gzipSync('-- a dump of SQL\nCREATE TABLE x ();\n'));
  for (const file of ['notes.tar', 'nojson.tar', 'sql.sql.gz']) {
    const r = bash(`homeassistant_import_db ${a.root}/${file}`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts });
    assert.strictEqual(r.status, 1, file);
    assert.match(r.stderr, /is not one of Home Assistant's backups \(a tar that holds its backup\.json, as the plugin's Backup and Home Assistant's Backups page write it\)\. Nothing was changed\./);
    assert.strictEqual(r.calls, '', `nothing ran: ${file}`);
  }
  backupTar(a.root, 'newer.tar');
  let r = bash(`homeassistant_import_db ${a.root}/newer.tar`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts, FAIL: 'check' });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /newer than this app's 2026\.5\.4: an app restores a backup of its own release or an older one\.\nnewer\.tar cannot be put back into home \(Home Assistant 2026\.5\.4\)\. Nothing was changed\./);
  assert.doesNotMatch(r.calls, /app\.py restore/, 'the app was not asked to restore it');
  assert.strictEqual(live(), before, 'the configuration as it was');
  assert.deepStrictEqual(fs.readdirSync(path.join(a.dir, '.webship-home-assistant')).filter((f) => f.startsWith('restore-')), [], 'no copy is left');
  r = bash(`homeassistant_import_db ${a.root}/newer.tar`, { CWD: a.dir, WORKSPACE_SCRIPTS: a.scripts, FAIL: 'restore' });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /Home Assistant did not restore the backup: it could not read it\nHome Assistant did not restore newer\.tar into home\./);
  assert.deepStrictEqual(fs.readdirSync(path.join(a.dir, '.webship-home-assistant')).filter((f) => f.startsWith('restore-')), [], 'no copy is left');
});

test('the builder takes the releases and the runtimes it is proven on, and the flags of every builder', () => {
  const args = read('scripts/args/arg-home-assistant.sh');
  const parser = args.slice(args.indexOf('\n', args.indexOf('<<ARGEOF')) + 1, args.lastIndexOf('\nARGEOF')).replace(/\$\{[a-z_]+\}/g, '');
  const py = `import argparse, json, sys\nparser = argparse.ArgumentParser()\n${parser}\nprint(json.dumps(vars(parser.parse_args(sys.argv[1:]))))`;
  const parse = (...argv: string[]) => spawnSync('python3', ['-I', '-c', py, ...argv], { encoding: 'utf8' });
  const ok = parse('home', '--release', '2026.5.4', '--runtime', 'kubernetes', '-i', '-a', '-l');
  assert.strictEqual(ok.status, 0, ok.stderr);
  assert.deepStrictEqual(JSON.parse(ok.stdout), { PROJECT_NAME: 'home', RELEASE: '2026.5.4', RUNTIME: 'kubernetes', install: true, add_users: true, launch: true });
  assert.deepStrictEqual([JSON.parse(parse('home').stdout).RUNTIME, JSON.parse(parse('home').stdout).RELEASE], ['_none_', '2026.11.3']);
  assert.notStrictEqual(parse('home', '--runtime', 'lando').status, 0, 'a runtime it is not proven on');
  assert.notStrictEqual(parse('home', '--release', '2025.1.0').status, 0, 'a release it does not run');
  assert.match(read('scripts/functions/fun-home-assistant.sh'), /^readonly HOME_ASSISTANT_RUNTIMES='ddev docker podman kubernetes';$/m);
  assert.match(read('scripts/functions/fun-home-assistant.sh'), /^readonly HOME_ASSISTANT_RELEASES='2026\.11\.3 2026\.5\.4';$/m);
});

test('the first feature names no product or platform in the words of a step, and leaves every light as it found it', () => {
  const feature = read('testing/site.feature');
  const steps = feature.split('\n').filter((l) => /^\s*(Given|When|Then|And|But) /.test(l));
  assert.ok(steps.length >= 12);
  for (const s of steps) assert.doesNotMatch(s.replace(/"[^"]*"/g, '""'), /home.?assistant|drupal|wordpress|joomla|python|node/i, s);
  for (const name of ['Bed Light']) {
    const on = feature.indexOf(`turn "${name}" on`);
    assert.ok(on > 0 && feature.indexOf(`turn "${name}" off`, on) > on, `${name} is turned off again after it is turned on`);
  }
  const off = feature.indexOf('"light.turn_off" on "light.office_rgbw_lights"');
  assert.ok(off > 0 && feature.indexOf('"light.turn_on" on "light.office_rgbw_lights"', off) > off, 'the light switched off through the API is switched on again');
});
