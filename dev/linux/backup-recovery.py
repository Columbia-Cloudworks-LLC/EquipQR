"""Export a quiescent EquipQR database and Storage to a recipient-encrypted archive."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    # Do not forward an administrator credential to a redirected host.
    def redirect_request(self, *args):
        return None


CATALOG = """
SELECT json_build_object(
 'migrations', (SELECT json_agg(version ORDER BY version) FROM supabase_migrations.schema_migrations),
 'anonymous', (SELECT json_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text)
   FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname='public' AND has_function_privilege('anon', p.oid, 'EXECUTE')),
 'queues', (SELECT coalesce(json_agg(json_build_object(
   'name',q.queue_name,'pending',q.queue_length
 ) ORDER BY q.queue_name),'[]') FROM pgmq.metrics_all() q),
 'buckets', (SELECT coalesce(json_agg(b ORDER BY b.id),'[]') FROM storage.buckets b),
 'objects', (SELECT coalesce(json_agg(json_build_object(
   'bucket',bucket_id,'name',name,'version',version,'modified',updated_at,
   'size',metadata->>'size','mime',metadata->>'mimetype'
 ) ORDER BY bucket_id,name),'[]') FROM storage.objects)
);
"""

COUNTS = """
SELECT format('SELECT %L, count(*) FROM %I.%I;', schemaname || '.' || tablename,
              schemaname, tablename)
FROM pg_tables WHERE schemaname IN ('public','auth','storage')
ORDER BY schemaname, tablename
\\gexec
"""


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def run(args):
    url = os.environ['SUPABASE_URL'].rstrip('/')
    target = urlsplit(url)
    token = os.environ['SUPABASE_SERVICE_ROLE_KEY']
    if target.path or target.query or target.fragment or target.username or not target.hostname:
        raise ValueError('Expected a Supabase origin')
    if not re.fullmatch(r'[0-9a-fA-F]{40}|[0-9a-fA-F]{64}', args.recipient):
        raise ValueError('Use a verified full GPG key fingerprint')
    if args.local_container:
        if not re.fullmatch(r'supabase_db_[a-zA-Z0-9_-]+', args.local_container):
            raise ValueError('Expected a local Supabase CLI database')
        if target.hostname not in ('localhost', '127.0.0.1') or target.scheme != 'http':
            raise ValueError('Local drills require a loopback Storage API')
        pg = ['docker', 'exec', '-i', args.local_container, 'env',
              'PGUSER=supabase_admin', 'PGDATABASE=postgres']
    else:
        if target.scheme != 'https' or os.environ.get('PGSSLMODE') != 'verify-full':
            raise ValueError('Use HTTPS and PGSSLMODE=verify-full')
        if not all(os.environ.get(k) for k in ['PGHOST', 'PGDATABASE', 'PGUSER']):
            raise ValueError('Set PGHOST, PGDATABASE and PGUSER explicitly')
        pg = []

    def sql(statement):
        return subprocess.check_output(pg + ['psql', '-XAtq', '-v', 'ON_ERROR_STOP=1'],
                                       input=statement.encode())

    # Do not pass the API token to children or log any object contents.
    os.environ.pop('SUPABASE_SERVICE_ROLE_KEY')
    opener = build_opener(NoRedirect)
    output = args.output.absolute()
    if output.exists():
        raise FileExistsError(output)
    os.umask(0o077)
    with tempfile.TemporaryDirectory() as scratch, tempfile.TemporaryDirectory(dir=output.parent) as dest:
        work = Path(scratch)
        before = json.loads(sql(CATALOG))
        # Extension-managed queue tables are absent from a logical dump.
        if any(queue['pending'] for queue in before['queues']):
            raise RuntimeError('Drain all pending background jobs before exporting')
        (work / 'counts.txt').write_bytes(sql(COUNTS))
        with (work / 'roles.sql').open('wb') as roles:
            subprocess.run(pg + ['pg_dumpall', '--roles-only', '--no-role-passwords'], stdout=roles, check=True)
        with (work / 'db.dump').open('wb') as database:
            subprocess.run(pg + ['pg_dump', '--format=custom'], stdout=database, check=True)
        # Use generated archive names only. Storage keys may have slashes or Unicode.
        records = []
        for index, obj in enumerate(before['objects']):
            name = f'object-{index:09d}'
            endpoint = '/storage/v1/object/authenticated/' + quote(obj['bucket'], safe='') + '/' + quote(obj['name'])
            request = Request(url + endpoint, headers={'Authorization': 'Bearer ' + token, 'apikey': token})
            with opener.open(request, timeout=90) as response, (work / name).open('wb') as file:
                if response.status != 200:
                    raise RuntimeError('Incomplete Storage download')
                shutil.copyfileobj(response, file)
            if obj['size'] is None or (work / name).stat().st_size != int(obj['size']):
                raise RuntimeError(f'Object {index} failed length verification')
            records.append({**obj, 'file': name})
        if before != json.loads(sql(CATALOG)) or sql(COUNTS) != (work / 'counts.txt').read_bytes():
            raise RuntimeError('Source changed during capture. Pause writes and retry.')
        checks = {file.name: digest(file) for file in sorted(work.iterdir())}
        manifest = dict(before, format=1, objects=records, sha256=checks)
        (work / 'manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
        encrypted = Path(dest) / 'snapshot.gpg'
        command = ['gpg', '--batch', '--no-tty', '--trust-model', 'always', '--encrypt',
                   '--recipient', args.recipient, '--output', str(encrypted)]
        with subprocess.Popen(command, stdin=subprocess.PIPE) as process:
            with process.stdin as stream, tarfile.open(fileobj=stream, mode='w|') as archive:
                for file in sorted(work.iterdir()):
                    archive.add(file, arcname=file.name)
            if process.wait():
                raise RuntimeError('Encryption failed')
        # Atomic, no-clobber publication on the destination filesystem.
        os.link(encrypted, output)
        print(f'Encrypted {len(records)} objects from {len(before["buckets"])} buckets plus database and roles.')
        print('Archive SHA-256', digest(output))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--recipient', required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--local-container', help='Local Supabase CLI database for an isolated drill')
    run(parser.parse_args())
