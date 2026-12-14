import express from 'express'
import { assinaturaBeemotikOk, processarAvisoBeemotik, segredoBeemotik } from '../lib/beemotik.js'

// POST /api/beemotik/webhook — avisos de conversa da Beemotik (lib/beemotik.ts).
// Fica fora do express.json() global (index.ts): a assinatura é sobre o
// corpo cru. Responde 2xx em até 10s; qualquer outra resposta a Beemotik
// reenvia (1min, 5min, 30min, 2h, 6h, 12h, 24h).
export const beemotikRouter = express.Router()

beemotikRouter.get('/webhook', (_req, res) => {
  // Abrir o link no navegador só mostra que está no ar (os avisos são POST).
  res.type('text/plain').send('Webhook da Beemotik no ar. Este endereço só recebe avisos da Beemotik.')
})

beemotikRouter.post('/webhook', async (req, res) => {
  const segredo = await segredoBeemotik()
  if (!segredo) return res.status(503).json({ erro: 'Segredo da Beemotik ainda não configurado no CRM' })
  const corpo = Buffer.isBuffer(req.body) ? req.body : Buffer.from('')
  const cab = {
    id: req.header('webhook-id'),
    timestamp: req.header('webhook-timestamp'),
    assinatura: req.header('webhook-signature'),
  }
  if (!assinaturaBeemotikOk(corpo, cab, segredo)) return res.status(401).json({ erro: 'Assinatura inválida' })
  let evento: Record<string, unknown>
  try {
    evento = JSON.parse(corpo.toString('utf8'))
  } catch {
    return res.status(400).json({ erro: 'JSON inválido' })
  }
  try {
    const r = await processarAvisoBeemotik(cab.id!, evento)
    return res.status(200).json({ ok: true, resultado: r })
  } catch (e) {
    console.error('[beemotik] erro ao processar aviso', cab.id, e instanceof Error ? e.message : e)
    return res.status(500).json({ erro: 'Erro ao processar' })
  }
})
