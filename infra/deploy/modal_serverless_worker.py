"""Serverless GPU deployment wrapper for Modal (scale-to-zero $0 idle cost)."""

from __future__ import annotations

try:
    import modal
except ImportError:  # pragma: no cover - optional outside Modal CLI
    modal = None


def build_modal_asgi():
    from wbtoon_ai.server import create_app

    return create_app()


if modal is not None:  # pragma: no cover
    image = (
        modal.Image.debian_slim(python_version="3.12")
        .apt_install("libgl1", "libglib2.0-0")
        .pip_install(
            "onnxruntime-gpu>=1.20.0,<1.25.0",
            "opencv-python-headless",
            "numpy",
            "pillow",
            "fastapi",
            "uvicorn",
            "pydantic",
        )
        .add_local_python_source("wbtoon_ai")
    )
    app = modal.App("wbtoon-ai-worker", image=image)

    @app.function(gpu="T4", scaledown_window=90, max_containers=4)
    @modal.asgi_app()
    def fastapi_endpoint():
        return build_modal_asgi()
