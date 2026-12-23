export interface Source { title: string; url: string; snippet?: string }
export interface LinkFact { from: string; to: string; relation: string; evidence?: string; url?: string; date?: string; inferred?: boolean }
export type Kind = 'note' | 'web' | 'file' | 'report' | 'explore' | 'card'
export interface Draft {
  title: string
  text: string
  kind: Kind
  summary?: string
  folder?: string
  tags?: string[]
  entities?: string[]
  relations?: LinkFact[]
  sources?: Source[]
  originId?: string
}
export interface Doc extends Required<Draft> { id: string; createdAt: number; updatedAt: number; pinned: boolean; reviewedAt?: number }
export interface WorkProps {
  docs: Doc[]
  add: (draft: Draft) => Promise<Doc>
  edit: (id: string, changes: Partial<Draft>) => Promise<void>
  bulkEdit: (changes: {id:string;changes:Partial<Draft>}[]) => Promise<void>
  remove: (id:string) => Promise<void>
  open: (id: string) => void
  notify: (text: string) => void
  track: (topic: string) => void
  research: (topic: string) => void
  atlas: (topic?: string) => void
  topic: string
}
