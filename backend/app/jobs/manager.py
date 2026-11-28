"""Simple persistent job manager with single bounded worker.

Per PRD §6: Use a persistent SQLite job table and a single bounded worker.
Recover interrupted jobs as failed/retryable on restart.
"""

from __future__ import annotations

import threading
import time
from datetime import datetime, timezone
from typing import Callable

from sqlalchemy.orm import Session

from app.models.database import Job
from app.services.database import get_session_factory, create_tables


class JobManager:
    """Single-threaded background job processor."""

    def __init__(self):
        self._thread: threading.Thread | None = None
        self._running = False
        self._handlers: dict[str, Callable] = {}
        self._engine = None

    def register_handler(self, job_type: str, handler: Callable) -> None:
        """Register a handler function for a job type."""
        self._handlers[job_type] = handler

    def start(self, engine=None) -> None:
        """Start the job worker thread."""
        if self._running:
            return

        self._engine = engine or create_tables()
        self._running = True

        # Recover interrupted jobs
        self._recover_interrupted()

        self._thread = threading.Thread(target=self._worker_loop, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        """Stop the job worker."""
        self._running = False
        if self._thread:
            self._thread.join(timeout=5)
            self._thread = None

    def _recover_interrupted(self) -> None:
        """Mark any running jobs as failed on startup."""
        SessionFactory = get_session_factory(self._engine)
        session = SessionFactory()
        try:
            running = session.query(Job).filter(Job.status == "running").all()
            for job in running:
                job.status = "failed"
                job.error_message = "Interrupted by server restart"
                job.completed_at = datetime.now(timezone.utc)
            session.commit()
        finally:
            session.close()

    def _worker_loop(self) -> None:
        """Main worker loop — polls for queued jobs."""
        SessionFactory = get_session_factory(self._engine)

        while self._running:
            session = SessionFactory()
            try:
                # Pick next queued job
                job = (
                    session.query(Job)
                    .filter(Job.status == "queued")
                    .order_by(Job.created_at.asc())
                    .first()
                )

                if job is None:
                    session.close()
                    time.sleep(1)  # No work, wait
                    continue

                # Process it
                job.status = "running"
                job.started_at = datetime.now(timezone.utc)
                session.commit()

                handler = self._handlers.get(job.job_type)
                if handler is None:
                    job.status = "failed"
                    job.error_message = f"No handler for job type: {job.job_type}"
                    job.completed_at = datetime.now(timezone.utc)
                    session.commit()
                    continue

                try:
                    handler(session, job.reference_id)
                    # Handler should update its own status
                    session.refresh(job)
                    if job.status == "running":
                        job.status = "succeeded"
                        job.progress = 100.0
                        job.completed_at = datetime.now(timezone.utc)
                        session.commit()
                except Exception as e:
                    session.rollback()
                    session.refresh(job)
                    job.status = "failed"
                    job.error_message = str(e)
                    job.completed_at = datetime.now(timezone.utc)
                    session.commit()

            except Exception:
                session.rollback()
            finally:
                session.close()

            time.sleep(0.1)  # Brief pause between jobs


# Singleton
job_manager = JobManager()
