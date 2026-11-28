"""FastAPI application entry point for LandmarkFlow.

Mounts all API routes under /api/v1, configures CORS,
initializes database, and starts the job manager.
"""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.routes import router as api_router
from app.services.database import create_tables, get_engine
from app.jobs.manager import job_manager
from app.services.processing_service import execute_processing, execute_benchmark


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup/shutdown lifecycle."""
    # Startup
    engine = create_tables()
    job_manager.register_handler("process", execute_processing)
    job_manager.register_handler("benchmark", execute_benchmark)
    job_manager.start(engine)
    print("LandmarkFlow server started")
    yield
    # Shutdown
    job_manager.stop()
    print("LandmarkFlow server stopped")


app = FastAPI(
    title="LandmarkFlow",
    description="Adaptive Spatiotemporal Landmark Reconstruction, Quality Intelligence and Data Engineering Framework",
    version="0.1.0",
    lifespan=lifespan,
)

# CORS — allow local frontend dev server
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount API routes
app.include_router(api_router)

# Serve frontend static files in production with SPA fallback
frontend_dist = Path(__file__).parent.parent.parent / "frontend" / "dist"
if frontend_dist.exists():
    assets_dir = frontend_dist / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (frontend_dist / full_path).resolve()
        if full_path and candidate.is_file() and candidate.is_relative_to(frontend_dist.resolve()):
            return FileResponse(str(candidate))
        return FileResponse(str(frontend_dist / "index.html"))


def run():
    """Entry point for `landmarkflow-server` console script."""
    import uvicorn

    host = os.getenv("LANDMARKFLOW_HOST", "127.0.0.1")
    port = int(os.getenv("LANDMARKFLOW_PORT", "8000"))
    log_level = os.getenv("LANDMARKFLOW_LOG_LEVEL", "info").lower()

    uvicorn.run(
        "app.main:app",
        host=host,
        port=port,
        log_level=log_level,
        reload=False,
    )


if __name__ == "__main__":
    run()
