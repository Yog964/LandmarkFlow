"""Integration tests for the FastAPI API lifecycle.

Tests the full flow: create project → upload CSV → start run → poll job →
check enhanced frames, quality summary, repairs, features → benchmark → export (LFD/CSV/HTML) → download.

Usage: Set-Location d:/VIT/Project/LandmarkFlow-Sync/backend; python -m pytest tests/integration/test_api.py -v
"""
import json
import os
import shutil
import sys
import time

import pytest

# Path setup
backend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from fastapi.testclient import TestClient
from app.main import app
from app.services.database import reset_db_engine


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    """Create a test client backed by an isolated temp directory and SQLite DB."""
    tmp_dir = tmp_path_factory.mktemp("lf_api_test")
    db_file = tmp_dir / "test_integration.db"
    data_dir = tmp_dir / "data"

    prev_db = os.environ.get("LANDMARKFLOW_DB_URL")
    prev_data = os.environ.get("LANDMARKFLOW_DATA_DIR")

    os.environ["LANDMARKFLOW_DB_URL"] = f"sqlite:///{db_file.as_posix()}"
    os.environ["LANDMARKFLOW_DATA_DIR"] = str(data_dir)
    reset_db_engine()

    with TestClient(app) as c:
        yield c

    reset_db_engine()
    if prev_db is None:
        os.environ.pop("LANDMARKFLOW_DB_URL", None)
    else:
        os.environ["LANDMARKFLOW_DB_URL"] = prev_db
    if prev_data is None:
        os.environ.pop("LANDMARKFLOW_DATA_DIR", None)
    else:
        os.environ["LANDMARKFLOW_DATA_DIR"] = prev_data


@pytest.fixture(scope="module")
def fixture_csv_path():
    """Path to the synthetic fixture CSV."""
    path = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "..", "fixtures", "synthetic_landmarks.csv")
    )
    if not os.path.exists(path):
        pytest.skip("Fixture CSV not found")
    return path


def _poll_run(client: TestClient, run_id: str, timeout: float = 20.0) -> dict:
    deadline = time.time() + timeout
    while time.time() < deadline:
        resp = client.get(f"/api/v1/runs/{run_id}")
        assert resp.status_code == 200
        data = resp.json()
        if data["status"] in ("succeeded", "failed", "cancelled"):
            return data
        time.sleep(0.2)
    raise AssertionError(f"Run {run_id} did not finish within {timeout}s")


def _poll_benchmark(client: TestClient, bench_id: str, timeout: float = 30.0) -> dict:
    deadline = time.time() + timeout
    while time.time() < deadline:
        resp = client.get(f"/api/v1/benchmarks/{bench_id}")
        assert resp.status_code == 200
        data = resp.json()
        if data["status"] in ("succeeded", "failed"):
            return data
        time.sleep(0.25)
    raise AssertionError(f"Benchmark {bench_id} did not finish within {timeout}s")


