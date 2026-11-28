"""SQLAlchemy database models for LandmarkFlow.

Tables: projects, datasets, runs, jobs, benchmarks, exports.
Per PRD §13: UUID identifiers, UTC timestamps, foreign keys, status indexes.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean, Column, DateTime, Enum as SAEnum, Float, ForeignKey,
    Integer, String, Text, Index,
)
from sqlalchemy.orm import DeclarativeBase, relationship


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _uuid() -> str:
    return str(uuid.uuid4())


class Base(DeclarativeBase):
    pass


class Project(Base):
    __tablename__ = "projects"

    id = Column(String(36), primary_key=True, default=_uuid)
    name = Column(String(255), nullable=False)
    description = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=_utcnow)
    updated_at = Column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)

    datasets = relationship("Dataset", back_populates="project", cascade="all, delete-orphan")


class Dataset(Base):
    __tablename__ = "datasets"

    id = Column(String(36), primary_key=True, default=_uuid)
    project_id = Column(String(36), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)
    source_type = Column(String(50), nullable=False)  # "csv", "video", "lfd"
    source_hash = Column(String(64), default="")
    coordinate_space = Column(String(50), default="image_normalized")
    num_frames = Column(Integer, default=0)
    num_landmarks = Column(Integer, default=33)
    fps = Column(Float, nullable=True)
    image_width = Column(Integer, nullable=True)
    image_height = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow)
    file_path = Column(Text, default="")  # relative path under data/

    project = relationship("Project", back_populates="datasets")
    runs = relationship("Run", back_populates="dataset", cascade="all, delete-orphan")

    __table_args__ = (
        Index("ix_datasets_project", "project_id"),
    )


class Run(Base):
    __tablename__ = "runs"

    id = Column(String(36), primary_key=True, default=_uuid)
    dataset_id = Column(String(36), ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False)
    config_json = Column(Text, default="{}")  # ALRR config used
    status = Column(String(20), default="queued")  # queued, running, succeeded, failed, cancelled
    progress = Column(Float, default=0.0)
    stage = Column(String(100), default="")
    error_message = Column(Text, nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow)
    output_dir = Column(Text, default="")  # relative path to run output

    # Summary stats (populated on completion)
    total_points = Column(Integer, default=0)
    valid_before = Column(Integer, default=0)
    valid_after = Column(Integer, default=0)
    mean_reliability = Column(Float, nullable=True)
    repairs_count = Column(Integer, default=0)
    features_count = Column(Integer, default=0)

    dataset = relationship("Dataset", back_populates="runs")

    __table_args__ = (
        Index("ix_runs_dataset", "dataset_id"),
        Index("ix_runs_status", "status"),
    )


class Job(Base):
    __tablename__ = "jobs"

    id = Column(String(36), primary_key=True, default=_uuid)
    job_type = Column(String(50), nullable=False)  # "import", "process", "benchmark", "export"
    reference_id = Column(String(36), nullable=False)  # dataset_id, run_id, etc.
    status = Column(String(20), default="queued")
    progress = Column(Float, default=0.0)
    stage = Column(String(100), default="")
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow)
    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        Index("ix_jobs_status", "status"),
        Index("ix_jobs_reference", "reference_id"),
    )


class Benchmark(Base):
    __tablename__ = "benchmarks"

    id = Column(String(36), primary_key=True, default=_uuid)
    dataset_id = Column(String(36), ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False)
    config_json = Column(Text, default="{}")
    status = Column(String(20), default="queued")
    results_json = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow)
    completed_at = Column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        Index("ix_benchmarks_dataset", "dataset_id"),
    )


class Export(Base):
    __tablename__ = "exports"

    id = Column(String(36), primary_key=True, default=_uuid)
    run_id = Column(String(36), ForeignKey("runs.id", ondelete="CASCADE"), nullable=False)
    format = Column(String(20), nullable=False)  # "csv", "lfd", "report"
    file_path = Column(Text, default="")
    file_size = Column(Integer, default=0)
    status = Column(String(20), default="pending")  # pending, ready, failed
    created_at = Column(DateTime(timezone=True), default=_utcnow)

    __table_args__ = (
        Index("ix_exports_run", "run_id"),
    )
