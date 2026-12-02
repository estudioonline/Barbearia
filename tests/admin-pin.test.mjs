import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {onRequestPost} from '../functions/api.js';
import {assertAdmin, LOCK_MS} from '../lib/admin-guard.js';

function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('../cloudflare/schema.sql',import.meta.url),'utf8'));
 const DB={prepare(sql){const statement=db.prepare(sql);let args=[];return {
   bind(...values){args=values;return this;},async first(){return statement.get(...args)??null;},
   async all(){return {results:statement.all(...args)};},
   async run(){const result=statement.run(...args);return {meta:{changes:Number(result.changes)}};}
 };}};
 const env={ADMIN_PIN:'12345678',DB};
 const request=ip=>new Request('https://test/api',{method:'POST',headers:{'CF-Connecting-IP':ip}});
 const post=async(ip,pin)=>(await onRequestPost({env,request:new Request('https://test/api',{method:'POST',headers:{'CF-Connecting-IP':ip},body:JSON.stringify({action:'admin-list',pin})})})).status;
 return {DB,env,request,post};
}

test('five wrong PINs lock that IP, even for the right PIN',async()=>{
 const f=fixture();
 for(let i=0;i<5;i++)assert.equal(await f.post('2.2.2.2','0000'),401);
 assert.equal(await f.post('2.2.2.2','12345678'),429);
 assert.equal(await f.post('3.3.3.3','12345678'),200);
});

test('the right PIN resets the IP counter',async()=>{
 const f=fixture();
 for(let i=0;i<4;i++)await f.post('4.4.4.4','x');
 assert.equal(await f.post('4.4.4.4','12345678'),200);
 assert.equal(await f.post('4.4.4.4','x'),401);
 assert.equal(await f.post('4.4.4.4','12345678'),200);
});

test('twenty wrong PINs from many IPs lock the area for everyone, then it reopens',async()=>{
 const f=fixture();
 for(let i=0;i<20;i++)await f.post('9.9.9.'+i,'y');
 assert.equal(await f.post('5.5.5.5','12345678'),429);
 await assertAdmin({db:f.DB,env:f.env,request:f.request('5.5.5.5'),pin:'12345678',now:Date.now()+LOCK_MS+1000});
});
