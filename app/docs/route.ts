import { NextRequest } from 'next/server'
export const dynamic = 'force-dynamic'
import { BUSINESS } from '@/lib/business'

// The public "Company documents" page: /docs. Not linked from the website and not indexed by search
// engines, but open to anyone with the link. It's one self-contained HTML page (no app scripts),
// so the marketing site can pass /docs through to this app and it still works on that domain.
// Data comes from /api/public-docs (relative, so it works on either domain).
export async function GET(req: NextRequest) {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || `https://${req.headers.get('host') || ''}`).replace(/\/$/, '')
  const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
  const name = esc(BUSINESS.name), phone = esc(BUSINESS.phone), tel = esc(BUSINESS.phone.replace(/\D/g, ''))
  const logo = esc(appUrl + BUSINESS.logo)

  const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${name} — Company Documents</title>
<style>
:root{--brand:${BUSINESS.brand};--dark:${BUSINESS.brandDark};--ink:#111827;--muted:#6b7280;--line:#e5e7eb;--bg:#f6f5f2;--card:#fff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}
[hidden]{display:none!important}
.wrap{max-width:760px;margin:0 auto;padding:28px 16px 60px}
header{display:flex;align-items:center;gap:14px;margin-bottom:22px}header img{height:56px;width:auto;max-width:200px;object-fit:contain}
h1{font-size:24px;margin:0;color:var(--dark)}.sub{color:var(--muted);margin:2px 0 0}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px;margin-bottom:16px;box-shadow:0 1px 2px rgba(0,0,0,.03)}
h2{font-size:16px;margin:0 0 12px}.m{color:var(--muted);font-size:13px}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding-bottom:12px;margin-bottom:4px;border-bottom:1px solid var(--line)}
.bar .all{display:flex;align-items:center;gap:8px;font-weight:600;font-size:14px;margin-right:auto;cursor:pointer}
.doc{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--line)}.doc:first-child{border-top:0}
.doc input[type=checkbox],.bar input{width:18px;height:18px;accent-color:var(--brand);flex:0 0 auto}
.ico{flex:0 0 40px;height:40px;border-radius:10px;background:color-mix(in srgb,var(--brand) 14%,#fff);color:var(--dark);display:grid;place-items:center;font-weight:800;font-size:11px}
.meta{flex:1;min-width:0}.t{font-weight:700}.acts{display:flex;gap:6px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:0;border-radius:10px;padding:9px 13px;font:inherit;font-size:14px;font-weight:700;cursor:pointer;text-decoration:none;white-space:nowrap}
.btn-p{background:var(--brand);color:#fff}.btn-p:hover{filter:brightness(.95)}.btn-o{background:#fff;color:var(--dark);border:1px solid var(--line)}.btn-o:hover{background:#fafafa}
.btn[disabled]{opacity:.55;cursor:default}
label{display:block;font-size:12px;font-weight:700;color:#4b5563;margin:12px 0 4px}
input[type=text],input[type=email],input[type=tel],input:not([type]){width:100%;padding:10px 12px;border:1px solid #d1d5db;border-radius:10px;font:inherit;background:#fff}
input:focus{outline:2px solid color-mix(in srgb,var(--brand) 40%,#fff);border-color:var(--brand)}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}
.row{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap}.row>div{flex:1;min-width:200px}
.panel{margin-top:12px;padding:14px;border:1px solid var(--line);border-radius:12px;background:#fafaf9}
.found{margin-top:12px;padding:14px;border-radius:12px;background:color-mix(in srgb,var(--brand) 8%,#fff);border:1px solid color-mix(in srgb,var(--brand) 30%,#fff)}
.found .doc{border-top-color:color-mix(in srgb,var(--brand) 20%,#fff)}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.msg{margin-top:12px;padding:10px 12px;border-radius:10px;font-size:14px}.ok{background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0}.err{background:#fef2f2;color:#991b1b;border:1px solid #fecaca}
.empty{color:var(--muted)}footer{color:var(--muted);font-size:13px;text-align:center;margin-top:24px}
@media(max-width:560px){.grid{grid-template-columns:1fr}.doc{flex-wrap:wrap}.acts{width:100%;padding-left:30px}.acts .btn{flex:1}}
</style></head>
<body><div class="wrap">
<header><img src="${logo}" alt="${name}" onerror="this.remove()"><div><h1>Company Documents</h1><p class="sub">${name}</p></div></header>

<section class="card">
  <h2>Our documents</h2>
  <div id="docsBox"><p class="empty">Loading…</p></div>
  <div id="emailPanel" class="panel" hidden>
    <div class="m" id="emailWhat"></div>
    <div class="row">
      <div><label for="e-email">Email to</label><input id="e-email" type="email" autocomplete="email" placeholder="you@company.com"></div>
      <div><label for="e-name">Your name (optional)</label><input id="e-name" autocomplete="name"></div>
    </div>
    <div class="hp" aria-hidden="true"><input id="e-website" tabindex="-1" autocomplete="off"></div>
    <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-p" id="e-send" type="button">Send email</button><button class="btn btn-o" id="e-cancel" type="button">Cancel</button></div>
  </div>
  <div id="docsMsg"></div>
</section>

<section class="card" id="coiCard" hidden>
  <h2>Need a certificate of insurance?</h2>
  <p class="m" style="margin:-6px 0 12px">Enter your company name. If we already have a certificate made out to you, you can download it right away. If not, we’ll ask our insurance agent<span id="agency"></span> to issue one and email it to you.</p>
  <form id="coi" novalidate>
    <div class="row">
      <div><label for="f-company">Company name (certificate holder)</label><input id="f-company" name="company" autocomplete="organization" required></div>
      <button class="btn btn-p" id="check" type="submit">Continue</button>
    </div>
    <div id="found" class="found" hidden></div>
    <div id="more" hidden>
      <p class="m" id="moreNote" style="margin:14px 0 0"></p>
      <div class="grid">
        <div><label for="f-name">Your name</label><input id="f-name" name="name" autocomplete="name" required></div>
        <div><label for="f-phone">Phone number</label><input id="f-phone" name="phone" type="tel" autocomplete="tel" required></div>
      </div>
      <label for="f-street">Street address</label><input id="f-street" name="street" autocomplete="street-address" required>
      <div class="grid">
        <div><label for="f-city">City, state and ZIP</label><input id="f-city" name="city" placeholder="Milton, FL 32583" required></div>
        <div><label for="f-email">Email address</label><input id="f-email" name="email" type="email" autocomplete="email" required></div>
      </div>
      <div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
      <div style="margin-top:16px"><button class="btn btn-p" id="send" type="button">Request certificate</button></div>
    </div>
  </form>
  <div id="coiMsg"></div>
</section>
<footer>${name} · <a href="tel:${tel}" style="color:inherit">${phone}</a></footer>
</div>
<script>
(function(){
  var $=function(id){return document.getElementById(id)}, opened=Date.now(), docs=[], emailIds=null;
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function date(d){try{return new Date(d+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}catch(e){return d}}
  function note(el,ok,text){$(el).innerHTML='<div class="msg '+(ok?'ok':'err')+'">'+text+'</div>'}
  function post(action,body){return fetch('/api/public-docs?action='+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||'Something went wrong');return d})})}
  var short={w9:'W-9',coi:'COI',business_insurance:'INS',workers_comp:'WC',wc_exemption:'WC',license:'LIC',contract:'DOC',other:'DOC'};
  function row(x,withBox){
    return '<div class="doc">'+(withBox?'<input type="checkbox" class="pick" value="'+esc(x.id)+'" checked aria-label="Select '+esc(x.title)+'">':'')+
      '<div class="ico">'+esc(short[x.kind]||'COI')+'</div><div class="meta"><div class="t">'+esc(x.title)+'</div><div class="m">'+esc(x.kind_label||(x.holder?'Issued to '+x.holder:'Certificate of insurance'))+(x.expires_on?' · valid through '+esc(date(x.expires_on)):'')+(x.note?' · '+esc(x.note):'')+'</div></div>'+
      '<div class="acts"><a class="btn btn-o" href="/api/public-docs?id='+encodeURIComponent(x.id)+'&view=1" target="_blank" rel="nofollow noopener">View</a><a class="btn btn-o" href="/api/public-docs?id='+encodeURIComponent(x.id)+'" rel="nofollow">Download</a><button class="btn btn-o em" type="button" data-id="'+esc(x.id)+'" data-title="'+esc(x.title)+'">Email</button></div></div>';
  }
  // ticked boxes: our documents plus any certificate found by company name below
  function picked(){return Array.prototype.map.call(document.querySelectorAll('.pick:checked'),function(c){return c.value})}
  function syncBar(){var n=picked().length,total=document.querySelectorAll('.pick').length,all=n===total;if($('pickAll')){$('pickAll').checked=all;$('pickAll').indeterminate=n>0&&!all}
    var dl=all?'Download all':'Download '+n+' selected',em=all?'Email all':'Email '+n+' selected';
    ['dlSel','foundDl'].forEach(function(k){if($(k)){$(k).disabled=!n;$(k).textContent=dl}});
    ['emSel','foundEm'].forEach(function(k){if($(k)){$(k).disabled=!n;$(k).textContent=em}})}
  function dlPicked(){var ids=picked();if(!ids.length)return;
    location.href=ids.length===1?'/api/public-docs?id='+encodeURIComponent(ids[0]):'/api/public-docs?zip='+ids.map(encodeURIComponent).join(',')}
  function emPicked(){var ids=picked();if(!ids.length)return;openEmail(ids,ids.length===1?'1 document':(ids.length===document.querySelectorAll('.pick').length?'all ':'')+ids.length+' documents')}
  function openEmail(ids,label){emailIds=ids;$('emailWhat').innerHTML='Email <b>'+esc(label)+'</b> as '+(ids.length===1?'an attachment':'attachments')+'.';$('emailPanel').hidden=false;$('docsMsg').innerHTML='';$('e-email').focus()}
  document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.em');if(b)openEmail([b.getAttribute('data-id')],b.getAttribute('data-title'))});
  document.addEventListener('change',function(e){if(e.target.classList&&e.target.classList.contains('pick'))syncBar()});

  fetch('/api/public-docs',{cache:'no-store'}).then(function(r){return r.json()}).then(function(d){
    docs=d.docs||[];
    if(!docs.length){$('docsBox').innerHTML='<p class="empty">No documents are posted right now. Please call ${phone}.</p>'}
    else{
      $('docsBox').innerHTML='<div class="bar"><label class="all"><input type="checkbox" id="pickAll" checked> Select all</label><button class="btn btn-p" id="dlSel" type="button">Download all</button><button class="btn btn-o" id="emSel" type="button">Email all</button></div><div>'+docs.map(function(x){return row(x,true)}).join('')+'</div>';
      $('pickAll').onchange=function(){var on=this.checked;document.querySelectorAll('.pick').forEach(function(c){c.checked=on});syncBar()};
      $('dlSel').onclick=dlPicked;$('emSel').onclick=emPicked;
    }
    if(d.coi&&d.coi.enabled){$('coiCard').hidden=false;if(d.coi.agency)$('agency').textContent=', '+d.coi.agency+','}
  }).catch(function(){$('docsBox').innerHTML='<p class="empty">Documents couldn’t be loaded. Please refresh, or call ${phone}.</p>'});

  $('e-cancel').onclick=function(){$('emailPanel').hidden=true};
  $('e-send').onclick=function(){
    var em=$('e-email').value.trim();if(!/^[^\\s@]+@[^\\s@]+\\.[a-z]{2,}$/i.test(em)){note('docsMsg',false,'Please enter a valid email address.');$('e-email').focus();return}
    var btn=this;btn.disabled=true;btn.textContent='Sending…';
    post('email',{email:em,name:$('e-name').value,ids:emailIds,website:$('e-website').value,t:opened}).then(function(d){
      $('emailPanel').hidden=true;note('docsMsg',true,'<b>Sent.</b> Check '+esc(em)+' for '+(d.count===1?'the document':d.count+' documents')+'. It may take a minute, and look in spam if you don’t see it.');
    }).catch(function(err){note('docsMsg',false,esc(err.message))}).then(function(){btn.disabled=false;btn.textContent='Send email'});
  };

  // certificate of insurance: check for one already issued to this company first
  var lastCompany='';
  function showForm(text){$('more').hidden=false;$('moreNote').textContent=text;$('check').hidden=true;setTimeout(function(){$('f-name').focus()},50)}
  $('coi').onsubmit=function(e){
    e.preventDefault();if(!$('more').hidden){$('send').click();return}
    var company=$('f-company').value.trim();if(company.length<2){note('coiMsg',false,'Please enter your company name.');return}
    $('coiMsg').innerHTML='';$('check').disabled=true;$('check').textContent='Checking…';lastCompany=company;
    post('find',{company:company}).then(function(d){
      var c=d.certificates||[];
      if(c.length){
        $('found').hidden=false;$('found').innerHTML='<div class="t" style="margin-bottom:2px">Certificates we have on file matching '+esc(company)+'</div>'+
          '<div class="m" style="margin-bottom:6px">Ticked certificates are added to our documents above when you download or email them together.</div><div>'+c.map(function(x){return row(x,true)}).join('')+'</div>'+
          '<div class="bar" style="margin-top:10px;border:0;padding:0"><button class="btn btn-p" id="foundEm" type="button">Email</button><button class="btn btn-o" id="foundDl" type="button">Download</button><button class="btn btn-o" id="needNew" type="button">I need a new certificate</button></div>';
        $('foundEm').onclick=emPicked;$('foundDl').onclick=dlPicked;syncBar();
        $('check').hidden=true;
        $('needNew').onclick=function(){this.hidden=true;showForm('Fill in the rest and we’ll ask our insurance agent for a new certificate.')};
      } else showForm('We don’t have a certificate made out to '+company+' yet. Fill in the rest and we’ll request one.');
    }).catch(function(err){note('coiMsg',false,esc(err.message))}).then(function(){$('check').disabled=false;$('check').textContent='Continue'});
  };
  function clearFound(){$('found').hidden=true;$('found').innerHTML='';syncBar()}
  $('f-company').addEventListener('input',function(){if(this.value.trim()!==lastCompany){clearFound();$('more').hidden=true;$('check').hidden=false}});
  $('f-phone').addEventListener('input',function(e){if(e.inputType&&e.inputType.indexOf('delete')===0)return;var d=this.value.replace(/\\D/g,'');if(d.length===11&&d[0]==='1')d=d.slice(1);if(d.length>10||/[^\\d\\s().+-]/.test(this.value))return;this.value=d.length<4?d:d.length<7?d.slice(0,3)+'-'+d.slice(3):d.slice(0,3)+'-'+d.slice(3,6)+'-'+d.slice(6)});
  $('send').onclick=function(){
    var f=$('coi'),b={t:opened};['name','company','street','city','phone','email','website'].forEach(function(k){b[k]=f.elements[k].value});
    var empty=['name','street','city','phone','email'].filter(function(k){return !b[k].trim()});
    if(empty.length){note('coiMsg',false,'Please fill in every field.');f.elements[empty[0]].focus();return}
    var btn=this;btn.disabled=true;btn.textContent='Sending…';
    post('coi',b).then(function(d){
      $('more').hidden=true;clearFound();
      note('coiMsg',true,'<b>Request sent.</b> We asked '+esc(d.agency||'our insurance agent')+' to issue a certificate for '+esc(b.company)+' and email it to '+esc(b.email)+'. You were copied on the request.');
      f.reset();lastCompany='';$('check').hidden=false;
    }).catch(function(err){note('coiMsg',false,esc(err.message))}).then(function(){btn.disabled=false;btn.textContent='Request certificate'});
  };
})();
</script>
</body></html>`
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' } })
}
