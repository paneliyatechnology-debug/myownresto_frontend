import { brandImage } from './brandImage';
import type { OrderRow } from '../services/offline/orderHistory';
import { localDay } from './calendar';
import type { Row } from 'write-excel-file/browser';

const headings = ['Order #','Date / time','Type','Status','Mode','Total','Paid','Due'];
const widths = [52,40,33,30,23,33,33,29];
const money = (value:number) => value.toFixed(2);

export function orderReport(orders:OrderRow[], takeaway:string) {
  const totals = [0,0,0];
  const rows = orders.map(order => {
    const date = new Date(order.createdAt);
    const amounts = [order.totalPaise,order.paidPaise,Math.max(0,order.totalPaise-order.paidPaise)];
    const voided = order.status === 'void';
    if (!voided && order.paymentMode !== 'test') amounts.forEach((n,i) => totals[i] += n);
    return [
      order.orderNumber, localDay(date)+' '+date.toTimeString().slice(0,5),
      order.isPickup ? 'Pickup' : order.orderType === 'takeout' ? takeaway : order.orderType === 'dine_in' ? 'Dine-in' : 'Delivery',
      order.emptyOrder ? 'Empty' : order.status.replaceAll('_',' '),
      order.isLocalRecord ? 'Device' : order.paymentMode || 'live',
      ...amounts.map((n,i) => voided && i===2 ? null : n/100),
    ];
  });
  return { rows, totals: totals.map(n=>n/100) };
}

export async function exportOrders(orders:OrderRow[], takeaway:string, format:'pdf'|'xlsx', deviceOnly:boolean) {
  const { rows, totals } = orderReport(orders,takeaway);
  const name = 'Orders-'+localDay()+(deviceOnly ? '-device' : '');
  const title = 'Order history'+(deviceOnly ? ' (device only)' : '')+'  /  '+rows.length+' orders  /  INR';
  const summary = 'Totals excluding void and test orders';
  if (format==='xlsx') {
    const { default: write } = await import('write-excel-file/browser');
    const currency = (value:number) => ({value,format:'#,##0.00'});
    const emphasis = {
      fontWeight:'bold', textColor:'#113D32', alignVertical:'center', height:24,
    } as const;
    const totalStyle = { ...emphasis, backgroundColor:'#FFE7CF' };
    const data: Row[] = [
      [{ ...emphasis, value:title, columnSpan:headings.length, align:'center',
        height:32, fontSize:14, backgroundColor:'#FFE7CF' }, ...Array(headings.length-1).fill(null)],
      headings.map((value,i) => ({
        ...emphasis, value, backgroundColor:'#DCEFE5', bottomBorderStyle:'thin' as const,
        bottomBorderColor:'#559278', align:i>=5 ? 'right' as const : 'left' as const, indent:1,
      })),
      ...rows.map(row=>row.map(v=>typeof v==='number'?currency(v):v)),
      [{...totalStyle,value:summary,columnSpan:5,indent:1},null,null,null,null,
        ...totals.map(n=>({...totalStyle,...currency(n)}))],
    ];
    await write(data,{
      sheet:'Orders', stickyRowsCount:2,
      columns:[28,24,20,18,15,18,18,18].map(width=>({width})),
    }).toFile(name+'.xlsx');
    return;
  }
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({orientation:'landscape',compress:true});
  const canvas = await brandImage();
  const drawRow=(row:(string|number|null)[],y:number)=>{
    let x=12;
    row.forEach((v,i)=>{
      const text=v===null?'-':typeof v==='number'?money(v):v;
      const right=i>=5;
      pdf.text(text,x+(right?widths[i]-2:2),y,{align:right?'right':'left',maxWidth:widths[i]-4});
      x+=widths[i];
    });
  };
  const startPage=()=>{
    if(canvas) pdf.addImage(canvas,'PNG',12,8,10,10);
    pdf.setTextColor('#113D32').setFont('helvetica','bold').setFontSize(14).text('MyOwnResto',25,15);
    pdf.setFontSize(11).text(title,285,15,{align:'right'});
    pdf.setFillColor('#113D32').rect(12,22,273,9,'F');
    pdf.setTextColor('#FFFFFF').setFontSize(9);
    drawRow(headings,28);
    pdf.setTextColor('#113D32').setFont('helvetica','normal').setFontSize(9);
    pdf.text('Generated '+localDay()+'   /   Page '+pdf.getNumberOfPages(),285,203,{align:'right'});
    return 31;
  };
  let y=startPage();
  rows.forEach((row,i)=>{
    const height=Math.max(9,...row.map((v,k)=>pdf.splitTextToSize(String(v??''),widths[k]-4).length*4+4));
    if(y+height>195){pdf.addPage();y=startPage()}
    if(i%2===0)pdf.setFillColor('#F3F6F1').rect(12,y,273,height,'F');
    drawRow(row,y+6);
    y+=height;
  });
  if(y+10>195){pdf.addPage();y=startPage()}
  pdf.setFillColor('#FFE7CF').rect(12,y,273,10,'F');
  pdf.setFont('helvetica','bold').text(summary,14,y+6);
  drawRow(['','','','','',...totals],y+6);
  pdf.save(name+'.pdf');
}
