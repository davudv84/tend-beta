"""Pixel-exact ink bounds of the request text inside each capture (3x images; CSS px = /3)."""
import json, sys
import numpy as np
from PIL import Image

def ink(path, box_css, thresh=150):
    im = np.asarray(Image.open(path).convert("L")).astype(float)
    x0, y0, x1, y1 = [int(v * 3) for v in box_css]
    reg = im[y0:y1, x0:x1]
    ys, xs = np.where(reg > thresh)
    return {"x0": (x0 + xs.min()) / 3, "y0": (y0 + ys.min()) / 3, "x1": (x0 + xs.max() + 1) / 3, "y1": (y0 + ys.max() + 1) / 3}

out = {
  # git push line inside "The exact request" box (box from DOM: x319 y453.6 w1034 h52)
  "card_request": ink("raw/approvals-page.png", (322, 456, 1350, 503)),
  # Decision history row, pre-allow capture: "Drop table orders_staging" (first line only)
  "history_drop": ink("raw/approvals-page.png", (548, 832, 800, 857)),
  "after_history_drop": ink("raw/after-allow.png", (523, 578, 760, 598)),
  "after_history_push": ink("raw/after-allow.png", (523, 511, 860, 531)),
  "activity_lookup": ink("raw/activity-page.png", (508, 402, 700, 422)),
  "activity_push": ink("raw/activity-page.png", (508, 488, 700, 528)),
  "activity_drop": ink("raw/activity-page.png", (508, 665, 720, 686)),
}
print(json.dumps(out, indent=1))
json.dump(out, open("raw/textgeom.json", "w"), indent=1)
