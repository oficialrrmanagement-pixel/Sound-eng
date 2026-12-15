"""Install authenticated GitHub release assets on normal exit."""
from languages import tr
import ctypes
import hashlib
import json
import os
from pathlib import Path
import platform
import plistlib
import re
import subprocess
import sys
import tempfile
import urllib.request
import urllib.error
import ssl
import certifi

DISPLAY_VERSION = "1.0.5"
VERSION = 25
REPO = "oficialrrmanagement-pixel/Sound-eng"
PREFIX = f"https://github.com/{REPO}/releases/download/"
API = f"https://api.github.com/repos/{REPO}/releases?per_page=30"
IDENTIFIER = "pt.rosas.shout"


def open_secure(url, timeout):
    context = ssl.create_default_context(cafile=certifi.where())
    return urllib.request.urlopen(url, timeout=timeout, context=context)


def check_update_tls():
    # A GitHub API quota response also proves that the verified handshake succeeded.
    try:
        available_release()
    except urllib.error.HTTPError as error:
        if error.code not in (403, 429):
            raise
        error.close()
    with open_secure(PREFIX + "shout-v15/Team-Duck-SHOUT-15-Apple-Silicon.dmg", 40) as response:
        if not response.read(16):
            raise ValueError("Empty asset")


def available_release():
    chip = {"arm64": "Apple-Silicon", "x86_64": "Intel"}.get(platform.machine())
    if not chip:
        return None
    with open_secure(API, timeout=20) as response:
        releases = json.loads(response.read(2_000_000))
    candidates = []
    for release in releases:
        match = re.fullmatch(r"shout-v([1-9][0-9]*)", release.get("tag_name", ""))
        if not match or release.get("draft") or release.get("prerelease"):
            continue
        version = int(match[1])
        if version <= VERSION:
            continue
        name = f"Team-Duck-SHOUT-{version}-{chip}.dmg"
        url = f"{PREFIX}shout-v{version}/{name}"
        for asset in release.get("assets", []):
            digest = asset.get("digest") or ""
            size = asset.get("size", 0)
            if (asset.get("name") == name and asset.get("browser_download_url") == url
                    and re.fullmatch(r"sha256:[0-9a-f]{64}", digest)
                    and type(size) is int and 0 < size < 350_000_000):
                candidates.append((version, url, digest[7:], size))
    return max(candidates, default=None)


def prepare_update():
    if sys.platform != "darwin" or not getattr(sys, "frozen", False):
        return None
    target = Path(sys.executable).resolve().parents[2]
    allowed = {Path("/Applications").resolve(), (Path.home() / "Applications").resolve()}
    if not target.is_dir() or target.parent not in allowed or not os.access(target.parent, os.W_OK):
        raise OSError(tr('Abre o SHOUT na pasta Aplicações do teu utilizador, com permissão de escrita.'))
    release = available_release()
    if release is None:
        return None
    version, url, checksum, size = release
    stage = tempfile.TemporaryDirectory(prefix=".shout-update-", dir=target.parent)
    directory = Path(stage.name)
    image = directory / "update.dmg"
    volume = directory / "mounted"
    candidate = directory / target.name
    try:
        digest = hashlib.sha256()
        total = 0
        with open_secure(url, timeout=45) as response, image.open("wb") as file:
            while chunk := response.read(1024 * 1024):
                total += len(chunk)
                if total > size:
                    raise ValueError(tr('O ficheiro excede o tamanho publicado.'))
                digest.update(chunk)
                file.write(chunk)
        if total != size or digest.hexdigest() != checksum:
            raise ValueError(tr('A verificação do instalador falhou.'))
        command = ["/usr/bin/hdiutil", "attach", "-readonly", "-nobrowse", "-mountpoint", str(volume), str(image)]
        subprocess.run(command, check=True, capture_output=True, timeout=45)
        try:
            subprocess.run(["/usr/bin/ditto", str(volume / "Team Duck SHOUT.app"), str(candidate)],
                           check=True, capture_output=True, timeout=90)
            with (candidate / "Contents" / "Info.plist").open("rb") as file:
                identity = plistlib.load(file)
            if (identity.get("CFBundleIdentifier") != IDENTIFIER
                    or identity.get("CFBundleVersion") != str(version)):
                raise ValueError(tr('A identidade ou a versão da atualização não confere.'))
            subprocess.run(["/usr/bin/codesign", "--verify", "--deep", "--strict", str(candidate)],
                           check=True, capture_output=True, timeout=45)
        finally:
            subprocess.run(["/usr/bin/hdiutil", "detach", str(volume)], capture_output=True, timeout=30)
        return stage, candidate, target, identity.get("CFBundleShortVersionString") or str(version)
    except Exception:
        stage.cleanup()
        raise


def install_update(prepared):
    stage, candidate, target, _ = prepared
    try:
        swap = ctypes.CDLL(None, use_errno=True).renamex_np
        swap.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
        swap.restype = ctypes.c_int
        # macOS RENAME_SWAP exchanges the directories atomically on the same volume.
        if swap(os.fsencode(candidate), os.fsencode(target), 0x00000002) != 0:
            error = ctypes.get_errno()
            raise OSError(error, os.strerror(error))
    finally:
        stage.cleanup()


