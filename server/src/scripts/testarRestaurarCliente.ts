// Teste: cadastrar CNPJ de cliente excluído restaura o antigo (caso LP Suspensões, 2026-12-17).
// Uso: DESLIGAR_AGENDADOR=1 DATABASE_URL=file:./teste_restaura.db npx tsx src/scripts/testarRestaurarCliente.ts
import path from 'path'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { and, eq } from 'drizzle-orm'
import { db } from '../db/client.js'
import { users, clientes, funilMensal, empresas } from '../db/schema.js'
import { appRouter } from '../router/index.js'
import { mesReferenciaAtual } from '../lib/dataBr.js'

if (!String(process.env.DATABASE_URL).includes('teste')) throw new Error('Rode só contra uma cópia')
await migrate(db, { migrationsFolder: path.resolve('drizzle') })
let falhas = 0
const ok = (c: unknown, nome: string) => (console.log(`${c ? '✅' : '❌'} ${nome}`), c || falhas++)
const emp = (await db.query.empresas.findFirst({ where: eq(empresas.slug, 'compretec-loja-fisica') }))!
const stamp = Date.now()
const vend = Number((await db.insert(users).values({ empresaId: emp.id, name: 'flavio', username: `rs_${stamp}`, passwordHash: 'x', role: 'vendor' })).lastInsertRowid)
const caller = appRouter.createCaller({ user: { id: vend, username: 'x', name: 'x', role: 'vendor', empresaId: emp.id, superAdmin: false }, empresaId: emp.id } as any)
const cnpj = '50202897000104'
await db.delete(clientes).where(and(eq(clientes.empresaId, emp.id), eq(clientes.cnpj, cnpj)))
const antigo = Number((await db.insert(clientes).values({ empresaId: emp.id, razaoSocial: 'ANTIGO LTDA', cnpj, codigo: `M${stamp}`, cidade: 'Joinville', deletedAt: '2026-09-22 12:11:07', motivoExclusao: 'teste' })).lastInsertRowid)
const r = await caller.clientes.create({ razaoSocial: 'LP SUSPENSOES', cnpj, telefoneWhatsapp: '47999990000' })
ok(r.id === antigo && r.restaurado, 'restaurou o mesmo cadastro')
const c = await db.query.clientes.findFirst({ where: eq(clientes.id, antigo) })
ok(!c!.deletedAt && c!.vendedorAtualId === vend && c!.razaoSocial === 'LP SUSPENSOES' && c!.cidade === 'Joinville' && c!.telefoneWhatsapp === '47999990000', 'dados novos por cima, vazio mantém o antigo, vendedor novo')
ok(await db.query.funilMensal.findFirst({ where: and(eq(funilMensal.clienteId, antigo), eq(funilMensal.mesReferencia, mesReferenciaAtual())) }), 'card do mês criado')
try { await caller.clientes.create({ razaoSocial: 'DE NOVO', cnpj }); ok(false, 'ativo bloqueia') } catch (e) { ok(/Já existe/.test((e as Error).message), `ativo continua bloqueando (${(e as Error).message})`) }
process.exit(falhas ? 1 : 0)
