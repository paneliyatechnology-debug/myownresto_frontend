import type { BookingPolicy } from '../types/onlineOrdering';

const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const shift={open:'10:00',close:'23:00'};
const allDay={open:'00:00',close:'00:00'};
const defaults:BookingPolicy={slotMinutes:90,advance:false,week:days.map(()=>[allDay])};

export function BookingSettings({value,onChange}:{value?:BookingPolicy|null;onChange:(value:BookingPolicy)=>void}) {
  const policy=value??defaults;
  const update=(index:number, shifts:BookingPolicy['week'][number])=>onChange({...policy,week:policy.week.map((day,i)=>i===index?shifts:day)});
  return <section className="space-y-3 rounded-2xl border bg-[#faf9f4] p-3 text-xs">
    <h3 className="text-base font-semibold">Booking hours · India (IST)</h3>
    <p>Set up to two shifts a day. Closing earlier than opening extends the shift past midnight. Use 00:00 to 00:00 for 24 hours.</p>
    <div className="flex flex-wrap items-end gap-3">
      <label className="font-semibold">Table duration (minutes)
        <input className="mt-1 block w-28 rounded-lg border p-2" type="number" min="15" max="480" required value={policy.slotMinutes||''}
          onChange={e=>onChange({...policy,slotMinutes:Number(e.target.value)})}/>
      </label>
      <button type="button" className="app-secondary" onClick={()=>onChange({...policy,week:days.map(()=>[shift])})}>10 AM – 11 PM daily</button>
      <button type="button" className="app-secondary" onClick={()=>onChange({...policy,week:days.map(()=>[allDay])})}>24 hours daily</button>
    </div>
    <div className="divide-y">
      {days.map((name,i)=><div key={name} className="flex flex-wrap items-center gap-2 py-2">
        <label className="flex w-28 items-center gap-2 font-semibold">
          <input type="checkbox" checked={!!policy.week[i].length} onChange={e=>update(i,e.target.checked?[shift]:[])}/>{name}
        </label>
        {!policy.week[i].length && <span>Closed</span>}
        {policy.week[i].map((window,j)=><div key={j} className="flex min-w-0 flex-wrap items-center gap-1">
          {(['open','close'] as const).map(field=><label key={field} className="min-w-0">
            <span className="sr-only">{name} {field} {j+1}</span>
            <input className="rounded-lg border p-1" type="time" required value={window[field]}
              onChange={e=>update(i,policy.week[i].map((w,k)=>j===k?{...w,[field]:e.target.value}:w))}/>
          </label>)}
          {j===1 && <button type="button" className="app-secondary" onClick={()=>update(i,[policy.week[i][0]])}>Remove shift</button>}
        </div>)}
        {policy.week[i].length===1 && <button type="button" className="app-secondary" onClick={()=>update(i,[{open:'10:00',close:'15:00'},{open:'18:00',close:'23:00'}])}>Split day</button>}
      </div>)}
    </div>
    <label className="flex items-center gap-2 font-semibold">
      <input type="checkbox" checked={policy.advance} onChange={e=>onChange({...policy,advance:e.target.checked})}/>
      Offer full advance payment for scheduled orders
    </label>
    <p>Requires a verified, enabled Razorpay account in Payment Settings. Unpaid slots are held for 10 minutes. Existing bookings keep their original duration.</p>
  </section>;
}
