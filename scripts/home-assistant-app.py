#!/usr/bin/env python3
"""What the Home Assistant builder of the Webship Workspace asks of an app, through the app's own ways in: its
onboarding API, its login flow, its REST API, its WebSocket API and its backups, the calls its own pages make. Run in
the app's container with the image's own Python (python3 -I): its standard library, and aiohttp, which Home Assistant
itself runs on, for the WebSocket API and the upload of a backup.

    python3 -I home-assistant-app.py <what> [arguments]

The account comes on the input as JSON ({"username", "password", "name", "analytics", "demo"}) for every <what> but
check: never an argument, never printed.

    onboard                 the onboarding, when the app has not had it: its owner, the core configuration as the app
                            has it, analytics as the plugin's settings say, the integration step; when it has had it,
                            the owner signs in instead
    ready                   the app answers and its owner signs in (with the demo on, once the demo's devices are in)
    restart                 the app's own restart: it checks its configuration, exits with code 100, and serve.sh
                            starts it again; then the app answering again
    http                    the builder's http: lines (the project's address through DDEV's router) kept where the
                            app's release keeps them: in configuration.yaml up to 2026.10; from 2026.11 on in the
                            app's own store, where they arrive on trial at its first start and revert after 5 minutes
                            unless kept, so they are kept (as the app's own dialog does), taken out of
                            configuration.yaml, and the app restarted on them
    backup                  a backup of the whole app by its own backups (backup.local, with its database), waited for:
                            its id and its file, a tab between them
    delete <id>             the backup taken out of the app's backups, and its file with it
    check <file> <version>  is <file> a whole backup of Home Assistant that an app of <version> restores? (no account)
    restore <file>          <file> uploaded to the app's backups and restored with its database: the app restarts to
                            restore it, then again on it; the uploaded copy is taken out of its backups after
"""
import asyncio
import gzip
import json
import os
import re
import sys
import tarfile
import time
import urllib.error
import urllib.parse
import urllib.request

