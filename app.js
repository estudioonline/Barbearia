const services=[
{id:'nevou',name:'NEVOU',desc:'Atendimento de longa duração.',price:100,duration:300},
{id:'luzes',name:'LUZES',desc:'Atendimento de longa duração.',price:80,duration:300}
];
const barbers=[{id:'liedson',name:'Liedson',specialty:'Proprietário e barbeiro • cortes, barba e acabamento'}];
const API='/api';
const PAYMENT_API='/payment';
let paymentConfig={enabled:false,provider:null,depositPercent:50};

async function loadPaymentConfig(){
 try{
   const res=await fetch(PAYMENT_API,{headers:{'Accept':'application/json'}});
   if(!res.ok) return;
   const data=await res.json();
   paymentConfig={
     enabled:Boolean(data.enabled),
     provider:data.provider||null,
     depositPercent:Number(data.depositPercent||50)
   };
 }catch(err){
   console.warn('Configuração de pagamento indisponível:',err);
 }
}
const paymentSplit=price=>{
 const percent=Number(paymentConfig.depositPercent||50);
 const deposit=Math.round((Number(price||0)*percent/100)*100)/100;
 const balance=Math.round((Number(price||0)-deposit)*100)/100;
 return {percent,deposit,balance};
};
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const fmtDate=v=>new Date(v+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit'});
const toMinutes=t=>{const [h,m]=t.split(':').map(Number);return h*60+m};
const fromMinutes=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const LAST_BOOKING_KEY='barbearia_liedson_last_booking';
const saveLastBooking=data=>{try{localStorage.setItem(LAST_BOOKING_KEY,JSON.stringify(data))}catch(err){console.warn('Não foi possível guardar o comprovante neste navegador:',err)}};
const getLastBooking=()=>{try{return JSON.parse(localStorage.getItem(LAST_BOOKING_KEY)||'null')}catch{return null}};
function renderLastBooking(){
 const box=$('#bookingPreview'); if(!box) return;
 const booking=getLastBooking();
 if(!booking){box.innerHTML='<strong>Agendamento</strong><p>Nenhum agendamento confirmado ainda.</p>';return}
 const note=booking.pending?'<br><small>Aguardando pagamento do sinal</small>':'';
 box.innerHTML=`<strong>Agendamento</strong><p><b>${esc(booking.name)}</b><br>${esc(booking.service)}<br>${fmtDate(booking.date)} às ${esc(booking.time)}${note}</p>${booking.status==='agendado'&&booking.id?'<button type="button" class="btn btn-white" id="lastReceipt">Baixar comprovante em PDF</button>':''}`;
 if($('#lastReceipt')) $('#lastReceipt').onclick=()=>{try{downloadBookingReceipt(booking)}catch(err){alert('Não foi possível baixar o PDF. Tente novamente.')}};
}
let adminPin='';
let adminAppointments=[];

function render(){
 $('#serviceOptions').innerHTML=services.map(s=>`<button type="button" class="service-option" data-service="${s.id}" aria-pressed="false"><span class="service-option-name">${s.name}<small>${s.duration/60} horas de atendimento</small></span><span class="service-option-price">${money(s.price)}<span class="selection-mark" aria-hidden="true">✓</span></span></button>`).join('');
 $$('[data-service]').forEach(button=>button.onclick=()=>{
   const changed=$('#serviceSelect').value!==button.dataset.service;
   $('#serviceSelect').value=button.dataset.service;
   $$('[data-service]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
   clearBookingError();
   if(changed&&$('#dateInput').value)slots();
 });
}
function openModal(id){const modal=$(id);modal.returnFocus=document.activeElement;modal.classList.add('show');modal.setAttribute('aria-hidden','false');document.body.classList.add('modal-open');modal.querySelector('button:not(.hidden)')?.focus({preventScroll:true})}
function closeModal(id){const modal=$(id);modal.classList.remove('show');modal.setAttribute('aria-hidden','true');const active=$$('.modal.show').length>0;document.body.classList.toggle('modal-open',active);if(!active)modal.returnFocus?.focus({preventScroll:true})}
let step=1;
function clearBookingError(){$('#bookingError').classList.add('hidden')}
function bookingError(message){const error=$('#bookingError');error.textContent=message;error.classList.remove('hidden');$('#bookingForm').scrollTop=0;return false}
function setStep(n){
 step=n;clearBookingError();
 $$('.form-step').forEach(x=>{const active=+x.dataset.step===n;x.classList.toggle('active',active);x.hidden=!active});
 $$('[data-step-tab]').forEach(x=>{const active=+x.dataset.stepTab===n;x.setAttribute('aria-selected',String(active));x.tabIndex=active?0:-1});
 if(n===3)summary();
 $('#bookingForm').scrollTop=0;
}
function renderCalendar(){
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const year=Number(today.slice(0,4));
 const days=bookingCalendar(year,today);
 $('#calendarMonth').textContent=`Dezembro ${year}`;
 $('#calendarDays').innerHTML='<span aria-hidden="true"></span>'.repeat(days[0].weekday)+days.map(day=>`<button type="button" class="calendar-day" data-date="${day.date}" aria-label="${new Date(day.date+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}" aria-pressed="false" ${day.available?'':'disabled'}>${day.day}</button>`).join('');
 $$('[data-date]').forEach(button=>button.onclick=()=>{
   $('#dateInput').value=button.dataset.date;
   $$('[data-date]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
   clearBookingError();slots();
 });
}
function resetBooking(){render();$('#bookingForm').reset();$('#serviceSelect').value='';$('#dateInput').value='';$('#slots').innerHTML='<span class="muted">Toque em uma data para ver os horários.</span>';$('#timeInput').value='';renderCalendar();setStep(1)}
async function api(body){
 const res=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await res.json();
 if(!res.ok) throw new Error(data.error||'Não foi possível concluir a operação.');
 return data;
}
async function getBusy(date){
 const res=await fetch(API+'?date='+encodeURIComponent(date));
 if(!res.ok) throw new Error('Não foi possível consultar a agenda.');
 const data=await res.json(); return data;
}
function overlaps(start,duration,busy){
 const a=toMinutes(start),b=a+duration;
 return busy.some(x=>a<(x.start_minute+x.duration_minutes)&&b>x.start_minute);
}
async function slots(){
 const date=$('#dateInput').value;
 const service=services.find(s=>s.id===$('#serviceSelect').value);
 $('#timeInput').value='';
 if(!date||!service){$('#slots').innerHTML='<span class="muted">Escolha o serviço e a data.</span>';return}
 const d=new Date(date+'T12:00:00');
 const month=d.getMonth()+1, day=d.getDate(), dow=d.getDay();
 if(month!==12){$('#slots').innerHTML='<span class="muted">NEVOU e LUZES estão disponíveis somente em dezembro.</span>';return}
 if(dow===0||dow===1){$('#slots').innerHTML='<span class="muted">Não há atendimento aos domingos e segundas-feiras.</span>';return}
 if(day===25){$('#slots').innerHTML='<span class="muted">Não há atendimento no dia 25 de dezembro.</span>';return}
 $('#slots').innerHTML='<span class="muted">Consultando agenda...</span>';
 try{
   const availability=await getBusy(date);
   if($('#dateInput').value!==date||$('#serviceSelect').value!==service.id)return;
   if(availability.full){$('#slots').innerHTML='<span class="muted">Este dia já atingiu o limite de 4 atendimentos. Escolha outra data.</span>';return}
   const counts=availability.slotCounts||{"08:00":0,"13:00":0};
   const all=["08:00","13:00"];
   $('#slots').innerHTML=all.map(t=>{
     const used=counts[t]||0;
     const full=used>=2;
     const left=Math.max(0,2-used);
     return `<button type="button" class="slot ${full?'busy':''}" data-time="${t}" aria-pressed="false" ${full?'disabled':''}><strong>${t}</strong><small>${full?'Lotado':left+' vaga'+(left===1?'':'s')}</small></button>`;
   }).join('');
   const availableCount=all.filter(t=>(counts[t]||0)<2).length;
   if(availableCount===0){
     $('#slots').innerHTML='<span class="muted">As 4 vagas deste dia já foram preenchidas. Escolha outra data.</span>';
     return;
   }
   $('#slots').onclick=e=>{
     const b=e.target.closest('.slot');
     if(!b||b.classList.contains('busy')||!$('#slots').contains(b)) return;
     $$('.slot').forEach(x=>{x.classList.remove('selected');x.setAttribute('aria-pressed','false')});
     b.classList.add('selected');
     b.setAttribute('aria-pressed','true');clearBookingError();
     $('#timeInput').value=b.dataset.time;
   };
 }catch(err){
   if($('#dateInput').value!==date||$('#serviceSelect').value!==service.id)return;
   console.error('Erro ao carregar horários:',err);
   $('#slots').innerHTML='<span class="muted">Erro ao carregar horários: '+(err?.message||'erro desconhecido')+'</span>';
 }
}
function summary(){
 const s=services.find(x=>x.id===$('#serviceSelect').value);
 const split=paymentSplit(s?.price||0);
 const paymentNote=paymentConfig.enabled
   ? `<small class="payment-note">Ao confirmar, você vai para o Mercado Pago pagar o sinal de ${money(split.deposit)} (Pix ou cartão). A vaga fica reservada por 40 minutos enquanto você paga.</small>`
   : `<small class="payment-note">O pagamento é feito no atendimento.</small>`;
 const submitBtn=$('#bookingForm button[type=submit]');
 if(submitBtn) submitBtn.textContent=paymentConfig.enabled?'Pagar sinal':'Confirmar';
 $('#summary').innerHTML=`
   <strong>Resumo</strong><br>
   ${s?.name||''} • ${s?.duration||''} min<br>
   Profissional: Liedson<br>
   ${fmtDate($('#dateInput').value)} às ${$('#timeInput').value}
   <div class="payment-breakdown">
     <span><b>Valor total</b><b>${money(s?.price||0)}</b></span>
     ${paymentConfig.enabled?`<span><b>Sinal (${split.percent}%)</b><b>${money(split.deposit)}</b></span><span><b>Restante no atendimento</b><b>${money(split.balance)}</b></span>`:''}
   </div>
   ${paymentNote}
 `;
}
function valid(){
 if(step===1&&!$('#serviceSelect').value)return bookingError('Escolha um serviço para continuar.');
 if(step===2&&(!$('#dateInput').value||!$('#timeInput').value))return bookingError('Escolha o dia e toque em um horário disponível.');
 return true
}
async function loadAdmin(){
 $('#appointmentList').innerHTML='<div class="empty">Carregando agenda...</div>';
 try{
   const data=await api({action:'admin-list',pin:adminPin});
   const items=data.appointments||[];
   adminAppointments=items;
   const statusOrder={agendado:0,aguardando_pagamento:1,concluido:2,cancelado:3};
   const ordered=[...items].sort((a,b)=>{
     const sa=statusOrder[a.status]??9, sb=statusOrder[b.status]??9;
     if(sa!==sb) return sa-sb;
     if(a.appointment_date!==b.appointment_date) return a.appointment_date.localeCompare(b.appointment_date);
     return a.start_minute-b.start_minute;
   });
   const scheduled=ordered.filter(a=>a.status==='agendado');
   const completed=ordered.filter(a=>a.status==='concluido');
   const cancelled=ordered.filter(a=>a.status==='cancelado');
   const valueOf=a=>Number(a.price??services.find(x=>x.id===a.service_id)?.price??0);
   const scheduledTotal=scheduled.reduce((sum,a)=>sum+valueOf(a),0);
   const completedTotal=completed.reduce((sum,a)=>sum+valueOf(a),0);
   const cancelledTotal=cancelled.reduce((sum,a)=>sum+valueOf(a),0);
   $('#scheduledCount').textContent=String(scheduled.length);
   $('#completedCount').textContent=String(completed.length);
   $('#cancelledCount').textContent=String(cancelled.length);
   $('#scheduledTotal').textContent=money(scheduledTotal);
   $('#completedTotal').textContent=money(completedTotal);
   $('#cancelledTotal').textContent=money(cancelledTotal);
   $('#appointmentList').innerHTML=ordered.length?ordered.map(a=>{
     const s=services.find(x=>x.id===a.service_id);
     const time=fromMinutes(a.start_minute);
     const done=a.status==='concluido';
     const cancelled=a.status==='cancelado';
     const awaiting=a.status==='aguardando_pagamento';
     const statusText=done?'Concluído':cancelled?'Cancelado':awaiting?'Aguardando pagamento':'Agendado';
     const statusClass=done?'done':cancelled?'cancelled':'pending';
     const price=Number(a.price||s?.price||0);
     const deposit=a.deposit_amount!=null?Number(a.deposit_amount):paymentSplit(price).deposit;
     const balance=Math.round((price-deposit)*100)/100;
     const ds=a.deposit_status||'none';
     const paymentLabel={paid:'Entrada paga',pending:'Aguardando pagamento',refunded:'Entrada estornada',expired:'Pagamento expirou',none:'Paga no atendimento'}[ds]||'Entrada pendente';
     const paymentColor={paid:'#166534',pending:'#92400e',refunded:'#991b1b',expired:'#991b1b'}[ds]||'#525252';
     const showDeposit=ds!=='none';
     const phone=String(a.phone||'').replace(/^(\d{2})(\d{4,5})(\d{4})$/,'($1) $2-$3');
     const dateLabel=new Date(a.appointment_date+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'short'}).replaceAll('.','');
     return `<article class="appointment ${done?'completed':cancelled?'cancelled-row':''}" aria-label="Atendimento de ${esc(a.customer_name)}">
       <div class="appt-top"><span class="appt-date">${esc(dateLabel)}</span><span class="status ${statusClass}">${statusText}</span></div>
       <div class="appt-identity"><div class="appt-time">${time}<span>horário</span></div><div class="appt-customer"><h4>${esc(a.customer_name)}</h4><p>${esc(s?.name||a.service_id)} <span>· ${a.duration_minutes/60}h de atendimento</span></p></div></div>
       <div class="appt-contact"><span>WhatsApp</span><strong>${esc(phone)}</strong></div>
       <div class="appt-price"><div><span>Valor do serviço</span><small style="color:${paymentColor}">${showDeposit?paymentLabel:'Pagamento no atendimento'}</small></div><strong>${money(price)}</strong></div>
       ${showDeposit?`<div class="payment-breakdown appt-deposit"><span><b>Entrada</b><b>${money(deposit)}</b></span><span><b>Restante</b><b>${money(balance)}</b></span></div>`:''}
       <div class="admin-actions">
         ${done||cancelled?'':`<button class="complete-btn" data-complete="${a.id}">Concluir atendimento</button>`}
         <button type="button" class="edit-btn" data-edit="${a.id}">Editar</button>
         ${done||cancelled?'':`<button class="cancel-btn" data-cancel="${a.id}" data-phone="${esc(a.phone)}" data-name="${esc(a.customer_name)}" data-date="${esc(a.appointment_date)}" data-time="${time}" data-service="${esc(s?.name||a.service_id)}">Cancelar</button>`}
         <button type="button" class="delete-btn" data-delete="${a.id}">Apagar</button>
       </div>
     </article>`;
   }).join(''):'<div class="empty">Nenhum agendamento encontrado.</div>';
   $$('[data-edit]').forEach(btn=>btn.onclick=()=>openAppointmentAction(adminAppointments.find(a=>String(a.id)===btn.dataset.edit),'edit'));
   $$('[data-delete]').forEach(btn=>btn.onclick=()=>openAppointmentAction(adminAppointments.find(a=>String(a.id)===btn.dataset.delete),'delete'));
   $$('[data-complete]').forEach(btn=>btn.onclick=async()=>{
     if(!confirm('Marcar este atendimento como concluído?')) return;
     btn.disabled=true;btn.textContent='Salvando...';
     try{await api({action:'complete',pin:adminPin,id:btn.dataset.complete});await loadAdmin()}
     catch(err){alert(err.message);btn.disabled=false;btn.textContent='Concluir atendimento'}
   });
   $$('[data-cancel]').forEach(btn=>btn.onclick=async()=>{
     if(!confirm('Cancelar este agendamento? O horário ficará disponível novamente.')) return;
     btn.disabled=true;btn.textContent='Cancelando...';
     try{
       await api({action:'cancel',pin:adminPin,id:btn.dataset.cancel});
       let phone=String(btn.dataset.phone||'').replace(/\D/g,'');
       if(phone.length===10||phone.length===11) phone='55'+phone;
       const msg=`Olá, ${btn.dataset.name}. Aqui é da Barbearia Souza. Seu agendamento de ${btn.dataset.service} para ${fmtDate(btn.dataset.date)} às ${btn.dataset.time} precisou ser cancelado. Pedimos desculpas pelo transtorno.`;
       await loadAdmin();
       if(phone) window.open('https://wa.me/'+phone+'?text='+encodeURIComponent(msg),'_blank');
     }catch(err){
       alert(err.message);btn.disabled=false;btn.textContent='Cancelar';
     }
   });
 }catch(err){
   $('#appointmentList').innerHTML=`<div class="empty">${err.message}</div>`;
 }
}
$$('[data-book]').forEach(b=>b.onclick=()=>{resetBooking();openModal('#bookingModal')});
$('[data-close-book]').onclick=()=>closeModal('#bookingModal');
$$('[data-next]').forEach(b=>b.onclick=()=>{if(valid())setStep(Math.min(3,step+1))});
$$('[data-back]').forEach(b=>b.onclick=()=>setStep(Math.max(1,step-1)));
$('#dateInput').onchange=slots;
$('#serviceSelect').onchange=()=>{if($('#dateInput').value)slots()};
$$('[data-step-tab]').forEach(button=>{
 button.onclick=()=>{
   if($('#bookingForm button[type=submit]').disabled)return;
   const next=Number(button.dataset.stepTab);
   if(next>1&&!$('#serviceSelect').value){setStep(1);bookingError('Escolha um serviço para continuar.');return}
   if(next===3&&(!$('#dateInput').value||!$('#timeInput').value)){setStep(2);bookingError('Escolha o dia e toque em um horário disponível.');return}
   setStep(next);
 };
 button.onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
   e.preventDefault();
   const tabs=$$('[data-step-tab]'),index=tabs.indexOf(button);
   const target=e.key==='Home'?0:e.key==='End'?2:(index+(e.key==='ArrowRight'?1:2))%3;
   tabs[target].focus();
 };
});
$('#bookingForm').onsubmit=async e=>{
 e.preventDefault();
 if(step!==3){if(valid())setStep(step+1);return}
 if(!$('#serviceSelect').value||!$('#dateInput').value||!$('#timeInput').value){setStep(2);bookingError('Escolha o serviço, o dia e o horário.');return}
 const name=$('#nameInput').value.trim(),phone=$('#phoneInput').value.replace(/\D/g,'');
 if(name.length<2){bookingError('Informe seu nome completo.');$('#nameInput').focus();return}
 if(phone.length<10||phone.length>13){bookingError('Informe um WhatsApp com DDD.');$('#phoneInput').focus();return}
 const s=services.find(x=>x.id===$('#serviceSelect').value);
 const a={service:s.id,date:$('#dateInput').value,time:$('#timeInput').value,name:$('#nameInput').value.trim(),phone:$('#phoneInput').value.trim()};
 const submit=e.submitter;if(submit){submit.disabled=true;submit.textContent='Confirmando...'}
 let redirecting=false;
 try{
   const res=await api(a);
   const split=paymentSplit(s.price);
   if(res.checkoutUrl){
     saveLastBooking({id:res.id,pending:true,name:a.name,service:s.name,date:a.date,time:a.time,total:s.price,deposit:split.deposit,balance:split.balance});
     redirecting=true;
     if(submit) submit.textContent='Abrindo Mercado Pago...';
     window.location.href=res.checkoutUrl;
     return;
   }
   if(res.status!=='agendado'||!res.receipt) throw new Error('Não foi possível confirmar o agendamento.');
   saveLastBooking(res.receipt);
   renderLastBooking();
   showResult('ok','Agendamento confirmado',`${a.name}, seu ${s.name} na Barbearia Souza está agendado para ${fmtDate(a.date)} às ${a.time}. Valor total ${money(s.price)}, pago no atendimento.`);
   closeModal('#bookingModal');
   offerReceipt(res.receipt);
 }catch(err){setStep(2);await slots();bookingError(err.message)}
 finally{if(submit&&!redirecting){submit.disabled=false;submit.textContent=paymentConfig.enabled?'Pagar sinal':'Confirmar'}}
};
function showResult(kind,title,text){
 $('#downloadReceipt').classList.add('hidden');
 $('#downloadReceipt').onclick=null;
 $('#receiptNotice').classList.add('hidden');
 $('#successIcon').textContent=kind==='ok'?'✓':kind==='wait'?'…':'!';
 $('#successIcon').classList.toggle('warn',kind!=='ok');
 $('#successTitle').textContent=title;
 $('#successText').textContent=text;
 openModal('#successModal');
}
function offerReceipt(booking){
 const button=$('#downloadReceipt'),notice=$('#receiptNotice');
 button.classList.remove('hidden');
 notice.classList.remove('hidden');
 const download=()=>{
   try{
     downloadBookingReceipt(booking);
     notice.textContent='Comprovante gerado. Se o download não iniciar, use o botão abaixo.';
   }catch(err){
     console.error('Erro ao gerar comprovante:',err);
     notice.textContent='Seu agendamento está confirmado. Não foi possível baixar o PDF; tente novamente pelo botão abaixo.';
   }
 };
 button.onclick=download;
 download();
}
// Volta do Mercado Pago: ?pagamento=sucesso|pendente|falha&agendamento=ID&payment_id=...
async function handlePaymentReturn(){
 const params=new URLSearchParams(location.search);
 const result=params.get('pagamento');
 const id=params.get('agendamento');
 if(!result||!id) return;
 history.replaceState(null,'',location.pathname);
 const booking=getLastBooking();
 const who=booking&&String(booking.id)===String(id)?booking:null;
 const desc=who?`${who.service} em ${fmtDate(who.date)} às ${who.time}`:'seu horário';
 showResult('wait','Confirmando pagamento...','Aguarde um instante enquanto consultamos o Mercado Pago.');
 let info=null;
 try{
   const res=await fetch(PAYMENT_API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'confirm',id,payment_id:params.get('payment_id')||params.get('collection_id')||''})});
   info=await res.json();
   if(!res.ok) throw new Error(info.error||'Erro ao consultar pagamento.');
 }catch(err){
   showResult('warn','Não foi possível confirmar agora',`Se você concluiu o pagamento, ele será confirmado automaticamente em alguns minutos. Em caso de dúvida, chame a Barbearia Souza no WhatsApp.`);
   return;
 }
 if(info.depositStatus==='paid'){
   if(who){who.pending=false;saveLastBooking(who);renderLastBooking()}
   const extra=who?` Restante de ${money(who.balance)} no atendimento.`:'';
   showResult('ok','Agendamento confirmado',`Sinal recebido! ${desc} está garantido.${extra}`);
 }else if(info.status==='aguardando_pagamento'){
   const until=info.expiresAt?new Date(info.expiresAt).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'';
   if(result==='falha'){
     showResult('warn','Pagamento não concluído',`O pagamento não foi aprovado. Se quiser tentar de novo, faça um novo agendamento.`);
   }else{
     showResult('wait','Pagamento em processamento',`Assim que o Mercado Pago confirmar, ${desc} fica garantido. Pix costuma levar poucos segundos.${until?` A vaga fica reservada até ${until}.`:''}`);
   }
 }else{
   if(who){localStorage.removeItem(LAST_BOOKING_KEY);renderLastBooking()}
   showResult('warn','Reserva expirada','O tempo para pagar o sinal acabou e a vaga foi liberada. Faça um novo agendamento.');
 }
}
$('[data-close-success]').onclick=()=>closeModal('#successModal');
const openAdmin=()=>{openModal('#adminModal');$('#adminLogin').classList.remove('hidden');$('#adminPanel').classList.add('hidden');$('#loginForm').reset()};
$('#adminOpen').onclick=openAdmin;
$('[data-close-admin]').onclick=()=>closeModal('#adminModal');
$('#loginForm').onsubmit=async e=>{
 e.preventDefault();
 const pin=$('#adminPin').value.trim();
 try{
   adminPin=pin;
   const data=await api({action:'admin-list',pin});
   $('#adminLogin').classList.add('hidden');$('#adminPanel').classList.remove('hidden');
   const items=data.appointments||[];
   await loadAdmin();
 }catch(err){adminPin='';alert(err.message)}
};
$('#clearAgenda').onclick=async()=>{
  if(!confirm('Tem certeza que deseja limpar toda a agenda? Todos os horários serão liberados.')) return;
  const btn=$('#clearAgenda'); btn.disabled=true; btn.textContent='Limpando...';
  try{
    await api({action:'clear-all',pin:adminPin});
    localStorage.removeItem(LAST_BOOKING_KEY);
    renderLastBooking();
    await loadAdmin();
    alert('Agenda limpa com sucesso.');
  }catch(err){
    alert(err.message||'Não foi possível limpar a agenda.');
  }finally{
    btn.disabled=false; btn.textContent='Limpar agenda';
  }
};
$('#logout').onclick=()=>{adminPin='';$('#adminPanel').classList.add('hidden');$('#adminLogin').classList.remove('hidden');$('#loginForm').reset()};
$$('.modal').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)closeModal('#'+m.id)}));
document.addEventListener('keydown',e=>{
 const modal=$$('.modal.show').at(-1);if(!modal)return;
 if(e.key==='Escape'){closeModal('#'+modal.id);return}
 if(e.key==='Tab'){
   const controls=[...modal.querySelectorAll('button,input,[tabindex="0"]')].filter(x=>!x.disabled&&x.tabIndex>=0&&x.getClientRects().length);
   const first=controls[0],last=controls.at(-1);
   if(e.shiftKey&&(document.activeElement===first||!modal.contains(document.activeElement))){e.preventDefault();last?.focus()}
   else if(!e.shiftKey&&(document.activeElement===last||!modal.contains(document.activeElement))){e.preventDefault();first?.focus()}
 }
});
$('#year').textContent=new Date().getFullYear();render();renderLastBooking();loadPaymentConfig();handlePaymentReturn();
