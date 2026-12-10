import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-app.js';
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, updateProfile } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-auth.js';
import { getFirestore, collection, addDoc, getDoc, doc, getDocs, query, orderBy, limit, serverTimestamp, where } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

const $ = (id) => document.getElementById(id);
const configReady = firebaseConfig.apiKey !== 'PASTE_API_KEY_HERE' && firebaseConfig.projectId !== 'PASTE_PROJECT_ID';
let auth, db, currentUser = null, scanner = null, authMode = 'login', currentProduct = null, qrDataUrl = '';
const productsGrid = $('productsGrid');

function toast(message){ const el=$('toast'); el.textContent=message; el.classList.add('show'); clearTimeout(toast.timer); toast.timer=setTimeout(()=>el.classList.remove('show'),2800); }
function setNotice(id,message,isError=false){ const el=$(id); if(el){el.textContent=message;el.style.color=isError?'#b43b35':'#285c40';} }
function showView(id){ document.querySelectorAll('.view').forEach(v=>v.classList.remove('active')); $(id).classList.add('active'); document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('selected',b.dataset.nav===id)); if(id!=='scannerView') stopScanner(); window.scrollTo({top:0,behavior:'smooth'}); }
function safe(value=''){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function num(v){ if(v===undefined||v===null||v==='') return null; const n=Number(String(v).replace(',','.')); return Number.isFinite(n)&&n>=0?n:null; }
function productUrl(id){return `${location.origin}${location.pathname}?product=${encodeURIComponent(id)}`;}

// Compressăm fotografia în browser și o păstrăm direct în documentul Firestore.
// Astfel FoodQR nu depinde de Firebase Storage sau de planul Blaze.
async function imageToDataUrl(file){
  if(!file || !file.type.startsWith('image/')) throw new Error('Alege un fișier imagine valid.');
  if(file.size > 5*1024*1024) throw new Error('Fotografia originală trebuie să aibă maximum 5 MB.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height); bitmap.close?.();
  let blob;
  for(const quality of [0.78,0.68,0.58,0.48,0.38]){
    blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
    if(blob && blob.size <= 420*1024) break;
  }
  if(!blob || blob.size > 420*1024) throw new Error('Fotografia este prea mare chiar și după comprimare. Alege o imagine mai mică.');
  return await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Nu am putut citi fotografia.'));reader.readAsDataURL(blob);});
}
function requireAuth(action){if(!currentUser){toast('Conectează-te pentru această acțiune.'); showView('authView'); return false;} return true;}

if(!configReady){ productsGrid.innerHTML='<div class="empty-state"><b>Conectează Firebase pentru a începe.</b><p>Deschide firebase-config.js și completează datele proiectului tău Firebase. Găsești pașii în README.</p></div>'; }
else {
 const app=initializeApp(firebaseConfig); auth=getAuth(app); db=getFirestore(app);
 onAuthStateChanged(auth,user=>{currentUser=user; $('userLabel').textContent=user?(user.displayName||user.email):'Neconectat'; $('authButton').textContent=user?'Deconectare':'Conectare'; loadProducts();});
}

$('authButton').addEventListener('click',async()=>{if(currentUser){await signOut(auth);toast('Te-ai deconectat.');}else showView('authView');});
document.querySelectorAll('[data-home]').forEach(b=>b.addEventListener('click',()=>showView('homeView')));
document.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>{const id=b.dataset.nav;if(id==='createView'&&!requireAuth())return;showView(id);if(id==='scannerView')startScanner();}));
$('openScanner').addEventListener('click',()=>{showView('scannerView');startScanner();});
$('openCreate').addEventListener('click',()=>{if(requireAuth())showView('createView');});
$('refreshProducts').addEventListener('click',loadProducts);

