// Three sizes of storefront for the public plan comparison.
export function StoreArt({level}:{level:number}) {
  const ink='#123d32', paper='#fff8df', stripe=['#ce572c','#26644e','#c74e21'][level];
  return <svg aria-hidden="true" viewBox="0 0 300 124" className="store-art" stroke={ink} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
    <circle cx="148" cy="82" r="72" fill="#fff8df" stroke="none" opacity=".62"/>
    <path d="M12 107H288M65 114h87m9 0h55" fill="none"/>
    {[42,258].map(x=><g key={x} transform={'translate('+x+' 0)'}>
      <path d="M-5 79C-25 62-5 27 0 32S23 83 3 81Z" fill="#77a77a"/>
      <path d="M0 105V56m0 20-6-8m6-5 4-6" fill="none"/>
      <path d="M-9 91H9L6 107H-6Z" fill="#ee995d"/>
    </g>)}
    {level===2 && [60,188].map(x=><g key={x} transform={'translate('+x+' 29)'}>
      <path fill="#f6b46f" d="M0 78V0H51v78Z"/><path d="M-3 0H54V6H-3Z" fill={paper}/>
      {[11,32].map(u=><path key={u} fill="#4c8879" d={`M${u} 15h9v16h-9zm0 24h9v16h-9z`}/>)}
    </g>)}
    <g transform={level===0?'translate(95 27) scale(.82)':'translate(83 17)'}>
      <path d="M6 90V16H128V90Z" fill={paper}/>
      <path d="M3 9H131V21H3Z" fill="#eb9152"/>
      <rect x="16" y="39" width="65" height="37" rx="3" fill="#37745e"/>
      <path d="M39 40v36m21 0V40M21 59l11-11m17 11 6-6m9 13 12-12" stroke={paper}/>
      <path fill="#f2b06b" d="M90 90V39H118V90Z"/>
      <path d="M95 45H113V68H95Z" fill="#457965"/><circle cx="98" cy="74" r="1"/>
      {Array.from({length:9},(_,j)=><path key={j} fill={j%2?paper:stripe} d={`M${4+14*j} 17h14l${j-3} 14q-7 12-15 0Z`}/>)}
      <rect x="39" width="56" height="16" rx="8" fill={ink}/>
      <path d="M55 9h24m-17-4h10" stroke={paper}/>
    </g>
    <path d="M67 15v12m-6-6h12m151-8v9m-5-5h10" stroke={stripe} strokeWidth="2.5"/>
  </svg>
}

export function PizzaArt() {
  return <svg className="pizza-art" viewBox="-108 -108 216 216" aria-hidden="true" stroke="#173c31" strokeWidth="2">
    <circle r="105" fill="#fff4dc"/><circle r="93" fill="#e88b42"/><circle r="81" fill="#cb5126"/>
    <circle r="76" fill="#ffcf76"/>
    {Array.from({length:8},(_,i)=><g key={i} transform={`rotate(${i*45})`}>
      <path d="M0 0V-92"/><circle cx="26" cy="-55" r="10" fill="#e46135"/>
      <path d="M9-34q-3-18 13-13Q21-32 9-34" fill="#548455"/>
      <path d="M8-70l7-3 3 7-7 3Z" fill="#fff7dc"/>
      <path d="M18-85l6 1" stroke="#9b471d" strokeLinecap="round"/>
    </g>)}
  </svg>
}
