/** 无需数据库或模型即可打开的本地档案。仅共享索引，内容留在后端。 */
export const DEMO_TOPICS = ['马斯克', '乔布斯', 'iPhone', '比特币', '2008 年金融危机', '世界杯'] as const
export type DemoTopic = typeof DEMO_TOPICS[number]
