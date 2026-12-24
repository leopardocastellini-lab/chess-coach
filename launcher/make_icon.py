"""Draws the app icon: a knight's-eye corner of a board with the green "best move" arrow."""
from PIL import Image, ImageDraw
S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle((32, 32, S - 32, S - 32), radius=190, fill=255)
board = Image.new("RGBA", (S, S))
d = ImageDraw.Draw(board)
n = (S - 64) / 3
for r in range(3):
    for c in range(3):
        d.rectangle((32 + c * n, 32 + r * n, 32 + (c + 1) * n, 32 + (r + 1) * n), fill=(230, 236, 242) if (r + c) % 2 == 0 else (110, 138, 167))
# arrow from the lower left square to the upper right one
import math
x1, y1, x2, y2 = 235, 790, 800, 225
L = math.hypot(x2 - x1, y2 - y1); ux, uy = (x2 - x1) / L, (y2 - y1) / L
pt = lambda a, o: (x1 + ux * a - uy * o, y1 + uy * a + ux * o)
poly = lambda g: [pt(-g, -62 - g), pt(L - 300 - g, -62 - g), pt(L - 300 - g, -190 - 1.5 * g), pt(L + 2 * g, 0), pt(L - 300 - g, 190 + 1.5 * g), pt(L - 300 - g, 62 + g), pt(-g, 62 + g)]
d.polygon(poly(26), fill=(255, 255, 255)); d.polygon(poly(0), fill=(20, 128, 75))
img.paste(board, (0, 0), mask)
big = img.resize((256, 256), Image.LANCZOS)
big.save("icons/icon.png")
big.save("icons/app.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
for n in (192, 512):
    img.resize((n, n), Image.LANCZOS).save(f"icons/icon-{n}.png")
# Phones cut their own rounded corners, so these two fill the whole square
full = Image.new("RGB", (S, S), (110, 138, 167))
full.paste(board.convert("RGB").crop((32, 32, S - 32, S - 32)).resize((S, S), Image.LANCZOS), (0, 0))
full.resize((180, 180), Image.LANCZOS).save("icons/apple-touch-icon.png")
full.resize((512, 512), Image.LANCZOS).save("icons/icon-maskable-512.png")
