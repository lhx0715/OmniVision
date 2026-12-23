import type { ClarifyOption, EntityType, IntelCard, IntelSource } from '@shared/types.js'
import { DEMO_TOPICS, type DemoTopic } from '../../../shared/demo.js'

/** 手工整理的历史切片。所有数值都有明确口径，读者可从卡片下方的链接核对。 */
interface Profile {
  type: EntityType
  aliases: string[]
  title: string
  subtitle: string
  tags: string[]
  events: [year: string, title: string, description: string][]
  metrics: [metric: string, label: string, context: string][]
  trend: [label: string, xLabel: string, yLabel: string, points: [string, number][]]
  caveats: [title: string, detail: string][]
  participants: [name: string, position: string, interest: string][]
  relations: [from: string, to: string, relation: string][]
  dynamics: string
  refs: [title: string, url: string][]
}

const profiles: Record<DemoTopic, Profile> = {
  马斯克: {
    type: 'HUMAN',
    aliases: ['Elon Musk', 'Musk', '埃隆·马斯克', '伊隆·马斯克'],
    title: '马斯克的两条工程路线，从汽车量产到火箭复用',
    subtitle: '在特斯拉，挑战是把新车型交付给更多人。在 SpaceX，关键是让同一枚火箭能重复执行任务。',
    tags: ['特斯拉', 'SpaceX', '电动汽车', '火箭复用'],
    events: [
      ['2002', '创立 SpaceX', '将商业航天作为新的创业方向。'],
      ['2004', '加入特斯拉董事会', '参与电动跑车 Roadster 的早期开发。'],
      ['2008', '两项工程迎来突破', 'Roadster 交付，猎鹰一号成为首枚由私人开发并成功入轨的液体燃料火箭。'],
      ['2012', 'Model S 上市', '特斯拉把电动车产品线从跑车延伸至轿车。'],
      ['2015', '推出 Model X', '以运动型多用途车拓展家庭出行市场。'],
      ['2017', '复用火箭与飞船', 'SpaceX 在这一年分别复飞了猎鹰九号和龙飞船。'],
      ['2018', '与美国证交会达成和解', '私有化推文引发监管行动，和解条款要求调整公司治理。'],
      ['2023', '特斯拉全年交付超 180 万辆', '公司公布的全年交付量同比增长约 38%。'],
    ],
    metrics: [
      ['181 万辆', '特斯拉全年交付量', '2023 年，按公司披露取近似值'],
      ['38%', '交付量同比增幅', '2023 年相较 2022 年'],
      ['185 万辆', '全年产量', '2023 年生产的车辆总数，约值'],
      ['48.45 万辆', '第四季度交付量', '2023 年第四季度交付 484,507 辆'],
    ],
    trend: ['特斯拉年度交付量', '年份', '交付量（万辆）', [['2021', 93.6], ['2022', 131.4], ['2023', 180.9], ['2024', 178.9]]],
    caveats: [
      ['公开表态与信息披露', '2018 年私有化推文事件后，和解条款要求特斯拉加强对重大信息披露的监督。'],
      ['交付增长如何解读', '销量变化还需结合车型结构、售价和成本判断，单看交付量无法推算盈利。'],
      ['个人与团队贡献', '交付量和发射记录反映公司整体表现，难以单独衡量某位管理者的贡献。'],
    ],
    participants: [
      ['工程团队', '研发与制造', '平衡新功能、可靠性与生产节奏。'],
      ['投资者', '出资方', '关注规模扩大后利润和现金流的变化。'],
      ['监管机构', '监督者', '要求上市公司及时、准确披露重大信息。'],
    ],
    relations: [['投资者', '工程团队', '出资'], ['监管机构', '投资者', '保护']],
    dynamics: '规模扩大可以摊薄研发投入，也会提高对供应链和质量控制的要求。交付量增长需要和这些成本放在一起看。',
    refs: [
      ['特斯拉 · 董事履历', 'https://ir.tesla.com/corporate/elon-musk'],
      ['特斯拉 · 马斯克与 SpaceX 的工程里程碑', 'https://www.tesla.com/elon-musk'],
      ['美国证交会 · 2018 年和解条款', 'https://www.sec.gov/newsroom/press-releases/2018-226'],
      ['特斯拉 · 2021 年交付数据', 'https://ir.tesla.com/press-release/tesla-q4-2021-vehicle-production-deliveries'],
      ['特斯拉 · 2022 年交付数据', 'https://ir.tesla.com/press-release/tesla-vehicle-production-deliveries-and-date-financial-results-webcast-fourth-quarter'],
      ['特斯拉 · 2023 年交付数据', 'https://ir.tesla.com/press-release/tesla-vehicle-production-deliveries-and-date-financial-results-webcast-fourth-quarter-2023'],
      ['特斯拉 · 2024 年交付数据', 'https://ir.tesla.com/press-release/tesla-fourth-quarter-2024-production-deliveries-and-deployments'],
    ],
  },
  乔布斯: {
    type: 'HUMAN',
    aliases: ['Steve Jobs', 'Jobs', '史蒂夫·乔布斯', 'Steve Jobs 史蒂夫·乔布斯'],
    title: '乔布斯把买歌、听歌和随身携带连成了一件事',
    subtitle: '从 Macintosh 到 iPod 和 iPhone，他推动苹果把硬件、软件与内容服务放在一起设计。',
    tags: ['苹果', 'iPhone', 'iPod', 'iTunes', '产品设计'],
    events: [
      ['1976', '共同创办苹果', '与沃兹尼亚克等人投身个人计算机行业。'],
      ['1984', '推出 Macintosh', '通过图形界面和鼠标降低个人电脑的使用门槛。'],
      ['1985', '离开苹果', '随后创立 NeXT，后来也参与了皮克斯的发展。'],
      ['1997', '重返苹果', '苹果收购 NeXT，其软件技术成为新一代操作系统的基础。'],
      ['2001', '发布 iPod', '一台随身设备能装下约一千首歌。'],
      ['2003', '开设 iTunes 音乐商店', '用户可以按首购买和下载数字音乐。'],
      ['2007', '发布初代 iPhone', '把手机、音乐播放器和互联网通信功能整合到一台设备。'],
      ['2010', '音乐商店跨过百亿首', '苹果宣布 iTunes 累计售出 100 亿首歌曲。'],
    ],
    metrics: [
      ['1,000 首', '初代 iPod 容量', '2001 年发布时苹果给出的估算'],
      ['100 万+', '歌曲首周销量', '2003 年 iTunes 音乐商店上线首周'],
      ['10 亿首', '累计下载里程碑', '2006 年 2 月达到'],
      ['100 亿首', '累计售出歌曲', '2010 年 2 月达到'],
    ],
    trend: ['iTunes 歌曲累计销量里程碑', '公告时间', '累计销量（亿首）', [['2005-07', 5], ['2006-02', 10], ['2007-01', 20], ['2010-02', 100]]],
    caveats: [
      ['创始人的管理边界', '乔布斯在斯坦福演讲中谈到自己与管理层的分歧，以及离开苹果后如何重新创业。'],
      ['软硬件整合的代价', '设备与商店紧密配合方便购买和同步，也可能增加更换设备时迁移内容的成本。'],
      ['下载量的局限', '累计销量反映付费下载规模，无法据此判断有多少独立用户或每位创作者获得多少收入。'],
    ],
    participants: [
      ['苹果', '平台方', '让内容服务与硬件体验相互促进。'],
      ['音乐版权方', '内容提供者', '希望扩大付费市场并获得合理分成。'],
      ['听众', '用户', '看重选曲范围、购买价格和跨设备使用的便利性。'],
    ],
    relations: [['音乐版权方', '苹果', '授权'], ['苹果', '听众', '销售'], ['听众', '音乐版权方', '需求']],
    dynamics: '播放器提高了购买数字音乐的吸引力，内容越丰富，设备的使用价值也越高。双方能否持续合作取决于授权与分成安排。',
    refs: [
      ['斯坦福大学 · 乔布斯 2005 年演讲原稿', 'https://news.stanford.edu/stories/2005/06/youve-got-find-love-jobs-says'],
      ['苹果 · 初代 iPod 发布', 'https://www.apple.com/newsroom/2001/10/23Apple-Presents-iPod/'],
      ['苹果 · 音乐商店上线第一周', 'https://www.apple.com/newsroom/2003/05/05iTunes-Music-Store-Sells-Over-One-Million-Songs-in-First-Week/'],
      ['苹果 · iTunes 下载量达 5 亿首', 'https://www.apple.com/newsroom/2005/07/18iTunes-Music-Store-Downloads-Top-Half-a-Billion-Songs/'],
      ['苹果 · iTunes 下载量达 10 亿首', 'https://www.apple.com/newsroom/2006/02/23iTunes-Music-Store-Downloads-Top-One-Billion-Songs/'],
      ['苹果 · iTunes 销量超 20 亿首', 'https://www.apple.com/newsroom/2007/01/09iTunes-Store-Tops-Two-Billion-Songs/'],
      ['苹果 · iTunes 销量达 100 亿首', 'https://www.apple.com/newsroom/2010/02/25iTunes-Store-Tops-10-Billion-Songs-Sold/'],
    ],
  },
  iPhone: {
    type: 'ITEM',
    aliases: ['苹果手机', 'Apple iPhone', 'Apple Inc. 苹果公司 iPhone'],
    title: 'iPhone 早期的增长，从一块多点触控屏开始',
    subtitle: '初代 iPhone 把电话、音乐与互联网放在同一块屏幕上。从 2011 到 2014 年，新机首周末销量持续上升。',
    tags: ['乔布斯', '苹果', '智能手机', '多点触控'],
    events: [
      ['2007', '首款 iPhone 亮相', '用户通过手指直接操作屏幕上的电话、音乐和浏览器。'],
      ['2011', 'iPhone 4S 开售', '苹果公布首周末销量超过 400 万部。'],
      ['2012', 'iPhone 5 开售', '三天内销量超过 500 万部。'],
      ['2013', '5s 与 5c 同步发售', '苹果将两款新设备合并统计，首周末售出约 900 万部。'],
      ['2014', '6 与 6 Plus 推向市场', '两款新机首周末销量突破 1,000 万部。'],
    ],
    metrics: [
      ['3.5 英寸', '初代屏幕对角线', '2007 年发布参数'],
      ['3 类', '初代整合的功能', '电话、音乐播放器、互联网通信'],
      ['900 万部', '5s 与 5c 首发销量', '2013 年开售前三天'],
      ['1,000 万+', '6 与 6 Plus 首发销量', '2014 年开售前三天'],
    ],
    trend: ['历代新机首周末销量（约）', '发布年份', '销量（万部）', [['2011', 400], ['2012', 500], ['2013', 900], ['2014', 1000]]],
    caveats: [
      ['上市市场存在差异', '首发国家和地区范围不同，会影响前三天的销量。'],
      ['多机型合并统计', '5s 和 5c 合计销量无法说明任一单款的受欢迎程度。'],
      ['首发热度与全年需求', '库存和预订量影响开售表现，全年需求还取决于后续供货与竞争情况。'],
    ],
    participants: [
      ['苹果', '产品设计', '把硬件能力和系统体验结合起来。'],
      ['运营商', '销售与网络', '以设备捆绑和网络服务吸引用户。'],
      ['消费者', '购买者', '在使用体验、机型和价格间做选择。'],
    ],
    relations: [['苹果', '运营商', '合作'], ['运营商', '消费者', '服务'], ['苹果', '消费者', '销售']],
    dynamics: '增加机型有助于覆盖不同需求，也使库存分配更复杂。比较首周末销量时，应同步核对首发市场与机型数量。',
    refs: [
      ['苹果 · 2007 年初代 iPhone 发布', 'https://www.apple.com/newsroom/2007/01/09Apple-Reinvents-the-Phone-with-iPhone/'],
      ['苹果 · iPhone 4S 首周末销量', 'https://www.apple.com/newsroom/2011/10/17iPhone-4S-First-Weekend-Sales-Top-Four-Million/'],
      ['苹果 · iPhone 5 首周末销量', 'https://www.apple.com/newsroom/2012/09/24iPhone-5-First-Weekend-Sales-Top-Five-Million/'],
      ['苹果 · 5s 与 5c 首周末销量', 'https://www.apple.com/newsroom/2013/09/23First-Weekend-iPhone-Sales-Top-Nine-Million-Sets-New-Record/'],
      ['苹果 · 6 与 6 Plus 首周末销量', 'https://www.apple.com/ca/newsroom/2014/09/22First-Weekend-iPhone-Sales-Top-10-Million-Set-New-Record/'],
    ],
  },
  比特币: {
    type: 'ITEM',
    aliases: ['BTC', 'Bitcoin'],
    title: '比特币的新增供应如何逐步减慢',
    subtitle: '每经过 21 万个区块，单个区块可发行的新币减半。2009 至 2024 年间，这项补贴从 50 BTC 降至 3.125 BTC。',
    tags: ['区块奖励', '数字货币', '减半', '交易费'],
    events: [
      ['2009', '网络启动', '初始区块补贴为 50 BTC。'],
      ['2012', '首次减半', '区块高度达到 210,000，补贴降至 25 BTC。'],
      ['2016', '第二次减半', '区块高度达到 420,000，补贴降至 12.5 BTC。'],
      ['2020', '第三次减半', '区块高度达到 630,000，补贴降至 6.25 BTC。'],
      ['2024', '第四次减半', '区块高度达到 840,000，补贴降至 3.125 BTC。'],
    ],
    metrics: [
      ['2,100 万', '发行上限（枚）', '按协议规则取近似值'],
      ['21 万', '减半间隔（区块）', '历次减半相隔的区块数'],
      ['10 分钟', '目标平均出块间隔', '单个区块实际耗时会波动'],
      ['3.125 BTC', '第四次减半后的补贴', '每个区块，不含交易费'],
    ],
    trend: ['减半年份的区块补贴', '年份', '补贴（BTC / 区块）', [['2009', 50], ['2012', 25], ['2016', 12.5], ['2020', 6.25], ['2024', 3.125]]],
    caveats: [
      ['时间只能估算', '减半取决于区块高度，未来的具体日期会随实际出块速度变化。'],
      ['补贴与总收入有区别', '矿工还可以获得交易费，补贴减半并不意味着收入同步减半。'],
      ['发行规则无法预测行情', '供应增速由协议规定，市场需求、流动性和价格仍会变化。'],
    ],
    participants: [
      ['矿工', '提供算力', '在补贴、交易费和运行成本之间寻找平衡。'],
      ['节点运营者', '核对记录', '依据共同使用的规则验证区块。'],
      ['用户', '发起交易', '权衡支付的手续费与等待交易确认的时间。'],
    ],
    relations: [['用户', '矿工', '付费'], ['矿工', '节点运营者', '广播'], ['节点运营者', '用户', '验证']],
    dynamics: '随着补贴逐步减少，交易费在矿工收入中的相对重要性可能上升。实际占比取决于用户需求。',
    refs: [
      ['Bitcoin.org · 历次减半数据', 'https://bitcoin.org/en/halving'],
      ['Bitcoin Wiki · 发行计划与区块补贴', 'https://en.bitcoin.it/Controlled_supply'],
    ],
  },
  '2008 年金融危机': {
    type: 'EVENT',
    aliases: ['金融危机', '次贷危机', '2008年全球金融危机', '2008金融危机', '全球金融危机', '2008 financial crisis'],
    title: '美国住房市场的下行如何传导到就业',
    subtitle: '美国经济于 2007 年 12 月进入衰退。到 2009 年 6 月衰退结束后，就业市场仍然承压。',
    tags: ['住房市场', '信贷', '失业率', '美联储'],
    events: [
      ['2006', '房价从高位回落', '美国房价在年中达到高位，随后走低。'],
      ['2007', '经济进入衰退', '美国 12 月失业率为 5.0%。'],
      ['2008', '金融市场承压', '11 月，美联储宣布将购买机构抵押贷款支持证券等资产。'],
      ['2009.06', '经济衰退结束', '美国经济活动触底，劳动力市场尚未同步恢复。'],
      ['2009.10', '失业率达到 10.0%', '高失业率持续影响家庭收入和消费。'],
    ],
    metrics: [
      ['18 个月', '美国衰退持续时间', '2007 年 12 月至 2009 年 6 月'],
      ['约 30%', '美国平均房价跌幅', '从 2006 年中高位至 2009 年中'],
      ['57%', '标普 500 指数跌幅', '2007 年 10 月高点至 2009 年 3 月低点'],
      ['10.0%', '美国失业率高点', '2009 年 10 月，经季节调整'],
    ],
    trend: ['美国失业率（经季节调整）', '月份', '失业率（%）', [['2007-12', 5], ['2009-06', 9.5], ['2009-10', 10]]],
    caveats: [
      ['经济复苏与就业错位', '判断危机何时结束，需要区分整体经济活动与就业指标。'],
      ['全国均值掩盖地区差异', '住房市场表现各地有别，全美平均跌幅不能用于推算单套住房损失。'],
      ['时间区间不同', '房价和股指的起止点不同，直接比较跌幅会忽略持续时间。'],
    ],
    participants: [
      ['家庭', '借款人', '房价下行时仍需按期偿还贷款。'],
      ['金融机构', '信贷提供者', '处理资产损失并保证自身融资。'],
      ['美联储', '中央银行', '缓解金融市场流动性压力，支持经济活动。'],
    ],
    relations: [['美联储', '金融机构', '监管'], ['金融机构', '家庭', '贷款']],
    dynamics: '住房贬值削弱抵押品价值，放贷趋紧又可能压低消费和投资。收入下滑时，借款家庭还会面临更大的还款压力。',
    refs: [
      ['美联储历史资料 · 2007 至 2009 年美国经济衰退', 'https://www.federalreservehistory.org/essays/great-recession-of-200709'],
      ['美国劳工统计局 · 衰退期间的就业数据', 'https://www.bls.gov/spotlight/2012/the-recession-of-2007-2009/home.htm'],
    ],
  },
  世界杯: {
    type: 'EVENT',
    aliases: ['男足世界杯', '足球世界杯', 'FIFA World Cup', 'World Cup'],
    title: '从 13 支球队到 32 支，男足世界杯如何扩容',
    subtitle: '回顾 1930 至 2022 年决赛圈的参赛规模，看看名额增加如何改变比赛组织和球队机会。',
    tags: ['国际足联', '足球', '阿根廷', '赛事组织'],
    events: [
      ['1930', '首届比赛在乌拉圭举办', '13 支国家队参加决赛圈比赛。'],
      ['1954', '瑞士世界杯', '此后连续八届比赛均有 16 支球队参赛。'],
      ['1982', '西班牙世界杯', '决赛圈扩至 24 支球队。'],
      ['1998', '法国世界杯', '决赛圈进一步增加到 32 支球队。'],
      ['2002', '韩国和日本联合举办', '赛事在两国举行，参赛规模维持 32 队。'],
      ['2022', '阿根廷在卡塔尔夺冠', '继 1978 年和 1986 年后，阿根廷第三次赢得世界杯。'],
    ],
    metrics: [
      ['13 支', '首届参赛队伍', '1930 年乌拉圭'],
      ['24 支', '首次扩至 24 队', '1982 年西班牙'],
      ['32 支', '2022 年参赛规模', '从 1998 年起连续七届维持相同规模'],
      ['3 次', '阿根廷夺冠次数', '截至 2022 年'],
    ],
    trend: ['部分届次的决赛圈参赛规模', '举办年份', '球队数（支）', [['1930', 13], ['1954', 16], ['1982', 24], ['1998', 32], ['2022', 32]]],
    caveats: [
      ['样本年份间距不同', '图表选取部分届次。早期参赛队伍曾有增减，规模没有逐届上升。'],
      ['跨届成绩难直接比较', '参赛规模、赛制和对手的变化，都会影响一支球队的晋级机会。'],
      ['举办成本', '更多参赛队伍意味着更复杂的住宿、交通和场馆调度。'],
    ],
    participants: [
      ['国际足联', '赛事组织者', '协调名额分配与赛制安排。'],
      ['东道主', '承办者', '在场馆建设、旅游收益和赛后利用之间取舍。'],
      ['参赛队伍', '竞技主体', '争取参赛席位，并适应赛程和场地。'],
    ],
    relations: [['国际足联', '东道主', '合作'], ['东道主', '参赛队伍', '接待'], ['国际足联', '参赛队伍', '组织']],
    dynamics: '扩军让更多国家队有机会参赛，也会增加赛事组织难度。名额如何分配与赛制怎样调整直接影响不同地区的机会。',
    refs: [
      ['国际足联 · 历届世界杯参赛队伍数量', 'https://www.fifa.com/pt/articles/numero-selecoes-copa-do-mundo-historia'],
      ['国际足联 · 阿根廷在卡塔尔夺冠回顾', 'https://www.fifa.com/es/articles/que-seleccion-gano-la-ultima-copa-mundial-de-la-fifa-qatar-2022'],
    ],
  },
}

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, '')

