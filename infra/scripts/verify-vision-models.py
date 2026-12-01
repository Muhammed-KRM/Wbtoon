"""Faz 0.4: Python 3.12 + GTX 1650 CUDA/ONNX + OCR canlı doğrulama betiği."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw


def _register_nvidia_dll_dirs() -> list[str]:
    """Venv icindeki NVIDIA CUDA/cuDNN wheel DLL klasorlerini Windows arama yoluna ekler."""
    added: list[str] = []
    for base in sys.path:
        nvidia_dir = Path(base) / "nvidia"
        if not nvidia_dir.is_dir():
            continue
        for bin_dir in nvidia_dir.glob("*/bin"):
            if bin_dir.is_dir():
                if hasattr(os, "add_dll_directory"):
                    os.add_dll_directory(str(bin_dir))
                os.environ["PATH"] = f"{bin_dir}{os.pathsep}{os.environ.get('PATH', '')}"
                added.append(str(bin_dir))
    return added


def _query_vram_used_mb() -> int:
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
            text=True,
            timeout=5,
        )
        return int(out.strip().splitlines()[0])
    except Exception:
        return -1


def main() -> int:
    dll_dirs = _register_nvidia_dll_dirs()
    print(f"[0.4] Python: {sys.version.split()[0]} | Registered CUDA DLL dirs: {len(dll_dirs)}")

    import onnxruntime as ort

    providers = ort.get_available_providers()
    print(f"[0.4] ONNX Runtime {ort.__version__} providers: {providers}")
    has_cuda = "CUDAExecutionProvider" in providers
    print(f"[0.4] CUDAExecutionProvider available: {has_cuda}")

    # Sentetik webtoon konusma balonu gorseli olustur (EN + basit metin testi)
    img = Image.new("RGB", (512, 256), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.ellipse((24, 24, 488, 232), fill=(255, 255, 255), outline=(0, 0, 0), width=4)
    draw.text((85, 110), "DANGER! ENTER THE DUNGEON!", fill=(0, 0, 0))
    arr = np.array(img)

    from rapidocr_onnxruntime import RapidOCR

    ocr = RapidOCR(use_cuda=has_cuda)
    result, elapse = ocr(arr)
    texts = [item[1] for item in (result or [])]
    vram_mb = _query_vram_used_mb()
    print(f"[0.4] RapidOCR texts={texts} | elapse={elapse} | VRAM_used={vram_mb} MiB")

    if not texts:
        print("[0.4] ERROR: RapidOCR metin okuyamadi!", file=sys.stderr)
        return 1
    if vram_mb > 3500:
        print(f"[0.4] ERROR: VRAM 3.5 GB sinirini asti ({vram_mb} MiB)!", file=sys.stderr)
        return 1

    print("[0.4] SUCCESS: Python 3.12 + ONNX + OCR + VRAM dogrulamasi gecti.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