async function loadProducts(){if(!db)return;try{const snap=await getDocs(query(collection(db,'foodqr_products'),orderBy('createdAt','desc'),limit(30)));if(!snap.size){productsGrid.innerHTML='<div class="empty-state"><b>Încă nu există produse.</b><p>Fii primul care adaugă un aliment în FoodQR.</p></div>';return;}productsGrid.innerHTML=snap.docs.map(d=>{const p=d.data();return `<article class="product-card" data-product="${d.id}"><div class="product-photo">${p.imageUrl?`<img src="${safe(p.imageUrl)}" alt="${safe(p.name)}" loading="lazy">`:'🥗'}</div><div class="product-info"><h3>${safe(p.name||'Produs fără nume')}</h3><p>${safe(p.brand||'Aliment')} · ${safe(p.creatorName||'Comunitatea FoodQR')}</p><div class="rating">☆ Vezi produsul și recenziile</div></div></article>`}).join('');productsGrid.querySelectorAll('[data-product]').forEach(el=>el.addEventListener('click',()=>openProduct(el.dataset.product)));}catch(e){productsGrid.innerHTML=`<div class="empty-state">Nu am putut încărca produsele. Verifică regulile Firestore și conexiunea.<br><small>${safe(e.message)}</small></div>`;}}

async function startScanner(){if(!window.Html5Qrcode){setNotice('scanMessage','Biblioteca de scanare nu s-a încărcat. Verifică internetul.',true);return;}try{if(!scanner)scanner=new Html5Qrcode('reader');const cameras=await Html5Qrcode.getCameras();if(!cameras.length)throw new Error('Nu am găsit nicio cameră.');const camera=cameras.find(c=>/back|rear|environment/i.test(c.label))||cameras[0];await scanner.start(camera.id,{fps:10,qrbox:{width:240,height:240}},async decoded=>{await stopScanner();await handleScannedCode(decoded);},()=>{});setNotice('scanMessage','Camera este pornită.');}catch(e){setNotice('scanMessage',`Nu pot porni camera: ${e.message}. Deschide aplicația prin HTTPS și permite accesul la cameră.`,true);}}
async function stopScanner(){if(scanner){try{if(scanner.isScanning)await scanner.stop();}catch{} }}
async function handleScannedCode(value){let id=value.trim();try{const u=new URL(value);id=u.searchParams.get('product')||u.searchParams.get('id')||id;}catch{}if(id.startsWith('FQ:'))id=id.slice(3);if(!db){toast('Firebase nu este configurat.');return;}await openProduct(id);}
$('stopScanner').addEventListener('click',stopScanner);

const productImageInput=$('productImage');
if(productImageInput){
  productImageInput.addEventListener('change',()=>{
    const file=productImageInput.files?.[0], preview=$('productImagePreview'), previewImg=$('productImagePreviewImg');
    if(!preview||!previewImg)return;
    if(!file){preview.hidden=true;previewImg.removeAttribute('src');return;}
    if(!file.type.startsWith('image/')){toast('Alege un fișier imagine valid.');productImageInput.value='';preview.hidden=true;return;}
    const reader=new FileReader(); reader.onload=()=>{previewImg.src=reader.result;preview.hidden=false;}; reader.readAsDataURL(file);
  });
}

$('productForm').addEventListener('submit',async e=>{e.preventDefault();if(!requireAuth())return;const form=e.currentTarget;const btn=$('saveProduct');btn.disabled=true;btn.textContent='Se salvează...';setNotice('createMessage','');try{const f=new FormData(form);const name=String(f.get('name')).trim();if(!name)throw new Error('Completează numele produsului.');let imageUrl='';const file=f.get('image');if(file&&file.size){setNotice('createMessage','Se comprimă fotografia...');imageUrl=await imageToDataUrl(file);}const nutrition={calories:num(f.get('calories')),fat:num(f.get('fat')),carbs:num(f.get('carbs')),protein:num(f.get('protein')),fiber:num(f.get('fiber')),salt:num(f.get('salt'))};const payload={name,brand:String(f.get('brand')||'').trim(),description:String(f.get('description')||'').trim(),ingredients:String(f.get('ingredients')||'').trim(),allergens:String(f.get('allergens')||'').trim(),nutrition,imageUrl,creatorUid:currentUser.uid,creatorName:currentUser.displayName||currentUser.email,createdAt:serverTimestamp(),status:'community'};const created=await addDoc(collection(db,'foodqr_products'),payload);form.reset();if($('productImagePreview'))$('productImagePreview').hidden=true;await openProduct(created.id,true);toast('Produsul a fost creat!');}catch(err){setNotice('createMessage',err.message||'A apărut o eroare.',true);}finally{btn.disabled=false;btn.textContent='Salvează produsul și generează QR';}});

