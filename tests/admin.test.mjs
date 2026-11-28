import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {onRequestPost} from '../functions/api.js';

function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('../cloudflare/schema.sql',import.meta.url),'utf8'));
 const DB={prepare(sql){const statement=db.prepare(sql);let args=[];return {
   bind(...values){args=values;return this;},async first(){return statement.get(...args);},
   async all(){return {results:statement.all(...args)};},
   async run(){const result=statement.run(...args);return {meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}};}
 };}};
 const insert=(name,status='agendado',date='2026-12-03',time=480)=>Number(db.prepare("INSERT INTO appointments (service_id,appointment_date,start_minute,duration_minutes,customer_name,phone,status,price,deposit_amount) VALUES ('nevou',?,?,300,?,'11999999999',?,100,0)").run(date,time,name,status).lastInsertRowid);
 const post=body=>onRequestPost({env:{ADMIN_PIN:'test-pin',DB},request:new Request('https://test/api',{method:'POST',body:JSON.stringify({pin:'test-pin',...body})})});
 return {db,post,insert};
}
const edit={action:'admin-edit',name:'Nome corrigido',phone:'(11) 98888-7777',service:'luzes',date:'2026-12-03',time:'13:00'};
test('individual edit and delete require the admin PIN',async()=>{
 const f=fixture();const id=f.insert('Original');
 for(const action of ['admin-edit','admin-delete'])assert.equal((await f.post({...edit,id,action,pin:'wrong'})).status,401);
 assert.equal(f.db.prepare('SELECT COUNT(*) AS qty FROM appointments').get().qty,1);
});
test('edit updates one booking and preserves its status',async()=>{
 const f=fixture(),id=f.insert('Original','concluido'),other=f.insert('Outro');
 assert.equal((await f.post({...edit,id})).status,200);
 const row=f.db.prepare('SELECT * FROM appointments WHERE id=?').get(id);
 assert.equal(row.customer_name,'Nome corrigido');assert.equal(row.phone,'11988887777');
 assert.equal(row.service_id,'luzes');assert.equal(row.price,80);assert.equal(row.start_minute,780);
 assert.equal(row.status,'concluido');
 assert.equal(f.db.prepare('SELECT customer_name FROM appointments WHERE id=?').get(other).customer_name,'Outro');
});
test('editing in the same full slot excludes the edited booking from capacity',async()=>{
 const f=fixture(),id=f.insert('Original');f.insert('Outro');
 assert.equal((await f.post({...edit,id,time:'08:00'})).status,200);
});
test('moving an active booking into a full slot is rejected atomically',async()=>{
 const f=fixture(),id=f.insert('Original');f.insert('Outro A','agendado','2026-12-03',780);f.insert('Outro B','agendado','2026-12-03',780);
 assert.equal((await f.post({...edit,id})).status,409);
 assert.equal(f.db.prepare('SELECT start_minute FROM appointments WHERE id=?').get(id).start_minute,480);
});
test('delete removes only the requested record, including completed or cancelled records',async()=>{
 for(const status of ['agendado','concluido','cancelado']){
 const f=fixture(),id=f.insert('Excluir',status),other=f.insert('Manter');
 assert.equal((await f.post({action:'admin-delete',id})).status,200);
 assert.equal(f.db.prepare('SELECT COUNT(*) AS qty FROM appointments').get().qty,1);
 assert.ok(f.db.prepare('SELECT id FROM appointments WHERE id=?').get(other));
 assert.equal((await f.post({action:'admin-delete',id})).status,404);
 }
});
test('invalid edits and service changes with payment history are rejected',async()=>{
 const f=fixture(),id=f.insert('Original');
 for(const values of [{name:'A'},{phone:'123'},{date:'2026-02-31'},{date:'2026-12-06'},{time:'09:00'}]){
 assert.equal((await f.post({...edit,id,...values})).status,400);
 }
 f.db.prepare("UPDATE appointments SET deposit_status='paid',deposit_amount=50 WHERE id=?").run(id);
 assert.equal((await f.post({...edit,id})).status,409);
 assert.equal((await f.post({...edit,id,service:'nevou'})).status,200);
 assert.equal(f.db.prepare('SELECT deposit_amount FROM appointments WHERE id=?').get(id).deposit_amount,50);
});
