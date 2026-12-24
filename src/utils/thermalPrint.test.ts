import { describe, expect, it } from 'vitest';
import {
  buildEscPosReceiptPayload,
  buildKotEscPosPayload,
  cleanPaymentSummary,
  formatSignedRupees,
  getThermalSizeSpec,
  THERMAL_PAPER_SIZES,
} from './thermalPrint';

describe('thermalPrint utilities', () => {
  it('exposes all standard thermal paper roll widths from 58mm to 112mm', () => {
    expect(THERMAL_PAPER_SIZES.map((s) => s.id)).toEqual([
      '58mm',
      '72mm',
      '76mm',
      '80mm',
      '112mm',
    ]);
    expect(getThermalSizeSpec('58mm').cols).toBe(32);
    expect(getThermalSizeSpec('80mm').cols).toBe(48);
    expect(getThermalSizeSpec('112mm').cols).toBe(64);
  });

  it('formats signed round-off currency and cleans duplicate payment labels', () => {
    expect(formatSignedRupees(-1050)).toBe('-₹10.50');
    expect(formatSignedRupees(50)).toBe('+₹0.50');
    expect(cleanPaymentSummary('Paid ₹2100.00')).toBe('₹2100.00');
    expect(cleanPaymentSummary('Cash ₹500.00 + UPI ₹200.00')).toBe('Cash ₹500.00 + UPI ₹200.00');
  });

  it('builds ESC/POS payloads formatted for both 58mm and 112mm printers', () => {
    const baseInput = {
      orderNumber: 'ORD-1001',
      tableName: 'dine_in',
      outletName: 'MyOwnResto Restaurant',
      outletGstin: '24AAAAA0000A1Z5',
      lines: [
        {
          lineId: 'l1',
          item: {
            id: 'i1',
            categoryId: 'c1',
            name: 'Dal Tadka',
            basePricePaise: 16000,
            dietaryType: 'veg' as const,
            gstRate: 5 as const,
            gstMode: 'exclusive' as const,
            isAvailable: true,
            kitchenStation: 'main',
            variants: [],
            addons: [],
          },
          unitPricePaise: 16000,
          addons: [],
          quantity: 1,
          itemDiscountPaise: 0,
          notes: '',
          kotSentQty: 1,
        },
      ],
      breakdown: {
        subtotalPaise: 16000,
        itemDiscountPaise: 0,
        orderDiscountPaise: 0,
        totalDiscountPaise: 0,
        taxablePaise: 16000,
        gstPaise: 800,
        cgstPaise: 400,
        sgstPaise: 400,
        igstPaise: 0,
        serviceChargePaise: 0,
        deliveryChargePaise: 0,
        roundOffPaise: 0,
        grandTotalPaise: 16800,
      },
      paymentSummary: 'Paid ₹168.00',
    };

    const bytes58 = buildEscPosReceiptPayload({ ...baseInput, paperWidth: '58mm' });
    const text58 = new TextDecoder().decode(bytes58);
    expect(text58).toContain('--------------------------------');
    expect(text58).toContain('TAX INVOICE');
    expect(text58).toContain('dine in');
    expect(text58).toContain('CGST');
    expect(text58).toContain('SGST');
    expect(text58).toContain('GRAND TOTAL');
    expect(text58).toContain('Powered by MyOwnResto');

    const bytes112 = buildEscPosReceiptPayload({ ...baseInput, paperWidth: '112mm' });
    const text112 = new TextDecoder().decode(bytes112);
    expect(text112).toContain('='.repeat(64));
  });

  it('builds ESC/POS KOT payload with station, table, notes, and size width', () => {
    const kotBytes = buildKotEscPosPayload({
      kotNumber: 'KOT-44790-MAI',
      orderNumber: 'ORD-269494',
      kitchenStation: 'main',
      tableLabel: 'Table5 (T5)',
      orderTypeLabel: 'Table',
      guestCount: 2,
      outletName: 'Main-1',
      items: [
        { itemName: 'Paneer Tikka', quantity: 1, notes: 'Less spicy' },
        { itemName: 'French Fries', quantity: 1 },
      ],
      paperWidth: '80mm',
    });
    const text = new TextDecoder().decode(kotBytes);
    expect(text).toContain('KITCHEN ORDER TICKET');
    expect(text).toContain('KOT-44790-MAI');
    expect(text).toContain('STN: MAIN');
    expect(text).toContain('Table5 (T5)');
    expect(text).toContain('Paneer Tikka');
    expect(text).toContain('Note: Less spicy');
    expect(text).toContain('Powered by MyOwnResto');
  });
});
