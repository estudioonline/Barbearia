const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const context=vm.createContext({});
vm.runInContext(fs.readFileSync(require.resolve('../calendar.js'),'utf8'),context);
test('December calendar preserves weekdays and closed days',()=>{
  const days=context.bookingCalendar(2026,'2026-11-27');
  assert.equal(days.length,31);
  assert.equal(days[0].weekday,2);
  assert.equal(days[0].available,true);
  assert.equal(days[5].available,false); // Sunday
  assert.equal(days[6].available,false); // Monday
  assert.equal(days[24].available,false); // Christmas
  assert.equal(days[30].date,'2026-12-31');
});
test('past dates are disabled and today remains selectable when open',()=>{
  const days=context.bookingCalendar(2026,'2026-12-10');
  assert.equal(days[8].available,false);
  assert.equal(days[9].available,true);
});
