"""Publish the random-play catalog from the two WTRec data directories."""

import argparse
import json
import os
import tempfile
from pathlib import Path
from urllib.parse import quote


MIN_BYTES = 10 * 1024 * 1024


def recordings(data, archive):
    base = 'https://{}.nemelex.cards/wtrec/'.format(archive)
    with os.scandir(data / 'wtrec') as users:
        for user in users:
            if not user.is_dir(follow_symlinks=False):
                continue
            try:
                with os.scandir(user.path) as files:
                    for file in files:
                        if file.name.startswith('.') or not file.name.lower().endswith(('.wtrec', '.zip')):
                            continue
                        if not file.is_file(follow_symlinks=False):
                            continue
                        try:
                            size = file.stat(follow_symlinks=False).st_size
                        except FileNotFoundError:
                            continue
                        if size >= MIN_BYTES:
                            url = base + quote(user.name, safe='') + '/' + quote(file.name, safe='')
                            yield {'url': url, 'size': size}
            except FileNotFoundError:
                continue


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('v1_data', 'v2_data', 'output'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    entries = list(recordings(args.v1_data, 'wtrec'))
    entries.extend(recordings(args.v2_data, 'wtrec-v2'))
    entries.sort(key=lambda entry: (-entry['size'], entry['url']))
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=args.output.parent,
                                     prefix='.random-recordings-', delete=False) as output:
        try:
            json.dump(entries, output, separators=(',', ':'))
            output.write('\n')
            output.flush()
            os.fchmod(output.fileno(), 0o644)
            os.replace(output.name, args.output)
        finally:
            if os.path.exists(output.name):
                os.unlink(output.name)


if __name__ == '__main__':
    main()
