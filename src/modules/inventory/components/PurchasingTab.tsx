import { DatePicker } from '../../../components/DatePicker';
import {
  Buildings as Building2,
  CheckCircle as CheckCircle2,
  DownloadSimple as Download,
  PencilSimple as Edit3,
  Eye,
  FileText,
  Package as PackageCheck,
  Plus,
  Printer,
  MagnifyingGlass as Search,
  ShoppingCart,
  Trash as Trash2,
  Wallet,
  X,
} from '@phosphor-icons/react';
import React, { useEffect, useMemo, useState } from 'react';
import { formatRupees } from '../../../api/client';
import { FieldLabel } from '../../../components/FormField';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { confirmAction } from '../../../utils/sweetAlert';
import {
  calculatePurchaseOrderTotals,
  cancelPurchaseOrder,
  createPurchaseInvoice,
  createPurchaseOrder,
  createSupplier,
  deleteSupplier,
  receiveGoods,
  recordPurchaseInvoicePayment,
  transitionPurchaseOrderStatus,
  updateSupplier,
} from '../services/purchasingService';
import type {
  GoodsReceipt,
  Ingredient,
  InventoryUnit,
  PurchaseInvoice,
  PurchaseOrder,
  Supplier,
} from '../types/inventory';

interface Props {
  outletId?: string;
  ingredients: Ingredient[];
  units: InventoryUnit[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  purchaseInvoices: PurchaseInvoice[];
  goodsReceipts?: GoodsReceipt[];
  initialAction?: 'new_po' | 'new_supplier' | null;
  onConsumeInitialAction?: () => void;
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (err: string) => void;
}

const EMPTY_SUPPLIER_FORM = {
  name: '',
  code: '',
  contactPerson: '',
  phone: '',
  email: '',
  address: '',
  gstin: '',
  paymentTerms: 'Net 15',
};

type SectionTab = 'orders' | 'grns' | 'invoices' | 'suppliers';

interface DraftPoLine {
  id: string;
  ingredientId: string;
  quantity: string;
  unitId: string;
  unitCostRupees: string;
  taxRatePct: string;
}

interface GrnLineDraft {
  poLineId: string;
  ingredientId: string;
  orderedQty: number;
  alreadyReceived: number;
  remainingQty: number;
  unitId: string;
  unitCostPaise: number;
  receivedQty: string;
  damagedQty: string;
  rejectedQty: string;
  batchNumber: string;
  expiryDate: string;
}

export function PurchasingTab({
  outletId,
  ingredients,
  units,
  suppliers,
  purchaseOrders,
  purchaseInvoices,
  goodsReceipts = [],
  initialAction = null,
  onConsumeInitialAction,
  onRefresh,
  onNotice,
  onError,
}: Props) {
  const [downloading, setDownloading] = useState(false);
  const [section, setSection] = useState<SectionTab>('orders');
  const [search, setSearch] = useState('');

  // Modal states
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [grnPo, setGrnPo] = useState<PurchaseOrder | null>(null);
  const [grnLines, setGrnLines] = useState<GrnLineDraft[]>([]);
  const [grnQualityPassed, setGrnQualityPassed] = useState(true);
  const [grnNotes, setGrnNotes] = useState('');
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [viewingInvoice, setViewingInvoice] = useState<PurchaseInvoice | null>(null);
  const [payingInvoice, setPayingInvoice] = useState<PurchaseInvoice | null>(null);
  const [payAmountRupees, setPayAmountRupees] = useState('');

  // Form states
  const [supForm, setSupForm] = useState(EMPTY_SUPPLIER_FORM);
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [poSupplierId, setPoSupplierId] = useState(suppliers[0]?.id || '');
  const [poExpectedDate, setPoExpectedDate] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poLines, setPoLines] = useState<DraftPoLine[]>([]);
  const [invNum, setInvNum] = useState('');
  const [invPoId, setInvPoId] = useState('');
  const [invDueDate, setInvDueDate] = useState('');

  const activeIngredients = useMemo(
    () => ingredients.filter((i) => i.status === 'active'),
    [ingredients],
  );

