from pathlib import Path
ROOT = Path(__file__).resolve().parent
import sys
from ultralytics import YOLO
if len(sys.argv) > 1 and sys.argv[1] == "resume":
    YOLO(f"{ROOT}/runs/sonoguard/weights/last.pt").train(resume=True)
else:
    YOLO("yolo11n.pt").train(data=f"{ROOT}/data/yolo/data.yaml", imgsz=416, epochs=15, batch=32, workers=4,
        device="cpu", project=f"{ROOT}/runs", name="sonoguard", exist_ok=True, patience=6,
        degrees=5, fliplr=0.5, scale=0.4, mosaic=1.0, close_mosaic=3, hsv_h=0, hsv_s=0, hsv_v=0.3, plots=True)
