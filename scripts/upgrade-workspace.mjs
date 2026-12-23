// Explicit upgrade only. Never called by install, build or application startup.
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'

const tables = ['users', 'knowledge_items', 'knowledge_folders', 'knowledge_graphs', 'entities', 'relations',
  'exploration_sessions', 'exploration_nodes', 'exploration_edges', 'exploration_steps', 'search_cache', 'final_card_cache']
const extensions = {
  'knowledge_items.sources_json': ['text', ["'[]'::text"]],
  'entities.card_ids': ['_text', ['ARRAY[]::text[]', "'{}'::text[]"]],
  'relations.card_ids': ['_text', ['ARRAY[]::text[]', "'{}'::text[]"]],
  'entities.has_legacy': ['bool', ['true']],
  'relations.has_legacy': ['bool', ['true']],
  'topic_watches.id': ['text'],
  'topic_watches.user_id': ['text'],
  'topic_watches.topic': ['text'],
  'topic_watches.state': ['text'],
  'topic_watches.paused': ['bool', ['false']],
  'topic_watches.next_check': ['timestamp'],
  'topic_watches.revision': ['int4', ['0']]
}
const apply = process.argv[2] === '--apply'
const connectionString = process.env.DATABASE_URL
if (!connectionString || process.argv.length !== 3 || !['--check', '--apply'].includes(process.argv[2])) {
  console.error('请在环境中指定 DATABASE_URL，并显式选择 --check 或 --apply。')
  process.exit(1)
}
const client = new Client({ connectionString, connectionTimeoutMillis: 15000, application_name: 'OmniVision upgrade' })
const query = client.query.bind(client)
const ident = name => '"' + name.replaceAll('"', '""') + '"'

async function inspect() {
  const { rows } = await query(`SELECT table_name, column_name, udt_schema, udt_name, is_nullable, column_default
    FROM information_schema.columns WHERE table_schema='public' AND table_name=ANY($1::text[])
    ORDER BY ordinal_position`, [[...tables, 'topic_watches']])
  const columns = new Map()
  for (const row of rows) {
    const names = columns.get(row.table_name) ?? []
    names.push(row.column_name)
    columns.set(row.table_name, names)
    const spec = extensions[row.table_name + '.' + row.column_name]
    if (!spec) continue
    // Prisma-created list columns may be nullable even when the default is an empty array.
    if (row.udt_schema !== 'pg_catalog' || row.udt_name !== spec[0] ||
        (spec[0] !== '_text' && row.is_nullable !== 'NO') ||
        (spec[1] && !spec[1].includes(row.column_default))) throw new Error('unexpected column definition')
  }
  for (const table of tables) if (!columns.has(table)) throw new Error('missing table ' + table)
  return columns
}

async function upToDate(columns, expectedIndexes) {
  for (const key of Object.keys(extensions)) {
    const [table, column] = key.split('.')
    if (!columns.get(table)?.includes(column)) return false
  }
  const { rows } = await query(`SELECT t.relname AS name, i.indisunique AS is_unique, i.indisprimary AS pk,
      array_to_string(ARRAY(SELECT pg_get_indexdef(i.indexrelid, k, true)
        FROM generate_series(1, i.indnkeyatts) k), ',') AS fields
    FROM pg_index i JOIN pg_class t ON t.oid=i.indrelid
    WHERE t.relnamespace='public'::regnamespace AND t.relname=ANY($1::text[])
      AND i.indisvalid AND i.indisready AND i.indpred IS NULL AND i.indexprs IS NULL`, [[...columns.keys()]])
  if (!rows.some(row => row.name === 'topic_watches' && row.pk && row.fields === 'id')) {
    throw new Error('incompatible subscription table')
  }
  if (!expectedIndexes.every(([, unique, table, fields]) => rows.some(row =>
    row.name === table && row.fields === fields.replaceAll(' ', '') && row.is_unique === Boolean(unique)))) return false

  const { rows: [access] } = await query(`SELECT relrowsecurity AND NOT EXISTS (
    SELECT 1 FROM aclexplode(COALESCE(relacl, acldefault('r', relowner))) acl
    WHERE acl.grantee=0 OR acl.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated'))
  ) AS restricted FROM pg_class WHERE oid='public.topic_watches'::regclass`)
  return access.restricted
}

