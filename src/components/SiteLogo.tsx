import './SiteLogo.css';

export function SiteLogo({ compact = false, workspace = false }: { compact?: boolean; workspace?: boolean }) {
  const brand = <>
    <img src="/myownresto.svg" alt={compact ? 'MyOwnResto' : ''} width="44" height="44" />
    {!compact && <strong>MyOwn<em>Resto</em></strong>}
  </>;
  return workspace
    ? <div className="site-logo">{brand}</div>
    : <a href="/" className="site-logo" aria-label="MyOwnResto">{brand}</a>;
}
