// jsPDF é servido pelo próprio site, sem depender de um CDN no agendamento.
function createBookingReceipt(booking) {
  if (!booking || booking.status !== 'agendado' || !booking.id) {
    throw new Error('O comprovante estará disponível após confirmar o agendamento.');
  }
  const { jsPDF } = globalThis.jspdf;
  const doc = new jsPDF();
  const clean = value => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  const currency = value => Number(value).toLocaleString('pt-BR', {style:'currency',currency:'BRL'}).replace(/\u00a0/g,' ');
  const date = new Date(booking.date + 'T12:00:00').toLocaleDateString('pt-BR');
  doc.setProperties({ title: `Comprovante de agendamento #${booking.id}`, author: 'Barbearia Souza' });
  doc.setFillColor(17,17,17);
  doc.rect(0,0,210,47,'F');
  doc.setTextColor(255,255,255);
  doc.setFont('helvetica','bold');
  doc.setFontSize(23);
  doc.text('BARBEARIA SOUZA',20,23);
  doc.setFont('helvetica','normal');
  doc.setFontSize(12);
  doc.text('Comprovante de agendamento',20,35);
  doc.setTextColor(17,17,17);
  doc.setFont('helvetica','bold');
  doc.setFontSize(16);
  doc.text('Agendamento confirmado',20,64);
  doc.setFont('helvetica','normal');
  doc.setFontSize(11);
  doc.text(`Reserva #${clean(booking.id)}`,20,74);
  let y = 90;
  const row = (label,value) => {
    doc.setFont('helvetica','bold');
    doc.text(label,20,y);
    doc.setFont('helvetica','normal');
    const lines = doc.splitTextToSize(clean(value),112);
    doc.text(lines,76,y);
    y += Math.max(13,lines.length * 5 + 7);
  };
  row('Cliente',booking.name);
  row('WhatsApp',booking.phone);
  row('Serviço',booking.service);
  row('Profissional',booking.barber);
  row('Data',date);
  row('Horário',`${booking.time} (horário de Brasília)`);
  row('Duração',`${booking.duration} minutos`);
  doc.setDrawColor(200,200,200);
  doc.line(20,y-3,190,y-3);
  y += 7;
  row('Valor total',currency(booking.total));
  row('Pagamento','Integral no atendimento');
  doc.setFontSize(10);
  doc.setTextColor(80,80,80);
  doc.text('Este documento comprova a reserva do horário e não comprova pagamento.',20,y+8,{maxWidth:170});
  doc.text(`Emitido em ${new Date(booking.issuedAt).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})} (Brasília)`,20,279);
  return doc;
}

function downloadBookingReceipt(booking) {
  createBookingReceipt(booking).save(`comprovante-agendamento-${booking.id}.pdf`);
}
