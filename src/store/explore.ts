/**
 * 探索图谱 store（PRD-02）
 *
 * 管理会话状态、增量并图、回溯步数。
 * 与 omnivision store 隔离，不复用其状态。
 */
import { create } from 'zustand'
import { authFetch } from './auth'
import { accountError, accountJson } from '@/lib/accountApi'
import { isWebLink } from '@/lib/utils'
import { postSse, streamError } from '@/lib/postSse'

// ===== 类型 =====

export interface ExpNode {
  id: string
  label: string
  entityType: string | null
  createdByStep: number
  x: number | null
  y: number | null
  meta: string | null
}

export interface ExpEdge {
  id: string
  fromNodeId: string
  toNodeId: string
  relation: string
  createdByStep: number
}

export interface ExpStep {
  id: string
  stepIndex: number
  targetNodeId: string | null
  targetLabel: string | null
  question: string
  answerSummary: string | null
  addedNodeIds: string[]
  addedEdgeIds: string[]
  sources: { title: string; url: string }[]
  createdAt: string
}

export interface ExpSession {
  id: string
  title: string
  seedLabel: string
  seedEntityType: string | null
  seedFrom: string | null
  status: 'active' | 'archived'
  stepCount: number
  nodeCount: number
  createdAt: string
  updatedAt: string
}

type AskStage = 'planning' | 'searching' | 'extracting' | 'merging' | 'done' | null

interface ExploreStore {
  // 会话列表
  sessions: ExpSession[]
  sessionsLoading: boolean

  // 当前会话
  currentSession: ExpSession | null
  nodes: ExpNode[]
  edges: ExpEdge[]
  steps: ExpStep[]

  // 交互状态
  selectedNodeId: string | null
  backtrackStep: number | null // null = 显示全部；数字 = 只显示 <= 该步
  askStage: AskStage
  askLoading: boolean
  lastAnswerSummary: string | null
  lastSources: { title: string; url: string }[]
  error: string | null

  // Actions
  loadSessions: () => Promise<void>
  createSession: (opts: { title?: string; seedLabel: string; seedEntityType?: string | null; seedFrom?: string }) => Promise<ExpSession | null>
  loadSession: (sessionId: string) => Promise<void>
  updateSession: (sessionId: string, opts: { title?: string; status?: 'active' | 'archived' }) => Promise<void>
  deleteSession: (sessionId: string) => Promise<void>
  deleteStep: (stepIndex: number) => Promise<void>

  setSelectedNode: (nodeId: string | null) => void
  setBacktrackStep: (step: number | null) => void
  setAskStage: (stage: AskStage) => void
  setError: (err: string | null) => void
  reset: () => void

  // SSE 追问（增量并图）
  askRelation: (sessionId: string, targetNodeId: string, question: string) => Promise<void>

  // 增量并图（SSE 事件回调用）
  addNode: (node: ExpNode) => void
  addEdge: (edge: ExpEdge) => void
}

interface SessionGraph {
  session: ExpSession
  nodes: ExpNode[]
  edges: ExpEdge[]
  steps: ExpStep[]
}

interface ExplorationEvent {
  stage?: AskStage
  newNode?: Pick<ExpNode, 'id' | 'label' | 'entityType'> & { createdByStep?: number }
  newEdge?: { id: string; fromId: string; toId: string; relation: string }
  stepSummary?: string
  sources?: ExpStep['sources']
  done?: boolean
}

const emptyGraph = {
  currentSession: null,
  nodes: [],
  edges: [],
  steps: [],
  selectedNodeId: null,
  backtrackStep: null,
  askStage: null,
  askLoading: false,
  lastAnswerSummary: null,
  lastSources: [],
  error: null,
}

function sessionPath(id: string) {
  return `/api/explore/sessions/${encodeURIComponent(id)}`
}

function graphFields(graph: SessionGraph) {
  return { currentSession: graph.session, nodes: graph.nodes, edges: graph.edges, steps: graph.steps }
}

let listRequest: AbortController | null = null
let graphRequest: AbortController | null = null

function beginGraphRequest() {
  graphRequest?.abort()
  graphRequest = new AbortController()
  return graphRequest.signal
}