export function demoOptions(query: string): ClarifyOption[] {
  if (!['苹果', 'apple'].includes(normalize(query))) return []
  return (['iPhone', '乔布斯'] as const).map(topic => ({
    label: topic, searchQuery: topic, entityType: profiles[topic].type, description: profiles[topic].title,
  }))
}

/** 只匹配完整别名，避免把“女足世界杯”或“马斯克传记作者”指向错误的档案。 */
export function findDemo(query: string, entityType?: EntityType) {
  const term = normalize(query)
  const topic = DEMO_TOPICS.find(name =>
    [name, ...profiles[name].aliases].some(alias => normalize(alias) === term),
  )
  if (!topic) return null
  const p = profiles[topic]
  if (entityType && entityType !== p.type) return null
  const [label, xLabel, yLabel, points] = p.trend
  const cards: IntelCard[] = [
    { cardType: 'verdict', payload: { title: p.title, subtitle: p.subtitle, tags: p.tags } },
    { cardType: 'timeline', payload: { events: p.events.map(([year, title, description]) => ({ year, title, description })) } },
    { cardType: 'achievements', payload: { items: p.metrics.map(([metric, label, context]) => ({ metric, label, context })) } },
    { cardType: 'trends', payload: { xLabel, yLabel, trends: [{ label, points: points.map(([x, y]) => ({ x, y })) }] } },
    { cardType: 'darkside', payload: { controversies: p.caveats.map(([title, detail]) => ({ title, detail, severity: 'low' })) } },
    { cardType: 'gameplay', payload: {
      stakeholders: p.participants.map(([name, position, interest]) => ({ name, position, interest })),
      relations: p.relations.map(([from, to, relation]) => ({ from, to, relation })),
      dynamics: p.dynamics,
    } },
  ]
  const sources: IntelSource[] = p.refs.map(([title, url]) => ({ title, url }))
  return { topic, entityType: p.type, cards, sources, images: [], sourceStats: null }
}

export function demoComparison(queryA: string, queryB: string) {
  const a = findDemo(queryA)
  const b = findDemo(queryB)
  if (!a || !b || a.topic === b.topic) return null
  const pair = [a.topic, b.topic]
  if (pair.includes('马斯克') && pair.includes('乔布斯')) {
    return '**共同点**  两人都把工程、产品设计和商业化放在一起推进。\n**关键差异**  马斯克在电动汽车与航天领域面对产能和复用成本的约束。乔布斯在消费电子领域借助软硬件整合与内容授权扩大用户群。\n**读数提示**  汽车年度交付量和歌曲累计销量口径不同，不能按数值大小评价个人贡献。'
  }
  return pair.map(topic => `**${topic}**  ${profiles[topic].subtitle}`).join('\n') +
    '\n**读数提示**  两组数据的时间范围和单位不同，可分别从时间线追踪其关键变化。'
}
