"""Build a single-class ("suspicious lesion") YOLO dataset from CVA-BUS videos, BUS-BRA and BUSI.

Splits
  train : CVA train videos (every 3rd frame) + BUS-BRA folds 2-5 + BUSI train + lesion-free crops (negatives)
  val   : BUS-BRA fold 1 + BUSI test           (still images, patients never seen in training)
  video : CVA validation videos (37 videos)    (kept fully unseen, used for video evaluation and the demo)
"""
import csv, io, json, os, random, sys
import numpy as np
from PIL import Image
import pyarrow.parquet as pq

RAW = sys.argv[1]          # data/raw
OUT = sys.argv[2]          # data/yolo
random.seed(0)
for s in ("train", "val"):
    os.makedirs(f"{OUT}/images/{s}", exist_ok=True)
    os.makedirs(f"{OUT}/labels/{s}", exist_ok=True)
stats = {}


def save(split, name, img, boxes):
    """img: PIL image, boxes: list of (x0,y0,x1,y1) in pixels."""
    img = img.convert("RGB")
    W, H = img.size
    s = 640 / max(W, H)
    if s < 1:
        img = img.resize((round(W * s), round(H * s)), Image.BILINEAR)
    img.save(f"{OUT}/images/{split}/{name}.jpg", quality=92)
    with open(f"{OUT}/labels/{split}/{name}.txt", "w") as f:
        for x0, y0, x1, y1 in boxes:
            f.write(f"0 {(x0+x1)/2/W:.6f} {(y0+y1)/2/H:.6f} {(x1-x0)/W:.6f} {(y1-y0)/H:.6f}\n")
    stats[split] = stats.get(split, 0) + 1


def mask_boxes(mask):
    """Boxes of connected lesion regions in a binary mask (simple flood fill on a downsampled grid)."""
    m = np.array(mask.convert("L")) > 127
    if not m.any():
        return []
    from scipy import ndimage
    lab, n = ndimage.label(m)
    out = []
    for sl in ndimage.find_objects(lab):
        y, x = sl
        if (y.stop - y.start) * (x.stop - x.start) < 64:
            continue
        out.append((x.start, y.start, x.stop, y.stop))
    return out


def negative_crop(img, boxes, name):
    """A lesion-free crop (normal tissue) taken away from every lesion box."""
    W, H = img.size
    for _ in range(30):
        cw, ch = int(W * random.uniform(0.35, 0.6)), int(H * random.uniform(0.35, 0.6))
        x0, y0 = random.randint(0, W - cw), random.randint(0, H - ch)
        m = 12
        if all(x0 + cw < bx0 - m or x0 > bx1 + m or y0 + ch < by0 - m or y0 > by1 + m for bx0, by0, bx1, by1 in boxes):
            crop = img.crop((x0, y0, x0 + cw, y0 + ch))
            if np.array(crop.convert("L")).mean() > 25:   # skip empty black margins
                save("train", name, crop, [])
                return


# ---------- CVA-BUS videos ----------
cva = f"{RAW}/cva"
tr = json.load(open(f"{cva}/imagenet_vid_train_15frames.json"))
boxes_by_img = {}
for a in tr["annotations"]:
    x, y, w, h = a["bbox"]
    boxes_by_img.setdefault(a["image_id"], []).append((x, y, x + w, y + h))
for im in tr["images"]:
    if im["frame_id"] % 3:
        continue
    img = Image.open(f"{cva}/rawframes/{im['file_name']}")
    b = boxes_by_img.get(im["id"], [])
    name = "cva_" + im["file_name"].replace("/", "_")[:-4]
    save("train", name, img, b)
    if im["frame_id"] % 15 == 0:
        negative_crop(img, b, name + "_neg")

# ---------- BUS-BRA ----------
bb = f"{RAW}/busbra/BUSBRA"
fold = {r["ID"]: r["kFold"] for r in csv.DictReader(open(f"{bb}/5-fold-cv.csv"))}
for pid, k in fold.items():
    img = Image.open(f"{bb}/Images/{pid}.png")
    b = mask_boxes(Image.open(f"{bb}/Masks/mask_{pid[4:]}.png"))
    split = "val" if k == "1" else "train"
    save(split, "bra_" + pid, img, b)
    if split == "train":
        negative_crop(img, b, "bra_" + pid + "_neg")

# ---------- BUSI ----------
for s, split in (("train", "train"), ("test", "val")):
    t = pq.read_table(f"{RAW}/busi/{s}.parquet").to_pylist()
    for i, r in enumerate(t):
        img = Image.open(io.BytesIO(r["image"]["bytes"]))
        b = mask_boxes(Image.open(io.BytesIO(r["mask"]["bytes"])).resize(img.size))
        save(split, f"busi_{s}_{i}", img, b)
        if split == "train":
            negative_crop(img, b, f"busi_{s}_{i}_neg")

with open(f"{OUT}/data.yaml", "w") as f:
    f.write(f"path: {OUT}\ntrain: images/train\nval: images/val\nnames:\n  0: lesion\n")
print(stats)
