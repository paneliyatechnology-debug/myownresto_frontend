export function initialPanel<T extends string>(fallback:T, allowed:readonly T[]):T {
  const panel=new URLSearchParams(window.location.search).get('panel');
  return allowed.find(value=>value===panel)??fallback;
}
