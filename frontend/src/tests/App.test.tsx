import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Polyfill / mock Plotly before importing App in jsdom
vi.mock('react-plotly.js', () => ({
  default: () => <div data-testid="plotly-mock" />,
}));

import App from '../App';
import Skeleton2D from '../components/Skeleton2D';

beforeEach(() => {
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
  });
});

describe('LandmarkFlow Frontend', () => {
  it('renders navigation shell and Dashboard heading', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText('LandmarkFlow')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(screen.getAllByText('Projects').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Benchmark')).toBeTruthy();
  });

  it('renders Skeleton2D safely with null/missing coordinates', () => {
    const landmarks = Array.from({ length: 33 }, (_, i) => ({
      landmark_id: i,
      x: i === 0 ? null : 0.5,
      y: i === 0 ? null : 0.5,
      z: i === 0 ? null : 0.0,
      valid: i !== 0,
      visibility: i === 0 ? 0.0 : 0.9,
    }));
    const { container } = render(<Skeleton2D landmarks={landmarks} width={300} height={300} />);
    const canvas = container.querySelector('canvas');
    expect(canvas).toBeTruthy();
    expect(canvas?.getAttribute('width')).toBe('300');
  });
});
