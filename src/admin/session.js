// No Firebase dependency: lifecycle is independently testable with isolated adapters.
export function createAdminSession({ uid, confirmed, observeAuth, listen, publish }) {
  let active = true; let stopData; let generation = 0;
  const clear = () => { generation++; stopData?.(); stopData = undefined; };
  publish({ status: 'loading', documents: [] });
  const stopAuth = observeAuth((user) => {
    if (!active) return;
    clear();
    if (!user) { publish({ status: 'signed-out', documents: [] }); return; }
    if (!uid || !confirmed) { publish({ status: 'unconfigured', documents: [] }); return; }
    if (user.uid !== uid) { publish({ status: 'unauthorized', documents: [] }); return; }
    publish({ status: 'loading-data', documents: [] });
    const token = generation;
    stopData = listen((documents) => {
      if (active && generation === token) publish({ status: 'ready', documents });
    }, (error) => {
      if (active && generation === token) {
        clear();
        publish({ status: error.code === 'permission-denied' ? 'permission-denied' : 'data-error', documents: [] });
      }
    });
  }, () => { if (active) { clear(); publish({ status: 'auth-error', documents: [] }); } });
  return () => { active = false; clear(); stopAuth(); };
}