  const supMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);
  const ingMap = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const unitMap = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const poMap = useMemo(() => new Map(purchaseOrders.map((p) => [p.id, p])), [purchaseOrders]);

  const activeSupplierId = poSupplierId && supMap.has(poSupplierId) ? poSupplierId : (suppliers[0]?.id || '');

  const makeDraftPoLine = (ing?: Ingredient): DraftPoLine => {
    const target = ing || activeIngredients[0];
    return {
      id: crypto.randomUUID(),
      ingredientId: target?.id || '',
      quantity: '10',
      unitId: target?.baseUnitId || '',
      unitCostRupees: target ? (target.costPerBaseUnitPaise / 100).toFixed(2) : '0',
      taxRatePct: target ? String(target.taxRatePct || 0) : '5',
    };
  };

  useEffect(() => {
    if (initialAction === 'new_po') {
      if (poLines.length === 0 && activeIngredients.length > 0) {
        setPoLines([makeDraftPoLine()]);
      }
      setPoModalOpen(true);
      onConsumeInitialAction?.();
    } else if (initialAction === 'new_supplier') {
      setEditingSupplierId(null);
      setSupForm(EMPTY_SUPPLIER_FORM);
      setSupplierModalOpen(true);
      onConsumeInitialAction?.();
    }
  }, [initialAction]);

  const openPoModal = () => {
    setPoSupplierId(suppliers[0]?.id || '');
    setPoExpectedDate('');
    setPoNotes('');
    setPoLines(activeIngredients.length > 0 ? [makeDraftPoLine()] : []);
    setPoModalOpen(true);
  };

  // Summary metrics
  const metrics = useMemo(() => {
    const pendingPoCount = purchaseOrders.filter(
      (p) => p.status === 'draft' || p.status === 'approved' || p.status === 'sent' || p.status === 'partially_received',
    ).length;
    const totalInvoicedPaise = purchaseInvoices.reduce((s, inv) => s + inv.totalPaise, 0);
    const totalPaidPaise = purchaseInvoices.reduce((s, inv) => s + inv.paidPaise, 0);
    const totalUnpaidPaise = Math.max(0, totalInvoicedPaise - totalPaidPaise);
    return { pendingPoCount, totalInvoicedPaise, totalUnpaidPaise };
  }, [purchaseOrders, purchaseInvoices]);

  const poTotalsPreview = useMemo(() => {
    try {
      const computed = calculatePurchaseOrderTotals(
        poLines
          .filter((l) => l.ingredientId && Number(l.quantity) > 0)
          .map((l) => ({
            id: l.id,
            ingredientId: l.ingredientId,
            quantity: Math.max(0, Number(l.quantity) || 0),
            unitId: l.unitId,
            unitCostPaise: Math.max(0, Math.round((Number(l.unitCostRupees) || 0) * 100)),
            taxRatePct: Math.max(0, Number(l.taxRatePct) || 0),
            discountPaise: 0,
          })),
      );
      return computed;
    } catch {
      return { subtotalPaise: 0, taxPaise: 0, discountPaise: 0, totalPaise: 0, lines: [] };
    }
  }, [poLines]);

  // Filtered lists
  const q = search.trim().toLowerCase();
  const filteredPos = useMemo(
    () =>
      purchaseOrders.filter((po) => {
        if (!q) return true;
        const supName = supMap.get(po.supplierId)?.name.toLowerCase() || '';
        return po.poNumber.toLowerCase().includes(q) || supName.includes(q) || po.status.toLowerCase().includes(q);
      }),
    [purchaseOrders, supMap, q],
  );

  const filteredGrns = useMemo(
    () =>
      goodsReceipts.filter((g) => {
        if (!q) return true;
        const supName = supMap.get(g.supplierId)?.name.toLowerCase() || '';
        const poNum = poMap.get(g.purchaseOrderId)?.poNumber.toLowerCase() || '';
        return g.receiptNumber.toLowerCase().includes(q) || supName.includes(q) || poNum.includes(q);
      }),
    [goodsReceipts, supMap, poMap, q],
  );

  const filteredInvoices = useMemo(
    () =>
      purchaseInvoices.filter((inv) => {
        if (!q) return true;
        const supName = supMap.get(inv.supplierId)?.name.toLowerCase() || '';
        return inv.invoiceNumber.toLowerCase().includes(q) || supName.includes(q) || inv.status.toLowerCase().includes(q);
      }),
    [purchaseInvoices, supMap, q],
  );

  const filteredSuppliers = useMemo(
    () =>
      suppliers.filter((s) => {
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q) ||
          (s.contactPerson || '').toLowerCase().includes(q) ||
          (s.phone || '').toLowerCase().includes(q)
        );
      }),
    [suppliers, q],
  );

  const openAddSupplier = () => {
    setEditingSupplierId(null);
    setSupForm(EMPTY_SUPPLIER_FORM);
    setSupplierModalOpen(true);
  };

  const startEditSupplier = (s: Supplier) => {
    setEditingSupplierId(s.id);
    setSupForm({
      name: s.name,
      code: s.code,
      contactPerson: s.contactPerson || '',
      phone: s.phone || '',
      email: s.email || '',
      address: s.address || '',
      gstin: s.gstin || '',
      paymentTerms: s.paymentTerms || 'Net 15',
    });
    setSupplierModalOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingSupplierId) {
        await updateSupplier(editingSupplierId, supForm);
        onNotice('Supplier / Party updated');
      } else {
        await createSupplier(supForm);
        onNotice('Supplier / Party added');
      }
      setEditingSupplierId(null);
      setSupForm(EMPTY_SUPPLIER_FORM);
      setSupplierModalOpen(false);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save supplier');
    }
  };

  const handleDeleteSupplier = async (s: Supplier) => {
    const ok = await confirmAction({
      title: `Delete "${s.name}"?`,
      text: 'This party will be removed from your suppliers list.',
      confirmText: 'Delete Supplier',
    });
    if (!ok) return;
    try {
      await deleteSupplier(s.id);
      onNotice(`Deleted supplier ${s.name}`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not delete supplier');
    }
  };

  const handlePoLineIngredientChange = (lineId: string, nextIngId: string) => {
    const ing = ingMap.get(nextIngId);
    setPoLines((prev) =>
      prev.map((l) =>
        l.id === lineId
          ? {
              ...l,
              ingredientId: nextIngId,
              unitId: ing?.baseUnitId || l.unitId,
              unitCostRupees: ing ? (ing.costPerBaseUnitPaise / 100).toFixed(2) : l.unitCostRupees,
              taxRatePct: ing ? String(ing.taxRatePct || 0) : l.taxRatePct,
            }
          : l,
      ),
    );
  };

  const handlePoLineUnitChange = (lineId: string, nextUnitId: string) => {
    setPoLines((prev) =>
      prev.map((l) => {
        if (l.id !== lineId) return l;
        const ing = ingMap.get(l.ingredientId);
        const baseUnit = ing ? unitMap.get(ing.baseUnitId) : undefined;
        const nextUnit = unitMap.get(nextUnitId);
        let scaledCost = l.unitCostRupees;
        if (ing && baseUnit && nextUnit && baseUnit.toBaseFactor > 0) {
          const factor = nextUnit.toBaseFactor / baseUnit.toBaseFactor;
          scaledCost = ((ing.costPerBaseUnitPaise * factor) / 100).toFixed(2);
        }
        return { ...l, unitId: nextUnitId, unitCostRupees: scaledCost };
      }),
    );
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const supId = activeSupplierId;
      if (!supId) throw new Error('Please add and select a Supplier first');
      if (poLines.length === 0) throw new Error('Add at least one ingredient line');
      if (poLines.some((l) => !l.ingredientId || !Number.isFinite(Number(l.quantity)) || Number(l.quantity) <= 0)) {
        throw new Error('Every line must have a valid ingredient and positive quantity');
      }

      await createPurchaseOrder({
        outletId,
        supplierId: supId,
        expectedDate: poExpectedDate || undefined,
        notes: poNotes.trim() || undefined,
        lines: poLines.map((l) => ({
          id: l.id,
          ingredientId: l.ingredientId,
          quantity: Number(l.quantity),
          unitId: l.unitId || ingMap.get(l.ingredientId)?.baseUnitId || 'unit-g',
          unitCostPaise: Math.max(0, Math.round(Number(l.unitCostRupees || 0) * 100)),
          taxRatePct: Math.max(0, Number(l.taxRatePct || 0)),
          discountPaise: 0,
        })),
      });
      setPoModalOpen(false);
      setSection('orders');
      onNotice('Purchase Order created in Draft');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create PO');
    }
  };

  const openReceiveModal = (po: PurchaseOrder) => {
    setGrnPo(po);
    setGrnQualityPassed(true);
    setGrnNotes('');
    setGrnLines(
      po.lines
        .map((l) => {
          const remaining = Math.max(0, Number((l.quantity - l.receivedQuantity).toFixed(3)));
          const ing = ingMap.get(l.ingredientId);
          const needsBatch = ing && ing.trackingMode !== 'standard';
          return {
            poLineId: l.id,
            ingredientId: l.ingredientId,
            orderedQty: l.quantity,
            alreadyReceived: l.receivedQuantity,
            remainingQty: remaining,
            unitId: l.unitId,
            unitCostPaise: l.unitCostPaise,
            receivedQty: String(remaining),
            damagedQty: '0',
            rejectedQty: '0',
            batchNumber: needsBatch ? `B-${Date.now().toString().slice(-5)}` : '',
            expiryDate: '',
          };
        })
        .filter((l) => l.remainingQty > 0),
    );
  };

  const handleSubmitGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnPo) return;
    try {
      const payloadLines = grnLines
        .filter((l) => Number(l.receivedQty) > 0)
        .map((l) => ({
          poLineId: l.poLineId,
          ingredientId: l.ingredientId,
          orderedQty: l.orderedQty,
          receivedQty: Math.max(0, Number(l.receivedQty || 0)),
          damagedQty: Math.max(0, Number(l.damagedQty || 0)),
          rejectedQty: Math.max(0, Number(l.rejectedQty || 0)),
          unitId: l.unitId,
          unitCostPaise: l.unitCostPaise,
          batchNumber: l.batchNumber.trim() || undefined,
          expiryDate: l.expiryDate || undefined,
        }));
      if (payloadLines.length === 0) {
        throw new Error('Enter received quantity greater than 0 for at least one line');
      }
      const grn = await receiveGoods({
        purchaseOrderId: grnPo.id,
        lines: payloadLines,
        qualityPassed: grnQualityPassed,
        notes: grnNotes.trim() || undefined,
      });
      setGrnPo(null);
      onNotice(`Goods received (${grn.receiptNumber}) for ${grnPo.poNumber}`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Goods receipt failed');
    }
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const po = purchaseOrders.find((p) => p.id === (invPoId || purchaseOrders[0]?.id));
      if (!po) throw new Error('Create a Purchase Order first before recording an invoice');
      await createPurchaseInvoice({
        outletId,
        invoiceNumber: invNum || `INV-${Date.now().toString().slice(-5)}`,
        supplierId: po.supplierId,
        purchaseOrderId: po.id,
        invoiceDate: new Date().toISOString().slice(0, 10),
        dueDate: invDueDate || undefined,
        subtotalPaise: po.subtotalPaise,
        taxPaise: po.taxPaise,
        discountPaise: po.discountPaise,
      });
      setInvNum('');
      setInvDueDate('');
      setInvoiceModalOpen(false);
      setSection('invoices');
      onNotice('Purchase Invoice recorded (stock untouched)');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Invoice creation failed');
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingInvoice) return;
    try {
      const paise = Math.round(Number(payAmountRupees || 0) * 100);
      await recordPurchaseInvoicePayment(payingInvoice.id, paise);
      setPayingInvoice(null);
      setPayAmountRupees('');
      onNotice(`Payment recorded for ${payingInvoice.invoiceNumber}`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Payment failed');
    }
  };

  const buildInvoiceHtml = (inv: PurchaseInvoice): string => {
    const sup = supMap.get(inv.supplierId);
    const po = inv.purchaseOrderId ? poMap.get(inv.purchaseOrderId) : undefined;
    const balancePaise = Math.max(0, inv.totalPaise - inv.paidPaise);
    const linesHtml = (po?.lines || [])
      .map((l) => {
        const ing = ingMap.get(l.ingredientId);
        const unit = unitMap.get(l.unitId)?.code || '';
        return `<tr>
          <td style="padding:8px;border-bottom:1px solid #e5e5ea;">${ing?.name || l.ingredientId}</td>
          <td style="padding:8px;border-bottom:1px solid #e5e5ea;text-align:right;">${l.quantity} ${unit}</td>
          <td style="padding:8px;border-bottom:1px solid #e5e5ea;text-align:right;">${formatRupees(l.unitCostPaise)}</td>
          <td style="padding:8px;border-bottom:1px solid #e5e5ea;text-align:right;">${l.taxRatePct}%</td>
          <td style="padding:8px;border-bottom:1px solid #e5e5ea;text-align:right;font-weight:600;">${formatRupees(l.lineTotalPaise)}</td>
        </tr>`;
      })
      .join('');

    return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Purchase Invoice ${inv.invoiceNumber}</title>
  <style>
    body { font-family: Inter, system-ui, -apple-system, sans-serif; color: #1c1c1e; margin: 32px; }
    .card { max-width: 760px; margin: 0 auto; border: 1px solid #e5e5ea; border-radius: 16px; padding: 28px; }
    .row { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
    h1 { margin: 0; font-size: 20px; }
    .muted { color: #636366; font-size: 12px; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #e6f4ea; color: #137333; text-transform: uppercase; }
    table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 13px; }
    th { text-align: left; padding: 8px; border-bottom: 2px solid #e5e5ea; color: #636366; font-size: 11px; text-transform: uppercase; }
    .totals { margin-top: 20px; margin-left: auto; width: 280px; font-size: 13px; }
    .totals div { display: flex; justify-content: space-between; padding: 4px 0; }
    .grand { border-top: 2px solid #1c1c1e; margin-top: 6px; padding-top: 8px !important; font-weight: 700; font-size: 15px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="row">
      <div>
        <h1>PURCHASE INVOICE</h1>
        <p class="muted">Invoice # <strong>${inv.invoiceNumber}</strong> · Date: ${inv.invoiceDate}</p>
        ${po ? `<p class="muted">Purchase Order: <strong>${po.poNumber}</strong></p>` : ''}
      </div>
      <div style="text-align:right;">
        <span class="badge">${inv.status.replace('_', ' ')}</span>
        <p class="muted" style="margin-top:8px;"><strong>${sup?.name || inv.supplierId}</strong> (${sup?.code || ''})</p>
        ${sup?.contactPerson ? `<p class="muted">${sup.contactPerson} · ${sup.phone || ''}</p>` : ''}
        ${sup?.gstin ? `<p class="muted">GSTIN: ${sup.gstin}</p>` : ''}
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th>Item / Ingredient</th>
          <th style="text-align:right;">Qty</th>
          <th style="text-align:right;">Rate</th>
          <th style="text-align:right;">Tax</th>
          <th style="text-align:right;">Total</th>
        </tr>
      </thead>
      <tbody>
        ${linesHtml || '<tr><td colspan="5" style="padding:12px;color:#636366;">Summary invoice (no PO line breakdown)</td></tr>'}
      </tbody>
    </table>
    <div class="totals">
      <div><span>Subtotal</span><span>${formatRupees(inv.subtotalPaise)}</span></div>
      <div><span>Discount</span><span>-${formatRupees(inv.discountPaise)}</span></div>
      <div><span>Tax / GST</span><span>${formatRupees(inv.taxPaise)}</span></div>
      <div class="grand"><span>Total</span><span>${formatRupees(inv.totalPaise)}</span></div>
      <div><span>Paid</span><span>${formatRupees(inv.paidPaise)}</span></div>
      <div><span>Balance Due</span><span>${formatRupees(balancePaise)}</span></div>
    </div>
  </div>
</body>
</html>`;
  };

  const handleDownloadInvoice = async (inv: PurchaseInvoice) => {
    if (downloading) return;
    setDownloading(true);
    try {
      const { jsPDF } = await import('jspdf');
      saveInvoice(inv, jsPDF);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not download invoice');
    } finally {
      setDownloading(false);
    }
  };

  const saveInvoice = (inv: PurchaseInvoice, jsPDF: typeof import('jspdf').jsPDF) => {
    const sup = supMap.get(inv.supplierId);
    const po = inv.purchaseOrderId ? poMap.get(inv.purchaseOrderId) : undefined;
    const balancePaise = Math.max(0, inv.totalPaise - inv.paidPaise);
    const fmtRs = (paise: number) => `Rs. ${(paise / 100).toFixed(2)}`;

    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    let y = 48;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(28, 28, 30);
    doc.text('PURCHASE INVOICE', 44, y);

    doc.setFontSize(11);
    doc.setTextColor(0, 102, 204);
    doc.text(inv.status.replace('_', ' ').toUpperCase(), pageW - 44, y, { align: 'right' });

    y += 22;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(99, 99, 102);
    doc.text(`Invoice #: ${inv.invoiceNumber}`, 44, y);
    doc.text(`Date: ${inv.invoiceDate}`, pageW - 44, y, { align: 'right' });

    if (po) {
      y += 15;
      doc.text(`Purchase Order: ${po.poNumber}`, 44, y);
    }

    y += 22;
    doc.setDrawColor(229, 229, 234);
    doc.setFillColor(248, 248, 250);
    doc.roundedRect(44, y, pageW - 88, 68, 8, 8, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(142, 142, 147);
    doc.text('SUPPLIER / PARTY', 58, y + 18);
    doc.text('PAYMENT SUMMARY', pageW - 58, y + 18, { align: 'right' });

    doc.setFontSize(11);
    doc.setTextColor(28, 28, 30);
    doc.text(`${sup?.name || inv.supplierId}${sup?.code ? ` (${sup.code})` : ''}`, 58, y + 35);
    doc.text(`Total: ${fmtRs(inv.totalPaise)}`, pageW - 58, y + 35, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(72, 72, 74);
    const contactLine = [sup?.contactPerson, sup?.phone, sup?.gstin ? `GSTIN: ${sup.gstin}` : '']
      .filter(Boolean)
      .join('  |  ');
    if (contactLine) doc.text(contactLine, 58, y + 52);
    doc.text(`Paid: ${fmtRs(inv.paidPaise)}  |  Balance: ${fmtRs(balancePaise)}`, pageW - 58, y + 52, {
      align: 'right',
    });

    y += 92;
    doc.setFillColor(242, 242, 247);
    doc.rect(44, y, pageW - 88, 24, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(99, 99, 102);
    doc.text('INGREDIENT', 54, y + 16);
    doc.text('QTY', 300, y + 16, { align: 'right' });
    doc.text('RATE', 385, y + 16, { align: 'right' });
    doc.text('TAX', 445, y + 16, { align: 'right' });
    doc.text('AMOUNT', pageW - 54, y + 16, { align: 'right' });

    y += 24;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(28, 28, 30);

    const lines = po?.lines || [];
    if (lines.length === 0) {
      y += 22;
      doc.setTextColor(99, 99, 102);
      doc.text('Summary invoice (no PO line breakdown)', 54, y);
      y += 10;
    } else {
      for (const l of lines) {
        y += 22;
        if (y > 740) {
          doc.addPage();
          y = 48;
        }
        const ingName = ingMap.get(l.ingredientId)?.name || l.ingredientId;
        const unitCode = unitMap.get(l.unitId)?.code || '';
        doc.text(ingName, 54, y);
        doc.text(`${l.quantity} ${unitCode}`.trim(), 300, y, { align: 'right' });
        doc.text(fmtRs(l.unitCostPaise), 385, y, { align: 'right' });
        doc.text(`${l.taxRatePct}%`, 445, y, { align: 'right' });
        doc.setFont('helvetica', 'bold');
        doc.text(fmtRs(l.lineTotalPaise), pageW - 54, y, { align: 'right' });
        doc.setFont('helvetica', 'normal');
        doc.setDrawColor(242, 242, 247);
        doc.line(44, y + 8, pageW - 44, y + 8);
      }
    }

    y += 30;
    const txLeft = pageW - 230;
    const txRight = pageW - 54;
    const addTotalRow = (label: string, value: string, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(bold ? 11.5 : 10);
      doc.setTextColor(28, 28, 30);
      doc.text(label, txLeft, y);
      doc.text(value, txRight, y, { align: 'right' });
      y += 18;
    };

    addTotalRow('Subtotal', fmtRs(inv.subtotalPaise));
    addTotalRow('Discount', `-${fmtRs(inv.discountPaise)}`);
    addTotalRow('Tax / GST', fmtRs(inv.taxPaise));
    doc.setDrawColor(28, 28, 30);
    doc.line(txLeft, y - 8, txRight, y - 8);
    addTotalRow('Grand Total', fmtRs(inv.totalPaise), true);
    addTotalRow('Paid', fmtRs(inv.paidPaise));
    addTotalRow('Balance Due', fmtRs(balancePaise), true);

    doc.save(`PurchaseInvoice-${inv.invoiceNumber}.pdf`);
    onNotice(`Downloaded PurchaseInvoice-${inv.invoiceNumber}.pdf`);
  };

  const handlePrintInvoice = (inv: PurchaseInvoice) => {
    const html = buildInvoiceHtml(inv);
    const win = window.open('', '_blank', 'width=840,height=720');
    if (!win) {
      handleDownloadInvoice(inv);
      return;
    }
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 200);
  };

  return (
    <div className="space-y-4">
      {/* 4 Apple Health KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="ios-card rounded-[20px] border border-[#E5E5EA] bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#636366]">Suppliers &amp; Parties</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EBF4FF] text-[#0066CC]">
              <Building2 className="h-4 w-4" />
            </span>
          </div>
          <div className="num mt-2 text-xl font-bold tracking-tight text-[#1C1C1E]">{suppliers.length}</div>
          <div className="mt-1 text-[11px] text-[#8E8E93]">Active vendor accounts</div>
        </div>

        <div className="ios-card rounded-[20px] border border-[#E5E5EA] bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#636366]">Purchase Orders</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EFEFF4] text-[#48484A]">
              <ShoppingCart className="h-4 w-4" />
            </span>
          </div>
          <div className="num mt-2 text-xl font-bold tracking-tight text-[#1C1C1E]">{purchaseOrders.length}</div>
          <div className="mt-1 text-[11px] text-[#8E8E93]">{metrics.pendingPoCount} awaiting receipt</div>
        </div>

        <div className="ios-card rounded-[20px] border border-[#E5E5EA] bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#636366]">Total Invoiced</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E6F4EA] text-[#1E8E3E]">
              <FileText className="h-4 w-4" />
            </span>
          </div>
          <div className="num mt-2 text-xl font-bold tracking-tight text-[#1C1C1E]">
            {formatRupees(metrics.totalInvoicedPaise)}
          </div>
          <div className="mt-1 text-[11px] text-[#8E8E93]">{purchaseInvoices.length} recorded bills</div>
        </div>

        <div className="ios-card rounded-[20px] border border-[#E5E5EA] bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#636366]">Payable Balance</span>
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                metrics.totalUnpaidPaise > 0 ? 'bg-[#FEF1E6] text-[#C25900]' : 'bg-[#E6F4EA] text-[#1E8E3E]'
              }`}
            >
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <div
            className={`num mt-2 text-xl font-bold tracking-tight ${
              metrics.totalUnpaidPaise > 0 ? 'text-[#C25900]' : 'text-[#1E8E3E]'
            }`}
          >
            {formatRupees(metrics.totalUnpaidPaise)}
          </div>
          <div className="mt-1 text-[11px] text-[#8E8E93]">
            {metrics.totalUnpaidPaise > 0 ? 'Due to suppliers' : 'All bills settled'}
          </div>
        </div>
      </div>

      {/* Segmented Navigation + Search + Action Bar */}
      <div className="purchase-tools ios-card flex flex-col gap-3 rounded-[20px] border border-[#E5E5EA] bg-white p-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex max-w-full overflow-x-auto rounded-[14px] bg-[#EFEFF4] p-1">
          {(
            [
              { id: 'orders', label: 'Purchase Orders', count: purchaseOrders.length },
              { id: 'grns', label: 'Goods Receipts', count: goodsReceipts.length },
              { id: 'invoices', label: 'Purchase Invoices', count: purchaseInvoices.length },
              { id: 'suppliers', label: 'Suppliers & Parties', count: suppliers.length },
            ] as const
          ).map((t) => {
            const active = section === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSection(t.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3.5 py-1.5 text-xs font-semibold transition ${
                  active ? 'bg-white text-[#1C1C1E] shadow-sm' : 'text-[#48484A] hover:text-[#1C1C1E]'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                    active ? 'bg-[#EBF4FF] text-[#0066CC]' : 'bg-[#E5E5EA] text-[#48484A]'
                  }`}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8E8E93]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search PO, GRN, invoice, party..."
              className="w-full rounded-full border border-[#E5E5EA] bg-[#F2F2F7] py-1.5 pl-8 pr-4 text-xs text-[#1C1C1E] outline-none transition focus:border-[#0066CC] focus:bg-white sm:w-52"
            />
          </div>
          <button
            type="button"
            onClick={openAddSupplier}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-3.5 py-1.5 text-xs font-semibold text-[#1C1C1E] transition hover:bg-[#E5E5EA]"
          >
            <Plus className="h-3.5 w-3.5 text-[#0066CC]" /> Add Supplier
          </button>
          <button
            type="button"
            onClick={() => setInvoiceModalOpen(true)}
            disabled={purchaseOrders.length === 0}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-3.5 py-1.5 text-xs font-semibold text-[#1C1C1E] transition hover:bg-[#E5E5EA] disabled:opacity-50"
          >
            <FileText className="h-3.5 w-3.5 text-[#0066CC]" /> Record Invoice
          </button>
          <button
            type="button"
            onClick={openPoModal}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0066CC] px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0052A3]"
          >
            <Plus className="h-3.5 w-3.5" /> New Purchase Order
          </button>
        </div>
      </div>

      {/* Tab 1: Purchase Orders & Goods Receipt */}
      {section === 'orders' && (
        <section className="ios-card overflow-hidden rounded-[22px] border border-[#E5E5EA] bg-white">
          <div className="flex items-center justify-between border-b border-[#E5E5EA] px-5 py-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#636366]">
              Purchase Orders &amp; Goods Receipt ({filteredPos.length})
            </h3>
          </div>
          {filteredPos.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#8E8E93]">
              No purchase orders yet. Click <strong>+ New Purchase Order</strong> to order raw materials from a supplier.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E5EA] bg-[#EFEFF4]/50 text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                    <th className="px-5 py-3">PO #</th>
                    <th className="px-4 py-3">Supplier / Party</th>
                    <th className="px-4 py-3">Items</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-5 py-3 text-right">Workflow</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F2F7]">
                  {filteredPos.map((po) => (
                    <tr key={po.id} className="transition hover:bg-[#F9F9FB]">
                      <td className="whitespace-nowrap px-5 py-3 font-mono font-bold text-[#1C1C1E]">
                        {po.poNumber}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#1C1C1E]">
                        {supMap.get(po.supplierId)?.name || po.supplierId}
                      </td>
                      <td className="px-4 py-3 text-[#636366]">
                        {po.lines
                          .map(
                            (l) =>
                              `${ingMap.get(l.ingredientId)?.name || 'Item'} (${l.receivedQuantity}/${l.quantity} ${unitMap.get(l.unitId)?.code || ''})`,
                          )
                          .join(', ')}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 capitalize">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            po.status === 'received'
                              ? 'bg-[#EEF4FF] text-[#1D63ED]'
                              : po.status === 'cancelled'
                              ? 'bg-[#F3F4F6] text-[#6B7280]'
                              : po.status === 'approved' || po.status === 'sent'
                              ? 'bg-[#EBF4FF] text-[#0066CC]'
                              : 'bg-[#F3F4F6] text-[#111827]'
                          }`}
                        >
                          {po.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="num whitespace-nowrap px-4 py-3 text-right font-semibold text-[#1C1C1E]">
                        {formatRupees(po.totalPaise)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {po.status === 'draft' && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  await transitionPurchaseOrderStatus(po.id, 'approved');
                                  onNotice(`Approved ${po.poNumber}`);
                                  await onRefresh();
                                }}
                                className="inline-flex items-center gap-1 rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-1 font-semibold text-[#1C1C1E] hover:bg-[#E5E5EA]"
                              >
                                <CheckCircle2 className="h-3 w-3 text-[#0066CC]" /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await cancelPurchaseOrder(po.id);
                                  onNotice(`Cancelled ${po.poNumber}`);
                                  await onRefresh();
                                }}
                                className="rounded-full border border-[#E5E5EA] px-2.5 py-1 font-semibold text-[#6B7280] hover:bg-[#F3F4F6]"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                          {(po.status === 'approved' || po.status === 'sent' || po.status === 'partially_received') && (
                            <>
                              <button
                                type="button"
                                onClick={() => openReceiveModal(po)}
                                className="inline-flex items-center gap-1 rounded-full bg-[#1D63ED] px-3 py-1 font-semibold text-white hover:bg-[#1550C8]"
                              >
                                <PackageCheck className="h-3 w-3" /> Receive Goods
                              </button>
                              {po.status !== 'partially_received' && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await cancelPurchaseOrder(po.id);
                                    onNotice(`Cancelled ${po.poNumber}`);
                                    await onRefresh();
                                  }}
                                  className="rounded-full border border-[#E5E5EA] px-2.5 py-1 font-semibold text-[#6B7280] hover:bg-[#F3F4F6]"
                                >
                                  Cancel
                                </button>
                              )}
                            </>
                          )}
                          {po.status === 'received' && (
                            <button
                              type="button"
                              onClick={() => {
                                setInvPoId(po.id);
                                setInvoiceModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 rounded-full bg-[#EBF4FF] px-3 py-1 font-semibold text-[#0066CC] hover:bg-[#D6E8FF]"
                            >
                              <FileText className="h-3 w-3" /> Record Bill
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Tab: Goods Receipts (GRN) */}
      {section === 'grns' && (
        <section className="ios-card overflow-hidden rounded-[22px] border border-[#E5E5EA] bg-white">
          <div className="flex items-center justify-between border-b border-[#E5E5EA] px-5 py-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#636366]">
              Goods Receipts / GRN Log ({filteredGrns.length})
            </h3>
          </div>
          {filteredGrns.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#8E8E93]">
              No Goods Receipts recorded yet. Receive an approved Purchase Order to log GRNs and batches.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E5EA] bg-[#EFEFF4]/50 text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                    <th className="px-5 py-3">GRN #</th>
                    <th className="px-4 py-3">PO #</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">Received Lines</th>
                    <th className="px-4 py-3">QC</th>
                    <th className="px-5 py-3 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F2F7]">
                  {filteredGrns.map((g) => (
                    <tr key={g.id} className="hover:bg-[#F9F9FB]">
                      <td className="px-5 py-3 font-mono font-bold text-[#1C1C1E]">{g.receiptNumber}</td>
                      <td className="px-4 py-3 font-mono text-[#0066CC]">
                        {poMap.get(g.purchaseOrderId)?.poNumber || g.purchaseOrderId}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#1C1C1E]">
                        {supMap.get(g.supplierId)?.name || g.supplierId}
                      </td>
                      <td className="px-4 py-3 text-[#636366]">
                        {g.lines
                          .map((l) => `${ingMap.get(l.ingredientId)?.name || 'Item'}: ${l.receivedQty}${l.batchNumber ? ` [${l.batchNumber}]` : ''}`)
                          .join(', ')}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-[#EEF4FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D63ED]">
                          {g.qualityPassed ? 'Passed' : 'Flagged'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right text-[#636366]">
                        {new Date(g.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Tab 2: Purchase Invoices */}
      {section === 'invoices' && (
        <section className="ios-card overflow-hidden rounded-[22px] border border-[#E5E5EA] bg-white">
          <div className="flex items-center justify-between border-b border-[#E5E5EA] px-5 py-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#636366]">
              Purchase Invoices ({filteredInvoices.length})
            </h3>
          </div>
          {filteredInvoices.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#8E8E93]">
              No purchase invoices recorded yet. Click <strong>Record Invoice</strong> to log a vendor bill.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E5EA] bg-[#EFEFF4]/50 text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                    <th className="px-5 py-3">Invoice #</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Total / Paid</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F2F7]">
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="transition hover:bg-[#F9F9FB]">
                      <td className="whitespace-nowrap px-5 py-3 font-mono font-bold text-[#1C1C1E]">
                        {inv.invoiceNumber}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-[#636366]">{inv.invoiceDate}</td>
                      <td className="px-4 py-3 font-medium text-[#1C1C1E]">
                        {supMap.get(inv.supplierId)?.name || inv.supplierId}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 capitalize">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            inv.status === 'paid'
                              ? 'bg-[#E6F4EA] text-[#137333]'
                              : 'bg-[#FEF1E6] text-[#8C3B00]'
                          }`}
                        >
                          {inv.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="num whitespace-nowrap px-4 py-3 text-right font-semibold text-[#1C1C1E]">
                        {formatRupees(inv.totalPaise)} /{' '}
                        <span className="text-[#636366]">{formatRupees(inv.paidPaise)}</span>
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingInvoice(inv)}
                            className="inline-flex items-center gap-1 rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-2.5 py-1 font-semibold text-[#1C1C1E] hover:bg-[#E5E5EA]"
                          >
                            <Eye className="h-3 w-3 text-[#0066CC]" /> View
                          </button>
                          <button
                            type="button"
                            disabled={downloading}
                            onClick={() => void handleDownloadInvoice(inv)}
                            className="inline-flex items-center gap-1 rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-2.5 py-1 font-semibold text-[#1C1C1E] hover:bg-[#E5E5EA]"
                          >
                            <Download className="h-3 w-3 text-[#0066CC]" /> PDF
                          </button>
                          {inv.status !== 'paid' && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayingInvoice(inv);
                                setPayAmountRupees(((inv.totalPaise - inv.paidPaise) / 100).toFixed(2));
                              }}
                              className="rounded-full bg-[#EEF4FF] px-3 py-1 font-semibold text-[#1D63ED] hover:bg-[#DCE8FF]"
                            >
                              Record Payment
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Tab 3: Suppliers & Parties */}
      {section === 'suppliers' && (
        <section className="ios-card overflow-hidden rounded-[22px] border border-[#E5E5EA] bg-white">
          <div className="flex items-center justify-between border-b border-[#E5E5EA] px-5 py-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#636366]">
              Suppliers &amp; Parties ({filteredSuppliers.length})
            </h3>
          </div>
          {filteredSuppliers.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#8E8E93]">
              No suppliers added yet. Click <strong>+ Add Supplier</strong> to register a vendor.
            </div>
          ) : (
            <>
              <div className="divide-y divide-[#F2F2F7] md:hidden">
                {filteredSuppliers.map((s) => (
                  <div key={s.id} className="space-y-1.5 p-4 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-[#1C1C1E]">{s.name}</div>
                        <div className="font-mono text-[11px] text-[#0066CC]">
                          {s.code} · {s.paymentTerms || 'Net 15'}
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEditSupplier(s)}
                          className="rounded-full border border-[#E5E5EA] bg-[#F2F2F7] p-1.5 text-[#48484A]"
                          aria-label={`Edit ${s.name}`}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSupplier(s)}
                          className="rounded-full border border-[#FEE4E2] bg-[#FEE4E2]/60 p-1.5 text-[#D92D20]"
                          aria-label={`Delete ${s.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-[#636366]">
                      {s.contactPerson} · {s.phone} {s.gstin ? `· GSTIN: ${s.gstin}` : ''}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E5EA] bg-[#EFEFF4]/50 text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                      <th className="px-5 py-3">Code</th>
                      <th className="px-4 py-3">Party / Supplier</th>
                      <th className="px-4 py-3">Contact</th>
                      <th className="px-4 py-3">Phone</th>
                      <th className="px-4 py-3">GSTIN</th>
                      <th className="px-4 py-3">Terms</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2F2F7]">
                    {filteredSuppliers.map((s) => (
                      <tr key={s.id} className="transition hover:bg-[#F9F9FB]">
                        <td className="px-5 py-3 font-mono font-semibold text-[#0066CC]">{s.code}</td>
                        <td className="px-4 py-3 font-semibold text-[#1C1C1E]">{s.name}</td>
                        <td className="px-4 py-3 text-[#48484A]">{s.contactPerson}</td>
                        <td className="num px-4 py-3 text-[#48484A]">{s.phone}</td>
                        <td className="px-4 py-3 font-mono text-[#636366]">{s.gstin || '—'}</td>
                        <td className="px-4 py-3 text-[#636366]">{s.paymentTerms || 'Net 15'}</td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditSupplier(s)}
                              className="inline-flex items-center gap-1 rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-1 font-semibold text-[#1C1C1E] hover:bg-[#E5E5EA]"
                            >
                              <Edit3 className="h-3 w-3 text-[#0066CC]" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSupplier(s)}
                              className="inline-flex items-center gap-1 rounded-full border border-[#FEE4E2] bg-[#FEE4E2]/60 px-3 py-1 font-semibold text-[#D92D20] hover:bg-[#FEE4E2]"
                            >
                              <Trash2 className="h-3 w-3" /> Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* Modal: Add / Edit Supplier */}
      {supplierModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1C1E]/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveSupplier}
            className="w-full max-w-lg space-y-4 rounded-[24px] border border-[#E5E5EA] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E5E5EA] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#1C1C1E]">
                  {editingSupplierId ? 'Edit Supplier / Party' : 'Add Supplier / Party'}
                </h3>
                <p className="text-xs text-[#636366]">Vendor details appear in Purchase Orders &amp; Invoices.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSupplierModalOpen(false);
                  setEditingSupplierId(null);
                }}
                className="rounded-full bg-[#F2F2F7] p-1.5 text-[#48484A] hover:bg-[#E5E5EA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FieldLabel label="Supplier Name" required>
                <input
                  value={supForm.name}
                  onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                  placeholder="e.g. Amul Dairy"
                  required
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                />
              </FieldLabel>
              <FieldLabel label="Supplier Code" required>
                <input
                  value={supForm.code}
                  onChange={(e) => setSupForm({ ...supForm, code: e.target.value })}
                  placeholder="SUP-01"
                  required
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs uppercase text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                />
              </FieldLabel>
              <FieldLabel label="Contact Person" required>
                <input
                  value={supForm.contactPerson}
                  onChange={(e) => setSupForm({ ...supForm, contactPerson: e.target.value })}
                  placeholder="Name"
                  required
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                />
              </FieldLabel>
              <FieldLabel label="Phone" required>
                <input
                  value={supForm.phone}
                  onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                  placeholder="10-digit mobile"
                  required
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                />
              </FieldLabel>
              <FieldLabel label="GSTIN" hint="Optional">
                <input
                  value={supForm.gstin}
                  onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value.toUpperCase() })}
                  placeholder="24AABCU9603R1ZM"
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs uppercase text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                />
              </FieldLabel>
              <FieldLabel label="Payment Terms">
                <input
                  value={supForm.paymentTerms}
                  onChange={(e) => setSupForm({ ...supForm, paymentTerms: e.target.value })}
                  placeholder="Net 15"
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                />
              </FieldLabel>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#E5E5EA] pt-4">
              <button
                type="button"
                onClick={() => {
                  setSupplierModalOpen(false);
                  setEditingSupplierId(null);
                }}
                className="rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-4 py-2 text-xs font-semibold text-[#1C1C1E] hover:bg-[#E5E5EA]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-full bg-[#0066CC] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0052A3]"
              >
                {editingSupplierId ? 'Update Supplier' : 'Save Supplier'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Create Multi-line Purchase Order */}
      {poModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1C1E]/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleCreatePo}
            className="max-h-[90dvh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-[24px] border border-[#E5E5EA] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E5E5EA] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#1C1C1E]">Create Purchase Order</h3>
                <p className="text-xs text-[#636366]">Add one or more raw ingredients from a registered supplier.</p>
              </div>
              <button
                type="button"
                onClick={() => setPoModalOpen(false)}
                className="rounded-full bg-[#F2F2F7] p-1.5 text-[#48484A] hover:bg-[#E5E5EA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FieldLabel label="Supplier / Party" required hint="From Suppliers list">
                <SelectDropdown
                  ariaLabel="Supplier / Party"
                  value={activeSupplierId}
                  onChange={setPoSupplierId}
                  placeholder="No suppliers — add one first"
                  disabled={suppliers.length === 0}
                  options={suppliers.map((s) => ({
                    value: s.id,
                    label: s.name,
                    badge: s.code,
                  }))}
                />
              </FieldLabel>

              <FieldLabel label="Expected Delivery Date" hint="Optional">
                <DatePicker label="Expected delivery date"
                  value={poExpectedDate}
                  onChange={(day) => setPoExpectedDate(day)}
                />
              </FieldLabel>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#636366]">
                  Order Lines ({poLines.length})
                </span>
                <button
                  type="button"
                  disabled={activeIngredients.length === 0}
                  onClick={() => setPoLines((prev) => [...prev, makeDraftPoLine()])}
                  className="inline-flex items-center gap-1 rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-1 text-xs font-semibold text-[#1C1C1E] hover:bg-[#E5E5EA] disabled:opacity-50"
                >
                  <Plus className="h-3 w-3 text-[#0066CC]" /> Add Line
                </button>
              </div>

              {poLines.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E5E5EA] p-4 text-center text-xs text-[#8E8E93]">
                  Add active ingredients in the Ingredients tab before creating a Purchase Order.
                </div>
              ) : (
                poLines.map((line) => {
                  const ing = ingMap.get(line.ingredientId);
                  const baseU = ing ? unitMap.get(ing.baseUnitId) : undefined;
                  const compatUnits = baseU
                    ? units.filter((u) => u.dimension === baseU.dimension)
                    : units;
                  return (
                    <div
                      key={line.id}
                      className="purchase-line grid items-end gap-2 rounded-2xl border border-[#E5E5EA] bg-[#FAFAFC] p-3 sm:grid-cols-12"
                    >
                      <FieldLabel label="Ingredient" className="sm:col-span-4">
                        <SelectDropdown
                          size="sm"
                          ariaLabel="Line Ingredient"
                          value={line.ingredientId}
                          onChange={(val) => handlePoLineIngredientChange(line.id, val)}
                          searchPlaceholder="Search ingredients..."
                          options={activeIngredients.map((i) => ({
                            value: i.id,
                            label: i.name,
                            badge: unitMap.get(i.baseUnitId)?.code || 'unit',
                          }))}
                        />
                      </FieldLabel>
                      <FieldLabel label="Qty" className="sm:col-span-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={line.quantity}
                          onChange={(e) =>
                            setPoLines((p) =>
                              p.map((x) => (x.id === line.id ? { ...x, quantity: e.target.value } : x)),
                            )
                          }
                          required
                          className="w-full rounded-xl border border-[#E5E5EA] bg-white px-2.5 py-2 text-xs"
                        />
                      </FieldLabel>
                      <FieldLabel label="Unit" className="sm:col-span-2">
                        <SelectDropdown
                          size="sm"
                          ariaLabel="Line Unit"
                          value={line.unitId}
                          onChange={(val) => handlePoLineUnitChange(line.id, val)}
                          options={compatUnits.map((u) => ({
                            value: u.id,
                            label: u.code,
                            description: u.name,
                          }))}
                        />
                      </FieldLabel>
                      <FieldLabel label="Cost (₹)" className="sm:col-span-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={line.unitCostRupees}
                          onChange={(e) =>
                            setPoLines((p) =>
                              p.map((x) =>
                                x.id === line.id ? { ...x, unitCostRupees: e.target.value } : x,
                              ),
                            )
                          }
                          required
                          className="w-full rounded-xl border border-[#E5E5EA] bg-white px-2.5 py-2 text-xs"
                        />
                      </FieldLabel>
                      <FieldLabel label="Tax %" className="sm:col-span-1">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={line.taxRatePct}
                          onChange={(e) =>
                            setPoLines((p) =>
                              p.map((x) => (x.id === line.id ? { ...x, taxRatePct: e.target.value } : x)),
                            )
                          }
                          className="w-full rounded-xl border border-[#E5E5EA] bg-white px-2 py-2 text-xs"
                        />
                      </FieldLabel>
                      <div className="flex justify-end pb-1 sm:col-span-1">
                        <button
                          type="button"
                          disabled={poLines.length <= 1}
                          onClick={() => setPoLines((p) => p.filter((x) => x.id !== line.id))}
                          className="rounded-lg p-1.5 text-[#8E8E93] hover:bg-[#E5E5EA] hover:text-[#1C1C1E] disabled:opacity-30"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <FieldLabel label="PO Notes" hint="Optional">
              <input
                value={poNotes}
                onChange={(e) => setPoNotes(e.target.value)}
                placeholder="Delivery instructions..."
                className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
              />
            </FieldLabel>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E5E5EA] bg-[#FAFAFC] px-4 py-3 text-xs">
              <div className="space-x-3 text-[#636366]">
                <span>Subtotal: <strong className="num text-[#1C1C1E]">{formatRupees(poTotalsPreview.subtotalPaise)}</strong></span>
                <span>Tax: <strong className="num text-[#1C1C1E]">{formatRupees(poTotalsPreview.taxPaise)}</strong></span>
              </div>
              <span className="num text-base font-bold text-[#1C1C1E]">
                Total: {formatRupees(poTotalsPreview.totalPaise)}
              </span>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#E5E5EA] pt-4">
              <button
                type="button"
                onClick={() => setPoModalOpen(false)}
                className="rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-4 py-2 text-xs font-semibold text-[#1C1C1E] hover:bg-[#E5E5EA]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={suppliers.length === 0 || poLines.length === 0}
                className="rounded-full bg-[#1D63ED] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#1550C8] disabled:opacity-50"
              >
                Create Purchase Order
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Receive Goods (GRN) */}
      {grnPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1C1E]/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitGrn}
            className="max-h-[90dvh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-[24px] border border-[#E5E5EA] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E5E5EA] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#1C1C1E]">
                  Receive Goods — {grnPo.poNumber}
                </h3>
                <p className="text-xs text-[#636366]">
                  Record received quantities, damaged/rejected items, and batch/expiry details.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGrnPo(null)}
                className="rounded-full bg-[#F2F2F7] p-1.5 text-[#48484A] hover:bg-[#E5E5EA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              {grnLines.map((gl) => {
                const ing = ingMap.get(gl.ingredientId);
                const unitCode = unitMap.get(gl.unitId)?.code || '';
                return (
                  <div
                    key={gl.poLineId}
                    className="space-y-2.5 rounded-2xl border border-[#E5E5EA] bg-[#FAFAFC] p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#1C1C1E]">{ing?.name || gl.ingredientId}</span>
                      <span className="num text-[11px] text-[#636366]">
                        Ordered: {gl.orderedQty} {unitCode} · Remaining: {gl.remainingQty} {unitCode}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 poswide:grid-cols-5">
                      <FieldLabel label={`Receive (${unitCode})`} required>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max={gl.remainingQty}
                          value={gl.receivedQty}
                          onChange={(e) =>
                            setGrnLines((p) =>
                              p.map((x) =>
                                x.poLineId === gl.poLineId ? { ...x, receivedQty: e.target.value } : x,
                              ),
                            )
                          }
                          className="w-full rounded-xl border border-[#E5E5EA] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </FieldLabel>
                      <FieldLabel label="Damaged">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={gl.damagedQty}
                          onChange={(e) =>
                            setGrnLines((p) =>
                              p.map((x) =>
                                x.poLineId === gl.poLineId ? { ...x, damagedQty: e.target.value } : x,
                              ),
                            )
                          }
                          className="w-full rounded-xl border border-[#E5E5EA] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </FieldLabel>
                      <FieldLabel label="Rejected">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={gl.rejectedQty}
                          onChange={(e) =>
                            setGrnLines((p) =>
                              p.map((x) =>
                                x.poLineId === gl.poLineId ? { ...x, rejectedQty: e.target.value } : x,
                              ),
                            )
                          }
                          className="w-full rounded-xl border border-[#E5E5EA] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </FieldLabel>
                      <FieldLabel label="Batch #">
                        <input
                          value={gl.batchNumber}
                          onChange={(e) =>
                            setGrnLines((p) =>
                              p.map((x) =>
                                x.poLineId === gl.poLineId ? { ...x, batchNumber: e.target.value } : x,
                              ),
                            )
                          }
                          placeholder="Optional"
                          className="w-full rounded-xl border border-[#E5E5EA] bg-white px-2.5 py-1.5 text-xs"
                        />
                      </FieldLabel>
                      <FieldLabel label="Expiry Date">
                        <DatePicker label="Expiry date"
                          value={gl.expiryDate}
                          onChange={(day) =>
                            setGrnLines((p) =>
                              p.map((x) =>
                                x.poLineId === gl.poLineId ? { ...x, expiryDate: day } : x,
                              ),
                            )
                          }
                        />
                      </FieldLabel>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-center gap-2 rounded-xl border border-[#E5E5EA] bg-[#FAFAFC] px-3 py-2 text-xs font-medium text-[#1C1C1E]">
                <input
                  type="checkbox"
                  checked={grnQualityPassed}
                  onChange={(e) => setGrnQualityPassed(e.target.checked)}
                />
                Quality Inspection Passed
              </label>
              <input
                value={grnNotes}
                onChange={(e) => setGrnNotes(e.target.value)}
                placeholder="GRN remarks (optional)..."
                className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs text-[#1C1C1E]"
              />
            </div>

            <div className="flex justify-end gap-2 border-t border-[#E5E5EA] pt-4">
              <button
                type="button"
                onClick={() => setGrnPo(null)}
                className="rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-4 py-2 text-xs font-semibold text-[#1C1C1E]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-full bg-[#1D63ED] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#1550C8]"
              >
                Confirm Goods Receipt
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Record Purchase Invoice */}
      {invoiceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1C1E]/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleCreateInvoice}
            className="w-full max-w-md space-y-4 rounded-[24px] border border-[#E5E5EA] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E5E5EA] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#1C1C1E]">Record Purchase Invoice</h3>
                <p className="text-xs text-[#636366]">Link a vendor bill to an existing Purchase Order.</p>
              </div>
              <button
                type="button"
                onClick={() => setInvoiceModalOpen(false)}
                className="rounded-full bg-[#F2F2F7] p-1.5 text-[#48484A] hover:bg-[#E5E5EA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <FieldLabel label="Purchase Order" required>
                <SelectDropdown
                  ariaLabel="Purchase Order"
                  value={invPoId || purchaseOrders[0]?.id || ''}
                  onChange={setInvPoId}
                  placeholder="No Purchase Orders yet"
                  disabled={purchaseOrders.length === 0}
                  options={purchaseOrders.map((po) => ({
                    value: po.id,
                    label: `${po.poNumber} · ${supMap.get(po.supplierId)?.name || ''}`.trim(),
                    badge: formatRupees(po.totalPaise),
                  }))}
                />
              </FieldLabel>
              <FieldLabel label="Supplier Invoice #" hint="Auto-generated if blank">
                <input
                  value={invNum}
                  onChange={(e) => setInvNum(e.target.value)}
                  placeholder="e.g. INV-1001"
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                />
              </FieldLabel>
              <FieldLabel label="Payment Due Date" hint="Optional">
                <DatePicker label="Payment due date"
                  value={invDueDate}
                  onChange={(day) => setInvDueDate(day)}
                />
              </FieldLabel>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#E5E5EA] pt-4">
              <button
                type="button"
                onClick={() => setInvoiceModalOpen(false)}
                className="rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-4 py-2 text-xs font-semibold text-[#1C1C1E] hover:bg-[#E5E5EA]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={purchaseOrders.length === 0}
                className="rounded-full bg-[#0066CC] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0052A3] disabled:opacity-50"
              >
                Record Invoice
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Record Invoice Payment (Partial or Full) */}
      {payingInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1C1E]/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleRecordPayment}
            className="w-full max-w-sm space-y-4 rounded-[24px] border border-[#E5E5EA] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E5E5EA] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#1C1C1E]">Record Payment</h3>
                <p className="text-xs text-[#636366]">
                  {payingInvoice.invoiceNumber} · Balance{' '}
                  {formatRupees(Math.max(0, payingInvoice.totalPaise - payingInvoice.paidPaise))}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingInvoice(null)}
                className="rounded-full bg-[#F2F2F7] p-1.5 text-[#48484A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <FieldLabel label="Payment Amount (₹)" required>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={((payingInvoice.totalPaise - payingInvoice.paidPaise) / 100).toFixed(2)}
                value={payAmountRupees}
                onChange={(e) => setPayAmountRupees(e.target.value)}
                required
                className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-xs text-[#1C1C1E]"
              />
            </FieldLabel>

            <div className="flex justify-end gap-2 border-t border-[#E5E5EA] pt-4">
              <button
                type="button"
                onClick={() => setPayingInvoice(null)}
                className="rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-4 py-2 text-xs font-semibold text-[#1C1C1E]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-full bg-[#1D63ED] px-5 py-2 text-xs font-semibold text-white"
              >
                Confirm Payment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Purchase Invoice View & Download Modal */}
      {viewingInvoice && (() => {
        const sup = supMap.get(viewingInvoice.supplierId);
        const po = viewingInvoice.purchaseOrderId ? poMap.get(viewingInvoice.purchaseOrderId) : undefined;
        const balancePaise = Math.max(0, viewingInvoice.totalPaise - viewingInvoice.paidPaise);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1C1E]/40 p-4 backdrop-blur-xs">
            <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-[24px] border border-[#E5E5EA] bg-white p-6 shadow-2xl">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E5EA] pb-4">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#0066CC]">
                    Purchase Invoice
                  </span>
                  <h3 className="font-mono text-lg font-bold text-[#1C1C1E]">{viewingInvoice.invoiceNumber}</h3>
                  <p className="text-xs text-[#636366]">
                    Date: {viewingInvoice.invoiceDate} {po ? `· PO # ${po.poNumber}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                      viewingInvoice.status === 'paid'
                        ? 'bg-[#E6F4EA] text-[#137333]'
                        : 'bg-[#FEF1E6] text-[#8C3B00]'
                    }`}
                  >
                    {viewingInvoice.status.replace('_', ' ')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setViewingInvoice(null)}
                    className="rounded-full bg-[#F2F2F7] p-1.5 text-[#48484A] hover:bg-[#E5E5EA]"
                    aria-label="Close invoice"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 rounded-2xl border border-[#E5E5EA] bg-[#FAFAFC] p-4 text-xs sm:grid-cols-2">
                <div>
                  <div className="text-[11px] font-semibold uppercase text-[#8E8E93]">Supplier / Party</div>
                  <div className="mt-1 font-bold text-[#1C1C1E]">{sup?.name || viewingInvoice.supplierId}</div>
                  {sup?.code && <div className="font-mono text-[#0066CC]">{sup.code}</div>}
                  {sup?.contactPerson && <div className="text-[#48484A]">{sup.contactPerson} · {sup.phone}</div>}
                  {sup?.gstin && <div className="font-mono text-[#636366]">GSTIN: {sup.gstin}</div>}
                </div>
                <div className="sm:text-right">
                  <div className="text-[11px] font-semibold uppercase text-[#8E8E93]">Payment Summary</div>
                  <div className="num mt-1 text-base font-bold text-[#1C1C1E]">
                    Total: {formatRupees(viewingInvoice.totalPaise)}
                  </div>
                  <div className="num text-[#137333]">Paid: {formatRupees(viewingInvoice.paidPaise)}</div>
                  <div className="num font-semibold text-[#C25900]">Balance Due: {formatRupees(balancePaise)}</div>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E5EA] text-[11px] font-semibold uppercase text-[#8E8E93]">
                      <th className="py-2">Ingredient</th>
                      <th className="py-2 text-right">Qty</th>
                      <th className="py-2 text-right">Rate</th>
                      <th className="py-2 text-right">Tax</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2F2F7]">
                    {po && po.lines.length > 0 ? (
                      po.lines.map((l) => (
                        <tr key={l.id}>
                          <td className="py-2.5 font-semibold text-[#1C1C1E]">
                            {ingMap.get(l.ingredientId)?.name || l.ingredientId}
                          </td>
                          <td className="num py-2.5 text-right text-[#48484A]">
                            {l.quantity} {unitMap.get(l.unitId)?.code || ''}
                          </td>
                          <td className="num py-2.5 text-right text-[#48484A]">{formatRupees(l.unitCostPaise)}</td>
                          <td className="num py-2.5 text-right text-[#636366]">{l.taxRatePct}%</td>
                          <td className="num py-2.5 text-right font-semibold text-[#1C1C1E]">
                            {formatRupees(l.lineTotalPaise)}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="py-4 text-center text-[#8E8E93]">
                          Summary invoice — Subtotal {formatRupees(viewingInvoice.subtotalPaise)} + Tax{' '}
                          {formatRupees(viewingInvoice.taxPaise)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-[#E5E5EA] pt-4">
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownloadInvoice(viewingInvoice)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-4 py-2 text-xs font-semibold text-[#1C1C1E] hover:bg-[#E5E5EA]"
                >
                  <Download className="h-3.5 w-3.5 text-[#0066CC]" /> Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => handlePrintInvoice(viewingInvoice)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0066CC] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0052A3]"
                >
                  <Printer className="h-3.5 w-3.5" /> Print / Save PDF
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
