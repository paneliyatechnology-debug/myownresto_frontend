import { describe, expect, it } from 'vitest';
import type { OrderRow } from '../services/offline/orderHistory';
import { orderReport } from './orderExport';

const order: OrderRow = {
  id:'1', orderNumber:'ORD-1', orderType:'takeout', status:'open', paymentMode:'live',
  totalPaise:10555, paidPaise:5010, reprintCount:0, createdAt:'2026-04-15T14:30:00',
};

describe('order history downloads', () => {
  it('keeps void and test rows visible without counting them as money', () => {
    const report = orderReport([order, {...order,status:'void'}, {...order,paymentMode:'test'}], 'Counter');
    expect(report.totals).toEqual([105.55,50.1,55.45]);
    expect(report.rows[0]).toEqual(['ORD-1','2026-04-15 14:30','Counter','open','live',105.55,50.1,55.45]);
    expect(report.rows[1][7]).toBeNull();
    expect(report.rows[2][4]).toBe('test');
  });
  it('identifies pickups and device orders and never shows negative dues', () => {
    const report = orderReport([{...order, isPickup:true,isLocalRecord:true,paidPaise:11000}], 'Counter');
    expect(report.rows[0].slice(2)).toEqual(['Pickup','open','Device',105.55,110,0]);
  });
});
