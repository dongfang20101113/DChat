(() => {
  const $ = id => document.getElementById(id);
  const search=document.querySelector('input');
  let items=[], latest=false, limit=24;
  for(let i=0;i<24;i++){
    const ring=document.createElementNS('http://www.w3.org/2000/svg','ellipse');
    const attrs={cx:180,cy:110,rx:130,ry:45+i,transform:'rotate('+(i*4-70)+' 180 110)',
      stroke:i%4?'currentColor':'var(--accent-cyan)',fill:'none',opacity:.42+i/50};
    for(const [key,value] of Object.entries(attrs)) ring.setAttribute(key,value);
    $('art').append(ring);
  }
  function node(type,text){
    const el=document.createElement(type);
    el.textContent=text;
    return el;
  }
  function render(){
    const q=search.value.trim().toLowerCase();
    const result=items.filter(a=>a.title.toLowerCase().includes(q));
    if(latest)result.sort((a,b)=>b.created-a.created);
    $('count').textContent=result.length ? result.length+' 个作品 · 近 7 天数据' :
      q?'没有匹配的作品':'还没有公开展示的作品';
    const rows=document.createDocumentFragment();
    result.slice(0,limit).forEach((app,i)=>{
      const li=node('li',''),link=node('a',''),info=node('div','');
      link.href=app.path;
      const rank=node('b',String(i+1).padStart(2,'0'));
      const title=app.title.trim();
      const icon=node('i',Array.from(title)[0]||'◇');
      icon.className='tone'+(parseInt(app.path.slice(-2),16)%4);
      info.append(node('h2',title&&title!=='HTML'?title:'HTML 小程序 · '+app.path.slice(-6)),
        node('span',new Date(app.created*1000).toLocaleDateString('zh-CN')+' 发布'));
      const stats=node('div','');
      stats.className='stats';
      stats.append(node('strong',app.visitors+' 访客'),node('span',app.engaged+' 深度访问 · '+app.returning+' 回访'));
      link.append(rank,icon,info,stats,node('em','↗'));li.append(link);rows.append(li);
    });
    $('list').replaceChildren(rows);
    $('more').hidden=result.length<=limit;
  }
  function sort(value){
    latest=value;limit=24;
    $('hot').setAttribute('aria-pressed',!latest);
    $('recent').setAttribute('aria-pressed',latest);
    render();
  }
  async function load(){
    if($('refresh').disabled)return;
    $('refresh').disabled=true;
    try{
      const res=await fetch('/apps/catalog');
      if(!res.ok)throw Error();
      items=await res.json();render();
    }catch{ $('count').textContent='更新失败，请稍后刷新。'; }
    finally{ $('refresh').disabled=false; }
  }
  $('refresh').onclick=load;
  $('more').onclick=()=>{limit+=24;render()};
  $('hot').onclick=()=>sort(false);
  $('recent').onclick=()=>sort(true);
  search.oninput=()=>{limit=24;render()};
  window.addEventListener('pageshow',load);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)load()});
})();
