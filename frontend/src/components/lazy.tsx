import { lazy, Suspense, type ComponentProps, type ComponentType } from "react";

/** Komponen berat dimuat saat dibutuhkan saja (mempercepat halaman awal di HP). */
function Loading() {
  return (
    <div role="status" aria-live="polite" className="lazy-loading">
      Memuat bagian ini…
    </div>
  );
}

function withLazy<T extends ComponentType<any>>(loader: () => Promise<{ default: T }>) {
  const Lazy = lazy(loader);
  return function LazyWrapped(props: ComponentProps<T>) {
    return (
      <Suspense fallback={<Loading />}>
        <Lazy {...(props as any)} />
      </Suspense>
    );
  };
}

export const SeismographPanel = withLazy(() =>
  import("./SeismographPanel").then((m) => ({ default: m.SeismographPanel }))
);
export const KrbEvacuationMap = withLazy(() =>
  import("./KrbEvacuationMap").then((m) => ({ default: m.KrbEvacuationMap }))
);
export const BlockEvakuasi = withLazy(() =>
  import("./BlockEvakuasi").then((m) => ({ default: m.BlockEvakuasi }))
);
export const BlockEdukasi = withLazy(() =>
  import("./BlockEdukasi").then((m) => ({ default: m.BlockEdukasi }))
);
export const BlockGamifikasi = withLazy(() =>
  import("./BlockGamifikasi").then((m) => ({ default: m.BlockGamifikasi }))
);
