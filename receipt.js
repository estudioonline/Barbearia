// jsPDF é servido pelo próprio site, sem depender de um CDN no agendamento.
function createBookingReceipt(booking) {
  if (!booking || booking.status !== 'agendado' || !booking.id) {
    throw new Error('O comprovante estará disponível após confirmar o agendamento.');
  }
  const { jsPDF } = globalThis.jspdf;
  const doc = new jsPDF({format:'a5',unit:'mm'});
  const clean = value => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  const currency = value => Number(value).toLocaleString('pt-BR', {style:'currency',currency:'BRL'}).replace(/\u00a0/g,' ');
  const dateObject = new Date(booking.date + 'T12:00:00');
  const date = dateObject.toLocaleDateString('pt-BR');
  const weekday = dateObject.toLocaleDateString('pt-BR',{weekday:'long'});
  const rawPhone=clean(booking.phone).replace(/\D/g,'');
  const localPhone=rawPhone.startsWith('55')&&rawPhone.length>11?rawPhone.slice(2):rawPhone;
  const phone=/^\d{10,11}$/.test(localPhone)?localPhone.replace(/^(\d{2})(\d{4,5})(\d{4})$/,'($1) $2-$3'):clean(booking.phone);
  const reference=String(booking.id).padStart(6,'0');
  const width=doc.internal.pageSize.getWidth();
  const right=width-12;
  const text=(value,x,y,size=11,bold=false,color=17,options={})=>{
    doc.setFont('helvetica',bold?'bold':'normal');
    doc.setFontSize(size);doc.setTextColor(color,color,color);
    doc.text(value,x,y,options);
  };
  const label=(value,x,y)=>text(value,x,y,8,true,105);
  const rule=y=>{doc.setDrawColor(222,222,222);doc.setLineWidth(.25);doc.line(12,y,right,y)};
  doc.setProperties({ title: `Comprovante de agendamento #${booking.id}`, author: 'Barbearia Souza' });
  doc.setFillColor(17,17,17);
  doc.rect(0,0,width,35,'F');
  doc.setDrawColor(160,160,160);doc.setLineWidth(.4);doc.rect(12,10,15,15);
  text('L',19.5,21,21,true,255,{align:'center'});
  text('BARBEARIA',33,14,8,true,205);
  text('SOUZA',33,25,24,true,255);
  text('RESERVA',right,14,7,true,190,{align:'right'});
  text(`#${reference}`,right,22,12,true,255,{align:'right'});

  label('COMPROVANTE DE AGENDAMENTO',12,44);
  text('Agendamento confirmado',12,53,17,true);

  doc.setFillColor(245,245,245);doc.roundedRect(12,60,width-24,34,3,3,'F');
  doc.setDrawColor(218,218,218);doc.line(88,67,88,87);
  label('DATA',18,68);
  text(date,18,79,19,true);
  text(weekday,18,87,10,false,90);
  label('HORÁRIO',94,68);
  text(clean(booking.time),94,79,23,true);
  text('Brasília',94,87,9,false,90);

  label('CLIENTE',12,105);
  doc.setFont('helvetica','bold');doc.setFontSize(12);
  // O formulário limita nomes a 100 caracteres. A quebra preserva o nome completo.
  const nameLines=doc.splitTextToSize(clean(booking.name),width-24);
  text(nameLines,12,111,12,true,17,{lineHeightFactor:1.15});
  const y=111+(nameLines.length-1)*4.9;
  text(`WhatsApp: ${phone}`,12,y+7,10,false,90);
  rule(y+12);
  label('SERVIÇO',12,y+18);
  label('PROFISSIONAL',94,y+18);
  text(clean(booking.service),12,y+26,16,true);
  text(clean(booking.barber||'Liedson'),94,y+26,12,true);
  const minutes=Number(booking.duration);
  const duration=Number.isInteger(minutes/60)?`${minutes/60} horas`:`${minutes} minutos`;
  text(`Duração prevista: ${duration}`,12,y+33,10,false,90);

  const paymentY=161;
  doc.setFillColor(17,17,17);doc.roundedRect(12,paymentY,width-24,23,3,3,'F');
  text('VALOR TOTAL',18,paymentY+8,8,true,200);
  text('Integral no atendimento',18,paymentY+16,10,false,255);
  text(currency(booking.total),right-6,paymentY+15,21,true,255,{align:'right'});

  text('Este comprovante registra sua reserva e não comprova pagamento.',12,paymentY+31,8,false,100,{maxWidth:width-24,lineHeightFactor:1.3});
  rule(196);
  text('BARBEARIA SOUZA  /  AGENDA DE LIEDSON',12,202,6.5,true,105);
  const issuedAt=new Date(booking.issuedAt).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
  text(`Emitido em ${issuedAt} (Brasília)`,12,207,6.5,false,105);
  return doc;
}

function downloadBookingReceipt(booking) {
  createBookingReceipt(booking).save(`comprovante-agendamento-${booking.id}.pdf`);
}
