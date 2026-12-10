import { useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

// Imagens de um recado; toque/clique abre em tela cheia.
export default function RecadoImagens({ imagens, grande }: { imagens: { path: string; nome: string }[]; grande?: boolean }) {
  const [aberta, setAberta] = useState<string | null>(null)
  if (!imagens.length) return null
  return (
    <>
      <div className={grande ? `grid gap-3 ${imagens.length > 1 ? 'md:grid-cols-2' : ''}` : 'flex flex-wrap gap-2'}>
        {imagens.map((img) => (
          <button key={img.path} type="button" onClick={() => setAberta(img.path)} title="Ver maior" className="rounded-xl overflow-hidden border border-dark-600 bg-dark-900">
            <img src={img.path} alt={img.nome} className={grande ? 'w-full max-h-[60vh] object-contain' : 'h-24 w-24 object-cover'} />
          </button>
        ))}
      </div>
      {aberta &&
        createPortal(
          <div className="fixed inset-0 z-[80] bg-black/95 overflow-auto flex" onClick={() => setAberta(null)}>
            <img src={aberta} alt="" className="m-auto max-w-full max-h-full object-contain" />
            <button type="button" aria-label="Fechar imagem" className="fixed top-3 right-3 rounded-full bg-white text-black p-2 shadow-lg">
              <X size={24} />
            </button>
          </div>,
          document.body
        )}
    </>
  )
}
