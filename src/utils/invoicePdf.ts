import { brandImage } from './brandImage';

type Field = string | undefined | null;
type Amount = [string, number];
export interface InvoiceData {
  title: string;
  reference: string;
  status: string;
  logo?: string;
  groups: [string, Field[]][];
  items: {name:string; qty:string; rate:number; amount:number}[];
  totals: Amount[];
  final: Amount;
  notes?: Field[];
  signature?: boolean;
}

export async function invoicePdf(data: InvoiceData) {
  const {jsPDF} = await import('jspdf');
  const doc = new jsPDF({compress:true});
  const ink = '#123c32';
  const money = (n:number) => (n/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const logo = data.logo?.startsWith('data:image/') ? data.logo :
    typeof Image === 'undefined' ? null : await brandImage().catch(()=>null);
  let y = 0;
  function font(size=10,bold=false,color=ink) {
    return doc.setFont('helvetica',bold?'bold':'normal').setFontSize(size).setTextColor(color);
  }
  function right(value:string,x:number,width:number) {
    doc.text(value,x,y,{align:'right',horizontalScale:Math.min(1,width/doc.getTextWidth(value))});
  }
  function header() {
    doc.setFillColor(ink).rect(0,0,210,29,'F');
    let x=15;
    if(logo) {
      try {
        const props=doc.getImageProperties(logo);
        const scale=Math.min(35/props.width,17/props.height);
        doc.addImage(logo,props.fileType,15,14.5-props.height*scale/2,props.width*scale,props.height*scale,'logo');
        x+=props.width*scale+5;
      } catch { /* A missing or damaged logo must not prevent a download. */ }
    }
    font(17,true,'#ffffff').text(data.title,x,13);
    font(9,true,'#ffcc99').text(data.status, x,21);
    font(8).text('MyOwnResto    /    INR',15,287);
    doc.text('Page '+doc.getNumberOfPages(),195,287,{align:'right'});
    doc.setDrawColor('#d7e5de').line(15,281,195,281);
    y=38;
  }
  function room(height:number, table=false) {
    if(y+height<=277) return;
    doc.addPage();
    header();
    if(table) heading();
  }
  // Browser shaping preserves regional scripts unsupported by PDF Helvetica.
  function paragraph(raw:Field,width=178,table=false) {
    if(!raw) return;
    const value=raw.replace(/\s+/g,' ').trim();
    font();
    if(/[^\x20-\x7e]/.test(value) && typeof document!=='undefined') {
      const canvas=document.createElement('canvas');
      canvas.width=width*10;
      canvas.height=64;
      const ctx=canvas.getContext('2d')!;
      ctx.font='35px sans-serif';
      ctx.fillStyle=ink;
      const draw=(line:string)=>{
        room(7,table);
        ctx.clearRect(0,0,canvas.width,64);
        ctx.fillText(line,0,43);
        doc.addImage(canvas,'PNG',16,y-4.3,width,6.4);
        y+=6.5;
      };
      let line='';
      for(const word of value.split(' ')) {
        if(line && ctx.measureText(line+' '+word).width>canvas.width) {draw(line);line='';}
        if(line) line+=' ';
        for(const ch of word) {
          if(ctx.measureText(line+ch).width>canvas.width) {draw(line);line='';}
          line+=ch;
        }
      }
      if(line) draw(line);
    } else {
      for(const line of doc.splitTextToSize(value,width)) {
        room(6,table);
        font().text(line,16,y);
        y+=5.5;
      }
    }
  }
  function heading() {
    doc.setFillColor('#e4f1e9').rect(14,y-6,182,10,'F');
    font(9,true).text('Description',16,y);
    right('Qty',124,22);
    right('Unit price',157,31);
    right('Amount (INR)',194,35);
    y+=11;
  }
  header();
  paragraph(data.reference);
  for(const [name,fields] of data.groups) {
    if(!fields.some(Boolean)) continue;
    room(16);
    y+=3;
    font(9,true,'#a43b16').text(name.toUpperCase(),16,y);
    y+=6;
    fields.forEach(field=>paragraph(field));
  }
  y+=6;
  room(20);
  heading();
  for(const item of data.items) {
    room(9,true);
    font();
    right(item.qty,124,22);
    right(money(item.rate),157,31);
    right(money(item.amount),194,35);
    paragraph(item.name || 'Item',83,true);
    doc.setDrawColor('#e2eae6').line(15,y-2,195,y-2);
    y+=4;
  }
  room(8*data.totals.length+19);
  for(const [label,n] of data.totals) {
    font().text(label,95,y);
    right(money(n),194,40);
    y+=8;
  }
  doc.setFillColor('#ffebd5').rect(14,y-5,182,13,'F');
  y+=3;
  font(12,true).text(data.final[0],16,y);
  right('INR '+money(data.final[1]),194,75);
  y+=16;
  data.notes?.forEach(note=>paragraph(note));
  if(data.signature) {
    room(24);
    doc.setDrawColor(ink).line(137,y+15,194,y+15);
    font(9).text('Authorised signatory',165,y+21,{align:'center'});
  }
  return doc;
}

export async function downloadInvoice(data:InvoiceData) {
  const pdf=await invoicePdf(data);
  const name=(data.title+'-'+data.reference).replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,135);
  await pdf.save(name+'.pdf',{returnPromise:true});
}
