import {useState} from 'react';
import {FilePdf} from '@phosphor-icons/react';
import {activeOutletId,apiFetch,formatRupees} from '../api/client';
import type {InvoiceData} from '../utils/invoicePdf';

export type SalesBill={
  id:string;outletId:string;orderNumber:string;createdAt:string;status:string;orderType:string;
  subtotalPaise:number;discountPaise:number;deliveryChargePaise:number;serviceChargePaise:number;
  cgstPaise:number;sgstPaise:number;gstPaise:number;roundOffPaise:number;totalPaise:number;paidPaise:number;
};
type Line={itemName:string;variantName?:string;quantity:number;unitPricePaise:number;isVoided:boolean};

export function AssistantBill({bill:b}:{bill:SalesBill}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  if(b.status!=='settled'||activeOutletId()!==b.outletId)return null;
  const date=new Date(b.createdAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'});
  async function save(){
    if(busy||activeOutletId()!==b.outletId)return;
    setBusy(true);setError('');
    try{
      const [lines,{resolveOutletBrand},{downloadInvoice}]=await Promise.all([
        apiFetch<Line[]>('/api/v1/orders/'+encodeURIComponent(b.id)+'/items'),
        import('./ReceiptSlip'),import('../utils/invoicePdf'),
      ]);
      const brand=await resolveOutletBrand();
      if(activeOutletId()!==b.outletId||brand.outletId!==b.outletId)throw new Error('Reopen the order in the correct outlet.');
      const items=lines.filter(l=>!l.isVoided&&l.quantity>0).map(l=>({
        name:[l.itemName,l.variantName].filter(Boolean).join(' · '),qty:String(l.quantity),
        rate:l.unitPricePaise,amount:l.quantity*l.unitPricePaise,
      }));
      if(!items.length)throw new Error('No billable items found.');
      const totals:InvoiceData['totals']=[['Subtotal',b.subtotalPaise],['Discount',-b.discountPaise],
        ['Service charge',b.serviceChargePaise],['Delivery',b.deliveryChargePaise],
        ['CGST',b.cgstPaise],['SGST',b.sgstPaise],['GST',b.cgstPaise||b.sgstPaise?0:b.gstPaise],['Rounding',b.roundOffPaise]];
      await downloadInvoice({title:'Sales bill',reference:b.orderNumber,status:'SETTLED',logo:brand.logoUrl,
        groups:[['Outlet',[brand.name,brand.address,brand.phone,brand.gstin&&'GSTIN '+brand.gstin]],
          ['Order',[date+' IST',b.orderType,'Paid '+formatRupees(b.paidPaise)]]],
        items,totals:totals.filter(([,amount])=>!!amount),final:['Bill total',b.totalPaise]});
    }catch(e){setError(e instanceof Error?e.message:'Unable to download this bill.')}
    finally{setBusy(false)}
  }
  return <div className="mt-2">
    <button type="button" disabled={busy} onClick={save} className="flex w-full flex-wrap items-center gap-2 rounded-xl border p-3 text-left hover:bg-emerald-50">
      <FilePdf size={22}/><span className="min-w-0 flex-1">{b.orderNumber}<small className="block">{date} IST</small></span>
      <strong>{formatRupees(b.totalPaise)}</strong><span>{busy?'Preparing…':'Download PDF'}</span>
    </button>
    {error&&<p role="alert">{error}</p>}
  </div>;
}
