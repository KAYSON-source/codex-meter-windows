"""Publish a private pair of builds, switching the manifest last."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

folder = Path(sys.argv[1]).resolve()
version = folder.name
if not re.fullmatch(r'v[0-9]+\.[0-9]+\.[0-9]+', version):
    sys.exit("Expected a vX.Y.Z directory")
manifest = {"version": version}
mac = folder / 'CodexMeter-macOS.zip'
windows = folder / 'CodexMeter.exe'
with zipfile.ZipFile(mac) as archive:
    group = json.loads(archive.read('Codex Meter.app/Contents/Resources/group.json'))
    if archive.testzip() or len(group['Invite']) != 43:
        sys.exit("Invalid macOS group package")
exe = windows.read_bytes()
if not exe.startswith(b'MZ') or json.loads(exe[-1024:]) != {k: group[k] for k in ('Names','Invite')}:
    sys.exit("Group packages do not match")

def upload(key, file):
    subprocess.run(['cf','kv','keys','put',key,'--namespace-id',os.environ['METER_KV'],'--file',str(file)],check=True)

for platform, file in [('mac',mac),('windows',windows)]:
    digest = hashlib.sha256(file.read_bytes()).hexdigest()
    manifest[platform] = {'sha256':digest,'size':file.stat().st_size}
    upload('installer-'+digest,file)
with tempfile.NamedTemporaryFile(mode='w') as tmp:
    json.dump(manifest,tmp)
    tmp.flush()
    upload('installer-current',tmp.name)
print(version,'published')
