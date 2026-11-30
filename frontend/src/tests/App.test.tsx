import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Polyfill / mock Plotly before importing App in jsdom
vi.mock('react-plotly.js', () => ({
  default: () => <div data-testid="plotly-mock" />,
}));

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    getHealth: vi.fn().mockResolvedValue({ status: 'healthy', version: '0.1.0', database: 'connected' }),
    listProjects: vi.fn().mockResolvedValue({
      projects: [
        {
          id: 'proj-1',
          name: 'Demo Project',
          description: 'Test',
          created_at: '2026-11-29T00:00:00Z',
          updated_at: '2026-11-29T00:00:00Z',
          dataset_count: 1,
          run_count: 1,
        },
      ],
      total: 1,
    }),
    listDatasets: vi.fn().mockResolvedValue({
      datasets: [
        {
          id: 'ds-1',
          project_id: 'proj-1',
          name: 'demo.csv',
          source_type: 'csv',
          source_hash: 'abc',
          coordinate_space: 'image_normalized',
          num_frames: 3,
          num_landmarks: 33,
          fps: 30,
          created_at: '2026-11-29T00:00:00Z',
          latest_run_id: 'run-1',
          latest_run_status: 'succeeded',
          runs_count: 1,
        },
      ],
      total: 1,
    }),
    listDatasetRuns: vi.fn().mockResolvedValue({
      runs: [
        {
          id: 'run-1',
          dataset_id: 'ds-1',
          job_id: 'job-1',
          status: 'succeeded',
          progress: 100,
          stage: 'complete',
          error_message: null,
          config_json: '{}',
          created_at: '2026-11-29T00:00:00Z',
          started_at: '2026-11-29T00:00:00Z',
          completed_at: '2026-11-29T00:00:01Z',
          total_points: 99,
          valid_before: 98,
          valid_after: 99,
          mean_reliability: 0.91,
          repairs_count: 1,
          features_count: 41,
        },
      ],
      total: 1,
    }),
    listAllRuns: vi.fn().mockResolvedValue({ runs: [], total: 0 }),
    getFrames: vi.fn().mockResolvedValue({ frames: [], total_frames: 0, start: 0, limit: 5000 }),
    getQuality: vi.fn().mockResolvedValue({
      mean_reliability: 0.91,
      mean_reliability_after: 0.95,
      coverage_before: 98 / 99,
      coverage_after: 1.0,
      action_counts: { RETAIN: 96, FILTER: 1, REPAIR: 1 },
      anomaly_counts: { MISSING: 1, TEMPORAL_SPIKE: 1 },
      frame_ids: [0, 1, 2],
      reliability_matrix: [
        Array.from({ length: 33 }, () => 0.91),
        Array.from({ length: 33 }, () => 0.92),
        Array.from({ length: 33 }, () => 0.90),
      ],
      reliability_after_matrix: [
        Array.from({ length: 33 }, () => 0.95),
        Array.from({ length: 33 }, () => 0.96),
        Array.from({ length: 33 }, () => 0.94),
      ],
      noise_jitter_before: 0.05,
      noise_jitter_after: 0.03,
      noise_jitter_reduction_pct: 40.0,
      anatomical_consistency_before: 0.92,
      anatomical_consistency_after: 0.96,
      motion_preservation: 0.99,
    }),
    getRunReport: vi.fn().mockResolvedValue({
      run_id: 'run-1',
      dataset_id: 'ds-1',
      raw_hash: 'abc',
      total_frames: 3,
      num_landmarks: 33,
      total_points: 99,
      missing_detected: 1,
      unreliable_detected: 2,
      noise_outliers_detected: 1,
      retained_count: 96,
      filtered_count: 1,
      repaired_count: 1,
      flagged_count: 0,
      unresolved_count: 0,
      valid_before: 98,
      valid_after: 99,
      coverage_before: 98 / 99,
      coverage_after: 1.0,
      reliability_before: 0.91,
      reliability_after: 0.95,
      noise_jitter_before: 0.05,
      noise_jitter_after: 0.03,
      noise_jitter_reduction_pct: 40.0,
      motion_preservation: 0.99,
      anatomical_consistency_before: 0.92,
      anatomical_consistency_after: 0.96,
      features_count: 41,
      feature_names: [],
      processing_time_s: 0.5,
      throughput_fps: 6.0,
      throughput_points_per_s: 198.0,
      action_counts: { RETAIN: 96, FILTER: 1, REPAIR: 1 },
      anomaly_counts: { MISSING: 1, TEMPORAL_SPIKE: 1 },
      timing: {},
    }),
    getCompareFrames: vi.fn().mockResolvedValue({
      total_frames: 3,
      start: 0,
      limit: 5000,
      frames: [
        {
          frame_id: 10,
          timestamp_ms: 0,
          landmarks: Array.from({ length: 33 }, (_, i) => ({
            landmark_id: i,
            name: i === 0 ? 'nose' : `landmark_${i}`,
            x_raw: i === 0 ? null : 0.5,
            y_raw: i === 0 ? null : 0.5,
            z_raw: i === 0 ? null : 0.0,
            valid_raw: i !== 0,
            visibility: i === 0 ? 0.0 : 0.95,
            x_clean: 0.51,
            y_clean: 0.52,
            z_clean: 0.0,
            valid_clean: true,
            dx: i === 0 ? null : 0,
            dy: i === 0 ? null : 0,
            dz: i === 0 ? null : 0,
            delta_magnitude: i === 0 ? null : 0,
            reliability_before: i === 0 ? null : 0.95,
            reliability_after: 0.92,
            action: i === 0 ? 'repair' : 'retain',
            method: i === 0 ? 'temporal_interp' : 'none',
            is_imputed: i === 0,
            is_modified: i === 0,
            status_category: i === 0 ? 'reconstructed' : 'retained',
            reason_codes: i === 0 ? ['MISSING'] : [],
            residual: i === 0 ? 0.002 : null,
            uncertainty: i === 0 ? 0.004 : null,
          })),
        },
        {
          // Frame 11 has NO modified landmarks (should be skipped in 2D Change Comparison)
          frame_id: 11,
          timestamp_ms: 33,
          landmarks: Array.from({ length: 33 }, (_, i) => ({
            landmark_id: i,
            name: `landmark_${i}`,
            x_raw: 0.5,
            y_raw: 0.5,
            z_raw: 0.0,
            valid_raw: true,
            visibility: 0.95,
            x_clean: 0.5,
            y_clean: 0.5,
            z_clean: 0.0,
            valid_clean: true,
            dx: 0,
            dy: 0,
            dz: 0,
            delta_magnitude: 0,
            reliability_before: 0.96,
            reliability_after: 0.96,
            action: 'retain',
            method: 'none',
            is_imputed: false,
            is_modified: false,
            status_category: 'retained',
            reason_codes: [],
            residual: null,
            uncertainty: null,
          })),
        },
        {
          // Frame 12 has landmark 15 (left_wrist) filtered/corrected
          frame_id: 12,
          timestamp_ms: 66,
          landmarks: Array.from({ length: 33 }, (_, i) => ({
            landmark_id: i,
            name: i === 15 ? 'left_wrist' : `landmark_${i}`,
            x_raw: i === 15 ? 0.42 : 0.5,
            y_raw: i === 15 ? 0.65 : 0.5,
            z_raw: 0.0,
            valid_raw: true,
            visibility: 0.72,
            x_clean: i === 15 ? 0.40 : 0.5,
            y_clean: i === 15 ? 0.62 : 0.5,
            z_clean: 0.0,
            valid_clean: true,
            dx: i === 15 ? -0.02 : 0,
            dy: i === 15 ? -0.03 : 0,
            dz: 0,
            delta_magnitude: i === 15 ? 0.036055 : 0,
            reliability_before: i === 15 ? 0.55 : 0.96,
            reliability_after: 0.89,
            action: i === 15 ? 'filter' : 'retain',
            method: i === 15 ? 'adaptive_ema' : 'none',
            is_imputed: false,
            is_modified: i === 15,
            status_category: i === 15 ? 'filtered' : 'retained',
            reason_codes: i === 15 ? ['TEMPORAL_SPIKE'] : [],
            residual: null,
            uncertainty: null,
          })),
        },
      ],
    }),
  };
});

