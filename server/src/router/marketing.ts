// Marketing: Arquivos/Mídia — biblioteca de pastas/arquivos por empresa.
// Ver/listar/baixar é liberado pra QUALQUER usuário autenticado (admin ou
// vendedor), sem precisar de permissão concedida em Permissões — pedido do
// João, 2026-09-05: "disponibilizar pra todos os usuários, de acordo com a
// empresa". O "de acordo com a empresa" já é automático: todo endpoint aqui
// filtra por ctx.empresaId, então cada usuário só vê o que é da própria
// empresa, nunca de outra. Criar pasta/subir arquivo/excluir continua
// admin-only de verdade (pedido do João, 2026-09-04) — isso não mudou.
//
// Controle de acesso por pasta (2026-09-11, pedido do João: "quero
// controlar pra quem de fato vai ter acesso a esse conteúdo, com todos os
// usuários") — cada pasta pode ter uma lista de usuários específicos que
// podem vê-la (e o que tem dentro); sem lista = aberta pra todo mundo da
// empresa, igual sempre foi. Ver assertPodeVerPasta abaixo.
import { z } from 'zod'
import { and, eq, isNull, inArray } from 'drizzle-orm'
import { router, adminProcedure, protectedProcedure } from './_base.js'
import { db } from '../db/client.js'
import { marketingPastas, marketingArquivos, marketingArquivoDownloads, marketingPastaAcessos, solicitacoesDesign, googleDriveConexao, googleDriveEmpresas } from '../db/schema.js'
import { marcarArquivoPendente, marcarPastaPendente } from '../lib/googleDriveSync.js'
import { linkPasta } from '../lib/googleDrive.js'
import path from 'path'
import { criarTokenDownload } from '../lib/marketingDownload.js'

// Sem nenhuma linha em marketingPastaAcessos pra essa pasta = aberta pra
// todo mundo da empresa (comportamento de sempre — pastas já existentes
// não mudam quando esse controle foi criado, 2026-09-11). Com 1+ linha, só
// quem está listado enxerga; superAdmin sempre passa, igual no resto do
// sistema. Usado tanto pra listar (pasta/arquivos) quanto pra gerenciar
// (renomear/excluir/editar acesso) — se você não pode ver, também não
// pode mexer.
// Exportada — reaproveitada por design.ts (ver `definirPastaFinal`) pra
// checar se o admin que está vinculando um pedido de arte a uma pasta
// também pode enxergar essa pasta (mesma regra de sempre: pasta restrita
// só deixa quem está na lista, superAdmin sempre passa).
export async function assertPodeVerPasta(userId: number, superAdmin: boolean, pastaId: number) {
  if (superAdmin) return
  const acessos = await db.query.marketingPastaAcessos.findMany({ where: eq(marketingPastaAcessos.pastaId, pastaId) })
  if (acessos.length === 0) return
  if (!acessos.some((a) => a.userId === userId)) {
    throw new Error('Você não tem acesso a essa pasta')
  }
}

