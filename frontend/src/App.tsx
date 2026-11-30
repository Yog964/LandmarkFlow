import { Routes, Route } from 'react-router-dom';
import { WorkspaceProvider } from './context/WorkspaceContext';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Projects from './pages/Projects';
import Import from './pages/Import';
import ChangeComparison2D from './pages/ChangeComparison2D';
import DataExplorer from './pages/DataExplorer';
import Studio3D from './pages/Studio3D';
import QualityAnalyzer from './pages/QualityAnalyzer';
import ProcessingStudio from './pages/ProcessingStudio';
import RepairInspector from './pages/RepairInspector';
import ComparisonStudio from './pages/ComparisonStudio';
import FeatureExplorer from './pages/FeatureExplorer';
import BenchmarkLab from './pages/BenchmarkLab';
import ExportCenter from './pages/ExportCenter';
import Settings from './pages/Settings';

export default function App() {
  return (
    <WorkspaceProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/import" element={<Import />} />
          <Route path="/changes" element={<ChangeComparison2D />} />
          <Route path="/explorer" element={<DataExplorer />} />
          <Route path="/studio3d" element={<Studio3D />} />
          <Route path="/quality" element={<QualityAnalyzer />} />
          <Route path="/processing" element={<ProcessingStudio />} />
          <Route path="/repairs" element={<RepairInspector />} />
          <Route path="/compare" element={<ComparisonStudio />} />
          <Route path="/features" element={<FeatureExplorer />} />
          <Route path="/benchmark" element={<BenchmarkLab />} />
          <Route path="/exports" element={<ExportCenter />} />
          <Route path="/settings" element={<Settings />} />
        </Route>
      </Routes>
    </WorkspaceProvider>
  );
}
