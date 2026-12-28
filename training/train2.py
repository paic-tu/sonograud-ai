from pathlib import Path
ROOT = Path(__file__).resolve().parent
from ultralytics import YOLO
# continue from the epoch-1 checkpoint (the first run was cut by a container restart)
YOLO(f"{ROOT}/runs/ep1.pt").train(data=f"{ROOT}/data/yolo/data.yaml", imgsz=416, epochs=7, batch=32, workers=4,
    device="cpu", project=f"{ROOT}/runs", name="sonoguard2", exist_ok=True, lr0=0.005, warmup_epochs=0.5,
    degrees=5, fliplr=0.5, scale=0.4, mosaic=1.0, close_mosaic=2, hsv_h=0, hsv_s=0, hsv_v=0.3, plots=True)
