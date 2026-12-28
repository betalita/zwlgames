'use strict';
const {createHash}=require('node:crypto');
const {isMediaUrl,isHupuUrl,HUPU_AUTHORS,DAILY_AUTHOR}=require('./high-school-lib/high-school-media-evidence');
const {plain}=require('./high-school-lib/high-school-external');
const LISTING='https://news.zhibo8.com/nba/';
const ZHIBO_ARCHIVE='https://news.zhibo8.com/nba/more.htm?label=CBA';
const DAILY_PAGES=[2,3,4,5].map(n=>'https://bbs.hupu.com/764-'+n);
const DAILY_ARCHIVE=DAILY_PAGES[0];
const HUPU_LISTINGS=['https://bbs.hupu.com/cba','https://bbs.hupu.com/764'];
// The time displayed next to a thread is the last reply, not publication.
// Use the board's creation timestamp only to shortlist the verified author's
// daily roundups. The first post still has to pass the full evidence checks.
function dailyLinks(html,days){
 const raw=/<script\b[^>]*>\s*window\.\$\$data\s*=\s*([\s\S]*?)\s*;?\s*<\/script>/i.exec(html);
 if(!raw)return [];
 let threads;
 try{threads=JSON.parse(raw[1]).topic.threads.list;}catch{return [];}
 if(!Array.isArray(threads))return [];
 const links=[];
 for(const item of threads){
  if(item?.topicId!=='764'||item.author?.puid!==DAILY_AUTHOR||item.url!=='/'+item.tid+'.html'||
    typeof item.title!=='string'||!/^【留洋日报】/.test(item.title)||!Number.isSafeInteger(item.createdAt))continue;
  const url='https://bbs.hupu.com'+item.url,date=new Date(item.createdAt+8*3600000);
  if(isHupuUrl(url)&&Number.isFinite(+date)&&days.has(date.toISOString().slice(0,10)))links.push({url,title:item.title});
 }
 return links;
}
function parseMediaListing(html,names,listing=LISTING,days){
 const result=new Map();
 const hupu=HUPU_LISTINGS.includes(listing)||DAILY_PAGES.includes(listing);
 if(days?.size&&(listing===HUPU_LISTINGS[1]||DAILY_PAGES.includes(listing))){
  for(const link of dailyLinks(html,days))result.set(link.url,link);
 }
 const archiveDates=new Set();
 if(listing===ZHIBO_ARCHIVE)for(const day of days||[]){
  archiveDates.add(day);
  archiveDates.add(new Date(Date.parse(day)+86400000).toISOString().slice(0,10));
 }
 const markup=hupu?[...String(html).matchAll(/<li\b[^>]*class=["'][^"']*\bbbs-sl-web-post-body\b[^"']*["'][^>]*>[\s\S]*?<\/li>/gi)]
  .filter(item=>/<div\b[^>]*class=["']post-auth["'][^>]*>\s*<a\b[^>]*href=["']https:\/\/my\.hupu\.com\/(?:27066519444214|83237014757098)["']/i.test(item[0]))
  .map(item=>item[0]).join(''):String(html);
 for(const match of markup.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
  let url;try{url=new URL(match[1].replace(/&amp;/g,'&'),listing).href;}catch{continue;}
  const title=plain(match[2]);
  if(listing===ZHIBO_ARCHIVE&&!archiveDates.has(/\/(20\d\d-\d\d-\d\d)\//.exec(url)?.[1]))continue;
  if(isMediaUrl(url)&&isHupuUrl(url)===hupu&&
    (!isHupuUrl(url)||/class=["'][^"']*\bp-title\b/.test(match[0]))&&names.some(name=>title.includes(name))&&!/预告|回顾|场均|上赛季/.test(title))result.set(url,{url,title});
 }
 return [...result.values()].slice(0,12);
}
function parseHupuPage(input,sourceUrl,names){
 const script=/<script\b(?=[^>]*\bid=["']__NEXT_DATA__["'])[^>]*>([\s\S]*?)<\/script>/i.exec(input);
 if(!script)return null;
 let thread;
 try{thread=JSON.parse(script[1]).props.pageProps.detail.thread;}catch{return null;}
 const path=new URL(sourceUrl).pathname;
 if(!thread||thread.url!==path||'/' + thread.tid + '.html'!==path||thread.status!==0||
   thread.visibleRange!=='ALL_SEE'||!Object.hasOwn(HUPU_AUTHORS,thread.authorId)||
   !HUPU_AUTHORS[thread.authorId].includes(thread.fid)||typeof thread.content!=='string'||
   typeof thread.title!=='string'||!Number.isInteger(thread.createdAt))return null;
 const title=plain(thread.title),instant=new Date(thread.createdAt);
 // The first post sometimes nests a photo-only paragraph before the score.
 const content=thread.content.replace(/<p\b[^>]*>\s*(?:<img\b[^>]*>\s*)+<\/p>/gi,'');
 let paragraphs=[...content.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
  .map(m=>plain(m[1])).filter(p=>p&&!/^来源[：:]|^视频来源|^图片来源/.test(p));
 if(thread.authorId===DAILY_AUTHOR){
  const sections=[];
  for(let i=0;i+3<paragraphs.length;i++){
   // A long roundup may cover many schools. Keep every matching section
   // together so duplicated or contradictory rows still reach validation.
   if(names?.length&&!names.includes(paragraphs[i].split(/[（(]/,1)[0].trim()))continue;
   if(/^[^（(]+[（(]美高/.test(paragraphs[i])&&/^对手[：:]/.test(paragraphs[i+1])&&
      /^赛果[：:]/.test(paragraphs[i+2])&&/^数据[：:]/.test(paragraphs[i+3]))sections.push(...paragraphs.slice(i,i+4));
  }
  paragraphs=sections;
 }
 if(!title||!Number.isFinite(instant.getTime())||!paragraphs.length||paragraphs.length>12||
   paragraphs.some(p=>p.length>1000)||paragraphs.join('\n').length>4000)return null;
 return {sourceUrl,title,publishedAt:instant.toISOString(),paragraphs,publisher:thread.authorId,board:thread.fid,
  bodyHash:createHash('sha256').update(paragraphs.join('\n')).digest('hex')};
}
function parseMediaPage(input,sourceUrl,names){
 if(isHupuUrl(sourceUrl))return parseHupuPage(String(input),sourceUrl,names);
 if(!isMediaUrl(sourceUrl))return null;
 const html=String(input).replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi,'');
 const title=plain(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1]||'');
 const stamp=/(?:class=["'][^"']*(?:createtime|media-time)[^"']*["'][^>]*>|ms-controller=["']title_controller["'][^>]*>)\s*(20\d\d-\d\d-\d\d \d\d:\d\d:\d\d)/i.exec(html)?.[1];
 const opening=/<div\b(?=[^>]*\bid=["'](?:content|signals)["'])[^>]*>/i.exec(html);
 if(!title||!stamp||!opening)return null;
 let depth=1,end=null;
 const rest=html.slice(opening.index+opening[0].length);
 for(const tag of rest.matchAll(/<\/?div\b[^>]*>/gi)){
  depth+=/^<\//.test(tag[0])?-1:1;
  if(depth===0){end=tag.index;break;}
 }
 if(end==null)return null;
 const paragraphs=[...rest.slice(0,end).matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
  .map(m=>plain(m[1])).filter(p=>p&&!/^视频来源|^图片来源|^点击/.test(p));
 if(!paragraphs.length||paragraphs.length>12||paragraphs.join('\n').length>4000)return null;
 const instant=new Date(stamp.replace(' ','T')+'+08:00');if(!Number.isFinite(instant.getTime()))return null;
 return {sourceUrl,title,publishedAt:instant.toISOString(),paragraphs,
  bodyHash:createHash('sha256').update(paragraphs.join('\n')).digest('hex')};
}
module.exports={DAILY_PAGES,ZHIBO_ARCHIVE,DAILY_ARCHIVE,LISTING,HUPU_LISTINGS,parseMediaListing,parseMediaPage};