export const useExploreStore = create<ExploreStore>((set, get) => ({
  sessions: [],
  sessionsLoading: false,
  ...emptyGraph,

  loadSessions: async () => {
    listRequest?.abort()
    listRequest = new AbortController()
    const { signal } = listRequest
    set({ sessions: [], sessionsLoading: true, error: null })
    try {
      const { sessions } = await accountJson<{ sessions: ExpSession[] }>('/api/explore/sessions', { signal })
      if (!signal.aborted) set({ sessions })
    } catch (error) {
      if (!signal.aborted) set({ error: accountError(error) })
    } finally {
      if (!signal.aborted) set({ sessionsLoading: false })
    }
  },

  createSession: async (opts) => {
    set({ error: null })
    const signal = beginGraphRequest()
    try {
      const { session } = await accountJson<{ session: ExpSession }>('/api/explore/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
        signal,
      })
      if (signal.aborted) return null
      set(s => ({ sessions: [session, ...s.sessions] }))
      return session
    } catch (error) {
      if (!signal.aborted) set({ error: accountError(error) })
      return null
    }
  },

  loadSession: async (id) => {
    const signal = beginGraphRequest()
    set(emptyGraph)
    try {
      const graph = await accountJson<SessionGraph>(sessionPath(id), { signal })
      if (!signal.aborted) set(graphFields(graph))
    } catch (error) {
      if (!signal.aborted) set({ error: accountError(error) })
    }
  },

  updateSession: async (id, opts) => {
    set({ error: null })
    try {
      await accountJson(sessionPath(id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
      })
      set(s => ({
        sessions: s.sessions.map(session => session.id === id ? { ...session, ...opts } : session),
        currentSession: s.currentSession?.id === id ? { ...s.currentSession, ...opts } : s.currentSession,
      }))
    } catch (error) {
      set({ error: accountError(error) })
    }
  },

  deleteSession: async (id) => {
    set({ error: null })
    try {
      await accountJson(sessionPath(id), { method: 'DELETE' })
      if (get().currentSession?.id === id) get().reset()
      set(s => ({ sessions: s.sessions.filter(session => session.id !== id) }))
    } catch (error) {
      set({ error: accountError(error) })
    }
  },

  deleteStep: async (stepIndex) => {
    const { currentSession, askLoading } = get()
    if (!currentSession) return
    if (askLoading) {
      set({ error: '请等待本次追问完成再回退。' })
      return
    }
    set({ error: null })
    const signal = beginGraphRequest()
    try {
      const graph = await accountJson<SessionGraph>(`${sessionPath(currentSession.id)}/steps/${stepIndex}`, {
        method: 'DELETE', signal,
      })
      if (!signal.aborted) set({ ...emptyGraph, ...graphFields(graph) })
    } catch (error) {
      if (!signal.aborted) set({ error: accountError(error) })
    }
  },

  setSelectedNode: selectedNodeId => set({ selectedNodeId }),
  setBacktrackStep: step => set(state => {
    const selected = state.nodes.find(node => node.id === state.selectedNodeId)
    return {
      backtrackStep: step,
      selectedNodeId: step !== null && selected && selected.createdByStep > step ? null : state.selectedNodeId,
    }
  }),
  setAskStage: askStage => set({ askStage }),
  setError: error => set({ error }),
  reset: () => {
    graphRequest?.abort()
    listRequest?.abort()
    set({ ...emptyGraph, sessionsLoading: false })
  },

  addNode: node => set(s => s.nodes.some(n => n.id === node.id) ? s : { nodes: [...s.nodes, node] }),
  addEdge: edge => set(s => s.edges.some(e => e.id === edge.id) ? s : { edges: [...s.edges, edge] }),

  askRelation: async (id, targetNodeId, question) => {
    const { currentSession, askLoading, nodes, edges } = get()
    if (askLoading || currentSession?.id !== id || !question.trim()) return
    const signal = beginGraphRequest()
    const step = currentSession.stepCount + 1
    const path = sessionPath(id)
    set({
      askLoading: true, askStage: 'planning', backtrackStep: null, error: null,
      lastAnswerSummary: null, lastSources: [],
    })
    let complete = false
    try {
      await postSse<ExplorationEvent>(`${path}/ask`, { targetNodeId, question }, signal, event => {
        if (event.stage) set({ askStage: event.stage })
        if (event.newNode) {
          const node = event.newNode
          get().addNode({
            id: node.id, label: node.label, entityType: node.entityType, createdByStep: node.createdByStep ?? step,
            x: null, y: null, meta: null,
          })
        }
        if (event.newEdge) {
          const { id, fromId, toId, relation } = event.newEdge
          get().addEdge({ id, fromNodeId: fromId, toNodeId: toId, relation, createdByStep: step })
        }
        if (event.stepSummary !== undefined) {
          set({ lastAnswerSummary: event.stepSummary, lastSources: (event.sources ?? []).filter(source => isWebLink(source.url)) })
        }
      }, 60_000, authFetch)
      if (signal.aborted) return
      complete = true
      // 仅同步服务端确认后的图和步数，保留用户选择、刚生成的摘要及来源。
      const graph = await accountJson<SessionGraph>(path, { signal })
      if (!signal.aborted) {
        const selected = get().selectedNodeId
        set({
          ...graphFields(graph),
          askStage: 'done',
          selectedNodeId: graph.nodes.some(n => n.id === selected) ? selected : null,
        })
      }
    } catch (error) {
      if (signal.aborted) return
      if (complete) {
        set({ askStage: 'done', error: '追问已完成，但最新图谱未能同步。请重新加载。' })
      } else {
        set({ nodes, edges, error: streamError(error), askStage: null, lastAnswerSummary: null, lastSources: [] })
      }
    } finally {
      if (!signal.aborted) set({ askLoading: false })
    }
  },
}))
