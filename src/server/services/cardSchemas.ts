import { z } from 'zod'
import type { CardType, IntelCard } from '@shared/types.js'

const text = z.string().trim().min(1).max(2000)
const value = z.union([text, z.number().finite().transform(String)])
const numeric = z.union([z.number(), text.transform(Number)]).pipe(z.number().finite())

/** 仅向前端发送可渲染的非空卡片。数量上限约束体积，缺少依据时允许整张省略。 */
export const cardSchemas = {
  verdict: z.object({
    title: text, subtitle: z.string().max(2000).default(''), tags: z.array(text).max(10).default([]),
  }),
  timeline: z.object({
    events: z.array(z.object({ year: value, title: text, description: z.string().max(2000).default('') })).min(1).max(20),
  }),
  achievements: z.object({
    items: z.array(z.object({ metric: value, label: text, context: z.string().max(2000).optional() })).min(1).max(12),
  }),
  trends: z.object({
    xLabel: z.string().max(100).optional(),
    yLabel: z.string().max(100).optional(),
    trends: z.array(z.object({
      label: text,
      points: z.array(z.object({ x: value, y: numeric })).min(2).max(20),
    })).min(1).max(5),
  }),
  darkside: z.object({
    controversies: z.array(z.object({
      title: text, detail: text, severity: z.enum(['high', 'medium', 'low']).default('medium'),
    })).min(1).max(12),
  }),
  gameplay: z.object({
    stakeholders: z.array(z.object({ name: text, position: text, interest: text })).min(1).max(6),
    dynamics: text,
    relations: z.array(z.object({ from: text, to: text, relation: text })).max(15).optional(),
  }),
} satisfies Record<CardType, z.ZodTypeAny>

export const contextSchema = z.object(cardSchemas).partial().required({ verdict: true })
  .refine(report => JSON.stringify(report).length <= 64000, '卡片内容过长')

export const cardTypes = Object.keys(cardSchemas) as CardType[]

export function parseCards(input: unknown): IntelCard[] {
  const report = z.record(z.unknown()).parse(input)
  const cards: IntelCard[] = []
  for (const cardType of cardTypes) {
    const parsed = cardSchemas[cardType].safeParse(report[cardType])
    if (parsed.success) {
      cards.push({ cardType, payload: parsed.data as IntelCard['payload'] })
    } else if (cardType === 'verdict') {
      throw new Error('缺少有效的主题摘要')
    }
  }
  if (cards.length < 2) throw new Error('可用资料不足')
  return cards
}
