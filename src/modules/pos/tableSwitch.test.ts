import { expect, it } from 'vitest';
import { manualHold, registerBills, obsoleteHolds, planTableSwitch } from './tableSwitch';
import type { HeldOrder, TableInfo } from '../../types/pos';

const empty = { selectedTableId:'', activeOrderId:null, collabOrderId:null, hasItems:false };
const free: TableInfo = { id:'T2', name:'Table 2', code:'T2', capacity:4, status:'free' };
const running: TableInfo = { ...free, status:'running', activeOrderId:'live2' };
const held = { tableId:'T2', orderType:'dine_in', liveOrderId:'live2' } as HeldOrder;

it('parks saved bills even when they have no lines and when clearing the selector', () => {
  for (const target of [free, running, undefined]) {
    expect(planTableSwitch({...empty, selectedTableId:'T1', activeOrderId:'one'}, target, []).park).toBe(true);
  }
});

it('only carries unassigned items into an empty free table', () => {
  const draft = {...empty, hasItems:true};
  expect(planTableSwitch(draft,free,[]).assignCart).toBe(true);
  expect(planTableSwitch({...draft,selectedTableId:'T1'},free,[]).park).toBe(true);
  expect(planTableSwitch(draft,running,[]).park).toBe(true);
  expect(planTableSwitch(draft,free,[held]).park).toBe(true);
});

it('matches the target table and its current order before resuming a shortcut', () => {
  const stale = {...held,liveOrderId:'old'};
  const other = {...held,tableId:'T1'};
  expect(planTableSwitch(empty,running,[stale,other]).held).toBeUndefined();
  expect(planTableSwitch(empty,running,[stale,held]).held).toBe(held);
});

it('retires only confirmed free table shortcuts for this outlet, preserving local drafts', () => {
  const shortcut = {...held, outletId:'a'};
  const holds = [shortcut, {...shortcut,liveOrderId:null}, {...shortcut,outletId:'b'}];
  expect(obsoleteHolds(holds, [running], 'a')).toEqual([]);
  expect(obsoleteHolds(holds, [free], 'a')).toEqual([]);
  expect(obsoleteHolds(holds, [{...free,activeOrderId:null}], 'a')).toEqual([shortcut]);
});

it('counts only explicit holds by this operator and keeps earlier drafts recoverable', () => {
  const draft = { ...held, outletId:'a', cart:[{quantity:1}] } as HeldOrder;
  const manual: HeldOrder = {...draft, heldBy:'me', holdSource:'manual'};
  const switched: HeldOrder = {...manual, holdSource:'switch'};
  const bills = registerBills([draft,manual,switched,{...manual,heldBy:'other'},
    {...manual,outletId:'b'},{...manual,cart:[]}], 'a','me',new Map(),true);
  expect(registerBills([draft,manual],'a','me',new Map())).toEqual([manual]);
  expect(bills).toEqual([draft,manual,switched]);
  expect(bills.filter(manualHold)).toEqual([manual]);
});

it('excludes missing, settled and void local bills without dropping unsynced drafts', () => {
  const draft = { ...held, liveOrderId:null, heldBy:'me', outletId:'a', cart:[{quantity:1}] } as HeldOrder;
  const orders = new Map(['open','settled','void'].map(orderStatus => [orderStatus,{orderStatus,outletId:'a'}]));
  const bills = ['open','settled','void','missing'].map(activeOrderId=>({...draft,activeOrderId}));
  expect(registerBills([...bills,draft],'a','me',orders)).toEqual([bills[0],draft]);
});
