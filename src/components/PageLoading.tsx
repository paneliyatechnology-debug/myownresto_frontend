export function PageLoading() {
  return (
    <div role="status" className="flex items-center justify-center gap-3 p-10 text-sm text-slate-600">
      <span className="h-5 w-5 rounded-full border-2 border-emerald-800 border-t-transparent motion-safe:animate-spin" />
      Loading…
    </div>
  );
}

export function PageUnavailable() {
  return (
    <div role="alert" className="mx-auto max-w-sm p-8 text-center">
      <h2 className="font-semibold">Unable to load this page</h2>
      <p className="my-3 text-sm">Check your connection, then reload to get the latest version.</p>
      <button type="button" className="app-primary" onClick={() => window.location.reload()}>Reload page</button>
    </div>
  );
}