class TestHealthEndpoint:
    """Test the health check endpoint."""

    def test_health(self, client):
        resp = client.get("/api/v1/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "healthy"
        assert data["version"] == "0.1.0"
        assert data["database"] == "connected"


class TestProjectLifecycle:
    """Test project CRUD operations."""

    def test_create_project(self, client):
        resp = client.post("/api/v1/projects", json={"name": "Test Project", "description": "Integration test"})
        assert resp.status_code == 201
        data = resp.json()
        assert data["name"] == "Test Project"
        assert "id" in data

    def test_list_projects(self, client):
        resp = client.get("/api/v1/projects")
        assert resp.status_code == 200
        data = resp.json()
        assert data["total"] >= 1
        assert len(data["projects"]) >= 1

    def test_get_project(self, client):
        resp = client.post("/api/v1/projects", json={"name": "Get Test", "description": ""})
        pid = resp.json()["id"]
        resp = client.get(f"/api/v1/projects/{pid}")
        assert resp.status_code == 200
        assert resp.json()["name"] == "Get Test"

    def test_update_project(self, client):
        resp = client.post("/api/v1/projects", json={"name": "Update Test", "description": ""})
        pid = resp.json()["id"]
        resp = client.patch(f"/api/v1/projects/{pid}", json={"name": "Updated"})
        assert resp.status_code == 200
        assert resp.json()["name"] == "Updated"

    def test_delete_project(self, client):
        resp = client.post("/api/v1/projects", json={"name": "Delete Test", "description": ""})
        pid = resp.json()["id"]
        resp = client.delete(f"/api/v1/projects/{pid}")
        assert resp.status_code == 204
        resp = client.get(f"/api/v1/projects/{pid}")
        assert resp.status_code == 404

    def test_project_not_found(self, client):
        resp = client.get("/api/v1/projects/nonexistent")
        assert resp.status_code == 404


class TestFullPipelineLifecycle:
    """Test upload → process → inspect → benchmark → export → reimport lifecycle."""

    def test_full_lifecycle(self, client, fixture_csv_path, tmp_path):
        # 1. Create project
        resp = client.post("/api/v1/projects", json={"name": "Pipeline Test", "description": "Full lifecycle"})
        assert resp.status_code == 201
        project_id = resp.json()["id"]

        # 2. Upload dataset (contains NaN points!)
        with open(fixture_csv_path, "rb") as f:
            resp = client.post(
                f"/api/v1/projects/{project_id}/datasets",
                files={"file": ("synthetic_landmarks.csv", f, "text/csv")},
            )
        assert resp.status_code == 201, f"Upload failed: {resp.text}"
        dataset = resp.json()
        dataset_id = dataset["id"]
        assert dataset["source_type"] == "csv"
        assert dataset["num_frames"] == 30
        assert len(dataset["source_hash"]) == 64

        # 3. List datasets
        resp = client.get(f"/api/v1/projects/{project_id}/datasets")
        assert resp.status_code == 200
        assert resp.json()["total"] >= 1

        # 4. Get raw frames (must serialize NaNs safely as None, not crash)
        resp = client.get(f"/api/v1/datasets/{dataset_id}/frames?start=0&limit=15")
        assert resp.status_code == 200
        frames = resp.json()
        assert frames["total_frames"] == 30
        assert len(frames["frames"]) == 15
        assert len(frames["frames"][0]["landmarks"]) == 33
        # Frame 10 landmark 0 in fixture is NaN -> valid=False, x=None
        assert frames["frames"][10]["landmarks"][0]["valid"] is False
        assert frames["frames"][10]["landmarks"][0]["x"] is None

        # 5. Start processing run (async 202) and poll until completion
        resp = client.post(f"/api/v1/datasets/{dataset_id}/runs", json={"config": {}})
        assert resp.status_code == 202, f"Run failed: {resp.text}"
        queued_run = resp.json()
        run_id = queued_run["id"]
        assert queued_run["job_id"] is not None

        run = _poll_run(client, run_id)
        assert run["status"] == "succeeded", f"Run error: {run.get('error_message')}"
        assert run["total_points"] == 990
        assert run["valid_after"] > run["valid_before"]

        # 6. Get job status
        resp = client.get(f"/api/v1/jobs/{queued_run['job_id']}")
        assert resp.status_code == 200
        assert resp.json()["status"] == "succeeded"

        # 7. Get enhanced frames
        resp = client.get(f"/api/v1/runs/{run_id}/frames?start=0&limit=30")
        assert resp.status_code == 200
        enh_frames = resp.json()
        assert enh_frames["total_frames"] == 30
        assert enh_frames["frames"][10]["landmarks"][0]["valid"] is True

        # 8. Get quality summary with heatmap & anomaly counts
        resp = client.get(f"/api/v1/runs/{run_id}/quality")
        assert resp.status_code == 200
        quality = resp.json()
        assert quality["mean_reliability"] > 0
        assert quality["coverage_after"] >= quality["coverage_before"]
        assert len(quality["anomaly_counts"]) > 0
        assert len(quality["reliability_matrix"]) == 30

        # 9. Get repairs (must include coordinates, residual, reason_codes)
        resp = client.get(f"/api/v1/runs/{run_id}/repairs?page=1&page_size=20")
        assert resp.status_code == 200
        repairs = resp.json()
        assert repairs["total"] > 0
        first_repair = repairs["repairs"][0]
        assert "x_clean" in first_repair
        assert first_repair["method"] != ""

        # 9b. Compare frames must never flag zero-delta valid points as modified/reconstructed
        resp = client.get(f"/api/v1/runs/{run_id}/compare-frames?start=0&limit=30")
        assert resp.status_code == 200
        comp = resp.json()
        assert comp["total_frames"] == 30
        for frame in comp["frames"]:
            for lm in frame["landmarks"]:
                if lm["valid_raw"] and lm["valid_clean"] and (lm["delta_magnitude"] or 0.0) <= 1e-6:
                    assert lm["is_modified"] is False
                    assert lm["status_category"] != "reconstructed"

        # 10. Get features
        resp = client.get(f"/api/v1/runs/{run_id}/features?feature_id=left_elbow_angle&limit=50")
        assert resp.status_code == 200
        features = resp.json()
        assert features["total"] > 0
        assert "left_elbow_angle" in features["available_features"]
        assert len(features["features"]) > 0

        # 11. Run benchmark via API
        resp = client.post(
            f"/api/v1/datasets/{dataset_id}/benchmarks",
            json={
                "corruption_configs": [{"type": "gaussian_noise", "levels": [0.02]}],
                "methods": ["raw", "linear_interpolation", "alrr"],
                "seeds": [42],
            },
        )
        assert resp.status_code == 202
        bench_id = resp.json()["id"]
        bench = _poll_benchmark(client, bench_id)
        assert bench["status"] == "succeeded"
        bench_results = json.loads(bench["results_json"])
        assert "alrr" in bench_results["summary"]

        # 12. Create LFD, CSV, and HTML report exports and download
        for fmt in ("lfd", "csv", "report"):
            resp = client.post(f"/api/v1/runs/{run_id}/exports", json={"format": fmt})
            assert resp.status_code == 201, f"Export {fmt} failed: {resp.text}"
            export = resp.json()
            assert export["status"] == "ready"
            assert export["file_size"] > 0

            dl = client.get(f"/api/v1/exports/{export['id']}/download")
            assert dl.status_code == 200
            assert len(dl.content) == export["file_size"]

            if fmt == "lfd":
                lfd_file = tmp_path / "downloaded.lfd"
                lfd_file.write_bytes(dl.content)
                from landmarkflow.formats.lfd_reader import read_lfd
                pkg = read_lfd(lfd_file)
                assert len(pkg.enhanced_landmarks) == 990

        # List exports
        resp = client.get(f"/api/v1/runs/{run_id}/exports")
        assert resp.status_code == 200
        assert resp.json()["total"] == 3
