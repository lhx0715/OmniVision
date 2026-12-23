// Run explicitly against the existing project only. Never called by npm install, build or application startup.
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'

const tables = ['users', 'knowledge_items', 'knowledge_folders', 'knowledge_graphs', 'entities', 'relations',
  'exploration_sessions', 'exploration_nodes', 'exploration_edges', 'exploration_steps', 'search_cache', 'final_card_cache']
const expected = ['knowledge_items.sources_json', 'entities.card_ids', 'entities.has_legacy', 'relations.card_ids',
  'relations.has_legacy', 'topic_watches.id', 'topic_watches.user_id', 'topic_watches.topic', 'topic_watches.state',
  'topic_watches.paused', 'topic_watches.next_check', 'topic_watches.revision']
const apply = process.argv[2] === '--apply'
const connectionString = process.env.DATABASE_URL
if (!connectionString || process.argv.length !== 3 || !['--check','--apply'].includes(process.argv[2])) {
  console.error('请在环境中指定 DATABASE_URL，并显式选择 --check 或 --apply。')
  process.exit(1)
}
const client = new Client({connectionString, connectionTimeoutMillis:15000, application_name:'OmniVision upgrade'})
const query = client.query.bind(client)
const ident = name => '"' + name.replaceAll('"','""') + '"'
async function inspect() {
  const {rows} = await query(`SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema='public' AND table_name=ANY($1::text[]) ORDER BY ordinal_position`, [[...tables,'topic_watches']])
  const columns = new Map()
  for(const row of rows){
    const names=columns.get(row.table_name)??[]
    names.push(row.column_name)
    columns.set(row.table_name,names)
  }
  for(const table of tables)if(!columns.has(table))throw new Error('missing table '+table)
  return columns
}
function upToDate(columns) {
  return expected.every(key=>{
    const [table,column]=key.split('.')
    return columns.get(table)?.includes(column)
  })
}

async function upgrade(){
  const sql=await readFile(new URL('../prisma/upgrade-workspace.sql',import.meta.url),'utf8')
  const body=sql.match(/^BEGIN;\s*([\s\S]+)\s*COMMIT;\s*$/m)?.[1]
  if(!body)throw new Error('unexpected SQL file')
  await client.connect()
  await query(apply?'BEGIN ISOLATION LEVEL REPEATABLE READ':'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  await query("SET LOCAL search_path TO public")
  await query("SET LOCAL lock_timeout = '5s'")
  await query("SET LOCAL statement_timeout = '60s'")
  const previous=await inspect()
  const ready=upToDate(previous)
  console.log('已识别原库结构，工作区字段'+(ready?'已齐全。':'需要升级。'))
  if(!apply||ready){
    await query('ROLLBACK')
    return
  }
  const snapshot='ov_before_'+new Date().toISOString().replace(/[^0-9]/g,'').slice(0,14)+'_'+randomUUID().slice(0,8)
  // Prevent writes during the copy. A busy database aborts the transaction instead of waiting indefinitely.
  const names=[...previous.keys()].sort()
  await query('LOCK TABLE '+names.map(ident).join(',')+' IN SHARE ROW EXCLUSIVE MODE')
  await query('CREATE SCHEMA '+ident(snapshot))
  await query('REVOKE ALL ON SCHEMA '+ident(snapshot)+' FROM PUBLIC')
  for(const table of names){
    const target=ident(snapshot)+'.'+ident(table)
    await query('CREATE TABLE '+target+' AS TABLE public.'+ident(table))
    await query('REVOKE ALL ON '+target+' FROM PUBLIC')
  }
  await query(body)
  if(!upToDate(await inspect()))throw new Error('upgrade incomplete')
  for(const [table,fields] of previous){
    const columns=fields.map(ident).join(',')
    const old='SELECT '+columns+' FROM '+ident(snapshot)+'.'+ident(table)
    const current='SELECT '+columns+' FROM public.'+ident(table)
    const result=await query('SELECT EXISTS(('+old+' EXCEPT ALL '+current+') UNION ALL ('+current+' EXCEPT ALL '+old+')) AS changed')
    if(result.rows[0].changed)throw new Error('original data differs')
  }
  await query('COMMIT')
  console.log('已完成增量升级并逐行核对 '+names.length+' 张表。原始数据副本保留在私有 schema '+snapshot)
}

try { await upgrade() }
catch(e) {
  await query('ROLLBACK').catch(()=>{})
  console.error('数据库升级未确认成功，请核对数据库状态。错误代码 '+(e.code||'SCHEMA_OR_VERIFICATION'))
  process.exitCode=1
} finally { await client.end().catch(()=>{}) }
