// Datas disponíveis da temporada, compartilhadas com a interface e seus testes.
function bookingCalendar(year, today) {
  return Array.from({length:31}, (_, index) => {
    const day=index+1;
    const date=`${year}-12-${String(day).padStart(2,'0')}`;
    const weekday=new Date(`${date}T12:00:00`).getDay();
    return {day,date,weekday,available:date>=today&&weekday!==0&&weekday!==1&&day!==25};
  });
}
