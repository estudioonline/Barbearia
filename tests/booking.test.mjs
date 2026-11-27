import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentEnabled } from '../lib/booking.js';
import { onRequestPost } from '../functions/api.js';

const env = { PAYMENT_ENABLED: 'true', PAYMENT_PROVIDER: 'mercadopago', MP_ACCESS_TOKEN: 'configured' };

test('temporary pause overrides existing payment environment settings', () => {
  assert.equal(paymentEnabled(env), false);
});

test('booking confirms with no deposit and returns saved receipt details', async () => {
  let inserted;
  const DB = { prepare(sql) {
    return { bind(...values) { this.values = values; return this; }, async run() {
      if (sql.includes('INSERT INTO')) { inserted = this.values; return {meta:{changes:1,last_row_id:42}}; }
      return {meta:{changes:0}};
    }};
  }};
  const response = await onRequestPost({env:{...env, DB}, request: new Request('https://barbearia.test/api', {
    method:'POST', body:JSON.stringify({service:'nevou',date:'2026-12-03',time:'08:00',name:'João da Silva',phone:'(11) 99999-9999'})
  })});
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.status, 'agendado');
  assert.equal(result.checkoutUrl, undefined);
  assert.equal(inserted[6], 'agendado');
  assert.equal(inserted[8], 0);
  assert.equal(inserted[9], 'none');
  assert.equal(inserted[10], null);
  assert.deepEqual({...result.receipt, issuedAt:undefined}, {
    id:42, status:'agendado',name:'João da Silva',phone:'11999999999',service:'NEVOU',barber:'Liedson',
    date:'2026-12-03',time:'08:00',duration:300,total:100,deposit:0,balance:100,issuedAt:undefined
  });
  assert.ok(Number.isFinite(Date.parse(result.receipt.issuedAt)));
});

test('full slots return a conflict instead of a receipt', async () => {
  const DB = {prepare() {return {bind(){return this;},async run(){return {meta:{changes:0}};},async all(){return {results:[{start_minute:480,qty:2}]};}};}};
  const response = await onRequestPost({env:{...env,DB},request:new Request('https://barbearia.test/api',{
    method:'POST',body:JSON.stringify({service:'luzes',date:'2026-12-03',time:'08:00',name:'Maria',phone:'11999999999'})
  })});
  assert.equal(response.status,409);
  assert.equal((await response.json()).receipt,undefined);
});
