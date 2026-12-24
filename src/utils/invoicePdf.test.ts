import {expect,it} from 'vitest';
import {invoicePdf} from './invoicePdf';

it('paginates long bills and exports valid PDF bytes with an invalid logo', async()=>{
  const pdf=await invoicePdf({
    title:'Sales bill',reference:'QA-1',status:'TEST',logo:'data:image/png;base64,broken',
    groups:[['Order',['Test outlet']]],
    items:Array.from({length:80},(_,i)=>({name:'Line '+i+' with extra toppings '.repeat(5),qty:'2',rate:100,amount:200})),
    totals:[['Subtotal',16000]],final:['Total',16000],
  });
  expect(pdf.getNumberOfPages()).toBeGreaterThan(2);
  expect(pdf.output().startsWith('%PDF-')).toBe(true);
});