async function upgrade() {
  const sql = await readFile(new URL('../prisma/upgrade-workspace.sql', import.meta.url), 'utf8')
  const body = sql.match(/^BEGIN;\s*([\s\S]+)\s*COMMIT;\s*$/m)?.[1]
  const indexes = [...sql.matchAll(/^CREATE (UNIQUE )?INDEX IF NOT EXISTS \w+ ON (\w+)\(([\w, ]+)\);$/gm)]
  if (!body || indexes.length !== 8) throw new Error('unexpected SQL file')
  await client.connect()
  // READ COMMITTED takes a fresh snapshot after waiting for writers, before copying the locked tables.
  await query(apply ? 'BEGIN ISOLATION LEVEL READ COMMITTED' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  await query("SET LOCAL search_path TO public")
  await query("SET LOCAL lock_timeout = '5s'")
  await query("SET LOCAL statement_timeout = '60s'")
  await query("SET LOCAL row_security = off")
  if (apply) await query('SELECT pg_advisory_xact_lock(1331056197, 1)')
  const initial = await inspect()
  const ready = await upToDate(initial, indexes)
  console.log('已识别原库结构，工作区字段、索引与订阅权限' + (ready ? '已齐全。' : '需要升级。'))
  if (!apply || ready) {
    await query('ROLLBACK')
    return
  }
  const snapshot = 'ov_before_' + new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14) + '_' + randomUUID().slice(0, 8)
  const names = [...initial.keys()].sort()
  await query('LOCK TABLE ' + names.map(ident).join(',') + ' IN SHARE ROW EXCLUSIVE MODE')
  const previous = await inspect()
  if (previous.size !== names.length) throw new Error('schema changed while locking')
  await query('CREATE SCHEMA ' + ident(snapshot))
  await query('REVOKE ALL ON SCHEMA ' + ident(snapshot) + ' FROM PUBLIC')
  // Hosted databases may grant default privileges to additional roles.
  const { rows: grants } = await query(`SELECT DISTINCT pg_get_userbyid(grantee) AS role
    FROM pg_namespace, LATERAL aclexplode(nspacl)
    WHERE nspname=$1 AND grantee NOT IN (0, nspowner)`, [snapshot])
  for (const { role } of grants) await query('REVOKE ALL ON SCHEMA ' + ident(snapshot) + ' FROM ' + ident(role))
  for (const table of names) {
    const target = ident(snapshot) + '.' + ident(table)
    await query('CREATE TABLE ' + target + ' AS TABLE public.' + ident(table))
    await query('REVOKE ALL ON ' + target + ' FROM PUBLIC')
  }
  const { rows: tableGrants } = await query(`SELECT DISTINCT pg_get_userbyid(grantee) AS role
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace, LATERAL aclexplode(c.relacl)
    WHERE n.nspname=$1 AND grantee NOT IN (0, c.relowner)`, [snapshot])
  for (const { role } of tableGrants) {
    await query('REVOKE ALL ON ALL TABLES IN SCHEMA ' + ident(snapshot) + ' FROM ' + ident(role))
  }
  await query(body)
  if (!await upToDate(await inspect(), indexes)) throw new Error('upgrade incomplete')
  for (const [table, fields] of previous) {
    const columns = fields.map(ident).join(',')
    const old = 'SELECT ' + columns + ' FROM ' + ident(snapshot) + '.' + ident(table)
    const current = 'SELECT ' + columns + ' FROM public.' + ident(table)
    const result = await query('SELECT EXISTS((' + old + ' EXCEPT ALL ' + current + ') UNION ALL (' + current + ' EXCEPT ALL ' + old + ')) AS changed')
    if (result.rows[0].changed) throw new Error('original data differs')
  }
  await query('COMMIT')
  console.log('已完成增量升级并逐行核对 ' + names.length + ' 张表。原始数据副本保留在私有 schema ' + snapshot)
}

try { await upgrade() }
catch (e) {
  await query('ROLLBACK').catch(() => {})
  console.error('数据库升级未确认成功，请核对数据库状态。错误代码 ' + (e.code || 'SCHEMA_OR_VERIFICATION'))
  process.exitCode = 1
} finally { await client.end().catch(() => {}) }
