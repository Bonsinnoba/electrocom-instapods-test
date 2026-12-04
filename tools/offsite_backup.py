"""Operator-only encrypted backup and isolated restore drill. No retention/deletion policy."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import tempfile
import time

RESTIC_IMAGE = 'restic/restic@sha256:c907f4b76cf63e41517573a37b0319ff78b83db524aac3401a1cf54521d8f2a4'

def run(args, **kwargs):
    result = subprocess.run(args, capture_output=True, **kwargs)
    if result.returncode:
        raise RuntimeError('Backup operation failed; no credentials or SQL are written to the console.')
    return result.stdout

def private_file(path):
    path = Path(path).resolve(strict=True)
    if not path.is_file() or path.stat().st_mode & (stat.S_IRWXG | stat.S_IRWXO):
        raise RuntimeError('Secret/configuration files must be regular files with mode 0600.')
    return path

def volume_path(name):
    if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}', name):
        raise RuntimeError('Invalid source volume name.')
    return Path(run(['docker', 'volume', 'inspect', name, '--format', '{{.Mountpoint}}']).decode().strip()).resolve(strict=True)

def digest(path):
    with path.open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()

def latest_dump(root):
    files = sorted(root.glob('snapshot_*.sql.gz'), reverse=True)
    if not files:
        raise RuntimeError('Create a retained database snapshot first.')
    dump = files[0]
    if dump.is_symlink() or time.time() - dump.stat().st_mtime > 90000:
        raise RuntimeError('Database snapshot is not a recent regular file.')
    expected = (root / (dump.name + '.sha256')).read_text().split()[0]
    if not re.fullmatch(r'[a-f0-9]{64}', expected) or digest(dump) != expected:
        raise RuntimeError('Database snapshot checksum failed.')
    return dump, expected

def upload_manifest(root):
    values = {}
    for path in sorted(root.rglob('*')):
        if path.is_symlink():
            raise RuntimeError('Resolve source upload symlinks before backup.')
        if path.is_file():
            values[path.relative_to(root).as_posix()] = digest(path)
    return values

def backend(config, extra_mounts=()):
    password = private_file(config['password_file'])
    repository = config.get('repository')
    local = repository and repository.startswith('/')
    if not repository or '\n' in repository or '\x00' in repository:
        raise RuntimeError('Set an explicit repository after selecting a destination.')
    if not local and not repository.startswith(('s3:', 'sftp:', 'rest:')):
        raise RuntimeError('Only explicit local, S3, SFTP or rest-server repositories are supported.')
    if re.search(r'://[^/]*:[^/]*@', repository) or '?' in repository:
        raise RuntimeError('Keep repository credentials in the private environment file, not URLs.')
    args = ['docker', 'run', '--rm', '--read-only', '--cap-drop=ALL', '--cap-add=DAC_READ_SEARCH', '--cap-add=CHOWN', '--cap-add=FOWNER', '--security-opt=no-new-privileges',
            '--tmpfs', '/tmp:rw,noexec,nosuid,size=128m', '--network', 'none' if local else 'bridge',
            '-e', 'RESTIC_PASSWORD_FILE=/run/secrets/password', '-e', 'RESTIC_CACHE_DIR=/tmp/cache',
            '-v', str(password) + ':/run/secrets/password:ro']
    if local:
        repo = Path(repository).resolve()
        if repo == Path('/') or repo in password.parents:
            raise RuntimeError('Unsafe repository path.')
        repo.mkdir(mode=0o700, parents=True, exist_ok=True)
        args += ['-v', str(repo) + ':/repository', '-e', 'RESTIC_REPOSITORY=/repository']
    else:
        args += ['-e', 'RESTIC_REPOSITORY=' + repository]
    if config.get('credentials_file'):
        args += ['--env-file', str(private_file(config['credentials_file']))]
    # SSH credentials/host keys are optional and must be supplied explicitly.
    if config.get('ssh_directory'):
        ssh = Path(config['ssh_directory']).resolve(strict=True)
        if not (ssh / 'known_hosts').is_file():
            raise RuntimeError('Pinned SSH host keys are required.')
        args += ['-v', str(ssh) + ':/root/.ssh:ro']
    for source, target, readonly in extra_mounts:
        args += ['-v', str(source) + ':' + target + (':ro' if readonly else '')]
    image = config.get('restic_image', RESTIC_IMAGE)
    if not re.fullmatch(r'[a-zA-Z0-9./_-]+@sha256:[a-f0-9]{64}', image):
        raise RuntimeError('Pin the backup image by digest.')
    return args + [image]

def mysql_restore(dump, work, image):
    # This isolated instance cannot reach the application network or host database.
    name = 'electrocom-restore-check-' + secrets.token_hex(6)
    env = work / 'mysql.env'
    env.write_text('MYSQL_DATABASE=restore_check\nMYSQL_ROOT_PASSWORD=' + secrets.token_hex(32) + '\n')
    env.chmod(0o600)
    if not re.fullmatch(r'[a-zA-Z0-9./_-]+@sha256:[a-f0-9]{64}', image):
        raise RuntimeError('Pin the restore MySQL image by digest.')
    try:
        run(['docker', 'run', '-d', '--name', name, '--network', 'none', '--memory', '1g', '--cpus', '1',
             '--tmpfs', '/var/lib/mysql:rw,nosuid,size=512m', '--env-file', str(env), image])
        query = 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot --binary-mode -D restore_check'
        for attempt in range(90):
            ready = subprocess.run(['docker', 'exec', name, 'sh', '-c', query + ' -e "SELECT 1"'], capture_output=True)
            if ready.returncode == 0:
                break
            time.sleep(1)
        else:
            raise RuntimeError('Isolated restore database did not become ready.')
        with (work / 'restore.stderr').open('wb') as errors:
            proc = subprocess.Popen(['docker', 'exec', '-i', name, 'sh', '-c', query], stdin=subprocess.PIPE,
                                    stdout=subprocess.DEVNULL, stderr=errors)
            try:
                with gzip.open(dump, 'rb') as sql:
                    for chunk in iter(lambda: sql.read(65536), b''):
                        proc.stdin.write(chunk)
                proc.stdin.close()
                if proc.wait(timeout=180) != 0:
                    raise RuntimeError('SQL restore failed in the isolated database.')
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait()
        required = ['users', 'orders', 'order_items', 'products', 'refresh_tokens']
        result = run(['docker', 'exec', name, 'sh', '-c', query + ' -N -e "SHOW TABLES"']).decode().splitlines()
        if not set(required).issubset(result):
            raise RuntimeError('Restored database is missing required tables.')
        check = run(['docker', 'exec', name, 'sh', '-c', query + ' -N -e "CHECK TABLE users,orders,order_items,products,refresh_tokens"']).decode()
        if check.count('\tOK') != len(required):
            raise RuntimeError('Restored table checks failed.')
        return len(result)
    finally:
        # The name is generated locally for this drill; never select existing containers.
        subprocess.run(['docker', 'rm', '-f', name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def perform(config, action):
    if action == 'plan':
        return {'destination_configured': bool(config.get('repository')),
                'offsite': bool(config.get('repository') and not config['repository'].startswith('/')),
                'destructive_retention': False, 'required_secrets': ['password_file'],
                'status': 'ready_to_configure' if not config.get('repository') else 'configured_not_verified'}
    if os.name != 'posix':
        raise RuntimeError('Execute backup operations on the Linux operator host.')
    if action == 'init':
        run(backend(config) + ['init'])
        return {'repository_initialized': True, 'offsite': not config['repository'].startswith('/')}
    if action == 'check':
        run(backend(config) + ['check', '--read-data'])
        return {'encrypted_repository_verified': True}
    if action == 'backup':
        database = volume_path(config['database_volume'])
        uploads = volume_path(config['uploads_volume'])
        if config['repository'].startswith('/'):
            repo = Path(config['repository']).resolve()
            if repo.is_relative_to(database) or repo.is_relative_to(uploads):
                raise RuntimeError('Repository must be outside source directories.')
        dump, checksum = latest_dump(database)
        manifest = {'database_file': dump.name, 'database_sha256': checksum, 'uploads': upload_manifest(uploads)}
        with tempfile.TemporaryDirectory(prefix='electrocom-backup-manifest-') as tmp:
            path = Path(tmp) / 'manifest.json'
            path.write_text(json.dumps(manifest)); path.chmod(0o600)
            mounts = [(dump, '/source/database/' + dump.name, True),
                      (uploads, '/source/uploads', True), (path, '/source/manifest.json', True)]
            output = run(backend(config, mounts) + ['backup', '--json', '--host', 'electrocom', '--tag', 'electrocom',
                                                  '--', '/source/database/' + dump.name, '/source/uploads', '/source/manifest.json'])
            summary = [json.loads(line) for line in output.splitlines() if line.startswith(b'{')][-1]
            return {'snapshot_id': summary['snapshot_id'], 'upload_files': len(manifest['uploads']),
                    'database_checksum_verified': True, 'offsite': not config['repository'].startswith('/')}
    if action == 'restore-drill':
        with tempfile.TemporaryDirectory(prefix='electrocom-isolated-restore-') as tmp:
            work = Path(tmp); target = work / 'restore'; target.mkdir(mode=0o700)
            run(backend(config, [(target, '/restore', False)]) + ['restore', 'latest', '--host', 'electrocom',
                                                               '--tag', 'electrocom', '--target', '/restore', '--verify'])
            manifest = json.loads((target / 'source/manifest.json').read_text())
            name = manifest['database_file']
            if not re.fullmatch(r'snapshot_[0-9]{8}_[0-9]{6}_[a-f0-9]{8}\.sql\.gz', name):
                raise RuntimeError('Invalid restored snapshot name.')
            dump = target / 'source/database' / name
            if dump.is_symlink() or digest(dump) != manifest['database_sha256']:
                raise RuntimeError('Restored database checksum failed.')
            upload_root = (target / 'source/uploads').resolve()
            for relative, expected in manifest['uploads'].items():
                path = upload_root / relative
                if path.is_symlink() or not path.resolve().is_relative_to(upload_root) or digest(path) != expected:
                    raise RuntimeError('Restored upload checksum failed.')
            tables = mysql_restore(dump, work, config['restore_mysql_image'])
            return {'encrypted_restore_verified': True, 'isolated_mysql_tables': tables,
                    'upload_files_verified': len(manifest['uploads']), 'production_modified': False,
                    'offsite': not config['repository'].startswith('/')}
    raise RuntimeError('Unsupported operation.')

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['plan', 'init', 'backup', 'check', 'restore-drill'])
    parser.add_argument('--config', required=True)
    args = parser.parse_args()
    os.umask(0o077)
    try:
        config = json.loads(private_file(args.config).read_text())
        print(json.dumps(perform(config, args.action)))
    except Exception as error:
        # Do not echo paths, repository URLs, provider errors, SQL, or credentials.
        print(json.dumps({'success': False, 'error': str(error) if isinstance(error, RuntimeError) else 'Backup operation failed.'}))
        raise SystemExit(1)

if __name__ == '__main__':
    main()
