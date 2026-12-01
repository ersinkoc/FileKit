import type { ReactNode } from 'react'

// Shared building blocks for the docs pages (same markup and classes the pages used inline)

export function Page({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div className="prose prose-invert max-w-none">
      <h1 className="text-3xl font-bold text-white mb-4">{title}</h1>
      <p className="text-zinc-400 text-lg mb-8">{intro}</p>
      {children}
    </div>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-12">
      <h2 className="text-2xl font-semibold text-white mb-4">{title}</h2>
      {children}
    </section>
  )
}

export function H3({ children }: { children: ReactNode }) {
  return <h3 className="text-xl font-semibold text-white mt-6 mb-3">{children}</h3>
}

export function P({ children }: { children: ReactNode }) {
  return <p className="text-zinc-400 mb-4">{children}</p>
}

export function C({ children }: { children: ReactNode }) {
  return <code className="text-violet-400">{children}</code>
}

export function Bullets({ children }: { children: ReactNode }) {
  return <ul className="list-disc list-inside text-zinc-400 space-y-2 mb-4">{children}</ul>
}

/** Table whose first column is rendered as code */
export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto mb-4">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-800">
            {head.map((h) => (
              <th key={h} className="text-left py-3 px-4 text-zinc-300 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="text-zinc-400">
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-zinc-800/50">
              {row.map((cell, j) => (
                <td key={j} className="py-3 px-4">
                  {j === 0 ? <code className="text-violet-400">{cell}</code> : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
