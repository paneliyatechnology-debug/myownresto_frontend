/** Shared illustration for the register and the public menu demo. */
export function Pizza() {
  return <svg viewBox="0 0 320 320" aria-hidden="true" className="pizza-art">
    <circle cx="160" cy="160" r="157" fill="#cb6b39"/>
    <circle cx="160" cy="156" r="155" fill="#ffbf71"/>
    <circle cx="160" cy="156" r="136" fill="#c9532c"/>
    <circle cx="160" cy="156" r="129" fill="#ffdc90" stroke="#ffcf82" strokeWidth="9" strokeDasharray="22 9 4 10"/>
    {Array.from({length:8}, (_, i) => <g key={i} transform={`rotate(${45*i} 160 156)`}>
      <path d="M160 156V5" stroke="#a24524" strokeWidth="2" opacity=".5"/>
      <path d="M171 12l9 1m42 11 3 2m-25-9 2 1" stroke="#da8040" strokeWidth="5" strokeLinecap="round"/>
      <g transform={`translate(194 ${i%2?64:78}) rotate(${i*64})`}>
        <circle r="24" fill="#db4425" stroke="#b73b23" strokeWidth="2"/>
        <path d="M0 -18Q14 -18 17 -6L4 -2ZM-16 -6Q-15 -15 -5 -17L-4 -4ZM-17 1L-3 5 -5 17Q-15 13 -17 1M3 18L5 4 17 1Q16 14 3 18" fill="#ff8751"/>
      </g>
      <g fill="#fff5cf"><circle cx="178" cy="111" r={i%2?8:12}/><circle cx="176" cy="44" r="6"/></g>
      <g transform={`translate(201 ${i%2?94:49}) rotate(${i%2?45:-82})`}>
        <path d="M0 0Q-3 -26 36 -20Q30 8 0 0" fill="#357049"/>
        <path d="M0 0L28 -16Q30 8 0 0" fill="#7b9b44"/>
      </g>
      <circle cx="173" cy="68" r="7" stroke="#49322b" strokeWidth="5" fill="none"/>
      <path d="M169 91l1 3m41 -59 3 2m-49 85 2 4m26 -20 4 -3" stroke="#b66a28" strokeWidth="3" strokeLinecap="round"/>
    </g>)}
  </svg>
}
