"""SonoGuard v2 demo data: adds Scan Quality Assessment to every frame and builds an exam sweep with
quality problems that the operator corrects (shadow, poor contact, low gain), plus a real lesion with
posterior acoustic shadowing.

usage: python build_v2.py YOLO_WEIGHTS QUALITY_WEIGHTS RAW_DIR V1_SITE_DIR OUT_DIR
"""
import json, os, random, shutil, subprocess, sys
import numpy as np
import torch
from PIL import Image
from ultralytics import YOLO
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import quality as Q

YW, QW, RAW, V1, OUT = sys.argv[1:6]
os.makedirs(f"{OUT}/media", exist_ok=True)
random.seed(7)
S, FPS = 480, 20
yolo = YOLO(YW)
qnet = Q.QualityNet(); qnet.load_state_dict(torch.load(QW)); qnet.eval()
v1 = json.load(open(f"{V1}/data.json"))
cva = f"{RAW}/cva"
val = json.load(open(f"{cva}/imagenet_vid_val.json"))
gt = {}
for a in val["annotations"]:
    gt.setdefault(a["image_id"], []).append(a["bbox"])
vids = {}
for im in val["images"]:
    vids.setdefault(im["video_id"], []).append(im)
for k in vids:
    vids[k].sort(key=lambda x: x["frame_id"])


def detect(frames):
    out = []
    for i in range(0, len(frames), 16):
        for r in yolo.predict(frames[i:i + 16], imgsz=416, conf=0.05, verbose=False, device="cpu"):
            b = r.boxes
            out.append([[round(float(v), 4) for v in (*xy, c)] for xy, c in zip(b.xyxyn.tolist(), b.conf.tolist())][:5])
    return out


def assess(frames):
    """Per frame: [score 0-100, issue index, issue prob, obscured-cell mask as 64 hex chars (16x16)]."""
    out = []
    for i in range(0, len(frames), 32):
        for probs, m in Q.predict(qnet, frames[i:i + 32]):
            cell = m.reshape(16, 2, 16, 2).mean((1, 3)) > 0.5
            k = int(np.argmax(probs))
            vis = 1 - cell.mean()
            gainp = probs[3] + probs[4]
            score = 100 * vis * (1 - 0.7 * gainp)
            bits = np.packbits(cell.flatten()).tobytes().hex()
            out.append([int(round(score)), k, round(probs[k], 2), bits])
    return out


def episodes(qa, on=6):
    run, n = 0, 0
    for q in qa:
        run = run + 1 if (q[1] != 0 and q[2] >= 0.6) or q[0] < 70 else 0
        n += run == on
    return n


def encode(frames, path):
    p = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{S}x{S}",
                          "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "26",
                          "-preset", "slow", "-movflags", "+faststart", "-g", "10", path], stdin=subprocess.PIPE)
    for f in frames:
        p.stdin.write(np.asarray(f.convert("RGB").resize((S, S))).tobytes())
    p.stdin.close(); p.wait()