import App from '../App';
import Skeleton2D from '../components/Skeleton2D';

beforeEach(() => {
  localStorage.clear();
  if (!window.URL.createObjectURL) {
    window.URL.createObjectURL = vi.fn(() => 'blob:mock');
  }
  HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    setLineDash: vi.fn(),
  });
});

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('LandmarkFlow Frontend', () => {
  it('renders navigation shell and Dashboard heading', async () => {
    renderAt('/');
    expect(screen.getByText('LandmarkFlow')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(screen.getAllByText('2D Change Comparison').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Benchmark Lab')).toBeTruthy();
  });

  it('renders Skeleton2D safely with null/missing coordinates in diff mode', () => {
    const landmarks = Array.from({ length: 33 }, (_, i) => ({
      landmark_id: i,
      x: i === 0 ? null : 0.5,
      y: i === 0 ? null : 0.5,
      z: i === 0 ? null : 0.0,
      valid: i !== 0,
      visibility: i === 0 ? 0.0 : 0.9,
      is_modified: i === 0,
      status_category: i === 0 ? 'reconstructed' : 'retained',
    }));
    const { container } = render(
      <Skeleton2D landmarks={landmarks} width={300} height={300} mode="before-diff" />,
    );
    const canvas = container.querySelector('canvas');
    expect(canvas).toBeTruthy();
  });

  it('2D Change Comparison skips unchanged frames and navigates directly between modified frames', async () => {
    renderAt('/changes');

    // Wait for modified frames to resolve: Frame 10 & Frame 12 (Frame 11 skipped)
    expect(await screen.findByText(/Modified 1 \/ 2/)).toBeTruthy();
    expect(screen.getByText(/Original Frame #10/)).toBeTruthy();
    expect(screen.getByText(/1 unchanged skipped/)).toBeTruthy();
    expect(screen.getByText(/Showing 1 modified landmarks · 32 unchanged landmarks omitted/)).toBeTruthy();
    // Full Body visibility default + Zoom Loupe rendered
    expect(screen.getByRole('button', { name: /Full Body/i })).toBeTruthy();
    expect(screen.getByRole('img', { name: /Zoomed view of Nose/i })).toBeTruthy();

    // Jump directly to Peak 2D Change (Frame 12 with Left Wrist shift)
    fireEvent.click(screen.getByRole('button', { name: /Peak 2D Change/i }));
    expect(await screen.findByText(/Modified 2 \/ 2/)).toBeTruthy();
    expect(screen.getByText(/Original Frame #12/)).toBeTruthy();
    expect(screen.getAllByText(/Left Wrist/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/TEMPORAL_SPIKE/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('img', { name: /Zoomed view of Left Wrist/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: '5×' })).toBeTruthy();

    // Toggle Mute Unchanged mode
    fireEvent.click(screen.getByRole('button', { name: /Full Body/i }));
    expect(screen.getByRole('button', { name: /Muted Body/i })).toBeTruthy();
  });

  it('Data Explorer renders synchronized Raw vs Processed panels', async () => {
    renderAt('/explorer');
    expect(await screen.findByText('Original / Raw Observations')).toBeTruthy();
    expect(await screen.findByText('Processed / LandmarkFlow Enhanced')).toBeTruthy();
  });

  it('Quality Analyzer renders synchronized Before vs After comparison metrics', async () => {
    renderAt('/quality');
    expect(await screen.findByText('Valid Landmark Coverage')).toBeTruthy();
    expect(await screen.findByText('-40.0%')).toBeTruthy();
  });
});
