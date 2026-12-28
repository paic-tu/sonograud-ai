"""SonoGuard Scan Quality model.

A small CNN that looks at a B-mode frame and returns
  * a 32x32 map of tissue that is obscured (acoustic shadow or lost probe contact)
  * the cause: clean, shadow, poor contact, gain too low, gain too high
Public ultrasound sets have no quality labels, so training uses real frames with physically
modelled artefacts added on the fly (attenuation below a strong reflector, probe lift-off with
reverberation, wrong overall gain). Lesion frames without added artefacts are labelled clean,
so a dark lesion is not mistaken for a shadow.

usage: python quality.py train RAW_DIR OUT.pt
       python quality.py eval  RAW_DIR OUT.pt
"""
import json, math, random, sys
import numpy as np
import torch, torch.nn as nn, torch.nn.functional as F
from PIL import Image

S = 128          # network input size
M = 32           # mask size
CLASSES = ["clean", "shadow", "contact", "gain_low", "gain_high"]
REAL = []   # (image, mask, class) of real frames with weak labels
torch.set_num_threads(4)


# ---------------- artefact synthesis ----------------
def blur(m, k):
    t = torch.from_numpy(m)[None, None]
    w = torch.ones(1, 1, k, k) / (k * k)
    return F.conv2d(F.pad(t, (k // 2,) * 4, mode="replicate"), w)[0, 0].numpy()


def add_shadow(img, rng):
    H, W = img.shape
    m = np.zeros((H, W), np.float32)
    n = 1 if rng.random() < 0.8 else 2
    for _ in range(n):
        y0 = int(H * rng.uniform(0.05, 0.6)); w0 = W * rng.uniform(0.05, 0.2); spread = rng.uniform(1.0, 2.2)
        cx = W * rng.uniform(0.15, 0.85) if rng.random() < 0.7 else (0 if rng.random() < 0.5 else W)  # edge shadows too
        wob = np.cumsum(rng.normal(0, W * 0.006, H))                 # irregular, wandering borders
        for y in range(y0, H):
            hw = w0 * (1 + (spread - 1) * (y - y0) / (H - y0)) / 2 + wob[y] * 0.5
            c = cx + wob[y] * 0.5
            m[y, max(0, int(c - hw)):min(W, int(c + hw))] = 1
        if rng.random() < 0.6:   # the strong reflector (calcification, rib, Cooper ligament) that casts it
            r0 = max(0, int(cx - w0 / 2)); r1 = min(W, int(cx + w0 / 2))
            img[max(0, y0 - 3):y0, r0:r1] = np.clip(img[max(0, y0 - 3):y0, r0:r1] + rng.uniform(0.3, 0.6), 0, 1)
    soft = blur(m, max(3, int(W * 0.07)) | 1)
    a = rng.uniform(0.04, 0.3)
    if rng.random() < 0.5:   # darkness growing with depth instead of a hard cut
        a = a * np.linspace(2.2, 0.6, H)[:, None]
    out = img * (1 - soft * (1 - np.clip(a, 0, 0.7))) + soft * rng.normal(0, 0.015, img.shape)
    return np.clip(out, 0, 1), (soft > 0.5).astype(np.float32)


def add_contact(img, rng):
    H, W = img.shape
    m = np.zeros((H, W), np.float32)
    kind = rng.random()
    if kind < 0.75:     # one edge of the probe lifted off the skin
        x1 = int(W * rng.uniform(0.15, 0.5))
        if rng.random() < 0.5: m[:, :x1] = 1
        else: m[:, W - x1:] = 1
    else:               # air gap under the middle of the probe
        a, b = sorted(rng.uniform(0.2, 0.8, 2)); b = max(b, a + 0.15)
        m[:, int(W * a):int(W * b)] = 1
    soft = blur(m, max(3, int(W * 0.09)) | 1)
    att = rng.uniform(0.0, 0.12)
    out = img * (1 - soft * (1 - att))
    if rng.random() < 0.6:  # reverberation: evenly spaced bright lines near the skin
        gap = rng.integers(6, 12)
        for k in range(1, 6):
            y = int(k * gap)
            if y < H: out[y:y + 2] += soft[y:y + 2] * rng.uniform(0.15, 0.4) / k ** 0.5
    return np.clip(out, 0, 1), (soft > 0.5).astype(np.float32)


def synth(img, rng, kind=None):
    """img: float32 HxW in 0..1. Returns (image, mask, class index)."""
    if kind is None:
        kind = rng.choice(5, p=[0.32, 0.26, 0.2, 0.11, 0.11])
    z = np.zeros_like(img)
    if kind == 0: return img, z, 0
    if kind == 1: i, m = add_shadow(img.copy(), rng); return i, m, 1
    if kind == 2: i, m = add_contact(img.copy(), rng); return i, m, 2
    if kind == 3: return img * rng.uniform(0.22, 0.45), z, 3
    return np.clip((img - 0.05) * rng.uniform(1.9, 2.8) + 0.12, 0, 1), z, 4


def pseudo_label(g, start=0.55, dark=0.08):
    """Physics rule for real frames: columns that stay dark from some depth down to the bottom are obscured.
    Returns (mask, class) or None when the frame shows no clear band (or is dark overall)."""
    H, W = g.shape
    rev = np.cumsum(g[::-1], 0)[::-1] / np.arange(H, 0, -1)[:, None]
    m = np.zeros_like(g)
    for x in range(W):
        ys = np.where(rev[:, x] < dark)[0]
        if len(ys) and ys[0] < H * start:
            m[ys[0]:, x] = 1
    f = m.any(0).mean()
    if not 0.08 <= f <= 0.45:
        return None
    return m, (2 if m[: int(H * 0.15)].any(1).sum() > H * 0.1 else 1)


def load_gray(path, size=S):
    return np.asarray(Image.open(path).convert("L").resize((size, size), Image.BILINEAR), np.float32) / 255


# ---------------- network ----------------
def block(i, o):
    return nn.Sequential(nn.Conv2d(i, o, 3, padding=1), nn.BatchNorm2d(o), nn.ReLU(inplace=True),
                         nn.Conv2d(o, o, 3, padding=1), nn.BatchNorm2d(o), nn.ReLU(inplace=True))


class QualityNet(nn.Module):
    def __init__(self):
        super().__init__()
        self.e1, self.e2, self.e3, self.e4 = block(1, 16), block(16, 32), block(32, 64), block(64, 96)
        self.d3 = block(96 + 64, 64)
        self.mask = nn.Conv2d(64, 1, 1)
        self.cls = nn.Sequential(nn.Linear(96 + 2, 64), nn.ReLU(), nn.Linear(64, 5))

    def forward(self, x):                      # x: B,1,128,128
        a = self.e1(x)                         # 128
        b = self.e2(F.max_pool2d(a, 2))        # 64
        c = self.e3(F.max_pool2d(b, 2))        # 32
        d = self.e4(F.max_pool2d(c, 2))        # 16
        u = self.d3(torch.cat([F.interpolate(d, scale_factor=2), c], 1))   # 32
        mean = x.mean((1, 2, 3))[:, None]; std = x.std((1, 2, 3))[:, None]  # global brightness cues for gain
        g = torch.cat([F.adaptive_avg_pool2d(d, 1).flatten(1), mean, std], 1)
        return self.mask(u), self.cls(g)


def predict(net, frames):
    """frames: list of PIL images. Returns list of (probs[5], mask 32x32 float)."""
    x = torch.from_numpy(np.stack([np.asarray(f.convert("L").resize((S, S), Image.BILINEAR), np.float32) / 255 for f in frames]))[:, None]
    with torch.no_grad():
        m, c = net(x)
    return [(p.tolist(), mm[0].numpy()) for p, mm in zip(F.softmax(c, 1), torch.sigmoid(m))]


# ---------------- data ----------------
def frame_list(raw, split):
    cva = f"{raw}/cva"
    if split == "train":
        j = json.load(open(f"{cva}/imagenet_vid_train_15frames.json"))
        paths = [f"{cva}/rawframes/{im['file_name']}" for im in j["images"] if im["frame_id"] % 8 == 0]
        import csv
        bb = f"{raw}/busbra/BUSBRA"
        paths += [f"{bb}/Images/{r['ID']}.png" for r in csv.DictReader(open(f"{bb}/5-fold-cv.csv")) if r["kFold"] != "1"]
        return paths
    j = json.load(open(f"{cva}/imagenet_vid_val.json"))
    return [f"{cva}/rawframes/{im['file_name']}" for im in j["images"] if im["frame_id"] % 6 == 0]


def batch(imgs, rng, bs):
    X, Y, C = [], [], []
    for _ in range(bs):
        img = imgs[rng.integers(len(imgs))]
        if rng.random() < 0.5: img = img[:, ::-1]
        if rng.random() < 0.5:   # random zoomed crop, like a different depth setting
            c = int(S * rng.uniform(0.3, 0.95)); x0, y0 = rng.integers(0, S - c + 1, 2)
            img = np.asarray(Image.fromarray((img[y0:y0 + c, x0:x0 + c] * 255).astype(np.uint8)).resize((S, S)), np.float32) / 255
        img = np.ascontiguousarray(img) * rng.uniform(0.85, 1.15)
        if REAL and rng.random() < 0.25:   # a real frame whose shadow band was found by the physics rule
            img, m, k = REAL[rng.integers(len(REAL))]
            i = img
        else:
            i, m, k = synth(np.clip(img, 0, 1).astype(np.float32), rng)
        X.append(i); Y.append(np.asarray(Image.fromarray((m * 255).astype(np.uint8)).resize((M, M)), np.float32) / 255); C.append(k)
    return (torch.from_numpy(np.stack(X).astype(np.float32))[:, None], torch.from_numpy(np.stack(Y))[:, None], torch.tensor(C))


def train(raw, out, steps=3000, bs=48, init=None):
    rng = np.random.default_rng(0)
    imgs = [load_gray(p) for p in frame_list(raw, "train")]
    for g in imgs:
        r = pseudo_label(g)
        if r: REAL.append((g, r[0], r[1]))
    # frames with a real band are no longer valid "clean" bases for synthesis
    imgs = [g for g in imgs if pseudo_label(g) is None]
    print("train images", len(imgs), "real weakly-labelled", len(REAL), flush=True)
    net = QualityNet()
    if init: net.load_state_dict(torch.load(init))
    opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 1e-3 if init else 2e-3, total_steps=steps)
    for s in range(steps):
        x, y, c = batch(imgs, rng, bs)
        m, logits = net(x)
        loss = F.binary_cross_entropy_with_logits(m, y) * 2 + F.cross_entropy(logits, c)
        inter = (torch.sigmoid(m) * y).sum(); loss = loss + (1 - (2 * inter + 1) / (torch.sigmoid(m).sum() + y.sum() + 1))
        opt.zero_grad(); loss.backward(); opt.step(); sched.step()
        if s % 100 == 0:
            print(s, round(loss.item(), 4), flush=True)
            torch.save(net.state_dict(), out)
    torch.save(net.state_dict(), out)


def evaluate(raw, wpath):
    net = QualityNet(); net.load_state_dict(torch.load(wpath)); net.eval()
    rng = np.random.default_rng(123)
    imgs = [load_gray(p) for p in frame_list(raw, "val")]
    conf = np.zeros((5, 5), int); ious = {1: [], 2: []}
    for k in range(5):
        for i0 in range(0, len(imgs), 64):
            X, Y = [], []
            for img in imgs[i0:i0 + 64]:
                i, m, _ = synth(img.copy(), rng, kind=k); X.append(i)
                Y.append(np.asarray(Image.fromarray((m * 255).astype(np.uint8)).resize((M, M)), np.float32) / 255 > 0.5)
            with torch.no_grad():
                mm, lg = net(torch.from_numpy(np.stack(X).astype(np.float32))[:, None])
            pred = lg.argmax(1).numpy(); pm = (torch.sigmoid(mm)[:, 0].numpy() > 0.5)
            for p, y, mk in zip(pred, Y, pm):
                conf[k, p] += 1
                if k in ious: ious[k].append((mk & y).sum() / max((mk | y).sum(), 1))
    real_hit, real_iou, n_real = 0, [], 0
    for g in imgs:
        r = pseudo_label(g)
        if not r: continue
        n_real += 1
        with torch.no_grad():
            mm, lg = net(torch.from_numpy(g)[None, None])
        pm = torch.sigmoid(mm)[0, 0].numpy() > 0.5
        y = np.asarray(Image.fromarray((r[0] * 255).astype(np.uint8)).resize((M, M)), np.float32) / 255 > 0.5
        real_hit += int(lg.argmax(1).item() in (1, 2))
        real_iou.append((pm & y).sum() / max((pm | y).sum(), 1))
    clear = [g for g in imgs if pseudo_label(g) is None]          # real frames without any dark band
    with torch.no_grad():
        lg = net(torch.from_numpy(np.stack(clear))[:, None])[1]
    p = F.softmax(lg, 1)
    clean_flag = round(float(((p.argmax(1) != 0) & (p.max(1).values >= 0.6)).float().mean()), 3)
    res = {"real_clear_frames": len(clear), "real_band_frames": n_real, "real_band_detected": round(real_hit / max(n_real, 1), 3),
           "real_band_iou": round(float(np.mean(real_iou)), 3) if real_iou else None,
           "n_frames": len(imgs), "confusion": conf.tolist(), "classes": CLASSES,
           "accuracy": round(float(np.trace(conf) / conf.sum()), 3),
           "clean_flagged": clean_flag,
           "detect_rate": {CLASSES[k]: round(float(conf[k, k] / conf[k].sum()), 3) for k in range(1, 5)},
           "mask_iou": {CLASSES[k]: round(float(np.mean(v)), 3) for k, v in ious.items()}}
    print(json.dumps(res))
    return res


if __name__ == "__main__":
    if sys.argv[1] == "train": train(sys.argv[2], sys.argv[3], steps=int(sys.argv[4]) if len(sys.argv) > 4 else 3000,
                                     init=sys.argv[5] if len(sys.argv) > 5 else None)
    else: json.dump(evaluate(sys.argv[2], sys.argv[3]), open(sys.argv[3] + ".eval.json", "w"))
