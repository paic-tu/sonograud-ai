"""Run the trained detector on the 37 held-out CVA-BUS videos and on a simulated full clock sweep,
compute accuracy figures, and write everything the demo page needs.

usage: python build_demo.py WEIGHTS RAW_DIR YOLO_DIR OUT_DIR
"""
import json, os, random, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from ultralytics import YOLO

W, RAW, YD, OUT = sys.argv[1:5]
os.makedirs(f"{OUT}/media", exist_ok=True)
random.seed(1)
model = YOLO(W)
S = 480          # output video size
FPS = 20
CONF_MIN = 0.05
SMOKE = bool(os.environ.get("SMOKE"))  # quick end-to-end test: few frames per clip  # every box above this is kept; the page applies the operating threshold


def detect(frames):
    out = []
    for i in range(0, len(frames), 16):
        for r in model.predict(frames[i:i + 16], imgsz=416, conf=CONF_MIN, verbose=False, device="cpu"):
            b = r.boxes
            out.append([[round(float(v), 4) for v in (*xy, c)] for xy, c in zip(b.xyxyn.tolist(), b.conf.tolist())][:5])
    return out


def quality(img):
    """Simple image-quality signals: acoustic shadow (dark vertical band) and poor probe contact (dark image)."""
    g = np.asarray(img.convert("L"), dtype=np.float32) / 255
    h = g.shape[0]
    cols = g[h // 5:].mean(0)                     # column brightness below the skin line
    shadow = float((cols < 0.09).mean())          # share of width lost to dark bands
    bright = float(g.mean())
    return [round(shadow, 3), round(bright, 3)]


def encode(frames, path):
    p = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{S}x{S}",
                          "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "26",
                          "-preset", "slow", "-movflags", "+faststart", "-g", "10", path], stdin=subprocess.PIPE)
    for f in frames:
        p.stdin.write(np.asarray(f.convert("RGB").resize((S, S))).tobytes())
    p.stdin.close(); p.wait()


def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0])); iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    return inter / ((a[2]-a[0])*(a[3]-a[1]) + (b[2]-b[0])*(b[3]-b[1]) - inter + 1e-9)


# ---------------- held-out videos ----------------
cva = f"{RAW}/cva"
val = json.load(open(f"{cva}/imagenet_vid_val.json"))
gt = {}
for a in val["annotations"]:
    gt.setdefault(a["image_id"], []).append(a["bbox"])
vids = {}
for im in val["images"]:
    vids.setdefault(im["video_id"], []).append(im)
vname = {v["id"]: v["name"] for v in val["videos"]}

videos = []
for vid, ims in sorted(vids.items()):
    ims.sort(key=lambda x: x["frame_id"])
    n_full = len(ims)
    if SMOKE: ims = ims[:12]
    frames = [Image.open(f"{cva}/rawframes/{im['file_name']}").convert("RGB") for im in ims]
    Wd, Ht = frames[0].size
    g = [[[x / Wd, y / Ht, (x + w) / Wd, (y + h) / Ht] for x, y, w, h in gt.get(im["id"], [])] for im in ims]
    det = detect(frames)
    q = [quality(f) for f in frames]
    vid_id = f"v{vid:02d}"
    encode(frames, f"{OUT}/media/{vid_id}.mp4")
    videos.append({"id": vid_id, "kind": vname[vid].split("/")[0], "n": len(frames), "gt": g, "det": det, "q": q,
                   "src": vname[vid], "n_full": n_full})
    print(vid_id, len(frames), flush=True)

# ---------------- normal tissue segments: slow pans over lesion-free parts of held-out frames ----------------
def normal_pan(vid, n=80, shadow=False):
    for frac in (0.5, 0.42, 0.36):
        r = _pan(vid, n, shadow, frac)
        if r:
            return r


