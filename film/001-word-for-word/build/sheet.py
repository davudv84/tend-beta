"""Contact sheet of probe stills in time order: python3 sheet.py <fmt> <out.png> [cols] [width]"""
import glob, re, sys
from PIL import Image, ImageDraw

fmt, out = sys.argv[1], sys.argv[2]
cols = int(sys.argv[3]) if len(sys.argv) > 3 else 4
w = int(sys.argv[4]) if len(sys.argv) > 4 else 480
files = sorted(glob.glob(f"out/probe/{fmt}_*.png"), key=lambda f: float(re.findall(r"_([\d.]+)\.png", f)[0]))
ims = [Image.open(f).convert("RGB") for f in files]
h = round(w * ims[0].height / ims[0].width)
rows = -(-len(ims) // cols)
sheet = Image.new("RGB", (cols * (w + 6), rows * (h + 24)), (40, 40, 40))
d = ImageDraw.Draw(sheet)
for i, (f, im) in enumerate(zip(files, ims)):
    x, y = (i % cols) * (w + 6), (i // cols) * (h + 24)
    sheet.paste(im.resize((w, h), Image.LANCZOS), (x, y))
    d.text((x + 4, y + h + 4), re.findall(r"_([\d.]+)\.png", f)[0] + " s", fill=(230, 230, 230))
sheet.save(out)
