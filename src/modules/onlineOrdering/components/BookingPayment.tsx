import {useState,useRef} from 'react';
import {formatRupees} from '../../../api/client';
import {openRazorpay,publicPost} from '../services/razorpayCheckout';
import type {PublicOrderTrackingView} from '../services/onlineOrderService';

export function BookingPayment({order,token,reload}:{order:PublicOrderTrackingView;token:string;reload:()=>Promise<void>}) {
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const pending=useRef<{paymentId:string;signature:string}|null>(null);
  if (!order.paymentDeadline || !['awaiting_payment','payment_failed'].includes(order.onlineStatus)) return null;
  const deadline=new Date(order.paymentDeadline);
  const expired=Date.now()>=deadline.getTime() || order.onlineStatus==='payment_failed';
  const pay=async()=>{
    if(busy) return;
    setBusy(true);
    setMessage('');
    const path='/api/v1/public/orders/'+encodeURIComponent(order.orderId)+'/advance';
    try {
      if(!pending.current) {
        const c=await publicPost<{keyId:string;amount:number;razorpayOrderId:string;currency:string}>(path,{token});
        if(c.amount!==order.totalPaise || c.currency!=='INR' || !c.keyId.startsWith(order.paymentMode==='test'?'rzp_test_':'rzp_live_'))
          throw new Error('Payment details changed. Refresh before continuing.');
        const paid=await openRazorpay({key:c.keyId,order_id:c.razorpayOrderId,amount:c.amount,currency:c.currency,
          name:order.outletName,prefill:{name:'',contact:''}});
        if(paid.razorpay_order_id!==c.razorpayOrderId) throw new Error('Payment mismatch. Contact the outlet.');
        pending.current={paymentId:paid.razorpay_payment_id,signature:paid.razorpay_signature};
      }
      await publicPost(path+'/verify',{token,...pending.current});
      await reload();
    } catch(e) {
      setMessage(pending.current?'Confirmation pending. Retry verification without paying again.':e instanceof Error?e.message:'Unable to start checkout');
    } finally {setBusy(false);}
  };
  return <div className="booking-slot mt-4">
    {expired ? <p role="alert">{order.paymentStatus==='confirmed'?'Payment received after expiry. Contact the outlet for a refund.':'Payment window expired. Start a new booking.'}</p> : <>
      <strong>Pay by {deadline.toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'})} IST to confirm</strong>
      <button type="button" disabled={busy} onClick={()=>void pay()} style={{background:'#123d32',color:'white',fontWeight:700}}>
        {busy?'Processing…':pending.current?'Retry verification':(order.paymentMode==='test'?'Test payment':'Pay now')+' · '+formatRupees(order.totalPaise)}
      </button>
      {message && <p role="alert">{message}</p>}
    </>}
  </div>;
}
