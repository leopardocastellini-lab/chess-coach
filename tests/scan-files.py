"""Turns pictures into raw pixels for tests/scan.js:  python scan-files.py out_folder scale picture…"""
import sys, os
from PIL import Image
out, scale = sys.argv[1], float(sys.argv[2])
for p in sys.argv[3:]:
    im = Image.open(p).convert('RGBA')
    if scale != 1: im = im.resize((round(im.width * scale), round(im.height * scale)), Image.BICUBIC)
    k = min(1, 1600 / max(im.size))
    if k < 1: im = im.resize((round(im.width * k), round(im.height * k)), Image.BILINEAR)
    open(os.path.join(out, f'{os.path.splitext(os.path.basename(p))[0]}@{scale:g}_{im.width}x{im.height}.rgba'), 'wb').write(im.tobytes())
