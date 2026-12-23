import type { Draft } from './types'

// Edited from the historical examples shipped with the search experience.
const entries:[string,string,string,string,[string,string,string,string,boolean?][]][] = [
  ['乔布斯与苹果的起点','1976 年，乔布斯与沃兹尼亚克等人共同创办苹果。1985 年离开苹果后，乔布斯创办了 NeXT。苹果后来收购 NeXT，乔布斯重返苹果。','斯坦福大学 · 乔布斯 2005 年演讲','https://news.stanford.edu/stories/2005/06/youve-got-find-love-jobs-says',[
    ['乔布斯','共同创办','苹果','1976'],['沃兹尼亚克','共同创办','苹果','1976'],['乔布斯','创办','NeXT','1985'],['苹果','收购','NeXT','1997'],
  ]],
  ['iPod 如何把音乐装进口袋','2001 年，苹果发布 iPod。按上市时苹果给出的估算，用户可以在这台随身设备上存储约 1,000 首歌。iPod 可以与 Mac 上的 iTunes 同步。','苹果 · 初代 iPod 发布','https://www.apple.com/newsroom/2001/10/23Apple-Presents-iPod/',[
    ['苹果','发布','iPod','2001'],['iPod','同步音乐','iTunes','2001'],['iTunes','运行于','Mac','2001'],
  ]],
  ['音乐商店首周销量','苹果在 2003 年公布，iTunes 音乐商店上线第一周售出超过 100 万首歌曲。商店、曲库和播放器的结合，可能推动了数字音乐购买。销量本身无法证明这种因果关系。','苹果 · 音乐商店上线第一周','https://www.apple.com/newsroom/2003/05/05iTunes-Music-Store-Sells-Over-One-Million-Songs-in-First-Week/',[
    ['苹果','运营','iTunes 音乐商店','2003'],['iTunes','整合','iTunes 音乐商店','2003'],['iTunes 音乐商店','可能推动','数字音乐购买','2003',true],
  ]],
  ['从 iPod 到初代 iPhone','2007 年 1 月，苹果公布第一代 iPhone。它把手机、宽屏 iPod 和互联网通信功能组合在一台设备上，并采用多点触控屏幕。','苹果 · 初代 iPhone 发布','https://www.apple.com/newsroom/2007/01/09Apple-Reinvents-the-Phone-with-iPhone/',[
    ['苹果','发布','iPhone','2007'],['iPhone','采用','多点触控','2007'],['iPhone','整合播放功能','iPod','2007'],['iPhone','支持','互联网通信','2007'],
  ]],
  ['首周末销量的统计口径','2013 年，苹果公布 iPhone 5s 和 5c 首周末共计约 900 万部的销量。这个数字包含两款手机，不能解读为一款机型的销量。','苹果 · 两款新品首周末销量','https://www.apple.com/newsroom/2013/09/23First-Weekend-iPhone-Sales-Top-Nine-Million-Sets-New-Record/',[
    ['iPhone','系列机型','iPhone 5s','2013'],['iPhone','系列机型','iPhone 5c','2013'],
  ]],
]
export const kit:Draft[] = entries.map(([title,text,source,url,links],index)=>({
  kind:'web',title,text,summary:text,folder:'苹果产品史',tags:['示例',index === 0?'创业':index<3?'音乐':'手机'],
  entities:[...new Set(links.flatMap(([a,,b])=>[a,b]))],sources:[{title:source,url}],originId:'kit-apple-'+index,
  relations:links.map(([from,relation,to,date,inferred])=>({from,relation,to,date,inferred,url,evidence:text})),
}))
