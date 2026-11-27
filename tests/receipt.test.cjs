const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const context=vm.createContext({jspdf:require('../vendor/jspdf.umd.min.js')});
vm.runInContext(fs.readFileSync(require.resolve('../receipt.js'),'utf8'),context);
const booking={id:42,status:'agendado',name:'João da Conceição (Silva)',phone:'11999999999',service:'NEVOU',barber:'Liedson',date:'2026-12-03',time:'08:00',duration:300,total:100,issuedAt:'2026-11-27T23:00:00Z'};
test('receipt is a compact A5 PDF with Portuguese booking details and no payment claim',()=>{
  const doc=context.createBookingReceipt(booking);
  const pdf=doc.output();
  assert.ok(pdf.startsWith('%PDF-'));
  assert.equal(doc.getNumberOfPages(),1);
  assert.ok(Math.abs(doc.internal.pageSize.getWidth()-148)<1);
  assert.ok(Math.abs(doc.internal.pageSize.getHeight()-210)<1);
  assert.ok(pdf.includes('João da Conceição'));
  assert.ok(pdf.includes('03/12/2026'));
  assert.ok(pdf.includes('08:00'));
  assert.ok(pdf.includes('100,00'));
  assert.ok(pdf.includes('Integral no atendimento'));
  assert.ok(pdf.includes('\\(11\\) 99999-9999'));
  assert.ok(pdf.includes('não comprova pagamento'));
  fs.writeFileSync('../receipt-sample.pdf',Buffer.from(doc.output('arraybuffer')));
});
test('pending, missing and cancelled bookings cannot generate confirmed receipts',()=>{
  for(const value of [null,{...booking,status:'aguardando_pagamento'},{...booking,status:'cancelado'},{...booking,id:null}]){
    assert.throws(()=>context.createBookingReceipt(value),/após confirmar/);
  }
});
test('long names stay on one page',()=>{
  for(const name of ['Conceição '.repeat(10),'W'.repeat(100)]){
    const doc=context.createBookingReceipt({...booking,name});
    assert.equal(doc.getNumberOfPages(),1);
    if(name.startsWith('W'))fs.writeFileSync('../receipt-long-name.pdf',Buffer.from(doc.output('arraybuffer')));
  }
});
