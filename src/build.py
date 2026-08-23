#!/usr/bin/env python3
"""Assemble src/parts/*.html into ../index.html, inlining the artwork as base64."""
import base64, pathlib, re, subprocess
ROOT = pathlib.Path(__file__).resolve().parent
parts = ['01-head', '02-landing', '03-docs', '03b-network', '03c-wallets', '03d-token', '04-app', '05-script']
html = ''.join((ROOT / 'parts' / f'{p}.html').read_text() for p in parts)
def b64(name, mime):
    return f"data:{mime};base64," + base64.b64encode((ROOT / 'assets' / name).read_bytes()).decode()
html = html.replace('{{HERO}}', b64('hero.webp', 'image/webp')).replace('{{AVATAR}}', b64('avatar.webp', 'image/webp')).replace('{{FAVICON}}', b64('favicon.png', 'image/png'))
assert '{{' not in html
out = ROOT.parent / 'index.html'; out.write_text(html)
js = max(re.findall(r'<script>(.*?)</script>', html, re.S), key=len)
(ROOT / '.check.js').write_text(js)
r = subprocess.run(['node', '-e', 'new Function(require("fs").readFileSync(process.argv[1],"utf8"));console.log("JS syntax OK")', str(ROOT / '.check.js')], capture_output=True, text=True)
(ROOT / '.check.js').unlink(); print(r.stdout.strip() or r.stderr[:300]); print(f'wrote {out} ({out.stat().st_size // 1024} KB)')
