/** Small spot illustration for the empty inventory. */
export function PantryCrate() {
  return (
    <svg className="pantry-crate" viewBox="0 0 300 250" fill="none" aria-hidden="true">
      <circle cx="154" cy="130" r="107" fill="#f5e3c3" />
      <ellipse cx="150" cy="213" rx="133" ry="12" fill="#d6b180" opacity=".55" />
      <g stroke="#294837" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m47 141 124-23 84 14-57 42z" fill="#946139" />
        {/* Long loaves */}
        <g transform="rotate(-23 106 158)">
          <rect x="74" y="19" width="40" height="146" rx="20" fill="#db8b3f" />
          <path d="M78 122V48q0-26 16-26t16 25v75" fill="#f8bb60" stroke="none"/>
          {[40, 61, 82, 103].map(y => <path key={y} transform={`translate(0 ${y})`} d="M84 6q4-11 20-13Q100 4 84 6Z" fill="#ffedae" stroke="#ad6428" strokeWidth="1.4" />)}
        </g>
        {/* Greens */}
        <path d="M131 129C82 105 105 81 94 55q31 0 39 46-4-56 22-66 18 39-9 88" fill="#619853" />
        <path d="m136 127-26-54m29 42 13-63" />
        <path d="M90 151Q49 155 40 133q-18 0-17-19Q6 90 36 94q6-20 20-3 20-4 24 21l23 39Z" fill="#427352" />
        <path d="m34 105 59 45m-39-31-4-17m21 32-25-6" stroke="#b1cb79" />
        <path d="M177 139q-26-53 1-65 26 0 24 44l8 35" fill="#cb582c" />
        <path d="M187 80q-21-12-24-25 13 0 20 14-5-28 6-40 12 8 2 37 12-20 22-16 0 17-26 30Z" fill="#7ba255" />
        {/* Olive oil */}
        <g transform="rotate(12 227 115)">
          <path d="M205 140V91q0-9 12-15V47h18v29q12 6 12 15v49" fill="#296046" />
          <path d="M211 93q0-10 11-12V56" stroke="#96b875" strokeWidth="3" />
          <rect x="215" y="39" width="22" height="12" rx="3" fill="#f2b04b" />
          <path d="M205 97q21 4 42 0v30q-21 4-42 0Z" fill="#ffedbf" />
          <path d="M220 122q1-12 14-18m-8 8q5-4 10 0-6 5-10 0m-4 4q-8-7-1-11 5 5 1 11" fill="#639558" />
        </g>
        {/* Tomatoes, squash and lettuce */}
        <circle cx="102" cy="133" r="28" fill="#df583b" />
        <path d="m100 110-14-6 13 1-3-9 9 8 13-4-8 8 8 7-15-4-10 6z" fill="#52783f"/>
        <path d="M84 124q0-5 5-6" stroke="#ffb67c" strokeWidth="4"/>
        <path d="M123 153q-12-29 10-37-3-22 19-20 13-15 22 6 25-5 21 19 16 13-3 29" fill="#9eba60" />
        <path d="M162 154q5-20-8-44m9 30q2-16 19-25m-20 21q-16-14-22-12" />
        <path d="M203 159q-17-7-15-22 1-17 15-17 11-1 16 13l-8 18" fill="#f6ad3b" />
        {/* Slatted wooden box */}
        <path d="m48 138 143 10 65-20-6 68-60 23-137-13z" fill="#8f5836" />
        {[0,23,46].map(y => <g key={y} transform={`translate(0 ${y})`}>
          <path d="m46 137 146 10v20L47 156Z" fill="#edac63" />
          <path d="m192 147 65-20-2 19-63 21Z" fill="#c57e43" />
          <path d="m68 145 45 3m24 5 35 2m32-7 31-9" stroke="#b46f38" strokeWidth="1" />
          <path d="m66 140 120 9" stroke="#ffd999" strokeWidth="1.5" />
        </g>)}
        <path d="m46 136 16 1 3 69-15-2zm131 9 16 1-2 72-16-2zm67-14 13-4-5 69-13 4z" fill="#f6bc72" />
        <path d="m54 146 1 0m1 51h1m127-42h1m-2 54h1m66-70h1m-5 50h1" strokeWidth="3"/>
        {/* Produce in front */}
        <path d="M218 205q-7-19 15-20 13 3 19 20-10 20-34 0Z" fill="#f2ac3d" />
        <path d="M230 187q-6-19-19-12 4 12 19 12Z" fill="#5d914c" />
        <circle cx="253" cy="200" r="19" fill="#eb6948" />
        <path d="m253 186-9-3h8l6-8-1 8 8 2-9 2-5 4z" fill="#699b55" />
        <path d="M72 214q-2-17-17-10-19-3-19 12 17 10 36-2Z" fill="#fff2d2" />
        <path d="m55 204-5-11m5 11q-11 5-7 14m7-14q6 9 5 14"/>
        <path d="M32 60h10m-5-5v10m222 15h14m-7-7v14m-146-53h8m-4-4v8" stroke="#ba713b" strokeWidth="2.5" />
      </g>
    </svg>
  );
}
