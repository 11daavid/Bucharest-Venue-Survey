import { lazy, Suspense } from 'react';

const App = lazy(() => import('./App.jsx'));
const Admin = lazy(() => import('./admin/Admin.jsx'));
export default function Root() {
  const isAdmin = /^\/admin\/?$/.test(window.location.pathname);
  return <Suspense fallback={<p role="status">{isAdmin ? 'Se încarcă panoul privat…' : 'Se încarcă sondajul…'}</p>}>
    {isAdmin ? <Admin /> : <App />}
  </Suspense>;
}