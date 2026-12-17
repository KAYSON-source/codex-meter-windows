"""Prepare a private, unsigned Windows copy. Keep it outside the repository."""
import argparse
import json
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("exe", type=Path)
parser.add_argument("group", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
output = args.output.resolve()
if output.is_relative_to(Path(__file__).resolve().parent):
    parser.error("Use an output path outside the source repository")
source = args.exe.read_bytes()
group = json.loads(args.group.read_bytes())
payload = json.dumps({"Names": group["Names"], "Invite": group["Invite"]}).encode()
if not source.startswith(b"MZ") or len(payload) > 1024 or len(group["Names"]) != 3 or len(group["Invite"]) != 43:
    parser.error("Invalid application or group settings")
with output.open("xb") as dest:
    dest.write(source)
    dest.write(payload.ljust(1024))
output.chmod(0o600)
