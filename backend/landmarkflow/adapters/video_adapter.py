"""Video adapter — extract 33 MediaPipe Pose landmarks from recorded videos.

Implements PRD §7 FR03 & §8:
- Decodes video frames via OpenCV
- Runs MediaPipe Pose Landmarker (Tasks API when model asset exists, or solutions fallback)
- Extracts both `image_normalized` and `world` coordinate streams
- Preserves frame IDs, timestamps (ms), and missing detections (as NaN, never zero-filled)
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import numpy as np

from landmarkflow.constants import NUM_COORDS, NUM_LANDMARKS


class VideoExtractionError(Exception):
    """Raised when video reading or pose extraction fails."""


def _resolve_model_path(model_path: str | Path | None = None) -> Path | None:
    """Resolve configurable MediaPipe Pose Landmarker .task model path."""
    candidates = [
        model_path,
        os.getenv("MEDIAPIPE_MODEL_PATH"),
        Path(__file__).resolve().parents[3] / "models" / "pose_landmarker.task",
    ]
    for cand in candidates:
        if not cand:
            continue
        p = Path(cand)
        if p.exists() and p.is_file():
            return p
    return None


def extract_video_landmarks(
    video_path: str | Path,
    sequence_id: str | None = None,
    model_path: str | Path | None = None,
    model_complexity: int = 1,
    min_detection_confidence: float = 0.5,
    min_tracking_confidence: float = 0.5,
    max_frames: int | None = None,
) -> dict[str, dict[str, Any]]:
    """Extract 33 pose landmarks per frame from a video file.

    Returns
    -------
    dict[str, dict]
        Keys ``"image_normalized"`` and ``"world"``, each structured like
        ``read_long_csv`` output plus ``fps``, ``image_width``, ``image_height``,
        and ``detector_version``.
    """
    import cv2

    path = Path(video_path)
    if not path.exists():
        raise FileNotFoundError(f"Video file not found: {path}")

    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise VideoExtractionError(f"Failed to open video file: {path}")

    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
        if not np.isfinite(fps) or fps <= 0:
            fps = 30.0
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)

        seq_id = sequence_id or path.stem

        resolved_task_model = _resolve_model_path(model_path)
        use_tasks_api = resolved_task_model is not None

        img_coords_list: list[np.ndarray] = []
        world_coords_list: list[np.ndarray] = []
        img_vis_list: list[np.ndarray] = []
        world_vis_list: list[np.ndarray] = []
        img_pres_list: list[np.ndarray] = []
        world_pres_list: list[np.ndarray] = []
        img_valid_list: list[np.ndarray] = []
        world_valid_list: list[np.ndarray] = []
        timestamps_list: list[float] = []
        frame_ids_list: list[int] = []

        import mediapipe as mp

        detector_version = "mediapipe_tasks_pose_landmarker" if use_tasks_api else "mediapipe_solutions_pose"

        if use_tasks_api:
            from mediapipe.tasks import python as mp_python
            from mediapipe.tasks.python import vision

            base_options = mp_python.BaseOptions(model_asset_path=str(resolved_task_model))
            options = vision.PoseLandmarkerOptions(
                base_options=base_options,
                running_mode=vision.RunningMode.VIDEO,
                num_poses=1,
                min_pose_detection_confidence=min_detection_confidence,
                min_tracking_confidence=min_tracking_confidence,
            )
            landmarker = vision.PoseLandmarker.create_from_options(options)
        else:
            if not hasattr(mp, "solutions") or not hasattr(mp.solutions, "pose"):
                raise VideoExtractionError(
                    "No MediaPipe .task model found (MEDIAPIPE_MODEL_PATH) and mp.solutions.pose unavailable."
                )
            pose = mp.solutions.pose.Pose(
                static_image_mode=False,
                model_complexity=model_complexity,
                min_detection_confidence=min_detection_confidence,
                min_tracking_confidence=min_tracking_confidence,
            )

        try:
            frame_idx = 0
            last_ts = -1.0
            while True:
                if max_frames is not None and frame_idx >= max_frames:
                    break
                ok, frame_bgr = cap.read()
                if not ok:
                    break

                # Monotonic timestamp in milliseconds
                pos_ms = float(cap.get(cv2.CAP_PROP_POS_MSEC))
                if not np.isfinite(pos_ms) or pos_ms <= last_ts:
                    pos_ms = frame_idx * (1000.0 / fps)
                if pos_ms <= last_ts:
                    pos_ms = last_ts + (1000.0 / fps)
                last_ts = pos_ms

                frame_rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)

                img_coords = np.full((NUM_LANDMARKS, NUM_COORDS), np.nan, dtype=np.float64)
                world_coords = np.full((NUM_LANDMARKS, NUM_COORDS), np.nan, dtype=np.float64)
                img_vis = np.full(NUM_LANDMARKS, np.nan, dtype=np.float64)
                world_vis = np.full(NUM_LANDMARKS, np.nan, dtype=np.float64)
                img_pres = np.full(NUM_LANDMARKS, np.nan, dtype=np.float64)
                world_pres = np.full(NUM_LANDMARKS, np.nan, dtype=np.float64)
                img_valid = np.zeros(NUM_LANDMARKS, dtype=bool)
                world_valid = np.zeros(NUM_LANDMARKS, dtype=bool)

                if use_tasks_api:
                    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=frame_rgb)
                    res = landmarker.detect_for_video(mp_image, int(round(pos_ms)))
                    if res.pose_landmarks and len(res.pose_landmarks) > 0:
                        for lm_idx, lm in enumerate(res.pose_landmarks[0][:NUM_LANDMARKS]):
                            if np.isfinite(lm.x) and np.isfinite(lm.y) and np.isfinite(lm.z):
                                img_coords[lm_idx] = [float(lm.x), float(lm.y), float(lm.z)]
                                img_valid[lm_idx] = True
                            img_vis[lm_idx] = float(lm.visibility) if lm.visibility is not None else np.nan
                            img_pres[lm_idx] = float(lm.presence) if lm.presence is not None else np.nan
                    if res.pose_world_landmarks and len(res.pose_world_landmarks) > 0:
                        for lm_idx, lm in enumerate(res.pose_world_landmarks[0][:NUM_LANDMARKS]):
                            if np.isfinite(lm.x) and np.isfinite(lm.y) and np.isfinite(lm.z):
                                world_coords[lm_idx] = [float(lm.x), float(lm.y), float(lm.z)]
                                world_valid[lm_idx] = True
                            world_vis[lm_idx] = float(lm.visibility) if lm.visibility is not None else np.nan
                            world_pres[lm_idx] = float(lm.presence) if lm.presence is not None else np.nan
                else:
                    res = pose.process(frame_rgb)
                    if res.pose_landmarks:
                        for lm_idx, lm in enumerate(res.pose_landmarks.landmark[:NUM_LANDMARKS]):
                            if np.isfinite(lm.x) and np.isfinite(lm.y) and np.isfinite(lm.z):
                                img_coords[lm_idx] = [float(lm.x), float(lm.y), float(lm.z)]
                                img_valid[lm_idx] = True
                            img_vis[lm_idx] = float(getattr(lm, "visibility", np.nan))
                            img_pres[lm_idx] = float(getattr(lm, "presence", np.nan))
                    if res.pose_world_landmarks:
                        for lm_idx, lm in enumerate(res.pose_world_landmarks.landmark[:NUM_LANDMARKS]):
                            if np.isfinite(lm.x) and np.isfinite(lm.y) and np.isfinite(lm.z):
                                world_coords[lm_idx] = [float(lm.x), float(lm.y), float(lm.z)]
                                world_valid[lm_idx] = True
                            world_vis[lm_idx] = float(getattr(lm, "visibility", np.nan))
                            world_pres[lm_idx] = float(getattr(lm, "presence", np.nan))

                img_coords_list.append(img_coords)
                world_coords_list.append(world_coords)
                img_vis_list.append(img_vis)
                world_vis_list.append(world_vis)
                img_pres_list.append(img_pres)
                world_pres_list.append(world_pres)
                img_valid_list.append(img_valid)
                world_valid_list.append(world_valid)
                timestamps_list.append(pos_ms)
                frame_ids_list.append(frame_idx)
                frame_idx += 1
        finally:
            if use_tasks_api:
                landmarker.close()
            else:
                pose.close()

        if len(frame_ids_list) == 0:
            raise VideoExtractionError(f"Video contains no readable frames: {path}")

        timestamps = np.asarray(timestamps_list, dtype=np.float64)
        frame_ids = np.asarray(frame_ids_list, dtype=np.int64)

        common_meta = {
            "timestamps": timestamps,
            "frame_ids": frame_ids,
            "sequence_id": seq_id,
            "fps": fps,
            "image_width": width,
            "image_height": height,
            "detector_version": detector_version,
        }

        return {
            "image_normalized": {
                **common_meta,
                "coordinates": np.stack(img_coords_list, axis=0),
                "validity": np.stack(img_valid_list, axis=0),
                "visibility": np.stack(img_vis_list, axis=0),
                "presence": np.stack(img_pres_list, axis=0),
                "coordinate_space": "image_normalized",
            },
            "world": {
                **common_meta,
                "coordinates": np.stack(world_coords_list, axis=0),
                "validity": np.stack(world_valid_list, axis=0),
                "visibility": np.stack(world_vis_list, axis=0),
                "presence": np.stack(world_pres_list, axis=0),
                "coordinate_space": "world",
            },
        }
    finally:
        cap.release()
