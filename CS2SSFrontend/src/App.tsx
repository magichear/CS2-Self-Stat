import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ConfigProvider } from './ConfigProvider';
import Layout from './Layout';
import Dashboard from './pages/Dashboard';
import MatchList from './pages/MatchList';
import MatchDetail from './pages/MatchDetail';
import PlayerDetail from './pages/PlayerDetail';

export default function App() {
  return (
    <ConfigProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Dashboard />} />
            <Route path="matches" element={<MatchList />} />
            <Route path="matches/:id" element={<MatchDetail />} />
            <Route path="players/:steamId" element={<PlayerDetail />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ConfigProvider>
  );
}
