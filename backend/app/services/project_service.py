"""Project management service — CRUD operations."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy.orm import Session

from app.models.database import Project, Dataset, Run


def list_projects(db: Session) -> list[dict]:
    """List all projects with counts."""
    projects = db.query(Project).order_by(Project.created_at.desc()).all()
    result = []
    for p in projects:
        ds_count = db.query(Dataset).filter(Dataset.project_id == p.id).count()
        run_count = 0
        for ds in db.query(Dataset).filter(Dataset.project_id == p.id).all():
            run_count += db.query(Run).filter(Run.dataset_id == ds.id).count()
        result.append({
            "id": p.id,
            "name": p.name,
            "description": p.description,
            "created_at": p.created_at,
            "updated_at": p.updated_at,
            "dataset_count": ds_count,
            "run_count": run_count,
        })
    return result


def create_project(db: Session, name: str, description: str = "") -> Project:
    """Create a new project."""
    project = Project(name=name, description=description)
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


def get_project(db: Session, project_id: str) -> Optional[Project]:
    """Get project by ID."""
    return db.query(Project).filter(Project.id == project_id).first()


def update_project(db: Session, project_id: str, name: str | None = None, description: str | None = None) -> Optional[Project]:
    """Update project fields."""
    project = get_project(db, project_id)
    if project is None:
        return None
    if name is not None:
        project.name = name
    if description is not None:
        project.description = description
    project.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(project)
    return project


def delete_project(db: Session, project_id: str) -> bool:
    """Delete a project and all its data."""
    project = get_project(db, project_id)
    if project is None:
        return False
    db.delete(project)
    db.commit()
    return True