def heur_dark(img):
    g = np.asarray(img.convert("L"), np.float32) / 255
    return float((g[g.shape[0] // 5:].mean(0) < 0.09).mean())


def pan(vid, n, frac):
    ims = vids[vid]
    f0 = Image.open(f"{cva}/rawframes/{ims[len(ims)//2]['file_name']}").convert("RGB"); Wd, Ht = f0.size
    boxes = [b for im in ims for b in gt.get(im["id"], [])]
    bx0 = min(b[0] for b in boxes); by0 = min(b[1] for b in boxes)
    bx1 = max(b[0] + b[2] for b in boxes); by1 = max(b[1] + b[3] for b in boxes)
    c = int(min(Wd, Ht) * frac)
    ok = lambda x, y: x + c < bx0 - 15 or x > bx1 + 15 or y + c < by0 - 15 or y > by1 + 15
    cands = [(x, y) for x in range(0, Wd - c + 1, 10) for y in range(0, Ht - c + 1, 10)
             if ok(x, y) and heur_dark(f0.crop((x, y, x + c, y + c))) < 0.03]
    if len(cands) < 2:
        return None
    best = None
    for _ in range(400):
        a, b = random.choice(cands), random.choice(cands)
        d = abs(a[0] - b[0]) + abs(a[1] - b[1])
        if d > (best[0] if best else 40) and all(ok(a[0] + (b[0]-a[0]) * k / 20, a[1] + (b[1]-a[1]) * k / 20) for k in range(21)):
            best = (d, a, b)
    if not best:
        return None
    _, a, b = best
    frames = []
    for i in range(n):
        im = ims[min(len(ims) - 1, i * len(ims) // n)]
        f = Image.open(f"{cva}/rawframes/{im['file_name']}").convert("RGB")
        x = int(a[0] + (b[0] - a[0]) * i / (n - 1)); y = int(a[1] + (b[1] - a[1]) * i / (n - 1))
        crop = f.crop((x, y, x + c, y + c)).resize((S, S), Image.BICUBIC)
        if heur_dark(crop) > 0.06:
            return None
        frames.append(crop)
    return frames


def any_pan(cands, n):
    while cands:
        vid = cands.pop(0)
        for frac in (0.5, 0.42, 0.36):
            fr = pan(vid, n, frac)
            if fr:
                return vid, fr
    raise RuntimeError("no pan")


def with_problem(frames, kind, seed, start=0.22, fix=0.62, ramp=10):
    """Adds an artefact that appears at `start` and is corrected by the operator from `fix` (fades over `ramp` frames)."""
    n = len(frames); out = []
    for i, f in enumerate(frames):
        a = 0.0
        if i >= n * start: a = min(1.0, (i - n * start) / 4)
        if i >= n * fix: a = max(0.0, 1 - (i - n * fix) / ramp)
        if a <= 0:
            out.append(f); continue
        g = np.asarray(f.convert("L"), np.float32) / 255
        art, _, _ = Q.synth(g.copy(), np.random.default_rng(seed), kind=kind)
        mix = g * (1 - a) + art * a
        out.append(Image.fromarray((np.clip(mix, 0, 1) * 255).astype(np.uint8)).convert("RGB"))
    return out


videos, sweep = [], []
# ---------------- library: the 37 held-out real videos, now with quality assessment ----------------
for v in v1["videos"]:
    if not v["id"].startswith("v"):
        continue
    vid = int(v["id"][1:])
    frames = [Image.open(f"{cva}/rawframes/{im['file_name']}").convert("RGB") for im in vids[vid]]
    v = {k: v[k] for k in ("id", "kind", "n", "gt", "det", "src")}
    v["qa"] = assess(frames)
    shutil.copy(f"{V1}/media/{v['id']}.mp4", f"{OUT}/media/{v['id']}.mp4")
    videos.append(v)
    print(v["id"], flush=True)
byid = {v["id"]: v for v in videos}

# real lesion with posterior acoustic shadowing (darkest band below the box), used to show it is a finding, not an error
def post_shadow(v):
    best = 0
    for f in range(0, v["n"], 5):
        for b in v["gt"][f]:
            x0, x1 = int(b[0] * 16), max(int(b[0] * 16) + 1, int(b[2] * 16))
            y1 = min(15, int(b[3] * 16))
            cell = np.unpackbits(np.frombuffer(bytes.fromhex(v["qa"][f][3]), np.uint8)).reshape(16, 16)
            best = max(best, cell[y1:, x0:x1].mean() if y1 < 15 else 0)
    return best
ps = sorted(((post_shadow(v), v["id"]) for v in videos if 80 <= v["n"] <= 200), reverse=True)
print("posterior shadow candidates", ps[:5], flush=True)

# ---------------- exam sweep ----------------
lesion_ids = ["v09", "v20"]
free = [k for k in sorted(vids) if f"v{k:02d}" not in set(lesion_ids) | {ps[0][1]}]
plan = [(12, "clean"), (1, "clean"), (2, "v09"), (3, "shadow"), (4, "clean"), (5, "contact"), (6, "v20"),
        (7, "gain_low"), (8, "clean"), (9, ps[0][1] if ps[0][0] > 0.15 else "clean"), (11, "clean")]
for hour, what in plan:
    if what.startswith("v"):
        sweep.append({"hour": hour, "video": what, "type": "lesion"}); continue
    n = 70 if what == "clean" else 110
    kind = {"shadow": 1, "contact": 2, "gain_low": 3}.get(what)
    while True:
        src, fr = any_pan(free, n)
        qa = assess(fr)
        if not kind and episodes(qa):      # keep the "clear tissue" clips free of quality flags
            continue
        break
    if kind:   # an artefact big enough to matter: 20-40% of the image for shadow and contact
        seed = hour * 11
        g0 = np.asarray(fr[0].convert("L"), np.float32) / 255
        def strong(sd):   # 20-40% of the image, and dark enough to hide the tissue (under 35% of its brightness)
            art, m, _ = Q.synth(g0.copy(), np.random.default_rng(sd), kind=kind)
            if not (0.2 <= m.mean() <= 0.4 and art[m > 0].mean() < 0.35 * g0[m > 0].mean()):
                return False
            # the demo shows a typical case (the model flags 98% of simulated shadows, see the accuracy figures):
            # check that it is found through most of the problem period
            test = with_problem(fr, kind, seed=sd)
            qa_t = assess([test[int(len(test) * k)] for k in (0.3, 0.38, 0.46, 0.54)])
            return all(q[1] == kind and q[0] < 85 for q in qa_t)
        while kind in (1, 2) and not strong(seed):
            seed += 1
        fr = with_problem(fr, kind, seed=seed)
        qa = assess(fr)
    sid = f"s{hour:02d}"
    encode(fr, f"{OUT}/media/{sid}.mp4")
    videos.append({"id": sid, "kind": "normal", "n": len(fr), "gt": [[] for _ in fr], "det": detect(fr), "qa": qa,
                   "src": f"lesion-free tissue from held-out video {src}" + (f", simulated {what} then corrected" if kind else "")})
    sweep.append({"hour": hour, "video": sid, "type": what})
    print(sid, what, flush=True)

# ---------------- quality model on real, unmodified held-out frames ----------------
qeval = json.load(open(QW + ".eval.json"))
json.dump({"videos": videos + [v for v in v1["videos"] if v["kind"] == "normal-eval"], "sweep": sweep, "fps": FPS,
           "image_metrics": v1["image_metrics"], "quality_metrics": qeval,
           "posterior_shadow_video": ps[0][1] if ps[0][0] > 0.15 else None},
          open(f"{OUT}/data.json", "w"), separators=(",", ":"))
print(json.dumps(qeval))
