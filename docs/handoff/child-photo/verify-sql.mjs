
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const db = new PGlite();
const uuid=n=>n.toString(16).padStart(8,'0')+"-1111-4111-8111-111111111111";
const [family,other,baby,second,owner,parent,outsider] = [1,2,3,4,5,6,7].map(uuid);
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema storage;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
  create table storage.objects(bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon,authenticated,service_role;
  grant select,insert,update,delete on storage.objects to anon,authenticated,service_role;
  create policy any_other_bucket on storage.objects for all to anon,authenticated using (true) with check (true);
  create table public.babies(id uuid primary key, family_id uuid, archived_at timestamptz);
  create table public.family_members(family_id uuid,user_id uuid,role text,primary key (family_id,user_id));
  grant select,update on public.babies,public.family_members to service_role;
  insert into babies values ('${baby}','${family}',null),('${second}','${other}',null);
  insert into family_members values ('${family}','${owner}','owner'),('${family}','${parent}','parent'),('${other}','${outsider}','owner');
`);
await db.exec(await readFile(new URL('./child-photo-migration-candidate.sql',import.meta.url),'utf8'));
async function as(role,fn){await db.exec('set role '+role);try{return await fn()}finally{await db.exec('reset role')}}
const view=(u,f=family,b=baby)=>db.query('select * from public.bebestat_child_photo_view($1,$2,$3)',[u,f,b]).then(x=>x.rows);
const reserve=async (u,f=family,b=baby,g=undefined)=>{
 const gen=g ?? (await view(u,f,b))[0]?.generation ?? "0";
 return db.query('select public.bebestat_child_photo_reserve($1,$2,$3,$4) revision',[u,f,b,gen]).then(x=>x.rows[0].revision);
};
const publish=(r,u=owner)=>db.query('select public.bebestat_child_photo_publish($1,$2,$3,$4)',[u,family,baby,r]);
const clear=async (u=owner,g=undefined)=>{
 const gen=g ?? (await view(u))[0]?.generation ?? "0";
 return db.query('select public.bebestat_child_photo_clear($1,$2,$3,$4)',[u,family,baby,gen]);
};
const expectView=async (u,revision,can_edit)=>{ const rows=await view(u); assert.equal(rows.length,1); assert.equal(rows[0].revision,revision); assert.equal(rows[0].can_edit,can_edit); assert.match(rows[0].generation,/^\d+$/); };
await as('service_role',async()=>{
 await expectView(parent,null,false);
 assert.deepEqual(await view(outsider),[]);
 assert.deepEqual(await view(owner,family,second),[]);
 await assert.rejects(reserve(parent),/PHOTO_FORBIDDEN/);
 await assert.rejects(reserve(outsider),/PHOTO_FORBIDDEN/);
 await assert.rejects(clear(parent),/PHOTO_FORBIDDEN/);
 // An older PUT/DELETE observed an empty profile, then the user cleared
 // before that PUT's encoding finished and before that DELETE made its write.
 const emptyFence=(await view(owner))[0].generation;
 await clear();
 await assert.rejects(reserve(owner,family,baby,emptyFence),/PHOTO_CONFLICT/);
 await assert.rejects(clear(owner,emptyFence),/PHOTO_CONFLICT/);
 const r1=await reserve(owner), r2=await reserve(owner);
 await publish(r1);
 await expectView(parent,r1,false);
 await assert.rejects(publish(r2),/PHOTO_CONFLICT/);
 const oldGeneration=(await view(owner))[0].generation;
 const r3=await reserve(owner);
 await publish(r3);
 await assert.rejects(reserve(owner,family,baby,oldGeneration),/PHOTO_CONFLICT/);
 await assert.rejects(clear(owner,oldGeneration),/PHOTO_CONFLICT/);
 await expectView(parent,r3,false);
 const purges=(await db.query('select * from public.bebestat_child_photo_purge_candidates()')).rows;
 assert(purges.some(x=>x.revision===r1));
 assert(!purges.some(x=>x.revision===r3));
 const r4=await reserve(owner);
 await clear();
 await expectView(parent,null,false);
 await assert.rejects(publish(r4),/PHOTO_CONFLICT/);
 await expectView(parent,null,false);
});
await db.query('delete from family_members where user_id=$1',[parent]);
assert.deepEqual(await as('service_role',()=>view(parent)),[]);
const r5=await as('service_role',()=>reserve(owner));
await as('service_role',()=>publish(r5));
await db.query('update babies set archived_at=now() where id=$1',[baby]);
assert.deepEqual(await as('service_role',()=>view(owner)),[]);
await db.query('update babies set archived_at=null where id=$1',[baby]);
await as('service_role',()=>expectView(owner,null,true));
await db.exec("insert into storage.objects values ('bebestat-child-photos','sample'),('other-bucket','still visible')");
for(const role of ['anon','authenticated']){
 await as(role,async()=>{
  assert.deepEqual((await db.query('select name from storage.objects')).rows,[{name:'still visible'}]);
  await assert.rejects(db.exec("insert into storage.objects values ('bebestat-child-photos','blocked')"),/row-level security/);
  await assert.rejects(view(owner),/permission denied/);
 });
}
console.log("PASS synthetic SQL assertions: same-family read/owner write, no cross-child or cross-family, replacement, clear, stale publish, archive/restore, removed member and restrictive Storage RLS.");
await db.close();