async function openProduct(id,showQr=false){try{const snap=await getDoc(doc(db,'foodqr_products',id));if(!snap.exists()){toast('Nu am găsit produsul pentru acest cod QR.');showView('homeView');return;}currentProduct={id,...snap.data()};renderProduct();showView('productView');if(showQr)setTimeout(()=>openQrModal(),100);}catch(e){toast('Eroare la încărcarea produsului: '+e.message);}}
function renderProduct(){const p=currentProduct;const n=p.nutrition||{};const nutrition=[['Calorii',n.calories,'kcal'],['Grăsimi',n.fat,'g'],['Carbohidrați',n.carbs,'g'],['Proteine',n.protein,'g'],['Fibre',n.fiber,'g'],['Sare',n.salt,'g']].filter(x=>x[1]!==null&&x[1]!==undefined);$('productDetails').innerHTML=`<article class="product-detail"><div class="detail-hero"><div class="detail-image">${p.imageUrl?`<img src="${safe(p.imageUrl)}" alt="${safe(p.name)}">`:'🥑'}</div><div class="detail-copy"><span class="eyebrow dark">PRODUS FOODQR</span><h1>${safe(p.name)}</h1><b>${safe(p.brand||'Marcă nespecificată')}</b><p>${safe(p.description||'Nu a fost adăugată o descriere.')}</p><div class="qr-actions"><button class="button button-primary" id="showQr">▦ Codul meu QR</button><button class="button button-light" id="shareProduct">↗ Distribuie produsul</button></div><p class="field-hint">Adăugat de ${safe(p.creatorName||'utilizator FoodQR')}</p></div></div><section class="detail-section"><h3>Ingrediente</h3><p>${safe(p.ingredients||'Informațiile nu au fost completate.')}</p></section><section class="detail-section"><h3>Alergeni</h3><p>${safe(p.allergens||'Informațiile nu au fost completate.')}</p></section><section class="detail-section"><h3>Valori nutriționale</h3><p>Valorile sunt per 100 g / 100 ml, dacă au fost introduse de creator.</p><div class="nutrition-list">${nutrition.length?nutrition.map(x=>`<div class="nutrition-item"><b>${safe(x[1])} ${x[2]}</b><span>${x[0]}</span></div>`).join(''):'<p>Nu au fost adăugate valori nutriționale.</p>'}</div></section><section class="detail-section"><h3>Recenzii</h3><div id="reviewsList">Se încarcă recenziile...</div><form id="reviewForm" class="review-form"><label class="field">Nota ta<select name="rating" required><option value="5">★★★★★ - Excelent</option><option value="4">★★★★ - Bun</option><option value="3">★★★ - Acceptabil</option><option value="2">★★ - Slab</option><option value="1">★ - Foarte slab</option></select></label><textarea name="comment" rows="3" maxlength="1000" placeholder="Scrie o recenzie (opțional)..."></textarea><button class="button button-primary" type="submit">Trimite recenzia</button><p id="reviewMessage" class="notice"></p></form></section></article>`;$('showQr').addEventListener('click',openQrModal);$('shareProduct').addEventListener('click',()=>shareProductLink(p));$('reviewForm').addEventListener('submit',submitReview);loadReviews(p.id);}
async function loadReviews(productId){const target=$('reviewsList');try{const snap=await getDocs(query(collection(db,'foodqr_reviews'),where('productId','==',productId),limit(100)));if(!snap.size){target.innerHTML='<p>Încă nu există recenzii. Poți fi primul!</p>';return;}const docs=snap.docs.map(d=>d.data()).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));target.innerHTML=docs.map(r=>`<div class="review-item"><b>${'★'.repeat(Number(r.rating)||0)}${'☆'.repeat(5-(Number(r.rating)||0))} · ${safe(r.userName||'Utilizator')}</b><p>${safe(r.comment||'Fără comentariu.')}</p></div>`).join('');}catch(e){target.textContent='Nu am putut încărca recenziile.';}}
let reviewSubmitting = false;
async function submitReview(e){
  e.preventDefault();
  if(!requireAuth() || reviewSubmitting) return;
  const form=e.currentTarget;
  const button=form.querySelector('button[type="submit"]');
  const productId=currentProduct?.id;
  if(!productId) return;
  const f=new FormData(form);
  const comment=String(f.get('comment')||'').trim();
  if(!comment){setNotice('reviewMessage','Scrie câteva cuvinte despre produs.',true);return;}
  reviewSubmitting=true;
  button.disabled=true;
  const originalLabel=button.textContent;
  button.textContent='Se publică...';
  setNotice('reviewMessage','');
  try{
    await addDoc(collection(db,'foodqr_reviews'),{
      productId, userId:currentUser.uid,
      userName:currentUser.displayName||currentUser.email,
      rating:Number(f.get('rating')), comment,
      createdAt:serverTimestamp()
    });
    form.reset();
    setNotice('reviewMessage','Recenzia a fost publicată cu succes.');
    await loadReviews(productId);
  }catch(err){
    setNotice('reviewMessage',err.message||'Nu am putut publica recenzia. Încearcă din nou.',true);
  }finally{
    reviewSubmitting=false;
    button.disabled=false;
    button.textContent=originalLabel;
  }
}