export const marketingRouter = router({
  // pastaId ausente = raiz da empresa (a raiz nunca é restrita — só
  // subpastas podem ter controle de acesso).
  listarPastas: protectedProcedure
    .input(z.object({ pastaId: z.number().optional() }))
    .query(async ({ ctx, input }) => {
      if (input.pastaId) await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, input.pastaId)

      const pastas = await db.query.marketingPastas.findMany({
        where: input.pastaId
          ? and(eq(marketingPastas.empresaId, ctx.empresaId), eq(marketingPastas.pastaPaiId, input.pastaId))
          : and(eq(marketingPastas.empresaId, ctx.empresaId), isNull(marketingPastas.pastaPaiId)),
        orderBy: (p, { asc }) => [asc(p.nome)],
      })
      if (pastas.length === 0) return []

      const acessos = await db.query.marketingPastaAcessos.findMany({
        where: inArray(marketingPastaAcessos.pastaId, pastas.map((p) => p.id)),
      })
      const usuariosPorPasta = new Map<number, number[]>()
      for (const a of acessos) usuariosPorPasta.set(a.pastaId, [...(usuariosPorPasta.get(a.pastaId) ?? []), a.userId])

      return pastas
        .map((p) => ({ ...p, restrita: (usuariosPorPasta.get(p.id)?.length ?? 0) > 0 }))
        .filter((p) => ctx.user.superAdmin || !p.restrita || usuariosPorPasta.get(p.id)!.includes(ctx.user.id))
    }),

  // Trilha (breadcrumb) até a raiz — pra mostrar "Marketing > Campanha 2026 > Fotos".
  caminhoPasta: protectedProcedure.input(z.object({ pastaId: z.number() })).query(async ({ ctx, input }) => {
    const trilha: { id: number; nome: string }[] = []
    let atualId: number | null = input.pastaId
    while (atualId) {
      const linhas: { id: number; nome: string; pastaPaiId: number | null }[] = await db
        .select({ id: marketingPastas.id, nome: marketingPastas.nome, pastaPaiId: marketingPastas.pastaPaiId })
        .from(marketingPastas)
        .where(and(eq(marketingPastas.id, atualId), eq(marketingPastas.empresaId, ctx.empresaId)))
        .limit(1)
      const pasta: { id: number; nome: string; pastaPaiId: number | null } | undefined = linhas[0]
      if (!pasta) break
      trilha.unshift({ id: pasta.id, nome: pasta.nome })
      atualId = pasta.pastaPaiId
    }
    return trilha
  }),

  // Todas as pastas da empresa, achatadas (não em árvore) com o caminho
  // completo já montado ("Campanhas 2026 / Setembro") — alimenta o
  // seletor de pasta usado em Solicitar Arte → Aprovações ("em qual pasta
  // ficou o arquivo pronto", ver design.ts `definirPastaFinal`). Respeita
  // o mesmo controle de acesso por pasta de `listarPastas` — o admin não
  // vê (e não consegue escolher) uma pasta restrita que ele mesmo não tem
  // acesso. adminProcedure porque só quem aprova pedido de arte usa isso.
  listarTodasPastas: adminProcedure.query(async ({ ctx }) => {
    const todas = await db.query.marketingPastas.findMany({
      where: eq(marketingPastas.empresaId, ctx.empresaId),
      orderBy: (p, { asc }) => [asc(p.nome)],
    })
    if (todas.length === 0) return []

    const acessos = await db.query.marketingPastaAcessos.findMany({
      where: inArray(marketingPastaAcessos.pastaId, todas.map((p) => p.id)),
    })
    const usuariosPorPasta = new Map<number, number[]>()
    for (const a of acessos) usuariosPorPasta.set(a.pastaId, [...(usuariosPorPasta.get(a.pastaId) ?? []), a.userId])

    const porId = new Map(todas.map((p) => [p.id, p]))
    function caminhoDe(p: (typeof todas)[number]): string {
      const partes = [p.nome]
      let atual = p.pastaPaiId
      while (atual) {
        const pai = porId.get(atual)
        if (!pai) break
        partes.unshift(pai.nome)
        atual = pai.pastaPaiId
      }
      return partes.join(' / ')
    }

    return todas
      .filter((p) => {
        const lista = usuariosPorPasta.get(p.id)
        return ctx.user.superAdmin || !lista?.length || lista.includes(ctx.user.id)
      })
      .map((p) => ({ id: p.id, nome: p.nome, caminho: caminhoDe(p) }))
      .sort((a, b) => a.caminho.localeCompare(b.caminho, 'pt-BR'))
  }),

  // Busca por nome (pedido do João, 2026-12-14: "barra de pesquisa em
  // arquivos/midia para poder pesquisar as pastas e fotos"). Procura em
  // TODAS as pastas da empresa, não só na aberta. Ignora acento e
  // maiúscula. Respeita o acesso por pasta: pasta restrita esconde também
  // tudo que está dentro dela (subpastas e arquivos), igual a navegar.
  buscar: protectedProcedure.input(z.object({ texto: z.string().min(1).max(100) })).query(async ({ ctx, input }) => {
    const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const termos = norm(input.texto).split(/\s+/).filter(Boolean)
    if (termos.length === 0) return { pastas: [], arquivos: [], maisResultados: false }
    const casa = (nome: string) => {
      const n = norm(nome)
      return termos.every((t) => n.includes(t))
    }

    const todas = await db.query.marketingPastas.findMany({ where: eq(marketingPastas.empresaId, ctx.empresaId) })
    const porId = new Map(todas.map((p) => [p.id, p]))
    const acessos = todas.length
      ? await db.query.marketingPastaAcessos.findMany({ where: inArray(marketingPastaAcessos.pastaId, todas.map((p) => p.id)) })
      : []
    const usuariosPorPasta = new Map<number, number[]>()
    for (const a of acessos) usuariosPorPasta.set(a.pastaId, [...(usuariosPorPasta.get(a.pastaId) ?? []), a.userId])

    // Pasta visível = ela e todas acima dela liberadas pra esse usuário.
    const visivelCache = new Map<number, boolean>()
    function visivel(id: number): boolean {
      if (ctx.user.superAdmin) return true
      const c = visivelCache.get(id)
      if (c !== undefined) return c
      const p = porId.get(id)
      let ok = !!p
      if (p) {
        const lista = usuariosPorPasta.get(id)
        if (lista?.length && !lista.includes(ctx.user.id)) ok = false
        else if (p.pastaPaiId) ok = visivel(p.pastaPaiId)
      }
      visivelCache.set(id, ok)
      return ok
    }
    function caminhoDe(id: number | null): string {
      const partes: string[] = []
      let atual = id
      while (atual) {
        const p = porId.get(atual)
        if (!p) break
        partes.unshift(p.nome)
        atual = p.pastaPaiId
      }
      return partes.length ? partes.join(' / ') : 'Raiz'
    }

    const LIMITE = 60
    const pastasAchadas = todas
      .filter((p) => casa(p.nome) && visivel(p.id))
      .map((p) => ({ id: p.id, nome: p.nome, caminho: caminhoDe(p.pastaPaiId), restrita: (usuariosPorPasta.get(p.id)?.length ?? 0) > 0 }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))

    const arquivosEmpresa = await db.query.marketingArquivos.findMany({
      where: eq(marketingArquivos.empresaId, ctx.empresaId),
      columns: { id: true, nomeOriginal: true, nomeArmazenado: true, tipoArquivo: true, pastaId: true, somenteVisualizacao: true, tamanhoBytes: true },
      orderBy: (a, { desc }) => [desc(a.createdAt)],
    })
    const souAdmin = ctx.user.role === 'admin' || ctx.user.superAdmin
    const arquivosAchados = arquivosEmpresa
      .filter((a) => casa(a.nomeOriginal) && (a.pastaId == null || visivel(a.pastaId)))
      .map((a) => ({
        ...a,
        // mesma proteção de listarArquivos: "somente visualização" não entrega o nome em disco
        nomeArmazenado: !souAdmin && a.somenteVisualizacao ? null : a.nomeArmazenado,
        caminho: caminhoDe(a.pastaId),
      }))

    return {
      pastas: pastasAchadas.slice(0, LIMITE),
      arquivos: arquivosAchados.slice(0, LIMITE),
      maisResultados: pastasAchadas.length > LIMITE || arquivosAchados.length > LIMITE,
    }
  }),

  criarPasta: adminProcedure
    .input(z.object({ nome: z.string().min(1), pastaPaiId: z.number().optional() }))
    .mutation(async ({ ctx, input }) => {
      if (input.pastaPaiId) await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, input.pastaPaiId)
      const result = await db.insert(marketingPastas).values({
        empresaId: ctx.empresaId,
        nome: input.nome,
        pastaPaiId: input.pastaPaiId ?? null,
        criadoPor: ctx.user.id,
      })
      return db.query.marketingPastas.findFirst({ where: eq(marketingPastas.id, Number(result.lastInsertRowid)) })
    }),

  // Encontra (ou cria) a sequência de pastas de um caminho, nível por nível
  // — usada pelo upload de PASTA inteira (o front manda o
  // webkitRelativePath de cada arquivo quebrado em segmentos, uma vez por
  // subpasta única). Reaproveita a pasta já existente com o mesmo nome no
  // mesmo nível em vez de duplicar — subir a mesma pasta de novo cai dentro
  // do que já tinha, não cria "Fotos (2)". Pedido do João, 2026-09-04.
  garantirCaminhoPasta: adminProcedure
    .input(z.object({ caminho: z.array(z.string().min(1)).min(1).max(20), pastaPaiId: z.number().optional() }))
    .mutation(async ({ ctx, input }) => {
      let paiId: number | null = input.pastaPaiId ?? null
      for (const nome of input.caminho) {
        const existente = await db.query.marketingPastas.findFirst({
          where: paiId
            ? and(eq(marketingPastas.empresaId, ctx.empresaId), eq(marketingPastas.pastaPaiId, paiId), eq(marketingPastas.nome, nome))
            : and(eq(marketingPastas.empresaId, ctx.empresaId), isNull(marketingPastas.pastaPaiId), eq(marketingPastas.nome, nome)),
        })
        if (existente) {
          paiId = existente.id
        } else {
          const result = await db.insert(marketingPastas).values({ empresaId: ctx.empresaId, nome, pastaPaiId: paiId, criadoPor: ctx.user.id })
          paiId = Number(result.lastInsertRowid)
        }
      }
      return { pastaId: paiId as number }
    }),

  renomearPasta: adminProcedure.input(z.object({ id: z.number(), nome: z.string().min(1) })).mutation(async ({ ctx, input }) => {
    await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, input.id)
    await db.update(marketingPastas).set({ nome: input.nome }).where(and(eq(marketingPastas.id, input.id), eq(marketingPastas.empresaId, ctx.empresaId)))
    await marcarPastaPendente(ctx.empresaId, input.id)
    return { ok: true }
  }),

  // Move a pasta pra dentro de outra (ou pra raiz, pastaDestinoId ausente) —
  // pedido do João, 2026-10-16: reorganizar a árvore sem precisar recriar
  // nada. Bloqueia mover uma pasta pra dentro dela mesma ou de uma
  // subpasta dela (criaria um laço sem fim na árvore) — acha todas as
  // descendentes com o mesmo "sobe a árvore" de excluirPasta logo abaixo.
  moverPasta: adminProcedure
    .input(z.object({ id: z.number(), pastaDestinoId: z.number().optional() }))
    .mutation(async ({ ctx, input }) => {
      await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, input.id)
      if (input.pastaDestinoId) await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, input.pastaDestinoId)

      if (input.pastaDestinoId === input.id) throw new Error('Não dá pra mover uma pasta pra dentro dela mesma')

      if (input.pastaDestinoId) {
        const todasDaEmpresa = await db.query.marketingPastas.findMany({
          where: eq(marketingPastas.empresaId, ctx.empresaId),
          columns: { id: true, pastaPaiId: true },
        })
        const descendentes = new Set<number>([input.id])
        let cresceu = true
        while (cresceu) {
          cresceu = false
          for (const p of todasDaEmpresa) {
            if (p.pastaPaiId !== null && descendentes.has(p.pastaPaiId) && !descendentes.has(p.id)) {
              descendentes.add(p.id)
              cresceu = true
            }
          }
        }
        if (descendentes.has(input.pastaDestinoId)) {
          throw new Error('Não dá pra mover uma pasta pra dentro de uma subpasta dela mesma')
        }
      }

      await db
        .update(marketingPastas)
        .set({ pastaPaiId: input.pastaDestinoId ?? null })
        .where(and(eq(marketingPastas.id, input.id), eq(marketingPastas.empresaId, ctx.empresaId)))
      await marcarPastaPendente(ctx.empresaId, input.id)
      return { ok: true }
    }),

  // Exclui a pasta, subpastas e arquivos dentro (cascade no banco) — aviso
  // "isso vai apagar N arquivos" fica por conta do front antes de confirmar.
  excluirPasta: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, input.id)

    // Um pedido de Solicitar Arte pode estar vinculado a essa pasta OU a
    // uma subpasta dela (solicitacoesDesign.arquivoPastaId) — precisa
    // desvincular na mão ANTES de apagar. O cascade de pastaPaiId (ON
    // DELETE cascade de verdade, criado junto da tabela) ia tentar apagar
    // as subpastas também, mas arquivoPastaId foi acrescentado depois via
    // ALTER TABLE (schema.ts) — o SQLite não aceita ON DELETE nesse tipo
    // de ALTER, então sem essa limpeza manual a constraint trava a
    // exclusão inteira com um erro cru, mesmo pra quem nunca ouviu falar
    // de FOREIGN KEY. Achado testando esta função, 2026-09-15.
    const todasDaEmpresa = await db.query.marketingPastas.findMany({
      where: eq(marketingPastas.empresaId, ctx.empresaId),
      columns: { id: true, pastaPaiId: true },
    })
    const idsParaApagar = new Set<number>([input.id])
    let cresceu = true
    while (cresceu) {
      cresceu = false
      for (const p of todasDaEmpresa) {
        if (p.pastaPaiId !== null && idsParaApagar.has(p.pastaPaiId) && !idsParaApagar.has(p.id)) {
          idsParaApagar.add(p.id)
          cresceu = true
        }
      }
    }
    await db
      .update(solicitacoesDesign)
      .set({ arquivoPastaId: null })
      .where(inArray(solicitacoesDesign.arquivoPastaId, [...idsParaApagar]))

    await db.delete(marketingPastas).where(and(eq(marketingPastas.id, input.id), eq(marketingPastas.empresaId, ctx.empresaId)))
    return { ok: true }
  }),

  // Quem pode ver a pasta hoje — preenche o modal de "Gerenciar acesso"
  // com a seleção atual.
  obterAcessoPasta: adminProcedure.input(z.object({ pastaId: z.number() })).query(async ({ ctx, input }) => {
    await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, input.pastaId)
    const acessos = await db.query.marketingPastaAcessos.findMany({ where: eq(marketingPastaAcessos.pastaId, input.pastaId) })
    return { userIds: acessos.map((a) => a.userId) }
  }),

  // Substitui a lista de quem pode ver a pasta (e o que tem dentro dela).
  // Lista vazia = pasta volta a ficar aberta pra todo mundo da empresa.
  definirAcessoPasta: adminProcedure
    .input(z.object({ pastaId: z.number(), userIds: z.array(z.number()) }))
    .mutation(async ({ ctx, input }) => {
      await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, input.pastaId)
      const pasta = await db.query.marketingPastas.findFirst({
        where: and(eq(marketingPastas.id, input.pastaId), eq(marketingPastas.empresaId, ctx.empresaId)),
      })
      if (!pasta) throw new Error('Pasta não encontrada')

      await db.delete(marketingPastaAcessos).where(eq(marketingPastaAcessos.pastaId, input.pastaId))
      if (input.userIds.length > 0) {
        await db.insert(marketingPastaAcessos).values(input.userIds.map((userId) => ({ pastaId: input.pastaId, userId })))
      }
      // Virar/deixar de ser restrita muda a pasta de lugar no Drive.
      await marcarPastaPendente(ctx.empresaId, input.pastaId)
      return { ok: true }
    }),

  // pastaId ausente = arquivos soltos na raiz da empresa.
  listarArquivos: protectedProcedure
    .input(z.object({ pastaId: z.number().optional() }))
    .query(async ({ ctx, input }) => {
      if (input.pastaId) await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, input.pastaId)

      const arquivos = await db.query.marketingArquivos.findMany({
        where: input.pastaId
          ? and(eq(marketingArquivos.empresaId, ctx.empresaId), eq(marketingArquivos.pastaId, input.pastaId))
          : and(eq(marketingArquivos.empresaId, ctx.empresaId), isNull(marketingArquivos.pastaId)),
        with: { enviadoPorUser: { columns: { id: true, name: true } } },
        orderBy: (a, { desc }) => [desc(a.createdAt)],
      })
      if (arquivos.length === 0) return []
      const contagens = await db
        .select({ arquivoId: marketingArquivoDownloads.arquivoId })
        .from(marketingArquivoDownloads)
        .where(inArray(marketingArquivoDownloads.arquivoId, arquivos.map((a) => a.id)))
      const contagemPorArquivo = new Map<number, number>()
      for (const c of contagens) contagemPorArquivo.set(c.arquivoId, (contagemPorArquivo.get(c.arquivoId) ?? 0) + 1)
      const souAdmin = ctx.user.role === 'admin' || ctx.user.superAdmin
      return arquivos.map((a) => ({
        ...a,
        // Quem não é admin nunca recebe o nome real em disco de um arquivo
        // "somente visualização" — sem isso, dava pra montar a URL de
        // /uploads na mão e baixar mesmo sem o botão (ver preview.tsx, que
        // busca o conteúdo pela rota autenticada /marketing-arquivo/:id/conteudo).
        nomeArmazenado: !souAdmin && a.somenteVisualizacao ? null : a.nomeArmazenado,
        totalDownloads: contagemPorArquivo.get(a.id) ?? 0,
      }))
    }),

  // Chamado logo depois do upload cru em POST /upload/marketing-arquivo
  // (que só grava o arquivo em disco e devolve nome/tipo/tamanho) — mesmo
  // padrão de ordens.anexos.registrar.
  registrarArquivo: adminProcedure
    .input(
      z.object({
        pastaId: z.number().optional(),
        nomeOriginal: z.string(),
        nomeArmazenado: z.string(),
        tipoArquivo: z.string().optional(),
        tamanhoBytes: z.number().optional(),
        somenteVisualizacao: z.boolean().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (input.pastaId) await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, input.pastaId)
      const result = await db.insert(marketingArquivos).values({
        empresaId: ctx.empresaId,
        pastaId: input.pastaId ?? null,
        nomeOriginal: input.nomeOriginal,
        nomeArmazenado: input.nomeArmazenado,
        tipoArquivo: input.tipoArquivo,
        tamanhoBytes: input.tamanhoBytes,
        somenteVisualizacao: input.somenteVisualizacao ?? false,
        enviadoPor: ctx.user.id,
      })
      return db.query.marketingArquivos.findFirst({ where: eq(marketingArquivos.id, Number(result.lastInsertRowid)) })
    }),

  // Renomeia o arquivo — só o nome de exibição (nomeOriginal). O arquivo em
  // disco (nomeArmazenado) e as URLs de /uploads não mudam. adminProcedure,
  // igual renomearPasta.
  renomearArquivo: adminProcedure.input(z.object({ id: z.number(), nome: z.string().min(1) })).mutation(async ({ ctx, input }) => {
    await db
      .update(marketingArquivos)
      .set({ nomeOriginal: input.nome.trim() })
      .where(and(eq(marketingArquivos.id, input.id), eq(marketingArquivos.empresaId, ctx.empresaId)))
    await marcarArquivoPendente(input.id)
    return { ok: true }
  }),

  // Liga/desliga "somente visualização" num arquivo já existente.
  alternarVisualizacao: adminProcedure
    .input(z.object({ id: z.number(), somenteVisualizacao: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await db
        .update(marketingArquivos)
        .set({ somenteVisualizacao: input.somenteVisualizacao })
        .where(and(eq(marketingArquivos.id, input.id), eq(marketingArquivos.empresaId, ctx.empresaId)))
      await marcarArquivoPendente(input.id)
      return { ok: true }
    }),

  // Move o arquivo pra outra pasta (ou pra raiz, pastaDestinoId ausente).
  // Pedido do João, 2026-10-16.
  moverArquivo: adminProcedure
    .input(z.object({ id: z.number(), pastaDestinoId: z.number().optional() }))
    .mutation(async ({ ctx, input }) => {
      if (input.pastaDestinoId) await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, input.pastaDestinoId)
      await db
        .update(marketingArquivos)
        .set({ pastaId: input.pastaDestinoId ?? null })
        .where(and(eq(marketingArquivos.id, input.id), eq(marketingArquivos.empresaId, ctx.empresaId)))
      await marcarArquivoPendente(input.id)
      return { ok: true }
    }),

  // Botão "Abrir no Google Drive" (2026-10-21): link da pasta atual no
  // Drive. Pasta restrita (ela ou alguma acima tem lista de acesso) fica na
  // árvore "Restritos", sem link aberto — só admin recebe o link (a equipe
  // não teria permissão de abrir lá). null = Drive não conectado ou a
  // pasta ainda não foi enviada.
  linkDrive: protectedProcedure.input(z.object({ pastaId: z.number().optional() })).query(async ({ ctx, input }) => {
    const conexao = await db.query.googleDriveConexao.findFirst({ where: eq(googleDriveConexao.id, 1), columns: { id: true } })
    if (!conexao) return { conectado: false, url: null, restrita: false }
    if (!input.pastaId) {
      const empresa = await db.query.googleDriveEmpresas.findFirst({ where: eq(googleDriveEmpresas.empresaId, ctx.empresaId) })
      return { conectado: true, url: empresa?.folderId ? linkPasta(empresa.folderId) : null, restrita: false }
    }
    await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, input.pastaId)
    const todas = await db.query.marketingPastas.findMany({
      where: eq(marketingPastas.empresaId, ctx.empresaId),
      columns: { id: true, pastaPaiId: true, driveFolderId: true },
    })
    const porId = new Map(todas.map((p) => [p.id, p]))
    const acima: number[] = []
    for (let p = porId.get(input.pastaId); p; p = p.pastaPaiId ? porId.get(p.pastaPaiId) : undefined) acima.push(p.id)
    const restrita = acima.length > 0 && (await db.query.marketingPastaAcessos.findFirst({ where: inArray(marketingPastaAcessos.pastaId, acima) })) != null
    const souAdmin = ctx.user.role === 'admin' || ctx.user.superAdmin
    const folderId = porId.get(input.pastaId)?.driveFolderId
    return { conectado: true, url: folderId && (!restrita || souAdmin) ? linkPasta(folderId) : null, restrita }
  }),

  excluirArquivo: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    await db.delete(marketingArquivos).where(and(eq(marketingArquivos.id, input.id), eq(marketingArquivos.empresaId, ctx.empresaId)))
    return { ok: true }
  }),

  // Chamado pelo front no clique do botão/link de download — registro do
  // clique, não é uma trava de acesso em si (o arquivo baixável continua
  // servido por /uploads). Recusa se o arquivo é "somente visualização" e
  // quem chamou não é admin — defesa a mais, o front nem deveria oferecer
  // o botão de baixar nesse caso.
  registrarDownload: protectedProcedure.input(z.object({ arquivoId: z.number() })).mutation(async ({ ctx, input }) => {
    const arquivo = await db.query.marketingArquivos.findFirst({ where: and(eq(marketingArquivos.id, input.arquivoId), eq(marketingArquivos.empresaId, ctx.empresaId)) })
    if (!arquivo) return { ok: false }
    const souAdmin = ctx.user.role === 'admin' || ctx.user.superAdmin
    if (arquivo.somenteVisualizacao && !souAdmin) return { ok: false }
    await db.insert(marketingArquivoDownloads).values({ arquivoId: input.arquivoId, userId: ctx.user.id })
    return { ok: true }
  }),

  // Download de verdade, de 1 ou vários arquivos (João, 2026-11-16 — ver
  // lib/marketingDownload.ts). Mesmas regras da listagem: só da empresa, só de
  // pasta que a pessoa enxerga, e "somente visualização" só pra admin. Cada
  // arquivo entra no "Quem baixou".
  prepararDownload: protectedProcedure
    .input(z.object({ arquivoIds: z.array(z.number()).min(1).max(500) }))
    .mutation(async ({ ctx, input }) => {
      const arquivos = await db.query.marketingArquivos.findMany({
        where: and(eq(marketingArquivos.empresaId, ctx.empresaId), inArray(marketingArquivos.id, input.arquivoIds)),
      })
      if (arquivos.length === 0) throw new Error('Arquivo não encontrado')
      const souAdmin = ctx.user.role === 'admin' || ctx.user.superAdmin
      for (const pastaId of new Set(arquivos.map((a) => a.pastaId).filter((x): x is number => x != null)))
        await assertPodeVerPasta(ctx.user.id, ctx.user.superAdmin, pastaId)
      const baixaveis = arquivos.filter((a) => souAdmin || !a.somenteVisualizacao)
      if (baixaveis.length === 0) throw new Error('Esse arquivo é só pra visualizar — peça pro admin liberar o download.')
      const ordem = new Map(input.arquivoIds.map((id, i) => [id, i]))
      baixaveis.sort((a, b) => (ordem.get(a.id) ?? 0) - (ordem.get(b.id) ?? 0))
      await db.insert(marketingArquivoDownloads).values(baixaveis.map((a) => ({ arquivoId: a.id, userId: ctx.user.id })))
      const dir = path.resolve(process.env.UPLOADS_DIR ?? './uploads')
      const token = criarTokenDownload(baixaveis.map((a) => ({ caminho: path.join(dir, path.basename(a.nomeArmazenado)), nome: a.nomeOriginal })))
      return { url: `/marketing-arquivo/baixar/${token}`, total: baixaveis.length, bloqueados: arquivos.length - baixaveis.length }
    }),

  // "Quem baixou" — admin-only (vendedor não precisa ver quem mais baixou).
  listarDownloads: adminProcedure.input(z.object({ arquivoId: z.number() })).query(async ({ ctx, input }) => {
    const arquivo = await db.query.marketingArquivos.findFirst({ where: and(eq(marketingArquivos.id, input.arquivoId), eq(marketingArquivos.empresaId, ctx.empresaId)) })
    if (!arquivo) return []
    return db.query.marketingArquivoDownloads.findMany({
      where: eq(marketingArquivoDownloads.arquivoId, input.arquivoId),
      with: { user: { columns: { id: true, name: true } } },
      orderBy: (d, { desc }) => [desc(d.baixadoEm)],
    })
  }),
})
