# ── Build ────────────────────────────────────────────────────────────────────
FROM node:20-alpine AS build

WORKDIR /app

# git: o Baileys puxa a dependência `libsignal` direto do GitHub, e a imagem
# alpine não vem com git. O `insteadOf` força HTTPS público — o npm canoniza
# deps do GitHub como git+ssh no lock, o que falharia sem chave SSH no build.
# Tudo isso só é necessário nesta etapa de build.
RUN apk add --no-cache git \
 && git config --global url."https://github.com/".insteadOf ssh://git@github.com/ \
 && git config --global url."https://github.com/".insteadOf git@github.com:

COPY package.json ./
RUN npm install

COPY . .

# Compila TypeScript (src → dist) e remove dependências de desenvolvimento.
# As migrações rodam via drizzle-orm/migrator na inicialização (sem drizzle-kit).
RUN npm run build && npm prune --omit=dev

# ── Runtime ──────────────────────────────────────────────────────────────────
FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production

# ffmpeg: as gravações da PABXONE360 vêm em WAV de telefonia que o navegador
# não toca (player 0:00) — o /pabx-gravacao converte pra MP3 (2026-11-05).
RUN apk add --no-cache ffmpeg
# LibreOffice: "Gerar proposta" (Odin Compressores, 2026-11-17) transforma o
# PowerPoint preenchido em PDF. Precisa do pacote completo — só o
# libreoffice-impress quebra na conversão (RuntimeException) no Alpine.
# Carlito = mesma medida da Calibri; Liberation = da Arial (fontes dos modelos).
RUN apk add --no-cache libreoffice font-carlito font-liberation
# poppler-utils (pdftoppm): Importações 2.0 lê invoice em PDF escaneado —
# cada página vira imagem pra IA ler a tabela (2026-12-08).
RUN apk add --no-cache poppler-utils

# package.json é necessário para o Node tratar os .js como ESM ("type": "module").
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/drizzle ./drizzle

# /app/data → banco SQLite (volume) · /app/uploads → arquivos enviados (volume)
# /app/wa-session → credenciais da sessão de WhatsApp do aviso de leads (volume)
RUN mkdir -p /app/uploads /app/data /app/wa-session

EXPOSE 3001

CMD ["node", "dist/index.js"]
