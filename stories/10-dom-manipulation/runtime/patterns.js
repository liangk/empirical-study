#!/usr/bin/env node
/**
 * The five patterns of Study 08 again, and the ones its detector and core-engine 1.8.0 report but
 * nobody had measured. Writes results/patterns.json. PLAYWRIGHT as in harness.js.
 */
const fs = require('fs');
const path = require('path');
const { time } = require('./harness');
const ROWS = "host.innerHTML = Array.from({length:n},(_,i)=>'<div class=item>'+i+'</div>').join(''); return [...host.children];";
const BOXES = "host.innerHTML = '<span class=box></span>'.repeat(n); return [...host.children];";
const five = "el.style.backgroundColor='#e74c3c';el.style.color='#fff';el.style.padding='2px';el.style.borderRadius='2px';el.style.transform='scale(1.1)';";
const P = {
  // BM-01 as published: one element, 0.001 px more each time
  'BM-01 as published': { setup: "host.innerHTML='<div id=target style=width:100px></div>'; return host.firstChild;", run: "for(let i=0;i<n;i++) x.style.width=(x.offsetWidth+0.001)+'px';" },
  'BM-01 as published, one read': { setup: "host.innerHTML='<div id=target style=width:100px></div>'; return host.firstChild;", run: "const w=x.offsetWidth; for(let i=0;i<n;i++) x.style.width=(w+(i%10)*0.001)+'px';" },
  // The article's "real-world equivalent"
  'each: read height, write height': { setup: ROWS, run: "x.forEach(el=>{el.style.height=(el.offsetHeight+10)+'px'});" },
  'all reads, then all writes': { setup: ROWS, run: "const h=x.map(el=>el.offsetHeight); x.forEach((el,i)=>{el.style.height=(h[i]+10)+'px'});" },
  'only reads, nothing written': { setup: ROWS, run: "let s=0; for(const el of x) s+=el.offsetHeight; x.s=s;" },
  'each: read, write transform': { setup: ROWS, run: "x.forEach(el=>{el.style.transform='translateX('+el.offsetHeight+'px)'});" },
  'each: append, read scrollHeight': { setup: '', run: "for(let i=0;i<n;i++){const d=document.createElement('div');d.textContent=i;host.appendChild(d);host.s=host.scrollHeight;}" },
  // Writes that change nothing the browser has to work out again, and layouts of other kinds
  'each: add an unused class, read computed display': { setup: ROWS, run: "for(const el of x){ if(getComputedStyle(el).display!=='none') el.classList.add('zz'); }"},
  'each: add a class with a rule, read computed display': { setup: ROWS, run: "for(const el of x){ if(getComputedStyle(el).display!=='none') el.classList.add('on'); }"},
  'each: add an unused class, read rect': { setup: ROWS, run: "for(const el of x){ el.classList.add('zz'); el.r=el.getBoundingClientRect().width; }"},
  'each: set a data attribute, read clientHeight': { setup: ROWS, run: "for(const el of x){ el.r=el.clientHeight; el.setAttribute('data-x','1'); }"},
  'each: write color, read computed color': { setup: ROWS, run: "for(const el of x){ el.style.color='red'; el.r=getComputedStyle(el).color; }"},
  'each: scrollTop = 0, read scrollHeight': { setup: ROWS, run: "for(const el of x){ el.scrollTop=0; el.r=el.scrollHeight; }"},
  'svg: append text, getBBox': { setup:"host.innerHTML='<svg width=1000 height=1000></svg>';return host.firstChild", run: "for(let i=0;i<n;i++){const t=document.createElementNS('http://www.w3.org/2000/svg','text');t.textContent='node '+i;x.appendChild(t);x.s=t.getBBox().width;}"},
  'svg: append all, then getBBox': { setup:"host.innerHTML='<svg width=1000 height=1000></svg>';return host.firstChild", run: "const l=[];for(let i=0;i<n;i++){const t=document.createElementNS('http://www.w3.org/2000/svg','text');t.textContent='node '+i;x.appendChild(t);l.push(t);}for(const t of l)x.s=t.getBBox().width;"},
  'one span, new text, read offsetWidth': { setup:"host.innerHTML='<span style=\"position:absolute;white-space:nowrap\"></span>';return host.firstChild", run: "for(let i=0;i<n;i++){x.textContent='some text '+i;x.s=x.offsetWidth;}"},
  // BM-02
  'innerHTML +=': { run: "for(let i=0;i<n;i++) host.innerHTML+='<div class=item>'+i+'</div>';", verify: 'return host.children.length' },
  'join, innerHTML once': { run: "host.innerHTML=Array.from({length:n},(_,i)=>'<div class=item>'+i+'</div>').join('');", verify: 'return host.children.length' },
  'insertAdjacentHTML': { run: "for(let i=0;i<n;i++) host.insertAdjacentHTML('beforeend','<div class=item>'+i+'</div>');", verify: 'return host.children.length' },
  'textContent +=': { run: "for(let i=0;i<n;i++) host.textContent+=i+' ';", verify: 'return host.textContent.length' },
  'innerHTML = on a new element each': { run: "for(let i=0;i<n;i++){const d=document.createElement('div');d.className='item';d.innerHTML=String(i);host.appendChild(d);}", verify: 'return host.children.length' },
  // BM-03
  '5 styles each': { setup: BOXES, run: `x.forEach(el=>{${five}});` },
  '1 class each': { setup: BOXES, run: "x.forEach(el=>el.classList.add('on'));" },
  '1 style each': { setup: BOXES, run: "x.forEach(el=>{el.style.backgroundColor='#e74c3c'});" },
  // BM-04
  'getElementById each time': { setup: ROWS + '', run: "x[n-1].id='t'; for(let i=0;i<n;i++) document.getElementById('t').dataset.i=i;" },
  'getElementById once': { setup: ROWS, run: "x[n-1].id='t'; const el=document.getElementById('t'); for(let i=0;i<n;i++) el.dataset.i=i;" },
  'querySelector by class each time, last of n': { setup: ROWS, run: "x[n-1].className='item t'; for(let i=0;i<n;i++) host.querySelector('.t').title=i;" },
  'querySelectorAll of all n each time': { setup: ROWS, run: "for(let i=0;i<n;i++) host.querySelectorAll('.item')[i].title=i;" },
  'querySelectorAll once': { setup: ROWS, run: "const l=host.querySelectorAll('.item'); for(let i=0;i<n;i++) l[i].title=i;" },
  // BM-05 and the other calls core-engine 1.8.0 reports
  'appendChild': { run: "for(let i=0;i<n;i++){const d=document.createElement('div');d.textContent=i;host.appendChild(d);}", verify: 'return host.children.length' },
  'fragment': { run: "const f=document.createDocumentFragment(); for(let i=0;i<n;i++){const d=document.createElement('div');d.textContent=i;f.appendChild(d);} host.appendChild(f);", verify: 'return host.children.length' },
  'insertBefore the first': { run: "for(let i=0;i<n;i++){const d=document.createElement('div');d.textContent=i;host.insertBefore(d,host.firstChild);}", verify: 'return host.children.length' },
  'removeChild while there is one': { setup: ROWS, run: 'while(host.firstChild) host.removeChild(host.firstChild);', verify: 'return host.children.length' },
  'replaceChildren()': { setup: ROWS, run: 'host.replaceChildren();', verify: 'return host.children.length' },
};
(async () => {
  const cases = [];
  for (const [name, p] of Object.entries(P)) for (const n of [10, 100, 1000, 5000]) cases.push({ name, n, others: 0, ...p });
  for (const name of ['each: read height, write height', 'all reads, then all writes', 'appendChild', 'fragment', 'each: append, read scrollHeight', 'each: read, write transform']) for (const n of [100, 1000]) cases.push({ name, n, others: 2000, ...P[name] });
  const out = await time(cases);
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'patterns.json'), `${JSON.stringify(out, null, 1)}\n`);
  const by = new Map(); for (const r of out.results) { const k = `${r.name}${r.others ? ` (+${r.others} rows)` : ''}`; by.set(k, [...(by.get(k) || []), `${r.n}: ${r.ms} (${r.layouts})`]); }
  console.log(out.chromium); for (const [k, v] of by) console.log(k.padEnd(52), v.join('  '));
})();