def _pan(vid, n, shadow, frac):
    ims = sorted(vids[vid], key=lambda x: x["frame_id"])
    f0 = Image.open(f"{cva}/rawframes/{ims[len(ims)//2]['file_name']}").convert("RGB"); Wd, Ht = f0.size
    boxes = [b for im in ims for b in gt.get(im["id"], [])]
    bx0 = min(b[0] for b in boxes); by0 = min(b[1] for b in boxes)
    bx1 = max(b[0] + b[2] for b in boxes); by1 = max(b[1] + b[3] for b in boxes)
    c = int(min(Wd, Ht) * frac)
    # candidate windows that never touch the lesion's full extent over the clip
    cands = [(x, y) for x in range(0, Wd - c + 1, 10) for y in range(0, Ht - c + 1, 10)
             if (x + c < bx0 - 15 or x > bx1 + 15 or y + c < by0 - 15 or y > by1 + 15)
             and quality(f0.crop((x, y, x + c, y + c)))[0] < 0.03]
    if len(cands) < 2:
        return None
    ok = lambda x, y: x + c < bx0 - 15 or x > bx1 + 15 or y + c < by0 - 15 or y > by1 + 15
    best = None
    for _ in range(400):   # two far-apart windows joined by a straight pan that stays clear of the lesion
        a, b = random.choice(cands), random.choice(cands)
        d = abs(a[0] - b[0]) + abs(a[1] - b[1])
        if d > (best[0] if best else 40) and all(ok(a[0] + (b[0]-a[0]) * k / 20, a[1] + (b[1]-a[1]) * k / 20) for k in range(21)):
            best = (d, a, b)
    if not best:
        return None
    _, a, b = best
    path = [(int(a[0] + (b[0]-a[0]) * k / 39), int(a[1] + (b[1]-a[1]) * k / 39)) for k in range(40)]
    frames = []
    for i in range(n):
        im = ims[min(len(ims) - 1, i * len(ims) // n)]
        f = Image.open(f"{cva}/rawframes/{im['file_name']}").convert("RGB")
        x, y = path[int(i / n * (len(path) - 1))]
        crop = f.crop((x, y, x + c, y + c)).resize((S, S), Image.BICUBIC)
        if not shadow and quality(crop)[0] > 0.06:
            return None                          # pan wandered into a dark area: try another
        if shadow and n * 0.3 < i < n * 0.8:   # simulated poor probe contact: dark wedge below the transducer
            m = Image.new("L", (S, S), 0); d = ImageDraw.Draw(m)
            cx = S * (0.35 + 0.3 * (i - n * 0.3) / (n * 0.5))
            d.polygon([(cx - 40, 0), (cx + 40, 0), (cx + 90, S), (cx - 90, S)], fill=235)
            m = m.filter(ImageFilter.GaussianBlur(14))
            crop = Image.composite(Image.new("RGB", (S, S), (6, 6, 6)), crop, m)
        frames.append(crop)
    return frames


lesion_vids = [v for v in videos if 90 <= v["n_full"] <= 180 and max(q[0] for q in v["q"]) < 0.05]
picks = [lesion_vids[i] for i in (1, 6, 11)]
normals = [vid for vid in sorted(vids) if f"v{vid:02d}" not in {p["id"] for p in picks}]
plan = [(12, "n"), (1, "n"), (2, picks[0]), (3, "n"), (4, "shadow"), (5, "n"), (6, picks[1]), (7, "n"), (8, "n"), (11, picks[2])]
sweep = []
ni = 0
for hour, what in plan:
    if isinstance(what, dict):
        sweep.append({"hour": hour, "video": what["id"], "type": "lesion"})
        continue
    while True:
        fr = normal_pan(normals[ni], n=10 if SMOKE else 80, shadow=(what == "shadow")); ni += 1
        if fr: break
    sid = f"n{hour:02d}"
    encode(fr, f"{OUT}/media/{sid}.mp4")
    videos.append({"id": sid, "kind": "normal", "n": len(fr), "gt": [[] for _ in fr], "det": detect(fr),
                   "q": [quality(f) for f in fr], "src": "pan over lesion-free tissue" + (" + simulated shadow" if what == "shadow" else "")})
    sweep.append({"hour": hour, "video": sid, "type": "shadow" if what == "shadow" else "normal"})
    print(sid, flush=True)

# ---------------- extra lesion-free pans, used only to measure false alarms ----------------
for vid in sorted(vids):
    for rep in range(1 if SMOKE else 2):
        fr = normal_pan(vid, n=10 if SMOKE else 100)
        if fr:
            videos.append({"id": f"e{vid:02d}{rep}", "kind": "normal-eval", "n": len(fr), "det": detect(fr)})
print("eval normals", sum(1 for v in videos if v["kind"] == "normal-eval"), flush=True)

# ---------------- accuracy figures ----------------
def metrics(t):
    held = [v for v in videos if v["id"].startswith("v")]
    tp = sum(1 for v in held for g, d in zip(v["gt"], v["det"]) for gb in g if any(x[4] >= t and iou(gb, x) >= 0.3 for x in d))
    tot = sum(len(g) for v in held for g in v["gt"])
    found = sum(1 for v in held if any(any(x[4] >= t and any(iou(gb, x) >= 0.3 for gb in g) for x in d)
                                       for g, d in zip(v["gt"], v["det"])))
    fp_frames = sum(1 for v in videos if v["kind"] == "normal-eval" for d in v["det"] if any(x[4] >= t for x in d))
    nfr = sum(v["n"] for v in videos if v["kind"] == "normal-eval")
    return {"t": t, "frame_sens": round(tp / tot, 3), "videos_found": found, "videos": len(held),
            "normal_fp_rate": round(fp_frames / max(nfr, 1), 3)}

# still images: ultralytics validation on BUS-BRA fold 1 + BUSI test (patients never seen)
r = model.val(data=f"{YD}/data.yaml", imgsz=416, device="cpu", verbose=False, plots=False, split="val")
img = {"map50": round(float(r.box.map50), 3), "precision": round(float(r.box.mp), 3), "recall": round(float(r.box.mr), 3),
       "n": 506}
import time
fr = [Image.open(f"{cva}/rawframes/{im['file_name']}").convert("RGB") for im in sorted(vids[1], key=lambda x: x["frame_id"])[:40]]
model.predict(fr[:4], imgsz=416, verbose=False, device="cpu")
t0 = time.time()
for f in fr: model.predict(f, imgsz=416, verbose=False, device="cpu")
img["ms_per_frame"] = round((time.time() - t0) / len(fr) * 1000, 1)
curve = [metrics(t / 100) for t in range(10, 80, 5)]
json.dump({"videos": videos, "sweep": sweep, "fps": FPS, "image_metrics": img, "curve": curve},
          open(f"{OUT}/data.json", "w"), separators=(",", ":"))
print(json.dumps(img), json.dumps(curve, indent=0))
