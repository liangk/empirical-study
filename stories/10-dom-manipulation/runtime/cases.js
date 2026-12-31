#!/usr/bin/env node
/**
 * The loops in eval/places-tune.tsv that are worth changing, as small copies on made-up content, before
 * and after the fix. Writes results/cases.json. PLAYWRIGHT as in harness.js.
 */
const fs = require('fs');
const path = require('path');
const { time } = require('./harness');
const same = 'return x.out.join().length + ":" + x.out.slice(-3).join()';
const CASES = [
  // pdf.js, web/pdf_thumbnail_viewer.js: a placeholder for every page that is dragged, as high as its thumbnail
  ['pdf.js', "host.innerHTML=Array.from({length:n},(_,i)=>'<div class=thumb><div class=img style=\"height:'+(100+i%7)+'px\">'+i+'</div></div>').join('');return {els:[...host.querySelectorAll('.img')],out:[]};",
    "for(const el of x.els){const p=document.createElement('div');p.style.height=getComputedStyle(el).height;el.after(p);el.classList.add('on');x.out.push(p.style.height);}",
    "const h=x.els.map(el=>getComputedStyle(el).height);x.els.forEach((el,i)=>{const p=document.createElement('div');p.style.height=h[i];el.after(p);el.classList.add('on');x.out.push(p.style.height);});", same, [100, 1000]],
  // trigger.dev, MiddleTruncate.tsx: every label of a table is shortened in the middle, one letter at a time. n labels
  ['trigger.dev', "host.innerHTML='<span style=\"position:absolute;visibility:hidden;white-space:nowrap\"></span>'+Array.from({length:n},(_,i)=>'<div class=row>'+i+'</div>').join('');return {m:host.firstChild,out:[],t:Array.from({length:n},(_,i)=>'packages/webapp/app/components/some-folder/a-long-file-name-that-does-not-fit-'+i+'.tsx')};",
    "for(const t of x.t){let s=0,e=0;while(s+e<t.length){x.m.textContent=t.slice(0,s+1)+'…'+(e?t.slice(-e):'');if(x.m.offsetWidth>300)break;s++;if(s+e>=t.length)break;x.m.textContent=t.slice(0,s)+'…'+t.slice(-(e+1));if(x.m.offsetWidth>300)break;e++;}x.out.push(s+e);}",
    "for(const t of x.t){let lo=0,hi=t.length-1;while(lo<hi){const k=Math.ceil((lo+hi)/2),s=Math.ceil(k/2),e=k-s;x.m.textContent=t.slice(0,s)+'…'+(e?t.slice(-e):'');if(x.m.offsetWidth>300)hi=k-1;else lo=k;}x.out.push(lo);}", same, [25, 100]],
  // Highcharts Grid, RowsVirtualizer.ts: the height of every visible row is set to that of its first cell, while scrolling
  ['Highcharts Grid', "host.innerHTML=Array.from({length:n},(_,i)=>'<div class=row style=\"height:20px\"><div class=cell>'+i+'</div><div class=cell>b</div></div>').join('');return {els:[...host.children],out:[]};",
    "for(const el of x.els){el.style.height='';const h=el.firstChild.offsetHeight;el.style.height=h+'px';x.out.push(h);}",
    "for(const el of x.els)el.style.height='';const h=x.els.map(el=>el.firstChild.offsetHeight);x.els.forEach((el,i)=>{el.style.height=h[i]+'px';x.out.push(h[i]);});", same, [30, 60]],
  // Tabulator, VirtualDomVertical.js: rows that come into view are put in and measured one by one
  ['Tabulator', "host.innerHTML=Array.from({length:60},(_,i)=>'<div class=row><div class=cell>'+i+'</div></div>').join('');return {n,out:[]};",
    "for(let i=0;i<x.n;i++){const r=document.createElement('div');r.className='row';r.innerHTML='<div class=cell>new '+i+'</div><div class=cell>b</div>';host.insertBefore(r,host.firstChild);x.out.push(r.offsetHeight);}",
    "const l=[];for(let i=0;i<x.n;i++){const r=document.createElement('div');r.className='row';r.innerHTML='<div class=cell>new '+i+'</div><div class=cell>b</div>';host.insertBefore(r,host.firstChild);l.push(r);}for(const r of l)x.out.push(r.offsetHeight);", same, [10, 90]],
];
(async () => {
  const cases = CASES.flatMap(([name, setup, before, after, verify, sizes]) => sizes.flatMap((n) => [{ name: `${name}, as written`, n, setup, run: before, verify, others: 300 }, { name: `${name}, changed`, n, setup, run: after, verify, others: 300 }]));
  const out = await time(cases, { trials: 11 });
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'cases.json'), `${JSON.stringify(out, null, 1)}\n`);
  for (const r of out.results) console.log(r.name.padEnd(30), r.n, `${r.ms} ms`, `${r.layouts} layouts`, r.check);
})();
