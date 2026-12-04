import { Suspense, lazy } from 'react';

const CockpitPrototypeHarness = lazy(() =>
  import('./CockpitPrototypeHarness').then((m) => ({
    default: m.CockpitPrototypeHarness,
  }))
);

export function LazyCockpitPrototypeHarness() {
  return (
    <Suspense fallback={null}>
      <CockpitPrototypeHarness />
    </Suspense>
  );
}