function makeQr(container,text){container.innerHTML='';new QRCode(container,{text,width:220,height:220,colorDark:'#10251d',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.H});setTimeout(()=>{const canvas=container.querySelector('canvas');const img=container.querySelector('img');qrDataUrl=canvas?canvas.toDataURL('image/png'):img?.src||'';},80);}
function openQrModal(){if(!currentProduct)return;$('modalLayer').hidden=false;$('modalContent').innerHTML=`<span class="eyebrow dark">COD QR UNIC</span><h2>${safe(currentProduct.name)}</h2><p class="field-hint">Scanează codul pentru a deschide pagina produsului.</p><div class="qr-box" id="qrRender"></div><div class="qr-actions"><button class="button button-primary" id="downloadQr">↓ Descarcă QR</button><button class="button button-light" id="copyQr">▣ Copiază QR</button><button class="button button-light" id="whatsappQr">WhatsApp ↗</button></div><p class="field-hint" style="margin-top:12px">Poți descărca imaginea și o poți trimite oriunde. Linkul produsului rămâne activ cât timp aplicația și produsul sunt disponibile.</p>`;makeQr($('qrRender'),productUrl(currentProduct.id));$('downloadQr').addEventListener('click',downloadQr);$('copyQr').addEventListener('click',copyQr);$('whatsappQr').addEventListener('click',shareQrWhatsApp);}
function qrBlob(){return new Promise(resolve=>{const canvas=$('qrRender')?.querySelector('canvas');if(canvas)canvas.toBlob(resolve,'image/png');else{const img=$('qrRender')?.querySelector('img');if(!img){resolve(null);return;}const c=document.createElement('canvas');c.width=220;c.height=220;const ctx=c.getContext('2d');const image=new Image();image.onload=()=>{ctx.drawImage(image,0,0,220,220);c.toBlob(resolve,'image/png');};image.src=img.src;}});}
async function downloadQr(){
  const blob=await qrBlob();
  if(!blob){toast('Nu am putut pregăti imaginea QR.');return;}
  const filename=`FoodQR-${currentProduct.id}.png`;
  const file=new File([blob],filename,{type:'image/png'});
  try{
    if(navigator.canShare?.({files:[file]}) && navigator.share){
      await navigator.share({files:[file],title:'Cod QR FoodQR',text:`Cod QR pentru ${currentProduct.name}`});
      toast('Alege „Salvează” sau „Descarcă” din meniul de partajare.');
      return;
    }
  }catch(err){ if(err.name==='AbortError') return; }
  try{
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a'); a.href=url; a.download=filename; a.rel='noopener'; a.style.display='none';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    toast('Dacă descărcarea nu pornește, deschide imaginea și ține apăsat pentru salvare.');
    setTimeout(()=>{
      if(document.visibilityState==='visible'){
        const fallback=document.createElement('a'); fallback.href=url; fallback.target='_blank'; fallback.rel='noopener'; fallback.click();
      }
    },900);
  }catch{ toast('Aplicația APK nu permite descărcarea directă. Folosește WhatsApp sau deschide FoodQR în Chrome.'); }
}
async function copyQr(){const blob=await qrBlob();try{if(!blob||!navigator.clipboard?.write||!window.ClipboardItem)throw new Error('no image clipboard');await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);toast('Imaginea QR a fost copiată.');}catch{try{if(!navigator.clipboard?.writeText)throw new Error('clipboard unavailable');await navigator.clipboard.writeText(productUrl(currentProduct.id));toast('Browserul nu permite copierea imaginii. Am copiat linkul produsului.');}catch{toast('Nu pot copia automat. Folosește Descarcă QR.');}}}
async function shareQrWhatsApp(){const blob=await qrBlob();const file=blob?new File([blob],`FoodQR-${currentProduct.id}.png`,{type:'image/png'}):null;const text=`${currentProduct.name} - vezi detaliile produsului în FoodQR: ${productUrl(currentProduct.id)}`;try{if(file&&navigator.canShare?.({files:[file]})){await navigator.share({files:[file],title:currentProduct.name,text});return;}}catch(e){if(e.name==='AbortError')return;}const url=`https://wa.me/?text=${encodeURIComponent(text+' (Poți atașa și imaginea QR descărcată.)')}`;window.open(url,'_blank','noopener');toast('WhatsApp s-a deschis. Pentru imagine, descarcă QR-ul și atașează-l în conversație.');}
async function shareProductLink(p){const url=productUrl(p.id);try{if(navigator.share)await navigator.share({title:p.name,text:`Vezi informațiile despre ${p.name} în FoodQR`,url});else{await navigator.clipboard.writeText(url);toast('Linkul produsului a fost copiat.');}}catch(e){if(e.name!=='AbortError')toast('Nu am putut distribui linkul.');}}
$('closeModal').addEventListener('click',()=>$('modalLayer').hidden=true);$('modalLayer').addEventListener('click',e=>{if(e.target===$('modalLayer'))$('modalLayer').hidden=true;});

