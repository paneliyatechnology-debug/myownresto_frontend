import { PizzaArt } from './BistroArt';
import { useState } from 'react';
import { ArrowRight, ArrowCounterClockwise, ChefHat, CheckCircle, Receipt, BellRinging, Wallet, Plus } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';

const flow = [
  { title: 'Take the order', message: 'A guest orders a pizza and two cold coffees. Send the ticket to the kitchen.', action: 'Send KOT', Icon: Receipt, status: 'New order' },
  { title: 'In the kitchen', message: 'The kitchen sees the quantities and the guest’s special request. Mark the food ready for pickup.', action: 'Mark ready', Icon: ChefHat, status: 'Preparing' },
  { title: 'Ready to serve', message: 'The waiter can see which table is waiting. Confirm once the food reaches Table 4.', action: 'Mark served', Icon: BellRinging, status: 'Ready' },
  { title: 'Collect payment', message: 'Check the bill with the guest. Settle this example with cash to release the table.', action: 'Settle ₹500', Icon: Wallet, status: 'Served' },
  { title: 'Table 4 is free', message: 'Payment received. The kitchen ticket is complete and the next guests can sit down.', action: 'Try again', Icon: CheckCircle, status: 'Paid' },
];

export function ServiceTour() {
  const [index, setIndex] = useState(0);
  const { title, message, action, Icon, status } = flow[index];
  const paid = index === flow.length - 1;
  return <section id="walkthrough">
    <div className="site-wrap tour-layout">
      <div>
        <div className="section-label">Hands-on demo</div>
        <h2>Take a table from<br/>order to <em>payment.</em></h2>
        <ol className="order-track">{flow.map(({title,Icon:Stage},i) => <li key={title} aria-current={i===index?'step':undefined} className={i<=index?'passed':''} title={title}><button type="button" aria-label={title} onClick={() => setIndex(i)}>{i < index ? <CheckCircle size={22}/> : <Stage size={20} weight="duotone"/>}</button></li>)}</ol>
        <div className="tour-copy" aria-live="polite" key={title}>
          <h3><small>0{index+1} / 05</small> {title}</h3>
          <p>{message}</p>
        </div>
        <button onClick={() => setIndex((index + 1) % flow.length)}>
          {action} {paid ? <ArrowCounterClockwise weight="bold"/> : <ArrowRight weight="bold"/>}
        </button>
      </div>
      <div className="ticket-holder" data-step={index}>
        <div className="dish-spin" style={{transform: `rotate(${index * 45}deg)`}}><PizzaArt/></div>
        <img src="/service-kds.webp" loading="lazy" width="540" height="360" alt="" />
        <div className="tour-ticket" key={index}>
          <div className="ticket-title"><Icon size={34} weight="duotone" /><b>{status}</b></div>
          <h3>Table 04</h3>
          <small>MYOWNRESTO · SAMPLE {index === 1 || index === 2 ? 'KOT' : 'ORDER'}</small>
          <div className="ticket-lines">
            <p>1 × Farmhouse Pizza <b>{index !== 1 && index !== 2 && '₹320'}</b></p>
            <p>2 × Cold Coffee <b>{index !== 1 && index !== 2 && '₹180'}</b></p>
          </div>
          <p>{index === 1 || index === 2 ? 'Kitchen note' : 'Total'}<strong>{index === 1 || index === 2 ? 'Less ice' : '₹500'}</strong></p>
          {paid && <span className="paid-mark">PAID</span>}
        </div>
      </div>
    </div>
  </section>;
}

const questions = [
  ['Can I start without a payment?', 'Check Pricing for the current trial offer. Without a trial, payment is required before you can use the POS.'],
  ['What happens if my internet goes down?', 'On a device you’ve already set up, you can keep billing from the saved menu. Keep that device signed in and reconnect to sync pending orders.'],
  ['Can I use the POS without tables?', 'Yes. Choose a shop, counter or food truck during setup to start with counter sales or takeaway instead of a floor plan.'],
  ['Can my staff use different logins?', 'Yes. Assign roles to your staff so waiters can take orders, the kitchen can update tickets and cashiers can settle bills.'],
  ['Will checkout charge me?', 'Signup is free. Test checkout activates a test licence without charging you. Live checkout charges the amount shown for the selected term.'],
];

export function Questions() {
  const [open, setOpen] = useState(-1);
  return <section className="site-wrap answers" id="faq">
    <div><div className="section-label">FAQ</div><h2>Questions about <em>getting started?</em></h2><img loading="lazy" width="540" height="360" src="/service-pos.webp" alt=""/></div>
    <div>{questions.map(([question, answer],i) =>
      <div key={question}>
        <button aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>{question}<span><Plus size={18}/></span></button>
        <AnimatePresence initial={false}>{open === i &&
          <motion.div initial={{ height:0 }} animate={{ height:'auto' }} exit={{ height:0 }} transition={{ duration:.23 }} style={{overflow:'hidden'}}>
            <p>{answer}</p>
          </motion.div>}
        </AnimatePresence>
      </div>)}</div>
  </section>;
}
