import { lazy, Suspense, useState } from 'react';
import { Routes, Route, useLocation, Navigate } from 'react-router-dom';
import RainBackground from './RainBackground';
import ThunderSound from './ThunderSound';

const Landing = lazy(() => import('./views/Landing'));
const Admin = lazy(() => import('./views/Admin'));
const Host = lazy(() => import('./views/Host'));
const Screen = lazy(() => import('./views/Screen'));
const Play = lazy(() => import('./views/Play'));

const Loading = () => (
  <div className="min-h-screen grid place-items-center text-muted">
    <div className="text-center">
      <i className="fa-solid fa-magnifying-glass text-2xl text-accent mb-3 block" />
      Загрузка…
    </div>
  </div>
);

export default function App() {
  const location = useLocation();
  const isLanding = location.pathname === '/';
  const [strikeTick, setStrikeTick] = useState(0);

  return (
    <>
      {!isLanding && <RainBackground onStrike={() => setStrikeTick(t => t + 1)} />}
      <div className="relative" style={{ zIndex: 2 }}>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Navigate to="/" replace />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/host" element={<Host />} />
            <Route path="/screen/:code" element={<Screen />} />
            <Route path="/play/:code" element={<Play />} />
          </Routes>
        </Suspense>
      </div>
      {!isLanding && <ThunderSound trigger={strikeTick} />}
    </>
  );
}