#!/usr/bin/env python3
"""Poster Vision AI — local geometric / saliency / region engine.

Reads an image path and writes JSON. All scores are computed from pixels.
Does not invent detections: empty arrays are valid when nothing is found.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import traceback
from typing import Any

import cv2
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
YUNET = os.path.join(ROOT, "models", "face_detection_yunet_2023mar.onnx")
VERSION = "cv-engine/1.4.0"


def log_progress(pct: int, message: str) -> None:
    print(f"PROGRESS {pct} {message}", flush=True)


def py(v: Any) -> Any:
    if isinstance(v, (np.floating,)):
        return float(v)
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, np.ndarray):
        return v.tolist()
    if isinstance(v, dict):
        return {k: py(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [py(x) for x in v]
    return v


def clamp01(x: np.ndarray) -> np.ndarray:
    return np.clip(x, 0.0, 1.0).astype(np.float32)


def norm01(x: np.ndarray) -> np.ndarray:
    x = x.astype(np.float32)
    mn, mx = float(x.min()), float(x.max())
    if mx - mn < 1e-8:
        return np.zeros_like(x, dtype=np.float32)
    return (x - mn) / (mx - mn)


def decode_image(path: str) -> tuple[np.ndarray, dict[str, int]]:
    data = np.fromfile(path, dtype=np.uint8)
    bgr = cv2.imdecode(data, cv2.IMREAD_COLOR)
    if bgr is None:
        # Pillow fallback (webp / gif)
        im = Image.open(path)
        im = im.convert("RGB")
        rgb = np.array(im)
        bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    h, w = bgr.shape[:2]
    return bgr, {"width": int(w), "height": int(h)}


def resize_max(bgr: np.ndarray, max_side: int = 1280) -> tuple[np.ndarray, float]:
    h, w = bgr.shape[:2]
    scale = min(1.0, max_side / max(h, w))
    if scale >= 0.999:
        return bgr, 1.0
    nw, nh = int(round(w * scale)), int(round(h * scale))
    return cv2.resize(bgr, (nw, nh), interpolation=cv2.INTER_AREA), scale


def spectral_residual(gray: np.ndarray, size: int = 64) -> np.ndarray:
    """Hou & Zhang 2007 spectral residual saliency, mapped back to gray size."""
    h, w = gray.shape[:2]
    small = cv2.resize(gray.astype(np.float32), (size, size), interpolation=cv2.INTER_AREA)
    small = np.maximum(small, 1.0)
    fft = np.fft.fft2(small)
    amp = np.abs(fft)
    log_amp = np.log(amp + 1e-8)
    avg = cv2.blur(log_amp, (3, 3))
    residual = log_amp - avg
    sal = np.abs(np.fft.ifft2(np.exp(residual + 1j * np.angle(fft)))) ** 2
    sal = cv2.GaussianBlur(sal, (0, 0), 2.5)
    sal = norm01(sal)
    return cv2.resize(sal, (w, h), interpolation=cv2.INTER_LINEAR)


def ft_saliency(bgr: np.ndarray) -> np.ndarray:
    """Achanta Frequency-Tuned saliency in Lab space."""
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    blur = cv2.GaussianBlur(lab, (0, 0), sigmaX=3, sigmaY=3)
    mean = lab.reshape(-1, 3).mean(axis=0)
    sal = np.linalg.norm(blur - mean, axis=2)
    return norm01(sal)


def center_prior(h: int, w: int, sigma: float = 0.85) -> np.ndarray:
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dx = (xx - (w - 1) / 2.0) / (w / 2.0)
    dy = (yy - (h - 1) / 2.0) / (h / 2.0)
    dist = np.sqrt(dx * dx + dy * dy)
    return np.exp(-(dist**2) / (2 * sigma * sigma)).astype(np.float32)


def edge_density(gray: np.ndarray) -> np.ndarray:
    edges = cv2.Canny(gray, 60, 160)
    dens = cv2.blur(edges.astype(np.float32) / 255.0, (21, 21))
    return norm01(dens)


def sharpness_map(gray: np.ndarray) -> np.ndarray:
    lap = cv2.Laplacian(gray, cv2.CV_32F, ksize=3)
    energy = cv2.blur(lap * lap, (15, 15))
    return norm01(energy)


def skin_mask(bgr: np.ndarray) -> np.ndarray:
    ycrcb = cv2.cvtColor(bgr, cv2.COLOR_BGR2YCrCb)
    lower = np.array([0, 133, 77], dtype=np.uint8)
    upper = np.array([255, 173, 127], dtype=np.uint8)
    mask = cv2.inRange(ycrcb, lower, upper)
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    mask2 = cv2.inRange(hsv, (0, 30, 50), (25, 180, 255))
    mask3 = cv2.inRange(hsv, (160, 30, 50), (179, 180, 255))
    combined = cv2.bitwise_or(mask, cv2.bitwise_or(mask2, mask3))
    # require YCrCb AND (HSV red/orange) to cut large brand-color panels
    combined = cv2.bitwise_and(mask, cv2.bitwise_or(mask2, mask3))
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    combined = cv2.morphologyEx(combined, cv2.MORPH_OPEN, k)
    combined = cv2.morphologyEx(combined, cv2.MORPH_CLOSE, k)
    return combined


def detect_faces_yunet(bgr: np.ndarray) -> tuple[list[dict[str, Any]], str]:
    h, w = bgr.shape[:2]
    if not os.path.isfile(YUNET):
        return [], "missing"
    try:
        det = cv2.FaceDetectorYN.create(YUNET, "", (w, h), 0.7, 0.3, 5000)
        det.setInputSize((w, h))
        _retval, faces = det.detect(bgr)
        out: list[dict[str, Any]] = []
        if faces is None:
            return out, "ok"
        for row in faces:
            x, y, fw, fh = [float(v) for v in row[:4]]
            score = float(row[-1])
            x = max(0, min(x, w - 1))
            y = max(0, min(y, h - 1))
            fw = max(1, min(fw, w - x))
            fh = max(1, min(fh, h - y))
            out.append(
                {
                    "type": "face",
                    "bbox": [x, y, fw, fh],
                    "confidence": score,
                    "source": "yunet",
                }
            )
        return out, "ok"
    except Exception as exc:  # noqa: BLE001
        return [], f"error:{exc}"


def detect_persons(bgr: np.ndarray, faces: list[dict[str, Any]], skin: np.ndarray) -> list[dict[str, Any]]:
    h, w = bgr.shape[:2]
    persons: list[dict[str, Any]] = []
    used = np.zeros((h, w), dtype=np.uint8)

    for face in faces:
        x, y, fw, fh = face["bbox"]
        px = max(0, x - 0.4 * fw)
        py = max(0, y - 0.2 * fh)
        pw = min(w - px, fw * 1.85)
        ph = min(h - py, fh * 3.4)
        persons.append(
            {
                "type": "person",
                "bbox": [px, py, pw, ph],
                "confidence": float(face.get("confidence", 0.6)) * 0.9,
                "source": "face-expansion",
                "linkedFace": True,
            }
        )
        x0, y0, x1, y1 = int(px), int(py), int(px + pw), int(py + ph)
        used[y0:y1, x0:x1] = 1

    # Remaining large skin blobs (illustrated / silhouette people)
    mask = cv2.bitwise_and(skin, cv2.bitwise_not(used * 255))
    cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    img_area = float(h * w)
    for c in cnts:
        x, y, bw, bh = cv2.boundingRect(c)
        area = bw * bh
        if area < img_area * 0.012:
            continue
        if area > img_area * 0.28:
            continue
        if bh < 24 or bw < 16:
            continue
        aspect = bh / max(bw, 1)
        if aspect < 0.85 or aspect > 4.5:
            continue
        # skip full-height side panels
        if bh > h * 0.85 and x < w * 0.05:
            continue
        persons.append(
            {
                "type": "person",
                "bbox": [float(x), float(y), float(bw), float(bh)],
                "confidence": 0.45,
                "source": "skin-blob",
                "linkedFace": False,
            }
        )
    return persons


def detect_text_regions(gray: np.ndarray, bgr: np.ndarray) -> list[dict[str, Any]]:
    h, w = gray.shape[:2]
    img_area = float(h * w)
    boxes: list[tuple[int, int, int, int]] = []

    # Morphological text detector (high-contrast stroke clusters)
    grad = cv2.morphologyEx(gray, cv2.MORPH_GRADIENT, cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3)))
    _, bw = cv2.threshold(grad, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (max(9, w // 80), max(3, h // 180)))
    connected = cv2.morphologyEx(bw, cv2.MORPH_CLOSE, kernel)
    cnts, _ = cv2.findContours(connected, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for c in cnts:
        x, y, bw, bh = cv2.boundingRect(c)
        if bw * bh < img_area * 0.0012:
            continue
        if bh < 10 or bw < 16:
            continue
        aspect = bw / max(bh, 1)
        if aspect < 0.8 or aspect > 28:
            continue
        fill = cv2.contourArea(c) / max(bw * bh, 1)
        if fill < 0.12:
            continue
        boxes.append((x, y, bw, bh))

    # MSER as a second vote
    try:
        mser = cv2.MSER_create()
        mser.setMaxArea(int(img_area * 0.12))
        mser.setMinArea(max(60, int(img_area * 0.00015)))
        regions, _ = mser.detectRegions(gray)
        mser_boxes = [cv2.boundingRect(p) for p in regions]
        # cluster
        for x, y, bw, bh in mser_boxes:
            if bw * bh < img_area * 0.0008:
                continue
            if bh < 8:
                continue
            boxes.append((x, y, bw, bh))
    except Exception:
        pass

    merged = merge_boxes(boxes, iou_thresh=0.15, gap=max(8, w // 90))
    out: list[dict[str, Any]] = []
    for x, y, bw, bh in merged[:48]:
        out.append(
            {
                "type": "text",
                "bbox": [float(x), float(y), float(bw), float(bh)],
                "confidence": 0.55,
                "source": "mser-morph",
            }
        )
    return out


def merge_boxes(
    boxes: list[tuple[int, int, int, int]], iou_thresh: float = 0.2, gap: int = 10
) -> list[tuple[int, int, int, int]]:
    if not boxes:
        return []
    rects = [[x, y, x + w, y + h] for x, y, w, h in boxes]
    changed = True
    while changed:
        changed = False
        used = [False] * len(rects)
        nxt: list[list[int]] = []
        for i, a in enumerate(rects):
            if used[i]:
                continue
            x0, y0, x1, y1 = a
            used[i] = True
            for j, b in enumerate(rects):
                if used[j]:
                    continue
                gx = gap
                gy = gap
                ox0, oy0, ox1, oy1 = max(x0 - gx, b[0]), max(y0 - gy, b[1]), min(x1 + gx, b[2]), min(y1 + gy, b[3])
                if ox1 > ox0 and oy1 > oy0:
                    x0, y0, x1, y1 = min(x0, b[0]), min(y0, b[1]), max(x1, b[2]), max(y1, b[3])
                    used[j] = True
                    changed = True
            nxt.append([x0, y0, x1, y1])
        rects = nxt
    return [(r[0], r[1], r[2] - r[0], r[3] - r[1]) for r in rects]


def iou(a: list[float], b: list[float]) -> float:
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    x0, y0 = max(ax, bx), max(ay, by)
    x1, y1 = min(ax + aw, bx + bw), min(ay + ah, by + bh)
    inter = max(0, x1 - x0) * max(0, y1 - y0)
    union = aw * ah + bw * bh - inter
    return float(inter / union) if union > 0 else 0.0


def detect_logo_candidates(
    bgr: np.ndarray, occupied: list[list[float]], edge: np.ndarray
) -> list[dict[str, Any]]:
    h, w = bgr.shape[:2]
    img_area = float(h * w)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    # High-contrast compact blobs near corners / top band
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    _, th = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    th = cv2.bitwise_not(th) if th.mean() > 127 else th
    k = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
    th = cv2.morphologyEx(th, cv2.MORPH_OPEN, k)
    cnts, _ = cv2.findContours(th, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    out: list[dict[str, Any]] = []
    for c in cnts:
        x, y, bw, bh = cv2.boundingRect(c)
        area = bw * bh
        if area < img_area * 0.004 or area > img_area * 0.12:
            continue
        aspect = bw / max(bh, 1)
        if aspect < 0.45 or aspect > 2.6:
            continue
        # prefer corners / top
        cx, cy = x + bw / 2, y + bh / 2
        in_corner = (cx < w * 0.28 or cx > w * 0.72) and (cy < h * 0.32 or cy > h * 0.72)
        in_top = cy < h * 0.22
        if not (in_corner or in_top):
            continue
        bbox = [float(x), float(y), float(bw), float(bh)]
        if any(iou(bbox, o) > 0.35 for o in occupied):
            continue
        patch = edge[y : y + bh, x : x + bw]
        if patch.size and float(patch.mean()) < 0.12:
            continue
        out.append(
            {
                "type": "logo",
                "bbox": bbox,
                "confidence": 0.4,
                "source": "corner-blob",
            }
        )
    return out[:6]


def region_metrics(
    bgr: np.ndarray,
    gray: np.ndarray,
    bbox: list[float],
    sal: np.ndarray,
    sharp: np.ndarray,
) -> dict[str, Any]:
    h, w = gray.shape[:2]
    x, y, bw, bh = bbox
    x0, y0 = int(max(0, x)), int(max(0, y))
    x1, y1 = int(min(w, x + bw)), int(min(h, y + bh))
    if x1 <= x0 or y1 <= y0:
        return {
            "areaRatio": 0,
            "center": {"x": 0.5, "y": 0.5},
            "sharpness": 0,
            "brightness": 0,
            "contrast": 0,
            "saliency": 0,
            "colorContrast": 0,
            "outOfSafeArea": True,
        }
    patch = bgr[y0:y1, x0:x1]
    g = gray[y0:y1, x0:x1]
    s = sal[y0:y1, x0:x1]
    sh = sharp[y0:y1, x0:x1]
    img_area = float(h * w)
    area = float((x1 - x0) * (y1 - y0))
    brightness = float(g.mean() / 255.0)
    contrast = float(g.std() / 128.0)
    # surrounding ring contrast
    pad = max(4, int(min(bw, bh) * 0.25))
    sx0, sy0 = max(0, x0 - pad), max(0, y0 - pad)
    sx1, sy1 = min(w, x1 + pad), min(h, y1 + pad)
    ring = gray[sy0:sy1, sx0:sx1]
    color_contrast = abs(float(g.mean()) - float(ring.mean())) / 255.0 if ring.size else contrast
    margin = 0.05
    cx = ((x0 + x1) / 2) / w
    cy = ((y0 + y1) / 2) / h
    out_safe = cx < margin or cx > 1 - margin or cy < margin or cy > 1 - margin
    # occlusion proxy: other high-energy overlapping later
    return {
        "areaRatio": area / img_area,
        "center": {"x": cx, "y": cy},
        "sharpness": float(sh.mean()) if sh.size else 0.0,
        "brightness": brightness,
        "contrast": min(1.0, contrast),
        "saliency": float(s.mean()) if s.size else 0.0,
        "colorContrast": min(1.0, color_contrast * 2),
        "outOfSafeArea": bool(out_safe),
        "bboxNorm": [x0 / w, y0 / h, (x1 - x0) / w, (y1 - y0) / h],
    }


def occlusion_flags(regions: list[dict[str, Any]]) -> None:
    for i, a in enumerate(regions):
        a["occluded"] = False
        a["occludedBy"] = []
        for j, b in enumerate(regions):
            if i == j:
                continue
            ov = iou(a["bbox"], b["bbox"])
            if ov > 0.18 and b.get("metrics", {}).get("saliency", 0) >= a.get("metrics", {}).get("saliency", 0):
                if a.get("type") == "text" and b.get("type") in ("face", "person"):
                    a["occluded"] = True
                    a["occludedBy"].append(b.get("id") or j)
                elif a.get("type") in ("face", "person") and b.get("type") == "text" and ov > 0.12:
                    a["occluded"] = True
                    a["occludedBy"].append(b.get("id") or j)


def composition_metrics(sal: np.ndarray, gray: np.ndarray, edge: np.ndarray) -> dict[str, Any]:
    h, w = gray.shape[:2]
    ys, xs = np.mgrid[0:h, 0:w]
    mass = sal + 1e-6
    cx = float((xs * mass).sum() / mass.sum() / w)
    cy = float((ys * mass).sum() / mass.sum() / h)
    thirds = [(1 / 3, 1 / 3), (2 / 3, 1 / 3), (1 / 3, 2 / 3), (2 / 3, 2 / 3)]
    nearest = min(((cx - tx) ** 2 + (cy - ty) ** 2) ** 0.5 for tx, ty in thirds)
    # whitespace: low edge + mid brightness
    quiet = ((edge < 0.12) & (np.abs(gray.astype(np.float32) / 255.0 - 0.5) < 0.35)).mean()
    density = float((edge > 0.28).mean())
    left = float(sal[:, : w // 2].mean())
    right = float(sal[:, w // 2 :].mean())
    top = float(sal[: h // 2, :].mean())
    bottom = float(sal[h // 2 :, :].mean())
    symmetry = 1.0 - min(1.0, abs(left - right) * 2.2)
    # headroom: saliency mass in top 12%
    headroom = float(1.0 - sal[: max(1, int(h * 0.12)), :].mean())
    safe_margin_mass = float(
        sal[: int(h * 0.05), :].mean()
        + sal[int(h * 0.95) :, :].mean()
        + sal[:, : int(w * 0.05)].mean()
        + sal[:, int(w * 0.95) :].mean()
    ) / 4.0
    return {
        "visualCenter": {"x": cx, "y": cy},
        "balanceX": float(right - left),
        "balanceY": float(bottom - top),
        "thirdsDistance": float(nearest),
        "whitespaceRatio": float(quiet),
        "elementDensity": density,
        "symmetry": float(symmetry),
        "headroom": float(headroom),
        "edgeSaliency": float(safe_margin_mass),
        "leftWeight": left,
        "rightWeight": right,
        "topWeight": top,
        "bottomWeight": bottom,
    }


def colorize_heatmap(sal: np.ndarray, max_side: int = 180) -> tuple[str, int, int]:
    h, w = sal.shape[:2]
    scale = min(1.0, max_side / max(h, w))
    nw, nh = max(8, int(w * scale)), max(8, int(h * scale))
    small = cv2.resize(sal, (nw, nh), interpolation=cv2.INTER_AREA)
    small = clamp01(small)
    # green -> yellow -> red, alpha from saliency
    r = np.clip(2.0 * small, 0, 1)
    g = np.clip(1.6 - 1.8 * np.abs(small - 0.35), 0, 1)
    b = np.clip(0.35 * (1.0 - small) * (small < 0.35), 0, 1)
    a = np.clip(small * 1.35, 0, 0.82)
    rgba = np.dstack(
        [
            (r * 255).astype(np.uint8),
            (g * 255).astype(np.uint8),
            (b * 255).astype(np.uint8),
            (a * 255).astype(np.uint8),
        ]
    )
    # PIL save png
    im = Image.fromarray(rgba, "RGBA")
    import io
    import base64

    buf = io.BytesIO()
    im.save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return b64, nw, nh


def make_thumbnail(bgr: np.ndarray, max_side: int = 480) -> str:
    h, w = bgr.shape[:2]
    scale = min(1.0, max_side / max(h, w))
    nw, nh = int(w * scale), int(h * scale)
    small = cv2.resize(bgr, (nw, nh), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", small, [int(cv2.IMWRITE_JPEG_QUALITY), 72])
    if not ok:
        return ""
    import base64

    return base64.b64encode(buf.tobytes()).decode("ascii")


def temporal_maps(sr: np.ndarray, ft: np.ndarray, face_map: np.ndarray, text_map: np.ndarray, edge: np.ndarray, center: np.ndarray) -> dict[str, np.ndarray]:
    impression = clamp01(0.38 * sr + 0.22 * ft + 0.22 * face_map + 0.18 * center)
    reading = clamp01(0.26 * sr + 0.16 * ft + 0.18 * face_map + 0.24 * text_map + 0.10 * edge + 0.06 * center)
    browse = clamp01(0.18 * sr + 0.12 * ft + 0.14 * face_map + 0.28 * text_map + 0.16 * edge + 0.12 * np.full_like(sr, 0.45))
    return {"impression": norm01(impression), "reading": norm01(reading), "browse": norm01(browse)}


def paint_map(shape: tuple[int, int], boxes: list[list[float]], softness: int = 21) -> np.ndarray:
    h, w = shape
    m = np.zeros((h, w), dtype=np.float32)
    for x, y, bw, bh in boxes:
        x0, y0 = int(max(0, x)), int(max(0, y))
        x1, y1 = int(min(w, x + bw)), int(min(h, y + bh))
        if x1 > x0 and y1 > y0:
            m[y0:y1, x0:x1] = np.maximum(m[y0:y1, x0:x1], 1.0)
    if softness > 0:
        m = cv2.GaussianBlur(m, (0, 0), softness / 6)
    return clamp01(m)


def analyze_image(path: str) -> dict[str, Any]:
    t0 = time.time()
    degraded: list[dict[str, str]] = []
    log_progress(8, "解碼圖像")
    bgr_full, image_size = decode_image(path)
    bgr, scale = resize_max(bgr_full, 1280)
    h, w = bgr.shape[:2]
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)

    log_progress(22, "計算顯著性熱圖")
    sr = spectral_residual(gray)
    ft = ft_saliency(bgr)
    center = center_prior(h, w)
    edge = edge_density(gray)
    sharp = sharpness_map(gray)
    skin = skin_mask(bgr)

    log_progress(40, "偵測人臉與人物")
    faces, face_status = detect_faces_yunet(bgr)
    if face_status != "ok":
        degraded.append({"component": "yunet-face", "reason": face_status})
    persons = detect_persons(bgr, faces, skin)

    log_progress(55, "偵測文字區域")
    texts = detect_text_regions(gray, bgr)

    occupied = [r["bbox"] for r in faces + persons + texts]
    logos = detect_logo_candidates(bgr, occupied, edge)

    face_map = paint_map((h, w), [f["bbox"] for f in faces + persons], 31)
    text_map = paint_map((h, w), [t["bbox"] for t in texts], 17)
    maps = temporal_maps(sr, ft, face_map, text_map, edge, center)

    log_progress(70, "計算構圖與區域指標")
    regions: list[dict[str, Any]] = []
    idx = 0
    for group in (faces, persons, texts, logos):
        for r in group:
            idx += 1
            r = dict(r)
            r["id"] = f"loc_{idx}"
            r["metrics"] = region_metrics(bgr, gray, r["bbox"], maps["reading"], sharp)
            # map bbox to original pixels
            s = 1.0 / scale
            r["bboxOriginal"] = [r["bbox"][0] * s, r["bbox"][1] * s, r["bbox"][2] * s, r["bbox"][3] * s]
            regions.append(r)
    occlusion_flags(regions)

    heatmaps = {}
    for key, arr in maps.items():
        b64, hw, hh = colorize_heatmap(arr)
        heatmaps[key] = {
            "pngBase64": b64,
            "width": hw,
            "height": hh,
            "label": {
                "impression": "1 秒第一印象（AI 推估）",
                "reading": "3 秒閱讀（AI 推估）",
                "browse": "5 秒完整瀏覽（AI 推估）",
            }[key],
        }

    # downsample saliency grid for client recomputation
    grid = cv2.resize(maps["reading"], (64, 64), interpolation=cv2.INTER_AREA)
    grid_u8 = (clamp01(grid) * 255).astype(np.uint8).flatten().tolist()

    brightness = float(gray.mean() / 255.0)
    contrast = float(gray.std() / 128.0)
    composition = composition_metrics(maps["reading"], gray, edge)

    # mobile downscale readability proxy: how much high-freq energy survives
    thumb = cv2.resize(gray, (320, int(320 * h / w)), interpolation=cv2.INTER_AREA)
    thumb_edge = float(cv2.Canny(thumb, 60, 160).mean() / 255.0)
    full_edge = float(cv2.Canny(gray, 60, 160).mean() / 255.0)
    edge_survival = float(thumb_edge / (full_edge + 1e-6))

    thumb_b64 = make_thumbnail(bgr_full)

    elapsed = int((time.time() - t0) * 1000)
    log_progress(82, "幾何分析完成")
    return {
        "engine": VERSION,
        "imageSize": image_size,
        "workingSize": {"width": w, "height": h, "scale": scale},
        "localRegions": regions,
        "saliencyMap": heatmaps,
        "saliencyGrid": {"width": 64, "height": 64, "values": grid_u8},
        "compositionMetrics": composition,
        "colorStats": {
            "meanBrightness": brightness,
            "globalContrast": min(1.0, contrast),
            "meanSaturation": float(cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)[:, :, 1].mean() / 255.0),
        },
        "mobilePreviewMetrics": {
            "thumbnailEdgeSurvival": min(1.5, edge_survival),
            "thumbnailWidth": 320,
            "igSquare": {"width": 1080, "height": 1080},
            "igStory": {"width": 1080, "height": 1920},
        },
        "thumbnailJpegBase64": thumb_b64,
        "degraded": degraded,
        "modelVersions": {
            "engine": VERSION,
            "opencv": cv2.__version__,
            "yunet": "2023mar" if os.path.isfile(YUNET) else "unavailable",
            "numpy": np.__version__,
        },
        "elapsedMs": elapsed,
        "disclaimer": "視覺注意力與視線順序為演算法推估，不能代表真實眼動追蹤。",
    }


def model_status() -> dict[str, Any]:
    yunet_ok = os.path.isfile(YUNET)
    return {
        "python": True,
        "opencv": {"available": True, "version": cv2.__version__},
        "numpy": {"available": True, "version": np.__version__},
        "pillow": {"available": True, "version": getattr(Image, "__version__", "ok")},
        "yunetFace": {"available": yunet_ok, "path": YUNET if yunet_ok else None},
        "engine": VERSION,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", required=False)
    parser.add_argument("--out")
    parser.add_argument("--status", action="store_true")
    args = parser.parse_args()
    try:
        if args.status:
            result = model_status()
        else:
            if not args.image:
                print("missing --image", file=sys.stderr)
                return 2
            result = analyze_image(args.image)
        payload = json.dumps(py(result), ensure_ascii=False)
        if args.out:
            with open(args.out, "w", encoding="utf-8") as f:
                f.write(payload)
        else:
            print("RESULT_JSON_BEGIN", flush=True)
            print(payload, flush=True)
            print("RESULT_JSON_END", flush=True)
        return 0
    except Exception:
        traceback.print_exc()
        err = {"error": traceback.format_exc(), "degraded": [{"component": "cv-engine", "reason": "crash"}]}
        payload = json.dumps(err)
        if args.out:
            with open(args.out, "w", encoding="utf-8") as f:
                f.write(payload)
        return 1


if __name__ == "__main__":
    sys.exit(main())
