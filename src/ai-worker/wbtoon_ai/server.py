"""FastAPI HTTP server exposing Wbtoon AI Worker /health, /v1/analyze, and /v1/render."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, Request

from wbtoon_ai.config import WorkerConfig
from wbtoon_ai.core.vram_manager import get_vram_used_mb
from wbtoon_ai.pipeline.orchestrator import PipelineOrchestrator
from wbtoon_ai.schemas import (
    AnalyzeRequest,
    AnalyzeResponse,
    RenderRequest,
    RenderResponse,
)


def _get_orchestrator(request: Request) -> PipelineOrchestrator:
    orch: PipelineOrchestrator | None = getattr(request.app.state, "orchestrator", None)
    if orch is None:
        cfg = WorkerConfig.from_env()
        orch = PipelineOrchestrator(config=cfg)
        request.app.state.config = cfg
        request.app.state.orchestrator = orch
    return orch


def create_app(
    orchestrator: PipelineOrchestrator | None = None,
    config: WorkerConfig | None = None,
) -> FastAPI:
    """Create and configure the FastAPI application with lifespan-managed orchestrator."""

    @asynccontextmanager
    async def lifespan(fastapi_app: FastAPI) -> AsyncIterator[None]:
        cfg = config or WorkerConfig.from_env()
        if getattr(fastapi_app.state, "orchestrator", None) is None:
            fastapi_app.state.orchestrator = orchestrator or PipelineOrchestrator(config=cfg)
        fastapi_app.state.config = cfg
        try:
            yield
        finally:
            active_orch: PipelineOrchestrator | None = getattr(
                fastapi_app.state, "orchestrator", None
            )
            if active_orch is not None:
                active_orch.vram_manager.release_all()

    fastapi_app = FastAPI(
        title="Wbtoon AI Worker",
        version="0.1.0",
        lifespan=lifespan,
    )
    if orchestrator is not None:
        fastapi_app.state.orchestrator = orchestrator
    if config is not None:
        fastapi_app.state.config = config

    @fastapi_app.get("/health")
    async def health(request: Request) -> dict[str, Any]:
        orch = _get_orchestrator(request)
        return {
            "status": "ok",
            "active_stage": orch.vram_manager.active_stage,
            "loaded_stages": orch.vram_manager.loaded_stages,
            "low_vram_mode": orch.config.low_vram_mode,
            "use_cuda": orch.config.use_cuda,
            "vram_used_mb": get_vram_used_mb(use_cache=True),
        }

    @fastapi_app.post("/v1/analyze", response_model=AnalyzeResponse)
    async def analyze(payload: AnalyzeRequest, request: Request) -> AnalyzeResponse:
        orch = _get_orchestrator(request)
        try:
            return await asyncio.to_thread(orch.analyze, payload)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @fastapi_app.post("/v1/render", response_model=RenderResponse)
    async def render(payload: RenderRequest, request: Request) -> RenderResponse:
        orch = _get_orchestrator(request)
        try:
            return await asyncio.to_thread(orch.render, payload)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    return fastapi_app


app = create_app()


def main() -> None:
    """Run the worker via Uvicorn using environment configuration."""
    import uvicorn

    cfg = WorkerConfig.from_env()
    uvicorn.run(app, host=cfg.host, port=cfg.port)


if __name__ == "__main__":
    main()