BASE = 'http://127.0.0.1:8123'
CLIENT = BASE + '/'
IN_PROJECT = '/var/www/html'
OWN = IN_PROJECT + '/.webship-home-assistant'
# The proxies the builder's http: lines trust (homeassistant_write_own): the addresses of the container networks.
PROXIES = ['127.0.0.1', '::1', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16']
# The builder's http: lines in config/configuration.yaml, from their comment to the end of the block.
HTTP_LINES = re.compile(r"\n# Added by the Home Assistant builder of the Webship Workspace at the app's first start: the project's address[^\n]*\n(?:#[^\n]*\n)*http:\n(?:[ \t]+[^\n]*\n)+")


class Stop(Exception):
    """A reason to stop, said as it is."""


def say(message):
    print(message, flush=True)


def call(method, path, body=None, token=None, form=False, timeout=60):
    """One call to the app's HTTP API: its status and its answer (JSON when it is)."""
    headers = {}
    data = None
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if body is not None:
        if form:
            headers['Content-Type'] = 'application/x-www-form-urlencoded'
            data = urllib.parse.urlencode(body).encode()
        else:
            headers['Content-Type'] = 'application/json'
            data = json.dumps(body).encode()
    request = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            status, text = response.status, response.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as err:
        status, text = err.code, err.read().decode('utf-8', 'replace')
    try:
        answer = json.loads(text)
    except ValueError:
        answer = text
    return status, answer


def answers():
    """Does the app serve its pages?"""
    try:
        return call('GET', '/manifest.json', timeout=5)[0] == 200
    except (OSError, ValueError):
        return False


def wait_for(ok, seconds, every=1.0):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if ok():
            return True
        time.sleep(every)
    return ok()


def must(status, answer, what):
    if status >= 400:
        raise Stop(f'{what}: the app answered {status} ({str(answer)[:160]})')
    return answer


def token_from(code):
    status, answer = call('POST', '/auth/token', {'grant_type': 'authorization_code', 'code': code, 'client_id': CLIENT}, form=True)
    return must(status, answer, 'The token')['access_token']


def sign_in(account):
    """The owner signs in through the login flow, as the sign-in page does: a token of the app's own."""
    flow = must(*call('POST', '/auth/login_flow', {'client_id': CLIENT, 'handler': ['homeassistant', None], 'redirect_uri': CLIENT}), 'The login flow')
    status, answer = call('POST', '/auth/login_flow/' + flow['flow_id'], {'username': account['username'], 'password': account['password'], 'client_id': CLIENT})
    if status >= 400 or not isinstance(answer, dict) or answer.get('type') != 'create_entry':
        raise Stop(f'The workspace\'s password does not sign "{account["username"]}" in.')
    return token_from(answer['result'])


async def _ws(token, commands, seconds):
    import aiohttp  # Home Assistant's own, in its image.
    results = []
    async with aiohttp.ClientSession() as session:
        async with session.ws_connect(BASE + '/api/websocket', max_msg_size=0) as socket:
            await socket.receive_json(timeout=seconds)
            await socket.send_json({'type': 'auth', 'access_token': token})
            if (await socket.receive_json(timeout=seconds)).get('type') != 'auth_ok':
                raise Stop('The WebSocket API refused the owner\'s token.')
            for number, command in enumerate(commands, 1):
                await socket.send_json({'id': number, **command})
                while True:
                    message = await socket.receive_json(timeout=seconds)
                    if message.get('id') == number and message.get('type') == 'result':
                        break
                if not message.get('success'):
                    raise Stop(f'{command["type"]}: {(message.get("error") or {}).get("message", message)}')
                results.append(message.get('result'))
    return results


def ws(token, *commands, seconds=60):
    """WebSocket commands, in order, on one connection: their results."""
    return asyncio.run(_ws(token, list(commands), seconds))


def account_in():
    try:
        account = json.loads(sys.stdin.read())
        assert account['username'] and account['password']
        return account
    except (ValueError, KeyError, AssertionError, TypeError):
        raise Stop('The account comes on the input, as JSON with its username and its password.')


def onboard(account):
    status, steps = call('GET', '/api/onboarding')
    done = {s.get('step'): s.get('done') for s in steps} if status == 200 and isinstance(steps, list) else {}
    if status == 404 or done.get('user'):
        say('  The app has its owner already.')
        sign_in(account)
        say(f'  {account["username"]}: signs in with the workspace\'s password')
        return
    must(status, steps, 'The onboarding')
    made = must(*call('POST', '/api/onboarding/users', {'client_id': CLIENT, 'name': account.get('name') or account['username'],
                                                         'username': account['username'], 'password': account['password'],
                                                         'language': 'en'}), 'The owner')
    token = token_from(made['auth_code'])
    say(f'  {account["username"]}: made, the owner of the app')
    if not done.get('core_config'):
        must(*call('POST', '/api/onboarding/core_config', {}, token=token), 'The core configuration')
    if not done.get('analytics'):
        must(*call('POST', '/api/onboarding/analytics', {}, token=token), 'Analytics')
    if account.get('analytics'):
        ws(token, {'type': 'analytics/preferences', 'preferences': {'base': True}})
    if not done.get('integration'):
        must(*call('POST', '/api/onboarding/integration', {'client_id': CLIENT, 'redirect_uri': CLIENT + '?auth_callback=1'}, token=token), 'The integration step')
    say(f'  the onboarding is done: analytics {"on" if account.get("analytics") else "off"} (core/config/plugin.home-assistant.settings.yml)')


def states(token):
    return must(*call('GET', '/api/states', token=token), 'The states')


def running(token):
    """The app's own state: it serves its pages and its API while it starts, and takes a restart only once it runs (a
    stop asked before is dropped)."""
    return must(*call('GET', '/api/config', token=token), 'The configuration')


def ready(account, quiet=False):
    if not wait_for(answers, 300):
        raise Stop('The app does not serve its pages at ' + BASE + ' in its container.')
    token = sign_in(account)
    if not wait_for(lambda: running(token).get('state') == 'RUNNING', 300, every=1):
        raise Stop(f'The app did not finish its start in 300 s (its state: {running(token).get("state")}).')
    version = running(token).get('version')
    count = len(states(token))
    if account.get('demo'):
        wait_for(lambda: any(s['entity_id'] == 'light.bed_light' for s in states(token)), 120, every=2)
        listed = states(token)
        if not any(s['entity_id'] == 'light.bed_light' for s in listed):
            raise Stop('The demo\'s devices did not come in 120 s (is demo: in config/configuration.yaml?).')
        count = len(listed)
    if not quiet:
        say(f'  Home Assistant {version} answers, its owner signs in: {count} entities{" (the demo on)" if account.get("demo") else ""}')
    return token


def restart(account):
    token = ready(account, quiet=True)
    started = time.monotonic()
    try:
        status, answer = call('POST', '/api/services/homeassistant/restart', {}, token=token)
        if status >= 400:
            raise Stop(f'The app refused to restart: {str(answer)[:200]}')
    except OSError:
        pass  # It stopped as it answered.
    if not wait_for(lambda: not answers(), 120, every=0.5):
        raise Stop('The app did not stop for its restart in 120 s.')
    ready(account, quiet=True)
    say(f'  Home Assistant restarted itself (exit code 100) and answers again: {time.monotonic() - started:.1f} s')


def ours(conf):
    """Is it the builder's HTTP configuration: the project's address taken through the router?"""
    return bool(conf) and bool(conf.get('use_x_forwarded_for')) and '172.16.0.0/12' in [str(p) for p in conf.get('trusted_proxies') or []]


def keep_http(account, token):
    """Keep the builder's http: lines where the app's release keeps them (see http)."""
    additions = os.path.join(OWN, 'configuration.yaml')
    if not os.path.isfile(additions) or not re.search(r'^http:', open(additions).read(), re.M):
        say('  the HTTP configuration: Home Assistant\'s own (no router in front of the app on this runtime)')
        return
    try:
        conf = ws(token, {'type': 'http/config'})[0]
    except Stop as err:
        if 'unknown' not in str(err).lower():
            raise
        say('  the HTTP configuration: the builder\'s http: lines in configuration.yaml, as this release takes it')
        return
    pending, stable = conf.get('pending'), conf.get('stable') or {}
    trial = pending if pending and not pending.get('error') else None
    if trial and ours(trial):
        ws(token, {'type': 'http/config/promote'})
        say('  the HTTP configuration: the builder\'s, kept in the app\'s own store (its trial promoted)')
    elif not ours(stable):
        # The trial reverted (not kept within its 5 minutes), or the store holds another one: the builder's again, on
        # trial (the app restarts on it), then kept.
        config = {k: v for k, v in stable.items() if k not in ('created_at', 'error', 'error_message')}
        config.update({'use_x_forwarded_for': True, 'trusted_proxies': PROXIES})
        ws(token, {'type': 'http/config/configure', 'config': config})
        if not wait_for(lambda: not answers(), 120, every=0.5):
            raise Stop('The app did not restart on the builder\'s HTTP configuration in 120 s.')
        token = ready(account, quiet=True)
        ws(token, {'type': 'http/config/promote'})
        say('  the HTTP configuration: the builder\'s again, kept in the app\'s own store')
    else:
        say('  the HTTP configuration: the builder\'s, in the app\'s own store already')
    # The app ignores the lines from now on, and would list them as a repair: they go, and it restarts without them.
    path = os.path.join(IN_PROJECT, 'config', 'configuration.yaml')
    text = open(path).read()
    left = HTTP_LINES.sub('', text, count=1)
    if left != text:
        with open(path, 'w') as handle:
            handle.write(left)
        restart(account)
        say('  the builder\'s http: lines taken out of configuration.yaml, which the app reads them from no more')


def http(account):
    keep_http(account, ready(account, quiet=True))


def backup_file(backup_id):
    """The file of a backup of the app's own (backup.local) in its backups folder, by the id its backup.json gives."""
    folder = IN_PROJECT + '/config/backups'
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        if not name.endswith('.tar'):
            continue
        try:
            with tarfile.open(os.path.join(folder, name), 'r:') as tar:
                meta = json.load(tar.extractfile(member(tar, 'backup.json')))
        except (OSError, ValueError, KeyError, tarfile.TarError, AttributeError):
            continue
        if meta.get('slug') == backup_id:
            return os.path.join(folder, name)
    return None


def backup(account):
    token = ready(account, quiet=True)
    before = {b['backup_id'] for b in ws(token, {'type': 'backup/info'})[0].get('backups', [])}
    name = 'Webship Workspace backup ' + time.strftime('%Y-%m-%d %H%M%S UTC', time.gmtime())
    ws(token, {'type': 'backup/generate', 'agent_ids': ['backup.local'], 'include_database': True,
               'include_homeassistant': True, 'name': name})
    made = None
    end = time.monotonic() + 1800
    while time.monotonic() < end:
        info = ws(token, {'type': 'backup/info'})[0]
        new = [b for b in info.get('backups', []) if b['backup_id'] not in before and b.get('name') == name]
        if new and info.get('state', 'idle') == 'idle':
            made = new[0]
            break
        event = info.get('last_action_event') or {}
        if event.get('manager_state') == 'create_backup' and event.get('state') == 'failed':
            raise Stop(f'The app\'s backup failed: {event.get("reason")}')
        time.sleep(1)
    if not made:
        raise Stop('The app\'s backup did not finish in 30 minutes.')
    path = backup_file(made['backup_id'])
    if not path:
        raise Stop('The app made its backup, but its file is not in config/backups.')
    say(f'{made["backup_id"]}\t{path}')


def delete(account, backup_id):
    ws(sign_in(account), {'type': 'backup/delete', 'backup_id': backup_id})


def member(tar, name):
    for m in tar.getmembers():
        if m.name.lstrip('./') == name or m.name == name:
            return m
    raise KeyError(name)


def release(version):
    m = re.match(r'^(\d+)\.(\d+)\.(\d+)', str(version or ''))
    return tuple(int(x) for x in m.groups()) if m else None


def check(path, version):
    """Is it a whole backup of Home Assistant (its backup.json; its homeassistant.tar.gz read to its end, gzip's own
    check with it), not protected by a password, of a release not newer than the app's?"""
    shown = os.path.basename(path)
    try:
        with tarfile.open(path, 'r:*') as outer:
            meta = json.load(outer.extractfile(member(outer, 'backup.json')))
            inner_name = 'homeassistant.tar' + ('.gz' if meta.get('compressed', True) else '')
            inner = member(outer, inner_name)
            if meta.get('protected'):
                raise Stop(f'{shown} is protected by a password, which the workspace does not keep: download it unprotected from Home Assistant\'s Backups page.')
            # Read whole: gzip checks its own CRC and length at the end; then its files, listed.
            with outer.extractfile(inner) as raw:
                stream = gzip.GzipFile(fileobj=raw) if inner_name.endswith('.gz') else raw
                while stream.read(1 << 20):
                    pass
            files, database = 0, None
            with outer.extractfile(inner) as raw, tarfile.open(fileobj=raw, mode='r|gz' if inner_name.endswith('.gz') else 'r|') as data:
                for m in data:
                    if m.isfile():
                        files += 1
                        if m.name.lstrip('./') == 'data/home-assistant_v2.db':
                            database = m.size
    except Stop:
        raise
    except (OSError, EOFError, ValueError, KeyError, tarfile.TarError, gzip.BadGzipFile) as err:
        raise Stop(f'{shown} is not a whole backup of Home Assistant (a tar with its backup.json and homeassistant.tar.gz, as its Backups page and the plugin\'s Backup write it): {err}')
    made = (meta.get('homeassistant') or {}).get('version')
    if not release(made):
        raise Stop(f'{shown} does not say which Home Assistant made it.')
    if release(version) and release(made) > release(version):
        raise Stop(f'{shown} is a backup of Home Assistant {made}, newer than this app\'s {version}: an app restores a backup of its own release or an older one.')
    if not files:
        raise Stop(f'{shown} holds no configuration.')
    with_db = f'with its database ({database // 1024} KB)' if database is not None else 'without a database'
    say(f'a backup of Home Assistant {made} made {str(meta.get("date", ""))[:16].replace("T", " ")} UTC ("{meta.get("name", "")}"), {with_db}, {files} files')


async def _upload(token, path):
    import aiohttp  # Home Assistant's own, in its image.
    with open(path, 'rb') as handle:
        form = aiohttp.FormData()
        form.add_field('file', handle, filename=os.path.basename(path), content_type='application/x-tar')
        async with aiohttp.ClientSession() as session:
            async with session.post(BASE + '/api/backup/upload?agent_id=backup.local', data=form,
                                    headers={'Authorization': 'Bearer ' + token}) as response:
                text = await response.text()
                if response.status >= 400:
                    raise Stop(f'The upload of the backup: the app answered {response.status} ({text[:160]})')
                return json.loads(text)


def restore(account, path):
    token = ready(account, quiet=True)
    started = time.monotonic()
    backup_id = asyncio.run(_upload(token, path)).get('backup_id')
    if not backup_id:
        raise Stop('The app took the backup without an id for it.')
    try:
        ws(token, {'type': 'backup/restore', 'backup_id': backup_id, 'agent_id': 'backup.local',
                   'restore_database': True, 'restore_homeassistant': True}, seconds=600)
    except Stop:
        raise
    except Exception:
        pass  # It went down to restore as it answered.
    if not wait_for(lambda: not answers(), 120, every=0.5):
        raise Stop('The app did not stop to restore the backup in 120 s.')
    if not wait_for(answers, 600):
        raise Stop('The app did not serve its pages again in 10 minutes after the restore.')
    try:
        token = ready(account, quiet=True)
    except Stop as err:
        say(f'  The app answers on the backup\'s configuration; {err} The uploaded backup stays in its list.')
        return
    info = ws(token, {'type': 'backup/info'})[0]
    event = info.get('last_action_event') or {}
    if event.get('manager_state') == 'restore_backup' and event.get('state') == 'failed':
        raise Stop(f'Home Assistant did not restore the backup: {event.get("reason")}; its configuration is as it was.')
    if any(b['backup_id'] == backup_id for b in info.get('backups', [])):
        ws(token, {'type': 'backup/delete', 'backup_id': backup_id})
    say(f'  Home Assistant restored the backup and answers on it: {time.monotonic() - started:.1f} s')
    # A backup of an older release may bring the builder's http: lines along, which a newer one takes on trial.
    keep_http(account, token)


def main(argv):
    what = argv[1] if len(argv) > 1 else ''
    if what == 'check' and len(argv) == 4:
        return check(argv[2], argv[3])
    if what in ('onboard', 'ready', 'restart', 'http', 'backup') and len(argv) == 2:
        account = account_in()
        return {'onboard': onboard, 'ready': ready, 'restart': restart, 'http': http, 'backup': backup}[what](account)
    if what in ('delete', 'restore') and len(argv) == 3:
        account = account_in()
        return (delete if what == 'delete' else restore)(account, argv[2])
    raise Stop('Usage: python3 -I home-assistant-app.py onboard|ready|restart|http|backup | delete <id> | check <file> <version> | restore <file>')


if __name__ == '__main__':
    try:
        main(sys.argv)
    except Stop as err:
        print(err, file=sys.stderr, flush=True)
        sys.exit(1)
