import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from updater import API, PREFIX, open_secure

DISPLAY_VERSION = "13 · Windows Beta"
VERSION = 1

def prepare_update():
    if not getattr(sys, 'frozen', False):
        return None
    with open_secure(API, 20) as response:
        releases = json.load(response)
    options = []
    for item in releases:
        match = re.fullmatch(r'shout-win-v([1-9][0-9]*)', item.get('tag_name',''))
        if not match or item.get('draft') or int(match[1]) <= VERSION:
            continue
        name = f'Team-Duck-SHOUT-Windows-x64-{match[1]}.exe'
        url = PREFIX + item['tag_name'] + '/' + name
        for asset in item.get('assets', []):
            digest = asset.get('digest') or ''
            if (asset.get('browser_download_url') == url and asset.get('name') == name
                    and re.fullmatch('sha256:[0-9a-f]{64}', digest)
                    and 0 < asset.get('size', 0) < 500_000_000):
                options.append((int(match[1]), url, digest[7:], asset['size']))
    if not options:
        return None
    version, url, expected, size = max(options)
    folder = Path(os.environ['LOCALAPPDATA']) / 'Team Duck SHOUT' / 'Updates'
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f'SHOUT-{version}.exe'
    with tempfile.TemporaryDirectory(dir=folder) as temp:
        file = Path(temp)/'setup.exe'
        with open_secure(url, 60) as response, file.open('wb') as out:
            while chunk := response.read(1024*1024):
                out.write(chunk)
                if out.tell() > size:
                    raise ValueError('Tamanho incorreto.')
        if file.stat().st_size != size or checksum(file) != expected:
            raise ValueError('Falhou a verificação do instalador.')
        file.replace(target)
    return target, expected, size, version

def checksum(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def install_update(prepared):
    path, expected, size, _ = prepared
    if path.stat().st_size != size or checksum(path) != expected:
        raise OSError('O instalador foi alterado.')
    subprocess.Popen([str(path), '/NORESTART', '/SP-'], cwd=str(path.parent))