$('toggleAuth').addEventListener('click',()=>{authMode=authMode==='login'?'register':'login';$('authTitle').textContent=authMode==='login'?'Conectează-te':'Creează un cont';$('authSubmit').textContent=authMode==='login'?'Conectare':'Creează cont';$('nameField').hidden=authMode==='login';$('toggleAuth').textContent=authMode==='login'?'Nu ai cont? Creează unul':'Ai deja cont? Conectează-te';setNotice('authMessage','');});
$('authForm').addEventListener('submit',async e=>{e.preventDefault();if(!auth){setNotice('authMessage','Completează mai întâi firebase-config.js.',true);return;}const f=new FormData(e.currentTarget);const email=String(f.get('email')).trim();const password=String(f.get('password'));try{if(authMode==='register'){const name=String(f.get('displayName')||'').trim();if(!name)throw new Error('Introdu numele tău.');const cred=await createUserWithEmailAndPassword(auth,email,password);await updateProfile(cred.user,{displayName:name});}else await signInWithEmailAndPassword(auth,email,password);showView('homeView');toast('Autentificare reușită!');}catch(err){setNotice('authMessage',friendlyAuthError(err),true);}});
function friendlyAuthError(e){const map={'auth/email-already-in-use':'Acest email are deja un cont.','auth/invalid-email':'Adresa de email nu este validă.','auth/weak-password':'Parola trebuie să aibă minimum 6 caractere.','auth/invalid-credential':'Email sau parolă incorectă.','auth/too-many-requests':'Prea multe încercări. Încearcă mai târziu.'};return map[e.code]||e.message||'Nu am putut realiza autentificarea.';}

const params=new URLSearchParams(location.search);const initialProduct=params.get('product');if(initialProduct&&db){openProduct(initialProduct);}
