import assert from 'node:assert/strict';
import test from 'node:test';
import { buildInitialBusinessState } from './seedData';
import {
  buildWhatsAppReceiptMessage,
  buildWhatsAppStaffInviteMessage,
  buildWhatsAppStorefrontOrderAlert,
  buildWhatsAppUdhaarReminderMessage,
  buildWhatsAppUrl,
  normalizeIndianWhatsAppPhone,
} from './whatsappShare';

const state = buildInitialBusinessState();
const shopName = state.firmName || 'Nandini Delhi Sweets';

test('normalizeIndianWhatsAppPhone formats 10-digit, 0-prefixed, and +91 numbers cleanly', () => {
  assert.equal(normalizeIndianWhatsAppPhone('98261 44510'), '919826144510');
  assert.equal(normalizeIndianWhatsAppPhone('09826144510'), '919826144510');
  assert.equal(normalizeIndianWhatsAppPhone('+91-98261-44510'), '919826144510');
  assert.equal(normalizeIndianWhatsAppPhone(''), '');
});

test('buildWhatsAppUrl builds safe wa.me link with encoded text', () => {
  const withPhone = buildWhatsAppUrl('9826144510', 'Hello Mithai');
  assert.equal(withPhone, 'https://wa.me/919826144510?text=Hello%20Mithai');

  const noPhone = buildWhatsAppUrl('', 'Hello Mithai');
  assert.equal(noPhone, 'https://wa.me/?text=Hello%20Mithai');
});

test('buildWhatsAppReceiptMessage includes itemized sweets, total, and UPI details', () => {
  const invoice = state.sales[0];
  const msg = buildWhatsAppReceiptMessage({
    shopName,
    gstin: state.shopGstin,
    fssaiNo: state.fssaiNo,
    upiVpa: state.upiVpa,
    branchName: 'Main Branch',
    invoice,
  });

  assert.ok(msg.includes(shopName));
  assert.ok(msg.includes(invoice.id));
  assert.ok(msg.includes(invoice.items[0].productName));
  assert.ok(msg.includes('Grand Total:'));
});

test('buildWhatsAppStorefrontOrderAlert, Udhaar reminder, and Staff Invite format clearly', () => {
  const order = state.storefrontOrders[0];
  const alert = buildWhatsAppStorefrontOrderAlert({
    shopName,
    order,
    branchName: 'Main Branch',
    upiVpa: state.upiVpa,
  });
  assert.ok(alert.includes(order.orderCode));
  assert.ok(alert.includes(order.customerName));

  const reminder = buildWhatsAppUdhaarReminderMessage({
    shopName,
    customerName: 'Ramesh Agarwal',
    balanceOwedINR: 3450,
    upiVpa: 'nandinidelhisweets@icici',
  });
  assert.ok(reminder.includes('Ramesh Agarwal'));
  assert.ok(reminder.includes('nandinidelhisweets@icici'));

  const invite = buildWhatsAppStaffInviteMessage({
    shopName,
    staffName: 'Suresh Verma',
    email: 'suresh@example.com',
    roleLabel: 'Branch Manager',
    branchName: 'Branch A',
  });
  assert.ok(invite.includes('suresh@example.com'));
  assert.ok(invite.includes('Branch Manager'));
});
