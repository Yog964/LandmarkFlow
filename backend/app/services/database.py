"""Database engine and session management."""

from __future__ import annotations

import os
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.models.database import Base


def get_data_dir() -> Path:
    """Resolve runtime data directory from environment."""
    return Path(os.getenv("LANDMARKFLOW_DATA_DIR", "./data"))


def get_db_url() -> str:
    """Resolve SQLAlchemy database URL from environment."""
    env_url = os.getenv("LANDMARKFLOW_DB_URL")
    if env_url:
        if env_url.startswith("sqlite:///"):
            db_file = Path(env_url.replace("sqlite:///", "", 1))
            db_file.parent.mkdir(parents=True, exist_ok=True)
        return env_url
    db_path = get_data_dir() / "landmarkflow.db"
    db_path.parent.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{db_path}"


def get_engine(db_path: Path | None = None):
    """Create SQLAlchemy engine for SQLite."""
    if db_path is not None:
        db_path.parent.mkdir(parents=True, exist_ok=True)
        url = f"sqlite:///{db_path}"
    else:
        url = get_db_url()

    engine = create_engine(
        url,
        connect_args={"check_same_thread": False},
        echo=False,
    )

    @event.listens_for(engine, "connect")
    def set_sqlite_pragma(dbapi_conn, _):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def create_tables(engine=None):
    """Create all database tables."""
    if engine is None:
        engine = get_engine()
    Base.metadata.create_all(bind=engine)
    return engine


def get_session_factory(engine=None):
    if engine is None:
        engine = get_engine()
    return sessionmaker(bind=engine, autoflush=False, autocommit=False)


# Default instances
_engine = None
_SessionFactory = None
_current_db_url: str | None = None


def reset_db_engine() -> None:
    """Reset cached database engine (used in test fixtures)."""
    global _engine, _SessionFactory, _current_db_url
    if _engine is not None:
        _engine.dispose()
    _engine = None
    _SessionFactory = None
    _current_db_url = None


def get_db() -> Session:
    """Dependency for FastAPI route injection."""
    global _engine, _SessionFactory, _current_db_url
    target_url = get_db_url()
    if _engine is None or _current_db_url != target_url:
        if _engine is not None:
            _engine.dispose()
        _engine = create_tables()
        _SessionFactory = get_session_factory(_engine)
        _current_db_url = target_url
    session = _SessionFactory()
    try:
        yield session
    finally:
        session.close()
