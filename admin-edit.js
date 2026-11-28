let appointmentAction=null;
let appointmentActionBusy=false;

function closeAppointmentAction(){
 if(!appointmentActionBusy)closeModal('#appointmentActionModal');
}

function openAppointmentAction(appointment,mode){
 if(!appointment||appointmentActionBusy)return;
 appointmentAction={appointment,mode,date:appointment.appointment_date,service:appointment.service_id,time:fromMinutes(appointment.start_minute)};
 $('#appointmentActionError').classList.add('hidden');
 $('#appointmentActionReference').textContent=`RESERVA #${String(appointment.id).padStart(6,'0')}`;
 $('#appointmentActionTitle').textContent=mode==='delete'?'Apagar agendamento?':'Editar agendamento';
 $('#appointmentEditForm').classList.toggle('hidden',mode!=='edit');
 $('#appointmentDeletePanel').classList.toggle('hidden',mode!=='delete');
 $('#closeAppointmentAction').setAttribute('aria-label',mode==='delete'?'Fechar confirmação':'Fechar edição');
 if(mode==='delete'){
   const service=services.find(s=>s.id===appointment.service_id);
   $('#appointmentDeleteSummary').innerHTML=`<strong>${esc(appointment.customer_name)}</strong><br>${esc(service?.name||appointment.service_id)}<br>${fmtDate(appointment.appointment_date)} às ${fromMinutes(appointment.start_minute)}`;
 }else{
   $('#editName').value=appointment.customer_name;
   $('#editPhone').value=appointment.phone;
   const hasPayment=appointment.deposit_status&&appointment.deposit_status!=='none';
   $('#editPaymentHint').classList.toggle('hidden',!hasPayment);
   $('#editServiceOptions').innerHTML=services.map(s=>`<button type="button" data-edit-service="${s.id}" aria-pressed="${s.id===appointment.service_id}" ${hasPayment&&s.id!==appointment.service_id?'disabled':''}><strong>${s.name}</strong><span>${money(s.price)}</span></button>`).join('');
   $$('[data-edit-service]').forEach(button=>button.onclick=()=>{
     appointmentAction.service=button.dataset.editService;
     $$('[data-edit-service]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
   });
   $('#editTimeOptions').innerHTML=['08:00','13:00'].map(time=>`<button type="button" data-edit-time="${time}" aria-pressed="${time===appointmentAction.time}"><strong>${time}</strong></button>`).join('');
   $$('[data-edit-time]').forEach(button=>button.onclick=()=>{
     appointmentAction.time=button.dataset.editTime;
     $$('[data-edit-time]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
   });
   const year=Number(appointment.appointment_date.slice(0,4));
   const days=bookingCalendar(year,'0000-01-01');
   $('#editCalendarMonth').textContent=`Dezembro ${year}`;
   $('#editDateLabel').textContent=new Date(appointmentAction.date+'T12:00:00').toLocaleDateString('pt-BR');
   $('#editDatePicker').open=false;
   $('#editCalendarDays').innerHTML='<span aria-hidden="true"></span>'.repeat(days[0].weekday)+days.map(day=>`<button type="button" class="calendar-day" data-edit-date="${day.date}" aria-label="${new Date(day.date+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}" aria-pressed="${day.date===appointmentAction.date}" ${day.available||day.date===appointmentAction.date?'':'disabled'}>${day.day}</button>`).join('');
   $$('[data-edit-date]').forEach(button=>button.onclick=()=>{
     appointmentAction.date=button.dataset.editDate;
     $$('[data-edit-date]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
     $('#editDateLabel').textContent=new Date(appointmentAction.date+'T12:00:00').toLocaleDateString('pt-BR');
     $('#editDatePicker').open=false;
   });
 }
 openModal('#appointmentActionModal');
 $('#appointmentActionModal .modal-card').scrollTop=0;
}

async function saveAppointmentAction(){
 if(!appointmentAction||appointmentActionBusy)return;
 const {appointment,mode}=appointmentAction;
 const button=mode==='edit'?$('#saveAppointment'):$('#confirmDeleteAppointment');
 const originalText=button.textContent;
 appointmentActionBusy=true;button.disabled=true;button.textContent=mode==='edit'?'Salvando...':'Apagando...';
 $('#appointmentActionError').classList.add('hidden');
 try{
   const changes=mode==='edit'?{name:$('#editName').value.trim(),phone:$('#editPhone').value,service:appointmentAction.service,date:appointmentAction.date,time:appointmentAction.time}:{};
   await api({action:mode==='edit'?'admin-edit':'admin-delete',pin:adminPin,id:appointment.id,...changes});
   const last=getLastBooking();
   if(last&&String(last.id)===String(appointment.id)){
     if(mode==='delete'){try{localStorage.removeItem(LAST_BOOKING_KEY)}catch{}}
     else{
       const service=services.find(s=>s.id===changes.service);
       saveLastBooking({...last,name:changes.name,phone:changes.phone,date:changes.date,time:changes.time,service:service.name,total:service.id===appointment.service_id?Number(appointment.price??service.price):service.price});
     }
     renderLastBooking();
   }
   closeModal('#appointmentActionModal');
   await loadAdmin();
   $('#adminNotice').textContent=mode==='edit'?'Agendamento atualizado.':'Agendamento apagado.';
 }catch(err){
   $('#appointmentActionError').textContent=err.message;
   $('#appointmentActionError').classList.remove('hidden');
   $('#appointmentActionModal .modal-card').scrollTop=0;
 }finally{appointmentActionBusy=false;button.disabled=false;button.textContent=originalText}
}

// Os controles são associados depois que o HTML e app.js estiverem carregados.
document.addEventListener('DOMContentLoaded',()=>{
 document.querySelector('#closeAppointmentAction').onclick=closeAppointmentAction;
 document.querySelectorAll('[data-dismiss-action]').forEach(button=>button.onclick=closeAppointmentAction);
 document.querySelector('#appointmentEditForm').onsubmit=e=>{e.preventDefault();saveAppointmentAction()};
 document.querySelector('#confirmDeleteAppointment').onclick=saveAppointmentAction;
});
