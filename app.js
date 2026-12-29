import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-app.js';
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, updateProfile } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-auth.js';
import { getFirestore, collection, addDoc, getDoc, doc, getDocs, query, orderBy, limit, serverTimestamp, where, setDoc, deleteDoc, updateDoc, startAfter, getCountFromServer, documentId } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

const $ = id => document.getElementById(id);
const configReady = firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.apiKey !== 'PASTE_API_KEY_HERE' && firebaseConfig.projectId !== 'PASTE_PROJECT_ID';
let auth, db, currentUser = null, currentBusiness = null, currentBusinessRequest = null, isFoodQrAdmin = false, scanner = null, authMode = 'login', currentProduct = null, reviewSubmitting = false, editProductId = null;

let pendingFcmToken = null;

async function saveFcmTokenForUser(token) {
  if (!currentUser || !db || !token) return;

  try {
    await setDoc(
      doc(db, 'foodqr_fcm_tokens', currentUser.uid),
      {
        token: token,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );

    console.log('FoodQR FCM token registered.');
  } catch (error) {
    console.error('Could not register FoodQR FCM token:', error);
  }
}

window.receiveFoodQRToken = function(token) {
  if (typeof token !== 'string' || !token) return;

  pendingFcmToken = token;

  if (currentUser) {
    saveFcmTokenForUser(token);
  }
};
const productsGrid = $('productsGrid');

const ic=n=>`<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const LIBS={scan:'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js',qrcode:'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',pdf:'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'};
const scriptLoads={};
function loadScript(src){return scriptLoads[src]||(scriptLoads[src]=new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.async=true;s.onload=res;s.onerror=()=>{delete scriptLoads[src];s.remove();rej(new Error('Nu am putut încărca o bibliotecă externă. Verifică conexiunea la internet.'));};document.head.appendChild(s);}));}
const PAGE_SIZE=12,PROTECTED_VIEWS=['profileView','businessView','adminView'];
const productMap=new Map(),statsCache=new Map(),userCache=new Map(),bizCache=new Map();
let favMap=null,lastProductDoc=null,hasMoreProducts=false,loadingProducts=false,shownProducts=[],openToken=0,currentReviews=[],compareCache={t:0,items:[],pending:null},currentView='homeView',scannerBusy=false,handlingScan=false;
function toast(message,type='info'){const el=$('toast');el.textContent=message;el.className='toast show '+type;clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),3200);}
function setNotice(id,message,isError=false){const el=$(id);if(el){el.textContent=message;el.classList.toggle('error',!!message&&isError);el.classList.toggle('ok',!!message&&!isError);}}
function showView(id,opts={}){
  currentView=id;
  document.querySelectorAll('.view.active').forEach(v=>v.classList.remove('active'));
  $(id)?.classList.add('active');
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('selected',b.dataset.nav===id));
  if(id!=='scannerView')stopScanner();
  if(!opts.fromPop){const st={view:id,pid:opts.pid||null,uid:opts.uid||null},url=id==='productView'&&opts.pid?productUrl(opts.pid):id==='userView'&&opts.uid?`${location.origin}${location.pathname}?user=${encodeURIComponent(opts.uid)}`:location.pathname;if(history.state?.view===id&&id!=='productView'&&id!=='userView')history.replaceState(st,'',url);else history.pushState(st,'',url);}
  window.scrollTo(0,0);
  if(id==='profileView')loadProfile();
}
function safeUrl(u=''){return /^https?:\/\//i.test(String(u).trim())?String(u).trim():'';}
const statsOf=rs=>({count:rs.length,avg:rs.length?rs.reduce((s,r)=>s+(Number(r.rating)||0),0)/rs.length:0});
const ratingHtml=id=>{const s=statsCache.get(id);return s?(s.count?`${ic('star')}<b>${s.avg.toFixed(1)}</b><span>${s.count} ${s.count===1?'recenzie':'recenzii'}</span>`:'<span>Fără recenzii</span>'):'<span class="sk-line"></span>';};
const emptyHtml=(t,d='')=>`<div class="empty-state">${ic('box')}<b>${t}</b>${d?`<p>${d}</p>`:''}</div>`;
const skeletonCards=n=>Array.from({length:n},()=>'<div class="product-card skeleton-card"><div class="product-photo skeleton"></div><div class="product-info"><div class="sk-line w70"></div><div class="sk-line w40"></div></div></div>').join('');
const productSkeleton=()=>'<article class="product-detail"><div class="detail-hero"><div class="detail-image skeleton"></div><div class="detail-copy"><div class="sk-line w40"></div><div class="sk-line w70 lg"></div><div class="sk-line w90"></div><div class="sk-line w60"></div></div></div></article>';
function cardHtml(p,{rating=false,remove=false}={}){return `<article class="product-card" data-product="${safe(p.id)}" tabindex="0" role="link"><div class="product-photo">${imageMarkup(p.imageUrl,p.name)}</div><div class="product-info"><h3>${safe(p.name||'Produs fără nume')}</h3>${productPartnerBadge(p)}<p>${safe(p.brand||'Aliment')} · ${p.businessUid?`<span class="name-partner">${safe(p.creatorName||'Partener FoodQR')}</span>`:safe(p.creatorName||'Comunitatea FoodQR')}</p>${rating?`<div class="rating" data-rating-for="${safe(p.id)}">${ratingHtml(p.id)}</div>`:''}${remove?`<button class="text-button" data-remove-fav="${safe(p.id)}">Elimină de la favorite</button>`:''}</div></article>`;}
function safe(value=''){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function num(v){if(v===undefined||v===null||v==='')return null;const n=Number(String(v).replace(',','.'));return Number.isFinite(n)&&n>=0?n:null;}
function productUrl(id){return `${location.origin}${location.pathname}?product=${encodeURIComponent(id)}`;}
function favoriteId(uid,pid){return `${uid}_${pid}`;}
function requireAuth(){if(!currentUser){toast('Conectează-te pentru această acțiune.');showView('authView');return false;}return true;}

function partnerBadge(){return '<span class="partner-badge">PARTENER FOODQR</span>';}
function productPartnerBadge(p){return p?.businessUid?partnerBadge():'';}
async function refreshAccountAccess(){
  if(!currentUser||!db){$('userLabel').textContent='Neconectat';return;}
  try{
    const [companySnap,adminSnap,requestSnap]=await Promise.all([
      getDoc(doc(db,'foodqr_businesses',currentUser.uid)),
      getDoc(doc(db,'foodqr_admins',currentUser.uid)),
      getDoc(doc(db,'foodqr_business_requests',currentUser.uid))
    ]);
    if(companySnap.exists()&&companySnap.data().status==='approved')currentBusiness={uid:currentUser.uid,...companySnap.data()};
    currentBusinessRequest=requestSnap.exists()?{id:requestSnap.id,...requestSnap.data()}:null;
    isFoodQrAdmin=adminSnap.exists();
    const label=currentBusiness?.companyName||currentUser.displayName||currentUser.email||'Utilizator';
    paintUserMenu();
    $('businessPanelButton').hidden=!currentBusiness;
    $('adminPanelButton').hidden=!isFoodQrAdmin;
    $('businessEntry').hidden=!currentBusiness;
    $('businessApplyEntry').hidden=!!currentBusiness||isFoodQrAdmin;
    $('businessRequestStatus').textContent=requestSnap.exists()?(
      requestSnap.data().status==='pending'?'Cererea ta este în curs de verificare.':
      requestSnap.data().status==='rejected'?'Cererea a fost respinsă. Poți actualiza datele și trimite din nou.':
      'Cererea a fost procesată.'
    ):'';
  }catch(e){console.warn('Nu am putut verifica rolurile FoodQR:',e);}
}

async function imageToDataUrl(file,maxBytes=420*1024){
  if(!file||!file.type.startsWith('image/'))throw new Error('Alege un fișier imagine valid.');
  if(file.size>5*1024*1024)throw new Error('Fotografia originală trebuie să aibă maximum 5 MB.');
  let source,width,height,objectUrl='';
  if(typeof createImageBitmap==='function'){source=await createImageBitmap(file);width=source.width;height=source.height;}
  else{objectUrl=URL.createObjectURL(file);source=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Nu am putut deschide fotografia.'));img.src=objectUrl;});width=source.naturalWidth;height=source.naturalHeight;}
  const scale=Math.min(1,1200/Math.max(width,height));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(source,0,0,canvas.width,canvas.height);source.close?.();if(objectUrl)URL.revokeObjectURL(objectUrl);
  let blob;for(const quality of [.8,.7,.6,.5,.4,.32]){blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(blob&&blob.size<=maxBytes)break;}
  if(!blob||blob.size>maxBytes)throw new Error('Fotografia este prea mare după comprimare. Alege o imagine mai mică.');
  return await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Nu am putut citi fotografia.'));reader.readAsDataURL(blob);});
}
function imageMarkup(url,alt,cls=''){return url?`<img class="${cls}" src="${safe(url)}" alt="${safe(alt)}" loading="lazy" decoding="async">`:'🥗';}

if(!configReady){productsGrid.innerHTML='<div class="empty-state"><b>Conectează Firebase pentru a începe.</b><p>Deschide firebase-config.js și verifică setările proiectului Firebase.</p></div>';}
else{
  const app=initializeApp(firebaseConfig);auth=getAuth(app);db=getFirestore(app);
  onAuthStateChanged(auth,user=>{currentUser=user;if(user&&pendingFcmToken)saveFcmTokenForUser(pendingFcmToken);currentBusiness=null;currentBusinessRequest=null;isFoodQrAdmin=false;favMap=null;$('userLabel').textContent=user?(user.displayName||user.email):'Neconectat';$('authButton').hidden=!!user;$('userMenu').hidden=!user;paintUserMenu();$('profileButton').hidden=!user;['businessPanelButton','adminPanelButton','businessEntry','businessApplyEntry'].forEach(id=>$(id).hidden=true);if(!user&&PROTECTED_VIEWS.includes(currentView))showView('homeView');Promise.all([refreshAccountAccess(),loadProducts(),loadFavorites(),ensureOwnProfile()]).then(()=>{if(currentView==='productView'&&currentProduct)renderProduct(currentReviews);});});
}

$('authButton').addEventListener('click',async()=>{if(currentUser){await signOut(auth);toast('Te-ai deconectat.');}else showView('authView');});
$('profileButton').addEventListener('click',()=>{if(requireAuth())showView('profileView');});
document.querySelectorAll('[data-home]').forEach(b=>b.addEventListener('click',()=>showView('homeView')));
document.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>{const id=b.dataset.nav;if(id==='createView'){openCreateFlow();return;}if(id==='profileView'&&!requireAuth())return;showView(id);if(id==='scannerView')startScanner();if(id==='compareView')populateCompareSelects();}));
$('openScanner').addEventListener('click',()=>{showView('scannerView');startScanner();});
$('openCreate').addEventListener('click',openCreateFlow);
$('refreshProducts').addEventListener('click',()=>loadProducts());

async function fetchProductReviews(productId){const snap=await getDocs(query(collection(db,'foodqr_reviews'),where('productId','==',productId)));return snap.docs.map(d=>({id:d.id,...d.data()}));}
async function fetchReviewsForProducts(ids){const chunks=[];for(let i=0;i<ids.length;i+=30)chunks.push(ids.slice(i,i+30));const snaps=await Promise.all(chunks.map(ch=>getDocs(query(collection(db,'foodqr_reviews'),where('productId','in',ch)))));return snaps.flatMap(s=>s.docs.map(d=>({id:d.id,...d.data()})));}
async function fetchStatsFor(ids){const need=ids.filter(id=>!statsCache.has(id));if(!need.length)return;const rs=await fetchReviewsForProducts(need);need.forEach(id=>statsCache.set(id,statsOf(rs.filter(r=>r.productId===id))));}
async function loadFavorites(){if(!currentUser||!db){favMap=new Map();return favMap;}try{const s=await getDocs(query(collection(db,'foodqr_favorites'),where('userId','==',currentUser.uid),limit(100)));favMap=new Map(s.docs.map(d=>[d.data().productId,d.id]));}catch{favMap=new Map();}return favMap;}
function renderGrid(){productsGrid.innerHTML=shownProducts.length?shownProducts.map(p=>cardHtml(p,{rating:true})).join(''):emptyHtml('Încă nu există produse.','FoodQR va afișa aici produsele companiilor partenere.');$('loadMoreWrap').hidden=!hasMoreProducts;}
function paintRatings(){document.querySelectorAll('[data-rating-for]').forEach(el=>{el.innerHTML=ratingHtml(el.dataset.ratingFor);});}
async function loadProducts({more=false}={}){
  if(!db||loadingProducts)return;loadingProducts=true;
  const rb=$('refreshProducts'),mb=$('loadMoreProducts');rb.disabled=mb.disabled=true;rb.classList.add('spin');
  if(!more){$('productSearch').value='';$('clearSearch').hidden=true;$('searchStatus').hidden=true;compareCache.t=0;productsGrid.innerHTML=skeletonCards(6);lastProductDoc=null;statsCache.clear();}
  try{
    const parts=[collection(db,'foodqr_products'),orderBy('createdAt','desc')];if(more&&lastProductDoc)parts.push(startAfter(lastProductDoc));parts.push(limit(PAGE_SIZE));
    const snap=await getDocs(query(...parts));
    if(snap.docs.length)lastProductDoc=snap.docs[snap.docs.length-1];
    hasMoreProducts=snap.docs.length===PAGE_SIZE;
    const batch=snap.docs.map(d=>({id:d.id,...d.data()}));batch.forEach(p=>productMap.set(p.id,p));
    shownProducts=more?shownProducts.concat(batch):batch;
    renderGrid(); // cardurile apar imediat; ratingurile se completează după încărcarea recenziilor
    try{await fetchStatsFor(batch.map(p=>p.id));paintRatings();}catch(e){console.warn('Ratingurile nu au putut fi încărcate:',e);document.querySelectorAll('[data-rating-for] .sk-line').forEach(x=>x.remove());}
  }catch(e){
    productsGrid.innerHTML=`<div class="empty-state error">${ic('alert')}<b>Nu am putut încărca produsele.</b><p>Verifică conexiunea și regulile Firestore.</p><small>${safe(e.message)}</small><button class="button button-light" id="retryProducts">Încearcă din nou</button></div>`;
  }finally{loadingProducts=false;rb.disabled=mb.disabled=false;rb.classList.remove('spin');}
}
$('loadMoreProducts').addEventListener('click',()=>loadProducts({more:true}));

async function startScanner(){
  if(scannerBusy)return;scannerBusy=true;
  try{
    if(!window.Html5Qrcode)await loadScript(LIBS.scan);
    if(!scanner)scanner=new Html5Qrcode('reader');
    if(scanner.isScanning){setNotice('scanMessage','Camera este pornită.');return;}
    const cameras=await Html5Qrcode.getCameras();if(!cameras.length)throw new Error('Nu am găsit nicio cameră.');
    const camera=cameras.find(c=>/back|rear|environment/i.test(c.label))||cameras[0];
    await scanner.start(camera.id,{fps:10,qrbox:{width:240,height:240}},async decoded=>{if(handlingScan)return;handlingScan=true;await stopScanner();try{await handleScannedCode(decoded);}finally{handlingScan=false;}},()=>{});
    if(currentView!=='scannerView'){await stopScanner();return;}
    setNotice('scanMessage','Camera este pornită.');
  }catch(e){setNotice('scanMessage',`Nu pot porni camera: ${e.message}. Deschide aplicația prin HTTPS și permite accesul la cameră.`,true);}
  finally{scannerBusy=false;}
}
async function stopScanner(){if(scanner){try{if(scanner.isScanning)await scanner.stop();}catch{}}}
async function handleScannedCode(value){let id=String(value||'').trim();try{const u=new URL(id);id=u.searchParams.get('product')||u.searchParams.get('id')||id;}catch{}if(id.startsWith('FQ:'))id=id.slice(3);if(!db){toast('Firebase nu este configurat.','error');return;}if(!id||id.includes('/')){toast('Codul QR nu aparține unui produs FoodQR.','error');return;}
  await openProduct(id);const p=currentProduct; // produsul se deschide imediat; statistica se salvează în fundal
  if(p?.id===id&&p.businessUid&&currentUser)addDoc(collection(db,'foodqr_scans'),{productId:id,businessUid:p.businessUid,createdAt:serverTimestamp(),scannerUid:currentUser.uid}).catch(e=>console.warn('Statistica de scanare nu a putut fi salvată:',e));}
$('stopScanner').addEventListener('click',stopScanner);

const productImageInput=$('productImage');if(productImageInput)productImageInput.addEventListener('change',()=>{const file=productImageInput.files?.[0],preview=$('productImagePreview'),img=$('productImagePreviewImg');if(!preview||!img)return;if(!file){preview.hidden=true;img.removeAttribute('src');return;}if(!file.type.startsWith('image/')){toast('Alege un fișier imagine valid.');productImageInput.value='';preview.hidden=true;return;}const reader=new FileReader();reader.onload=()=>{img.src=reader.result;preview.hidden=false;};reader.readAsDataURL(file);});
function openCreateFlow(){
  if(!requireAuth())return;
  if(currentBusiness){startCreateForm();return;}
  const pending=currentBusinessRequest?.status==='pending';
  $('businessApplicationStatus').textContent=pending
    ?'Cererea ta este în curs de verificare. Vei putea crea produse după aprobarea companiei.'
    :currentBusinessRequest?.status==='rejected'
      ?'Cererea anterioară a fost respinsă. Poți actualiza datele și trimite o nouă solicitare.'
      :'Pentru a publica produse în FoodQR, solicită statutul Business. După aprobare, vei putea crea produse.';
  $('businessApplyForm').hidden=pending;
  showView('businessApplyView');
}
function startCreateForm(){if(!currentBusiness){openCreateFlow();return;}editProductId=null;$('productForm').reset();$('createHeading').textContent='Creează un produs';$('saveProduct').textContent='Salvează produsul și generează QR';$('productImagePreview').hidden=true;setNotice('createMessage','');showView('createView');}
function startEditProduct(){if(!currentProduct||currentProduct.creatorUid!==currentUser?.uid)return toast('Doar creatorul poate edita produsul.');editProductId=currentProduct.id;const p=currentProduct,f=$('productForm');f.querySelector('.check-row input').checked=true;for(const [key,value] of Object.entries({name:p.name,brand:p.brand,description:p.description,ingredients:p.ingredients,allergens:p.allergens}))f.elements[key].value=value||'';for(const key of ['calories','fat','carbs','protein','fiber','salt'])f.elements[key].value=p.nutrition?.[key]??'';$('productImage').value='';$('productImagePreview').hidden=!p.imageUrl;if(p.imageUrl)$('productImagePreviewImg').src=p.imageUrl;$('createHeading').textContent='Editează produsul';$('saveProduct').textContent='Salvează modificările';setNotice('createMessage','Fotografia existentă se păstrează dacă nu alegi una nouă.');showView('createView');}

$('productForm').addEventListener('submit',async e=>{e.preventDefault();if(!requireAuth())return;if(!currentBusiness){openCreateFlow();return;}const form=e.currentTarget,btn=$('saveProduct');btn.disabled=true;const original=btn.textContent;btn.textContent='Se salvează...';setNotice('createMessage','');try{const f=new FormData(form),name=String(f.get('name')||'').trim();if(!name)throw new Error('Completează numele produsului.');let imageUrl=editProductId?currentProduct.imageUrl||'':'';const file=f.get('image');if(file&&file.size){setNotice('createMessage','Se pregătește fotografia...');imageUrl=await imageToDataUrl(file,420*1024);}const nutrition={calories:num(f.get('calories')),fat:num(f.get('fat')),carbs:num(f.get('carbs')),protein:num(f.get('protein')),fiber:num(f.get('fiber')),salt:num(f.get('salt'))};const payload={name,brand:String(f.get('brand')||'').trim(),description:String(f.get('description')||'').trim(),ingredients:String(f.get('ingredients')||'').trim(),allergens:String(f.get('allergens')||'').trim(),nutrition,imageUrl};
 if(editProductId){const ref=doc(db,'foodqr_products',editProductId),snap=await getDoc(ref);if(!snap.exists()||snap.data().creatorUid!==currentUser.uid)throw new Error('Nu ai permisiunea de a modifica acest produs.');await updateDoc(ref,{...payload,updatedAt:serverTimestamp()});await openProduct(editProductId);toast('Produsul a fost actualizat.');}
 else{const created=await addDoc(collection(db,'foodqr_products'),{...payload,creatorUid:currentUser.uid,creatorName:currentBusiness?.companyName||currentUser.displayName||currentUser.email,...(currentBusiness?{businessUid:currentUser.uid,businessName:currentBusiness.companyName}:{}),createdAt:serverTimestamp(),status:currentBusiness?'business':'community'});form.reset();$('productImagePreview').hidden=true;await openProduct(created.id,true);toast('Produsul a fost creat!');}
 const wasEdit=!!editProductId;editProductId=null;if(wasEdit)renderGrid();else loadProducts();
 }catch(err){setNotice('createMessage',err.message||'A apărut o eroare.',true);}finally{btn.disabled=false;btn.textContent=editProductId?'Salvează modificările':(original.includes('modificări')?'Salvează modificările':'Salvează produsul și generează QR');}});

async function openProduct(id,showQr=false,fromPop=false){
  if(!db)return;const token=++openToken;
  $('productDetails').innerHTML=productSkeleton();showView('productView',{pid:id,fromPop});
  try{
    const [snap,reviews]=await Promise.all([getDoc(doc(db,'foodqr_products',id)),fetchProductReviews(id).catch(()=>[]),(currentUser&&!favMap)?loadFavorites():null]);
    if(token!==openToken)return;
    if(!snap.exists()){toast('Nu am găsit produsul pentru acest cod QR.','error');showView('homeView');return;}
    currentProduct={id,...snap.data()};productMap.set(id,currentProduct);statsCache.set(id,statsOf(reviews));
    const i=shownProducts.findIndex(x=>x.id===id);if(i>-1)shownProducts[i]=currentProduct;
    renderProduct(reviews);
    if(showQr)setTimeout(openQrModal,100);
  }catch(e){if(token===openToken){$('productDetails').innerHTML=`<div class="empty-state error">${ic('alert')}<b>Nu am putut încărca produsul.</b><p>${safe(e.message)}</p></div>`;}}
}
function renderProduct(reviews=[]){const p=currentProduct,n=p.nutrition||{},nutrition=[['Calorii',n.calories,'kcal'],['Grăsimi',n.fat,'g'],['Carbohidrați',n.carbs,'g'],['Proteine',n.protein,'g'],['Fibre',n.fiber,'g'],['Sare',n.salt,'g']].filter(x=>x[1]!==null&&x[1]!==undefined);currentReviews=reviews;const avg=reviews.length?reviews.reduce((s,r)=>s+(Number(r.rating)||0),0)/reviews.length:0;const favorite=!!favMap?.has(p.id);
 $('productDetails').innerHTML=`<article class="product-detail"><div class="detail-hero"><div class="detail-image">${imageMarkup(p.imageUrl,p.name)}</div><div class="detail-copy"><span class="eyebrow dark">PRODUS FOODQR</span><h1>${safe(p.name)}</h1>${productPartnerBadge(p)}<b>${safe(p.brand||'Marcă nespecificată')}</b><p>${safe(p.description||'Nu a fost adăugată o descriere.')}</p><div class="product-rating-summary">${reviews.length?`${starsHtml(avg)}<b>${avg.toFixed(1)}</b><span>/ 5 · ${reviews.length} ${reviews.length===1?'recenzie':'recenzii'}</span>`:'<span>Încă nu există recenzii</span>'}</div><div class="action-bar"><button class="button button-primary" id="showQr">${ic('qr')} Codul meu QR</button><button class="button button-light${favorite?' is-on':''}" id="favoriteProduct">${ic('heart')} ${favorite?'Elimină de la favorite':'Adaugă la favorite'}</button></div><div class="action-tools"><button class="tool-btn" id="shareProduct">${ic('share')} Distribuie</button><button class="tool-btn" id="compareThis">${ic('compare')} Compară</button><span class="tool-sep"></span>${p.creatorUid===currentUser?.uid?`<button class="tool-btn" id="editProduct">${ic('edit')} Editează</button><button class="tool-btn danger" id="deleteProduct">${ic('trash')} Șterge</button>`:`<button class="tool-btn muted" id="reportProduct">${ic('flag')} Raportează</button>`}</div><div class="byline" id="productByline">${bylineHtml(p)}</div></div></div><section class="detail-section"><h3>Ingrediente</h3><p>${safe(p.ingredients||'Informațiile nu au fost completate.')}</p></section><section class="detail-section"><h3>Alergeni</h3><p>${safe(p.allergens||'Informațiile nu au fost completate.')}</p></section><section class="detail-section"><h3>Valori nutriționale</h3><p>Valorile sunt per 100 g / 100 ml, dacă au fost introduse de creator.</p><div class="nutrition-list">${nutrition.length?nutrition.map(x=>`<div class="nutrition-item"><b>${safe(x[1])} ${x[2]}</b><span>${x[0]}</span></div>`).join(''):'<p>Nu au fost adăugate valori nutriționale.</p>'}</div></section><section class="detail-section"><h3>Recenzii (${reviews.length}) · ${reviews.length?`Media ${avg.toFixed(1)} / 5`:'Fără rating'}</h3><div id="reviewsList">${renderReviewList(reviews)}</div><form id="reviewForm" class="review-form">${starPickerHtml()}<textarea name="comment" rows="3" maxlength="1000" placeholder="Scrie o recenzie..."></textarea><label class="field">Fotografie pentru recenzie<input type="file" name="reviewImage" id="reviewImage" accept="image/*"><span class="field-hint">Opțional · maximum 5 MB înainte de comprimare.</span></label><div id="reviewImagePreview" class="image-preview" hidden><img id="reviewImagePreviewImg" alt="Previzualizare fotografie recenzie"><span>Fotografia va apărea alături de recenzia ta.</span></div><button class="button button-primary" type="submit">Trimite recenzia</button><p id="reviewMessage" class="notice"></p></form></section></article>`;
 $('showQr').addEventListener('click',openQrModal);$('shareProduct').addEventListener('click',()=>shareProductLink(p));$('favoriteProduct').addEventListener('click',toggleFavorite);$('compareThis').addEventListener('click',()=>{showView('compareView');populateCompareSelects().then(()=>$('compareProductA').value=p.id);});if($('editProduct'))$('editProduct').addEventListener('click',startEditProduct);if($('deleteProduct'))$('deleteProduct').addEventListener('click',confirmDeleteProduct);if($('reportProduct'))$('reportProduct').addEventListener('click',()=>openReport('product',p.id,p.id));$('reviewForm').addEventListener('submit',submitReview);initStarPicker();prefetchUsers([p.creatorUid,...reviews.map(r=>r.userId)]).then(ch=>{if(ch&&currentProduct?.id===p.id){if($('reviewsList'))$('reviewsList').innerHTML=renderReviewList(reviews);if($('productByline'))$('productByline').innerHTML=bylineHtml(p);}});
 $('reviewImage').addEventListener('change',()=>{const file=$('reviewImage').files?.[0],img=$('reviewImagePreviewImg');if(img.dataset.obj)URL.revokeObjectURL(img.dataset.obj);if(!file){$('reviewImagePreview').hidden=true;return;}const u=URL.createObjectURL(file);img.dataset.obj=u;img.src=u;$('reviewImagePreview').hidden=false;});
}
function renderReviewList(reviews){if(!reviews.length)return '<p>Încă nu există recenzii. Poți fi primul!</p>';return [...reviews].sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0)).map(r=>reviewItemHtml(r)).join('');}
async function submitReview(e){e.preventDefault();if(!requireAuth()||reviewSubmitting)return;const form=e.currentTarget,button=form.querySelector('button[type="submit"]'),productId=currentProduct?.id;if(!productId)return;const f=new FormData(form),comment=String(f.get('comment')||'').trim(),file=f.get('reviewImage');if(!comment&&!file?.size){setNotice('reviewMessage','Adaugă un comentariu sau o fotografie.',true);return;}reviewSubmitting=true;button.disabled=true;const original=button.textContent;button.textContent='Se publică...';setNotice('reviewMessage','');try{const imageUrl=file?.size?await imageToDataUrl(file,260*1024):'';await addDoc(collection(db,'foodqr_reviews'),{productId,userId:currentUser.uid,userName:currentUser.displayName||'Utilizator',rating:Number(f.get('rating')),comment,imageUrl,createdAt:serverTimestamp()});form.reset();$('reviewImagePreview').hidden=true;setNotice('reviewMessage','Recenzia a fost publicată cu succes.');const fresh=await fetchProductReviews(productId);statsCache.set(productId,statsOf(fresh));renderProduct(fresh);paintRatings();toast('Recenzia a fost publicată.','success');}catch(err){setNotice('reviewMessage',err.message||'Nu am putut publica recenzia. Încearcă din nou.',true);}finally{reviewSubmitting=false;button.disabled=false;button.textContent=original;}}

async function toggleFavorite(){if(!requireAuth())return;const btn=$('favoriteProduct'),pid=currentProduct.id;if(btn.disabled)return;btn.disabled=true;try{if(!favMap)await loadFavorites();if(favMap.has(pid)){await deleteDoc(doc(db,'foodqr_favorites',favMap.get(pid)));favMap.delete(pid);toast('Produs eliminat din favorite.');}else{const id=favoriteId(currentUser.uid,pid);await setDoc(doc(db,'foodqr_favorites',id),{userId:currentUser.uid,productId:pid,createdAt:serverTimestamp()});favMap.set(pid,id);toast('Produs adăugat la favorite.','success');}paintFavorite();}catch(e){toast('Nu am putut actualiza favoritele: '+e.message,'error');}finally{btn.disabled=false;}}
function paintFavorite(){const b=$('favoriteProduct');if(!b||!currentProduct)return;const on=!!favMap?.has(currentProduct.id);b.classList.toggle('is-on',on);b.innerHTML=`${ic('heart')} ${on?'Elimină de la favorite':'Adaugă la favorite'}`;}
async function removeFavorite(pid){try{await deleteDoc(doc(db,'foodqr_favorites',favMap?.get(pid)||favoriteId(currentUser.uid,pid)));favMap?.delete(pid);loadProfile();}catch(e){toast('Nu am putut elimina favoritul: '+e.message,'error');}}
async function loadProfile(){
  if(!currentUser||!db)return;const uid=currentUser.uid;
  paintProfileHero();$('profileStats').innerHTML='';
  $('myProducts').innerHTML=skeletonCards(2);$('myFavorites').innerHTML=skeletonCards(2);$('myReviews').innerHTML='<div class="sk-line w70"></div><div class="sk-line w40"></div>';
  try{
    const [products,reviews,favs]=await Promise.all([getDocs(query(collection(db,'foodqr_products'),where('creatorUid','==',uid),limit(100))),getDocs(query(collection(db,'foodqr_reviews'),where('userId','==',uid),limit(100))),getDocs(query(collection(db,'foodqr_favorites'),where('userId','==',uid),limit(100))),getUser(uid,true)]);
    if(currentUser?.uid!==uid)return;
    paintProfileHero();
    favMap=new Map(favs.docs.map(d=>[d.data().productId,d.id]));
    const productDocs=products.docs.map(d=>{const p={id:d.id,...d.data()};productMap.set(p.id,p);return p;});
    const reviewDocs=reviews.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));
    $('profileStats').innerHTML=[['Produse',productDocs.length],['Recenzii',reviewDocs.length],['Favorite',favMap.size]].map(([l,n])=>`<div><b>${n}</b><span>${l}</span></div>`).join('');
    $('myProducts').innerHTML=productDocs.length?productDocs.map(p=>cardHtml(p)).join(''):emptyHtml('Nu ai creat încă produse.');
    const [revProducts,favProducts]=await Promise.all([fetchProductsByIds([...new Set(reviewDocs.map(r=>r.productId))].slice(0,30)),Promise.all([...favMap.keys()].map(id=>productMap.get(id)||getDoc(doc(db,'foodqr_products',id)).then(sn=>{if(!sn.exists())return null;const p={id:sn.id,...sn.data()};productMap.set(id,p);return p;}).catch(()=>null)))]);
    if(currentUser?.uid!==uid)return;
    $('myReviews').innerHTML=reviewDocs.length?reviewDocs.map(r=>reviewItemHtml(r,{product:productMap.get(r.productId)||{name:'Produs indisponibil',gone:true}})).join(''):emptyHtml('Nu ai scris încă recenzii.');
    const valid=favProducts.filter(Boolean);$('myFavorites').innerHTML=valid.length?valid.map(p=>cardHtml(p,{remove:true})).join(''):emptyHtml('Nu ai produse favorite.');
  }catch(e){toast('Nu am putut încărca profilul: '+e.message,'error');}
}

function findP(id){return compareCache.items.find(p=>p.id===id)||productMap.get(id);}
async function populateCompareSelects(force=false){if(!db)return;
  try{await ensureCatalog(force);}catch{toast('Nu am putut încărca produsele pentru comparație.','error');}
  const opts=compareCache.items.map(p=>`<option value="${safe(p.id)}">${safe(p.name)}</option>`).join('');['compareProductA','compareProductB'].forEach(id=>{const el=$(id),old=el.value;el.innerHTML='<option value="">Alege produsul</option>'+opts;if(old)el.value=old;});}
$('runCompare').addEventListener('click',async()=>{const a=findP($('compareProductA').value),b=findP($('compareProductB').value),target=$('compareResults');if(!a||!b){target.innerHTML='<p class="notice">Alege două produse pentru comparație.</p>';return;}if(a.id===b.id){target.innerHTML='<p class="notice">Alege două produse diferite.</p>';return;}const labels=[['Calorii','calories','kcal'],['Grăsimi','fat','g'],['Carbohidrați','carbs','g'],['Proteine','protein','g'],['Fibre','fiber','g'],['Sare','salt','g']];target.innerHTML=`<h3>${safe(a.name)} vs. ${safe(b.name)}</h3><div class="compare-table"><div class="compare-head"><b>Valoare</b><b>${safe(a.name)}</b><b>${safe(b.name)}</b></div>${labels.map(([label,key,unit])=>{const av=a.nutrition?.[key],bv=b.nutrition?.[key];return `<div class="compare-row"><span>${label}</span><b>${av??'—'} ${av==null?'':unit}</b><b>${bv??'—'} ${bv==null?'':unit}</b></div>`;}).join('')}</div><p class="field-hint">Valorile lipsă sunt afișate cu „—”. Comparația folosește datele introduse de creatorii produselor.</p>`;});

function makeQr(container,text,size=1024){container.innerHTML='';new QRCode(container,{text,width:size,height:size,colorDark:'#10251d',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.H});}
async function openQrModal(){if(!currentProduct)return;try{await loadScript(LIBS.qrcode);}catch(e){toast(e.message,'error');return;}$('modalLayer').hidden=false;document.body.classList.add('modal-open');$('modalContent').innerHTML=`<span class="eyebrow dark">COD QR UNIC</span><h2>${safe(currentProduct.name)}</h2><p class="field-hint">Scanează codul pentru a deschide pagina produsului.</p><div class="qr-box" id="qrRender"></div><div class="qr-actions"><button class="button button-primary" id="downloadQr">${ic('download')} Descarcă PNG</button><button class="button button-light" id="downloadQrPdf">PDF pentru imprimare</button><button class="button button-light" id="copyQr">${ic('copy')} Copiază QR</button><button class="button button-light" id="whatsappQr">${ic('share')} WhatsApp</button></div><p class="field-hint" style="margin-top:12px">PNG-ul este generat la rezoluție înaltă. PDF-ul include codul QR și numele produsului.</p>`;makeQr($('qrRender'),productUrl(currentProduct.id),240);$('downloadQr').addEventListener('click',downloadQr);$('downloadQrPdf').addEventListener('click',downloadQrPdf);$('copyQr').addEventListener('click',copyQr);$('whatsappQr').addEventListener('click',shareQrWhatsApp);}
async function generateQrBlob(size=1200){if(!currentProduct)return null;await loadScript(LIBS.qrcode);const holder=document.createElement('div');holder.style.cssText='position:fixed;left:-10000px;top:0;width:1px;height:1px;overflow:hidden';document.body.appendChild(holder);try{makeQr(holder,productUrl(currentProduct.id),size);await new Promise(r=>setTimeout(r,80));const canvas=holder.querySelector('canvas');if(canvas)return await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));const img=holder.querySelector('img');if(!img)return null;const c=document.createElement('canvas');c.width=size;c.height=size;const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,size,size);ctx.drawImage(img,0,0,size,size);return await new Promise(resolve=>c.toBlob(resolve,'image/png'));}finally{holder.remove();}}
function saveBlob(blob,filename){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.style.display='none';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
async function downloadQr(){try{const blob=await generateQrBlob(1600);if(!blob)throw new Error('Nu am putut genera PNG-ul.');await saveFileSmart(blob,`FoodQR-${currentProduct.id}.png`);}catch(e){toast(e.message||'Descărcarea nu a reușit.');}}
async function downloadQrPdf(){try{await loadScript(LIBS.pdf);if(!window.jspdf?.jsPDF)throw new Error('Biblioteca PDF nu s-a încărcat. Verifică internetul.');const blob=await generateQrBlob(1600);if(!blob)throw new Error('Nu am putut genera codul QR.');const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});const {jsPDF}=window.jspdf, pdf=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});pdf.setFont('helvetica','bold');pdf.setFontSize(20);pdf.text('FoodQR',105,25,{align:'center'});pdf.setFont('helvetica','normal');pdf.setFontSize(14);pdf.text(currentProduct.name,105,38,{align:'center',maxWidth:170});pdf.addImage(data,'PNG',45,55,120,120);pdf.setFontSize(9);pdf.text('Scanează codul pentru informațiile produsului.',105,188,{align:'center'});await saveFileSmart(pdf.output('blob'),`FoodQR-${currentProduct.id}.pdf`);}catch(e){toast(e.message||'Nu am putut genera PDF-ul.');}}
async function copyQr(){const blob=await generateQrBlob(800);try{if(!blob||!navigator.clipboard?.write||!window.ClipboardItem)throw new Error('no image clipboard');await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);toast('Imaginea QR a fost copiată.');}catch{try{await navigator.clipboard.writeText(productUrl(currentProduct.id));toast('Browserul nu permite copierea imaginii. Am copiat linkul.');}catch{toast('Nu pot copia automat. Folosește Descarcă PNG.');}}}
async function shareQrWhatsApp(){const blob=await generateQrBlob(1000),file=blob?new File([blob],`FoodQR-${currentProduct.id}.png`,{type:'image/png'}):null,text=`${currentProduct.name} - ${productUrl(currentProduct.id)}`;try{if(file&&navigator.canShare?.({files:[file]})&&navigator.share){await navigator.share({files:[file],title:currentProduct.name,text});return;}}catch(e){if(e.name==='AbortError')return;}window.open(`https://wa.me/?text=${encodeURIComponent(text+' (Poți atașa imaginea PNG descărcată.)')}`,'_blank','noopener');toast('WhatsApp s-a deschis.');}
async function shareProductLink(p){const url=productUrl(p.id);try{if(navigator.share)await navigator.share({title:p.name,text:`Vezi informațiile despre ${p.name} în FoodQR`,url});else{await navigator.clipboard.writeText(url);toast('Linkul produsului a fost copiat.');}}catch(e){if(e.name!=='AbortError')toast('Nu am putut distribui linkul.');}}
function closeModal(){$('modalLayer').hidden=true;$('modalContent').innerHTML='';document.body.classList.remove('modal-open');}
$('closeModal').addEventListener('click',closeModal);$('modalLayer').addEventListener('click',e=>{if(e.target===$('modalLayer'))closeModal();});
// Delegare de evenimente: un singur listener pentru toate cardurile (fără listenere repetate la fiecare randare)
document.addEventListener('click',e=>{const rm=e.target.closest('[data-remove-fav]');if(rm){e.stopPropagation();removeFavorite(rm.dataset.removeFav);return;}const er=e.target.closest('[data-edit-review]');if(er){openEditReview(er.dataset.editReview);return;}const dr=e.target.closest('[data-delete-review]');if(dr){confirmDeleteReview(dr.dataset.deleteReview);return;}const rr=e.target.closest('[data-report-review]');if(rr){openReport('review',rr.dataset.reportReview,rr.dataset.pid);return;}const ra=e.target.closest('[data-rep-act]');if(ra){adminReportAction(ra.dataset.repAct,ra.dataset.repId);return;}const up=e.target.closest('[data-user-profile]');if(up){if(up.dataset.userProfile)openUserProfile(up.dataset.userProfile);return;}const rp=e.target.closest('[data-review-product]');if(rp){openProduct(rp.dataset.reviewProduct);return;}const card=e.target.closest('[data-product]');if(card){openProduct(card.dataset.product);return;}if(e.target.closest('#retryProducts'))loadProducts();if(e.target.closest('#avatarEditBtn,#editProfileBtn,#editOwnProfile'))openEditProfile();if(e.target.closest('#viewPublicProfile')&&currentUser)openUserProfile(currentUser.uid);});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('modalLayer').hidden){closeModal();return;}if(e.key==='Enter'||e.key===' '){const c=e.target.closest?.('[data-product]');if(c&&e.target===c){e.preventDefault();openProduct(c.dataset.product);}}});
window.addEventListener('popstate',e=>{const s=e.state||{view:'homeView'};if(s.view==='productView'&&s.pid){openProduct(s.pid,false,true);return;}if(s.view==='userView'&&s.uid){openUserProfile(s.uid,true);return;}if(PROTECTED_VIEWS.includes(s.view)&&!currentUser){showView('homeView',{fromPop:true});return;}showView(s.view,{fromPop:true});if(s.view==='scannerView')startScanner();if(s.view==='compareView')populateCompareSelects();if(s.view==='businessView')loadBusinessDashboard();if(s.view==='adminView')loadAdminRequests();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopScanner();});
if(window.visualViewport){const vv=window.visualViewport;vv.addEventListener('resize',()=>document.body.classList.toggle('kb-open',vv.height<window.innerHeight*.75));}
if('requestIdleCallback' in window)requestIdleCallback(()=>loadScript(LIBS.qrcode).catch(()=>{}),{timeout:6000});


// BUSINESS: cererile sunt separate de contul consumatorului; aprobarea este exclusiv administrativă.
$('openBusinessApplication').addEventListener('click',()=>{
  if(!requireAuth())return;
  $('businessApplicationStatus').textContent=currentBusinessRequest?.status==='pending'
    ?'Cererea ta este în curs de verificare.'
    :currentBusinessRequest?.status==='rejected'
      ?'Cererea anterioară a fost respinsă. Poți trimite o solicitare actualizată.'
      :'Completează datele companiei pentru a solicita statutul Business.';
  $('businessApplyForm').hidden=currentBusinessRequest?.status==='pending';
  showView('businessApplyView');
});
$('openBusinessDashboard').addEventListener('click',()=>{if(currentBusiness){showView('businessView');loadBusinessDashboard();}});
$('businessPanelButton').addEventListener('click',()=>{if(currentBusiness){showView('businessView');loadBusinessDashboard();}});
$('adminPanelButton').addEventListener('click',()=>{if(isFoodQrAdmin){showView('adminView');loadAdminRequests();}});
$('businessApplyForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!requireAuth())return;
  const form=e.currentTarget,button=form.querySelector('button[type="submit"]'),f=new FormData(form);
  const companyName=String(f.get('companyName')||'').trim(),contactEmail=String(f.get('contactEmail')||'').trim(),description=String(f.get('description')||'').trim();
  if(!companyName||!contactEmail||!description){setNotice('businessApplyMessage','Completează toate câmpurile obligatorii.',true);return;}
  button.disabled=true;button.textContent='Se trimite...';
  try{
    await setDoc(doc(db,'foodqr_business_requests',currentUser.uid),{
      ownerUid:currentUser.uid,ownerName:currentUser.displayName||'',companyName,cui:String(f.get('cui')||'').trim(),
      contactEmail,phone:String(f.get('phone')||'').trim(),website:String(f.get('website')||'').trim(),
      description,status:'pending',submittedAt:serverTimestamp()
    });
    setNotice('businessApplyMessage','Cererea a fost trimisă. Vei vedea în profil când este procesată.');
    await refreshAccountAccess();
  }catch(err){setNotice('businessApplyMessage','Nu am putut trimite cererea: '+(err.message||'eroare Firestore.'),true);}
  finally{button.disabled=false;button.textContent='Trimite cererea spre verificare';}
});
async function loadBusinessDashboard(){
  if(!currentBusiness||!currentUser)return;
  $('businessDashboardSubtitle').textContent=`Companie: ${currentBusiness.companyName}`;
  $('businessCompanyInfo').innerHTML=`<p><b>${safe(currentBusiness.companyName)}</b> ${partnerBadge()}</p><p>${safe(currentBusiness.description||'')}</p><p>${safe(currentBusiness.contactEmail||'')}</p>${currentBusiness.phone?`<p>${safe(currentBusiness.phone)}</p>`:''}${safeUrl(currentBusiness.website)?`<p><a href="${safe(safeUrl(currentBusiness.website))}" target="_blank" rel="noopener">Website companie</a></p>`:''}`;
  $('businessProducts').innerHTML='<p>Se încarcă produsele...</p>';$('businessReviews').innerHTML='<p>Se încarcă recenziile...</p>';
  try{
    const productsSnap=await getDocs(query(collection(db,'foodqr_products'),where('businessUid','==',currentUser.uid),limit(100)));
    const products=productsSnap.docs.map(d=>({id:d.id,...d.data()}));
    $('businessProductCount').textContent=String(products.length);
    $('businessProducts').innerHTML=products.length?products.map(p=>cardHtml(p)).join(''):'<p>Nu ai publicat încă produse prin companie. Folosește butonul „Creează”.</p>';

    const names=new Map(products.map(p=>[p.id,p.name]));
    const scansQ=query(collection(db,'foodqr_scans'),where('businessUid','==',currentUser.uid));
    const [rawReviews,scanCount]=await Promise.all([
      products.length?fetchReviewsForProducts(products.map(p=>p.id)).catch(()=>[]):Promise.resolve([]),
      getCountFromServer(scansQ).then(s=>s.data().count).catch(async()=>(await getDocs(query(scansQ,limit(1000)))).size)
    ]);
    const reviews=rawReviews.map(r=>({...r,productName:names.get(r.productId)||'Produs'})).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));
    $('businessReviewCount').textContent=String(reviews.length);
    $('businessReviews').innerHTML=reviews.length?reviews.slice(0,100).map(r=>`<div class="review-item"><b>${safe(r.productName)} · ${'★'.repeat(Number(r.rating)||0)}</b><p>${safe(r.userName||'Utilizator')}</p><p>${safe(r.comment||'Recenzie cu fotografie')}</p>${r.imageUrl?`<img class="review-photo" src="${safe(r.imageUrl)}" alt="Fotografie recenzie" loading="lazy" decoding="async">`:''}</div>`).join(''):'<p>Produsele companiei nu au primit încă recenzii.</p>';
    $('businessScanCount').textContent=String(scanCount);
  }catch(err){toast('Nu am putut încărca panoul Business: '+err.message);}
}
async function loadAdminRequests(){
  if(!isFoodQrAdmin)return;loadAdminReports();
  $('adminRequests').innerHTML='<p>Se încarcă cererile...</p>';
  try{
    const snap=await getDocs(query(collection(db,'foodqr_business_requests'),limit(200)));
    const requests=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.submittedAt?.seconds||0)-(a.submittedAt?.seconds||0));
    $('adminRequests').innerHTML=requests.length?requests.map(r=>`<article class="form-card admin-request"><h3>${safe(r.companyName||'Companie fără nume')} <span class="request-status">${safe(r.status||'pending')}</span></h3><p><b>Reprezentant:</b> ${safe(r.ownerName||'—')} · ${safe(r.ownerUid)}</p><p><b>Contact:</b> ${safe(r.contactEmail||'—')} · ${safe(r.phone||'—')}</p><p><b>CUI:</b> ${safe(r.cui||'—')}</p><p>${safe(r.description||'')}</p>${r.website?`<p>${safe(r.website)}</p>`:''}${r.status==='pending'?`<div class="qr-actions"><button class="button button-primary" data-approve="${safe(r.id)}">Aprobă compania</button><button class="button button-light" data-reject="${safe(r.id)}">Respinge</button></div>`:''}</article>`).join(''):'<p>Nu există cereri de parteneriat.</p>';
    $('adminRequests').querySelectorAll('[data-approve]').forEach(b=>b.addEventListener('click',()=>decideBusinessRequest(b.dataset.approve,true)));
    $('adminRequests').querySelectorAll('[data-reject]').forEach(b=>b.addEventListener('click',()=>decideBusinessRequest(b.dataset.reject,false)));
  }catch(err){$('adminRequests').innerHTML=`<p class="notice">Nu am putut încărca cererile: ${safe(err.message)}</p>`;}
}
async function decideBusinessRequest(uid,approve){
  if(!isFoodQrAdmin)return;
  try{
    const ref=doc(db,'foodqr_business_requests',uid),snap=await getDoc(ref);
    if(!snap.exists())throw new Error('Cererea nu mai există.');
    const r=snap.data();
    if(approve){
      await setDoc(doc(db,'foodqr_businesses',uid),{
        ownerUid:uid,companyName:r.companyName,cui:r.cui||'',contactEmail:r.contactEmail||'',
        phone:r.phone||'',website:r.website||'',description:r.description||'',status:'approved',
        approvedAt:serverTimestamp(),approvedBy:currentUser.uid
      });
      await updateDoc(ref,{status:'approved',reviewedAt:serverTimestamp(),reviewedBy:currentUser.uid});
      toast('Compania a fost aprobată.');
    }else{
      await updateDoc(ref,{status:'rejected',reviewedAt:serverTimestamp(),reviewedBy:currentUser.uid});
      toast('Cererea a fost respinsă.');
    }
    await loadAdminRequests();
  }catch(err){toast('Nu am putut procesa cererea: '+err.message);}
}

$('toggleAuth').addEventListener('click',()=>{authMode=authMode==='login'?'register':'login';$('authTitle').textContent=authMode==='login'?'Conectează-te':'Creează un cont';$('authSubmit').textContent=authMode==='login'?'Conectare':'Creează cont';$('nameField').hidden=authMode==='login';$('toggleAuth').textContent=authMode==='login'?'Nu ai cont? Creează unul':'Ai deja cont? Conectează-te';setNotice('authMessage','');$('authForm').elements.password.autocomplete=authMode==='login'?'current-password':'new-password';});
$('authForm').addEventListener('submit',async e=>{e.preventDefault();if(!auth){setNotice('authMessage','Verifică firebase-config.js.',true);return;}const f=new FormData(e.currentTarget),email=String(f.get('email')).trim(),password=String(f.get('password'));try{if(authMode==='register'){const name=String(f.get('displayName')||'').trim();if(!name)throw new Error('Introdu numele tău.');const cred=await createUserWithEmailAndPassword(auth,email,password);await updateProfile(cred.user,{displayName:name});}else await signInWithEmailAndPassword(auth,email,password);showView('homeView');toast('Autentificare reușită!');}catch(err){setNotice('authMessage',friendlyAuthError(err),true);}});
function friendlyAuthError(e){const map={'auth/email-already-in-use':'Acest email are deja un cont.','auth/invalid-email':'Adresa de email nu este validă.','auth/weak-password':'Parola trebuie să aibă minimum 6 caractere.','auth/invalid-credential':'Email sau parolă incorectă.','auth/too-many-requests':'Prea multe încercări. Încearcă mai târziu.'};return map[e.code]||e.message||'Nu am putut realiza autentificarea.';}
// ===================== Profiluri, avatare, stele, salvare fișiere =====================
const STORAGE_MOD='https://www.gstatic.com/firebasejs/12.5.0/firebase-storage.js';
const STAR_LABELS=['','Foarte slab','Slab','Acceptabil','Bun','Excelent'];
let publicProfileUid=null,userToken=0;
const nm=n=>{n=String(n||'').trim();return !n||n.includes('@')?'Utilizator':n;};
const dateRo=(ts,o={year:'numeric',month:'long'})=>{const d=ts?.toDate?ts.toDate():(ts?new Date(ts):null);return d&&!isNaN(d)?d.toLocaleDateString('ro-RO',o):'';};
const blobToDataUrl=b=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(new Error('Nu am putut citi fișierul.'));r.readAsDataURL(b);});
const vic=()=>'<svg class="i verified" role="img" aria-label="Partener FoodQR"><use href="#i-verified"/></svg>';
const isPartner=uid=>bizCache.get(uid)?.status==='approved'||(!!uid&&currentUser?.uid===uid&&!!currentBusiness);
const nameHtml=(uid,name)=>isPartner(uid)?`<span class="name-partner">${safe(name)}${vic()}</span>`:safe(name);
function avatarHtml(u,size='md',name='',partner=false){const url=u?.photoURL;return `<span class="avatar avatar-${size}${partner?' partner':''}">${url?`<img src="${safe(url)}" alt="${safe(name||u?.displayName||'')}" loading="lazy" decoding="async">`:ic('user')}</span>`;}
function bylineHtml(p){const u=userCache.get(p.creatorUid),name=nm(p.businessName||u?.displayName||p.creatorName),partner=!!p.businessUid||isPartner(p.creatorUid);return `<span class="byline-label">Adăugat de</span><button class="byline-user" ${p.creatorUid?`data-user-profile="${safe(p.creatorUid)}"`:''}>${avatarHtml(u,'xs',name,partner)}<span>${partner?`<span class="name-partner">${safe(name)}${vic()}</span>`:safe(name)}</span></button>${partner?partnerBadge():''}`;}
async function ensureBiz(uid){if(bizCache.has(uid))return;try{const sn=await getDoc(doc(db,'foodqr_businesses',uid));bizCache.set(uid,sn.exists()?sn.data():null);}catch{bizCache.set(uid,null);}}
function paintUserMenu(){if(!currentUser||!$('userMenuAvatar'))return;const u=userCache.get(currentUser.uid),name=nm(u?.displayName||currentUser.displayName),partner=!!currentBusiness;$('userMenuAvatar').innerHTML=avatarHtml(u,'xs',name,partner);$('userLabel').innerHTML=partner?`<span class="name-partner">${safe(name)}${vic()}</span>`:safe(name);$('menuHead').innerHTML=`<b>${partner?`<span class="name-partner">${safe(name)}${vic()}</span>`:safe(name)}</b><span>${partner?safe(currentBusiness.companyName||'')+' · Partener FoodQR':safe(currentUser.email||'')}</span>`;}
function starsHtml(v){const n=Math.max(0,Math.min(5,Number(v)||0)),row=ic('star').repeat(5);return `<span class="stars" role="img" aria-label="${n.toFixed(1)} din 5"><span class="stars-bg">${row}</span><span class="stars-fg" style="--w:${n*20}%">${row}</span></span>`;}
function starPickerHtml(v=5){return `<div class="field"><span class="field-title">Nota ta</span><div class="star-picker" role="radiogroup" aria-label="Nota ta">${[1,2,3,4,5].map(n=>`<button type="button" class="star-btn" role="radio" data-star="${n}" aria-label="${n} ${n===1?'stea':'stele'}">${ic('star')}</button>`).join('')}<span class="star-label" id="starLabel"></span></div><input type="hidden" name="rating" value="${v}"></div>`;}
function initStarPicker(f=$('reviewForm')){if(!f)return;const inp=f.elements.rating,btns=[...f.querySelectorAll('.star-btn')],lab=f.querySelector('.star-label');const paint=(v,hover=false)=>{btns.forEach((b,i)=>{b.classList.toggle('on',i<v);b.setAttribute('aria-checked',String(!hover&&i+1===Number(inp.value)));});lab.textContent=STAR_LABELS[v]||'';};btns.forEach(b=>{b.addEventListener('click',()=>{inp.value=b.dataset.star;paint(+inp.value);b.classList.remove('pop');void b.offsetWidth;b.classList.add('pop');});b.addEventListener('mouseenter',()=>paint(+b.dataset.star,true));});f.querySelector('.star-picker').addEventListener('mouseleave',()=>paint(+inp.value));paint(+inp.value);}
const reviewIndex=new Map();
function reviewItemHtml(r,{product=null}={}){reviewIndex.set(r.id,r);const u=userCache.get(r.userId),name=nm(u?.displayName||r.userName),date=dateRo(r.createdAt,{day:'numeric',month:'short',year:'numeric'}),own=!!currentUser&&r.userId===currentUser.uid,id=safe(r.id);return `<div class="review-item"><div class="review-head"><button class="review-user" data-user-profile="${safe(r.userId||'')}" aria-label="Profilul lui ${safe(name)}">${avatarHtml(u,'sm',name,isPartner(r.userId))}<span class="review-who"><b>${nameHtml(r.userId,name)}</b>${date?`<small>${date}${r.updatedAt?' · editată':''}</small>`:''}</span></button>${starsHtml(Number(r.rating)||0)}</div>${product?(product.gone?`<span class="review-product muted">${ic('box')} Produs indisponibil</span>`:`<button class="review-product" data-review-product="${safe(r.productId)}">${ic('box')} ${safe(product.name||'Produs')}</button>`):''}<p class="review-text">${safe(r.comment||'Recenzie cu fotografie')}</p>${r.imageUrl?`<img class="review-photo" src="${safe(r.imageUrl)}" alt="Fotografie atașată recenziei" loading="lazy" decoding="async">`:''}<div class="review-actions">${own?`<button class="review-act" data-edit-review="${id}">${ic('edit')} Editează</button><button class="review-act danger" data-delete-review="${id}">${ic('trash')} Șterge</button>`:`<button class="review-act" data-report-review="${id}" data-pid="${safe(r.productId||'')}">${ic('flag')} Raportează</button>`}</div></div>`;}
async function prefetchUsers(uids){const need=[...new Set(uids)].filter(id=>id&&!userCache.has(id));if(!need.length||!db)return false;const chunks=[];for(let i=0;i<need.length;i+=30)chunks.push(need.slice(i,i+30));const run=col=>Promise.all(chunks.map(ch=>getDocs(query(collection(db,col),where(documentId(),'in',ch))).catch(()=>null)));const [us,bs]=await Promise.all([run('foodqr_users'),run('foodqr_businesses')]);need.forEach(id=>{userCache.set(id,null);bizCache.set(id,null);});us.forEach(sn=>sn?.docs.forEach(d=>userCache.set(d.id,d.data())));bs.forEach(sn=>sn?.docs.forEach(d=>bizCache.set(d.id,d.data())));return true;}
async function getUser(uid,force=false){if(!force&&userCache.has(uid))return userCache.get(uid);try{const sn=await getDoc(doc(db,'foodqr_users',uid));userCache.set(uid,sn.exists()?sn.data():null);}catch{userCache.set(uid,null);}return userCache.get(uid);}
async function ensureOwnProfile(){if(!currentUser||!db)return;const uid=currentUser.uid;if(await getUser(uid,true)){paintUserMenu();return;}const data={displayName:(currentUser.displayName||'Utilizator').slice(0,50),photoURL:'',photoPath:'',joinedAt:new Date(currentUser.metadata?.creationTime||Date.now())};try{await setDoc(doc(db,'foodqr_users',uid),{...data,updatedAt:serverTimestamp()});userCache.set(uid,data);paintUserMenu();}catch(e){console.warn('Profilul public nu a putut fi creat (verifică regulile Firestore):',e);}}
async function fetchProductsByIds(ids){const need=ids.filter(id=>!productMap.has(id)),chunks=[];for(let i=0;i<need.length;i+=30)chunks.push(need.slice(i,i+30));await Promise.all(chunks.map(ch=>getDocs(query(collection(db,'foodqr_products'),where(documentId(),'in',ch))).then(sn=>sn.docs.forEach(d=>productMap.set(d.id,{id:d.id,...d.data()}))).catch(()=>{})));return ids.map(id=>productMap.get(id)).filter(Boolean);}
function paintProfileHero(){if(!currentUser)return;const u=userCache.get(currentUser.uid),name=nm(u?.displayName||currentUser.displayName);$('profileAvatar').innerHTML=avatarHtml(u,'xl',name,!!currentBusiness)+`<button class="avatar-edit" id="avatarEditBtn" aria-label="Schimbă poza de profil">${ic('camera')}</button>`;$('profileName').innerHTML=currentBusiness?`<span class="name-partner">${safe(name)}${vic()}</span> ${partnerBadge()}`:safe(name);$('profileEmail').textContent=(currentBusiness?currentBusiness.companyName+' · ':'')+(currentUser.email||'');$('profileJoined').innerHTML=`${ic('calendar')} Membru din ${dateRo(u?.joinedAt||currentUser.metadata?.creationTime)}`;}
async function openUserProfile(uid,fromPop=false){
  if(!db||!uid)return;const token=++userToken;publicProfileUid=uid;
  $('userDetails').innerHTML='<div class="profile-hero"><div class="profile-cover"></div><div class="profile-main"><div class="sk-line w40 lg"></div></div></div>';showView('userView',{uid,fromPop});
  try{
    const [u,revSnap]=await Promise.all([getUser(uid,true),getDocs(query(collection(db,'foodqr_reviews'),where('userId','==',uid),limit(100)))]);
    if(token!==userToken)return;await ensureBiz(uid);if(token!==userToken)return;
    const reviews=revSnap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));
    if(!u&&!reviews.length){$('userDetails').innerHTML=emptyHtml('Profilul nu a fost găsit.','Utilizatorul nu există sau nu are activitate publică.');return;}
    const products=await fetchProductsByIds([...new Set(reviews.map(r=>r.productId))].slice(0,30));
    if(token!==userToken)return;
    const own=currentUser?.uid===uid,name=nm(u?.displayName||reviews[0]?.userName),joined=dateRo(u?.joinedAt),avg=reviews.length?reviews.reduce((a,r)=>a+(Number(r.rating)||0),0)/reviews.length:0;
    $('userDetails').innerHTML=`<article class="profile-hero"><div class="profile-cover"></div><div class="profile-main"><div class="avatar-wrap">${avatarHtml(u,'xl',name,isPartner(uid))}</div><div class="profile-id"><h1>${nameHtml(uid,name)}</h1>${isPartner(uid)?`<p class="profile-sub partner-line">${safe(bizCache.get(uid)?.companyName||currentBusiness?.companyName||'Companie')} · Partener FoodQR</p>`:''}<p class="profile-meta">${joined?`${ic('calendar')} Membru din ${joined}`:'Membru FoodQR'}</p></div>${own?`<div class="profile-actions"><button class="button button-primary" id="editOwnProfile">${ic('edit')} Editează profilul</button></div>`:''}</div><div class="profile-stats"><div><b>${reviews.length}</b><span>Recenzii</span></div><div><b>${products.length}</b><span>Produse recenzate</span></div><div><b>${reviews.length?avg.toFixed(1):'—'}</b><span>Notă medie dată</span></div></div></article>
    <section class="detail-section profile-section"><h3>Produse recenzate</h3><div class="products-grid">${products.length?products.map(p=>cardHtml(p)).join(''):emptyHtml('Nu există produse recenzate.')}</div></section>
    <section class="detail-section profile-section"><h3>Activitate publică</h3>${reviews.length?reviews.map(r=>reviewItemHtml(r,{product:productMap.get(r.productId)||{name:'Produs indisponibil',gone:true}})).join(''):emptyHtml('Încă nu a publicat recenzii.')}</section>`;
  }catch(e){if(token===userToken)$('userDetails').innerHTML=`<div class="empty-state error">${ic('alert')}<b>Nu am putut încărca profilul.</b><p>${safe(e.message)}</p></div>`;}
}
async function imageToSquareBlob(file,maxBytes=80*1024){
  if(!file||!file.type.startsWith('image/'))throw new Error('Alege un fișier imagine valid.');
  if(file.size>5*1024*1024)throw new Error('Fotografia originală trebuie să aibă maximum 5 MB.');
  const src=await createImageBitmap(file).catch(()=>null)||await new Promise((res,rej)=>{const i=new Image(),u=URL.createObjectURL(file);i.onload=()=>{URL.revokeObjectURL(u);res(i);};i.onerror=()=>rej(new Error('Nu am putut deschide fotografia.'));i.src=u;});
  const w=src.naturalWidth||src.width,h=src.naturalHeight||src.height,m=Math.min(w,h);
  for(const size of [384,256]){const c=document.createElement('canvas');c.width=c.height=size;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,size,size);x.drawImage(src,(w-m)/2,(h-m)/2,m,m,0,0,size,size);for(const q of [.85,.75,.65,.5,.4]){const b=await new Promise(r=>c.toBlob(r,'image/jpeg',q));if(b&&b.size<=maxBytes){src.close?.();return b;}}}
  src.close?.();throw new Error('Fotografia este prea complexă. Alege o altă imagine.');
}
async function saveOwnProfile(name,file,removeIt){
  const uid=currentUser.uid,old=userCache.get(uid)||await getUser(uid,true);let photoURL=old?.photoURL||'',photoPath=old?.photoPath||'',fallback=false;
  if(removeIt&&!file){photoURL='';photoPath='';}
  if(file){const blob=await imageToSquareBlob(file);let path='';
    try{const m=await import(STORAGE_MOD),r=m.ref(m.getStorage(),`foodqr-avatars/${uid}/avatar_${Date.now()}.jpg`);await m.uploadBytes(r,blob,{contentType:'image/jpeg'});photoURL=await m.getDownloadURL(r);path=r.fullPath;}
    catch(err){console.warn('Firebase Storage indisponibil, folosesc Firestore:',err);photoURL=await blobToDataUrl(blob);fallback=true;}
    photoPath=path;}
  if(old?.photoPath&&old.photoPath!==photoPath)import(STORAGE_MOD).then(m=>m.deleteObject(m.ref(m.getStorage(),old.photoPath))).catch(()=>{});
  const joinedAt=old?.joinedAt||new Date(currentUser.metadata?.creationTime||Date.now());
  if(name!==currentUser.displayName)await updateProfile(currentUser,{displayName:name});
  await setDoc(doc(db,'foodqr_users',uid),{displayName:name,photoURL,photoPath,joinedAt,updatedAt:serverTimestamp()});
  userCache.set(uid,{displayName:name,photoURL,photoPath,joinedAt});refreshAccountAccess();
  return {fallback};
}
function openEditProfile(){
  if(!requireAuth())return;const u=userCache.get(currentUser.uid),name=nm(u?.displayName||currentUser.displayName);let newFile=null,removeIt=false,objUrl='';
  $('modalLayer').hidden=false;document.body.classList.add('modal-open');
  $('modalContent').innerHTML=`<h2>Editează profilul</h2><form id="profileEditForm" class="edit-profile"><div class="edit-avatar"><div id="editAvatarPreview">${avatarHtml(u,'xl',name)}</div><div class="edit-avatar-actions"><label class="button button-light">${ic('camera')} Schimbă poza<input type="file" id="avatarFile" accept="image/*" hidden></label><button type="button" class="text-button" id="removeAvatar" ${u?.photoURL?'':'hidden'}>Elimină poza</button></div></div><label class="field">Nume afișat<input name="displayName" maxlength="50" required value="${safe(name)}"></label><p class="field-hint">Numele și fotografia sunt publice. Emailul tău nu este afișat altor utilizatori.</p><button class="button button-primary full" id="saveProfile" type="submit">Salvează profilul</button><p id="profileEditMsg" class="notice"></p></form>`;
  $('avatarFile').addEventListener('change',e=>{const f=e.target.files?.[0];if(!f)return;if(!f.type.startsWith('image/')){setNotice('profileEditMsg','Alege un fișier imagine valid.',true);return;}newFile=f;removeIt=false;if(objUrl)URL.revokeObjectURL(objUrl);objUrl=URL.createObjectURL(f);$('editAvatarPreview').innerHTML=avatarHtml({photoURL:objUrl},'xl');$('removeAvatar').hidden=false;setNotice('profileEditMsg','');});
  $('removeAvatar').addEventListener('click',()=>{newFile=null;removeIt=true;$('avatarFile').value='';$('editAvatarPreview').innerHTML=avatarHtml(null,'xl');$('removeAvatar').hidden=true;});
  $('profileEditForm').addEventListener('submit',async e=>{e.preventDefault();const btn=$('saveProfile'),n=String(new FormData(e.currentTarget).get('displayName')||'').trim();if(!n){setNotice('profileEditMsg','Introdu un nume.',true);return;}btn.disabled=true;btn.textContent='Se salvează...';setNotice('profileEditMsg','');
    try{const res=await saveOwnProfile(n,newFile,removeIt);if(objUrl)URL.revokeObjectURL(objUrl);closeModal();toast(res.fallback?'Profil salvat. Fotografia a fost păstrată în Firestore (Storage indisponibil).':'Profilul a fost actualizat.','success');if(currentView==='profileView')loadProfile();else if(currentView==='userView'&&publicProfileUid===currentUser.uid)openUserProfile(currentUser.uid,true);}
    catch(err){setNotice('profileEditMsg',err.message||'Nu am putut salva profilul.',true);btn.disabled=false;btn.textContent='Salvează profilul';}});
}
// Salvare QR/PDF: browser, Android WebView cu JavascriptInterface (FoodQRAndroid.saveFile) sau WebView fără punte
const isAndroidWebView=()=>/Android/i.test(navigator.userAgent)&&(/; wv\)/.test(navigator.userAgent)||/Version\/[\d.]+ Chrome/.test(navigator.userAgent));
function triggerDownload(url,filename){const a=document.createElement('a');a.href=url;a.download=filename;a.style.display='none';document.body.appendChild(a);a.click();a.remove();}
async function saveFileSmart(blob,filename){
  const br=window.FoodQRAndroid;
  if(br&&typeof br.saveFile==='function'){const url=await blobToDataUrl(blob);let ok=true;try{ok=br.saveFile(url.split(',')[1],filename,blob.type||'application/octet-stream')!==false;}catch{ok=false;}toast(ok?`Salvat în Descărcări: ${filename}`:'Nu am putut salva fișierul. Verifică permisiunile aplicației.',ok?'success':'error');return ok;}
  if(isAndroidWebView()){const url=await blobToDataUrl(blob);if(blob.type.startsWith('image/')){showSaveSheet(url,filename,blob);return true;}triggerDownload(url,filename);toast('Descărcarea a fost pornită.');return true;}
  saveBlob(blob,filename);toast('Descărcarea a fost pornită.');return true;
}
function showSaveSheet(url,filename,blob){$('modalContent').innerHTML=`<h2>Salvează codul QR</h2><p class="field-hint">Apasă „Descarcă”. Dacă aplicația nu salvează fișierul, ține apăsat pe imagine sau folosește „Distribuie”.</p><img class="qr-save-img" src="${url}" alt="Cod QR"><div class="qr-actions"><a class="button button-primary" href="${url}" download="${safe(filename)}">${ic('download')} Descarcă</a><button class="button button-light" id="shareQrImg">${ic('share')} Distribuie</button></div>`;$('shareQrImg').addEventListener('click',async()=>{try{const f=new File([blob],filename,{type:blob.type});if(navigator.canShare?.({files:[f]})&&navigator.share)await navigator.share({files:[f],title:filename});else toast('Distribuirea nu este disponibilă în această aplicație.','error');}catch(e){if(e.name!=='AbortError')toast('Nu am putut distribui imaginea.','error');}});}
// ===================== Căutare, editare/ștergere, raportări =====================
const normS=x=>String(x||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
let searchTimer=0,searchToken=0;
async function ensureCatalog(force=false){if(force||!compareCache.items.length||Date.now()-compareCache.t>120000){compareCache.pending=compareCache.pending||getDocs(query(collection(db,'foodqr_products'),orderBy('createdAt','desc'),limit(200))).then(snap=>{compareCache.items=snap.docs.map(d=>{const p={id:d.id,...d.data()};productMap.set(p.id,p);return p;});compareCache.t=Date.now();}).finally(()=>{compareCache.pending=null;});await compareCache.pending;}return compareCache.items;}
async function runSearch(){
  const raw=$('productSearch').value.trim(),q=normS(raw),token=++searchToken,st=$('searchStatus');$('clearSearch').hidden=!raw;
  if(q.length<2){st.hidden=true;renderGrid();paintRatings();return;}
  productsGrid.innerHTML=skeletonCards(3);$('loadMoreWrap').hidden=true;
  try{
    const items=await ensureCatalog();if(token!==searchToken)return;const words=q.split(/\s+/);
    const hits=items.map(p=>{const n=normS(p.name),b=normS(p.brand),hay=n+' '+b+' '+normS(p.creatorName);if(!words.every(w=>hay.includes(w)))return null;return {p,score:n.startsWith(q)?0:b.startsWith(q)?1:n.includes(q)?2:3};}).filter(Boolean).sort((a,b)=>a.score-b.score).map(x=>x.p);
    st.hidden=false;st.textContent=hits.length?`${hits.length} ${hits.length===1?'rezultat':'rezultate'} pentru „${raw}”`:`Niciun rezultat pentru „${raw}”`;
    productsGrid.innerHTML=hits.length?hits.slice(0,48).map(p=>cardHtml(p,{rating:true})).join(''):emptyHtml('Nu am găsit produse.','Încearcă alt nume sau o marcă.');
    await fetchStatsFor(hits.slice(0,48).map(p=>p.id)).catch(()=>{});if(token===searchToken)paintRatings();
  }catch(e){if(token===searchToken)productsGrid.innerHTML=`<div class="empty-state error">${ic('alert')}<b>Căutarea a eșuat.</b><p>${safe(e.message)}</p></div>`;}
}
$('productSearch').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(runSearch,220);});
$('productSearch').addEventListener('focus',()=>{if(db)ensureCatalog().catch(()=>{});},{once:true});
$('clearSearch').addEventListener('click',()=>{$('productSearch').value='';runSearch();$('productSearch').focus();});

function modalOpen(html){$('modalLayer').hidden=false;document.body.classList.add('modal-open');$('modalContent').innerHTML=html;}
const errText=e=>e?.code==='permission-denied'?'Nu ai permisiunea pentru această acțiune (verifică regulile Firestore).':(e?.message||'Acțiunea a eșuat.');
function confirmModal(title,text,label,fn){
  modalOpen(`<h2>${title}</h2><p class="field-hint">${text}</p><div class="qr-actions"><button class="button button-light" id="confirmNo">Anulează</button><button class="button button-danger" id="confirmYes">${label}</button></div><p id="confirmMsg" class="notice"></p>`);
  $('confirmNo').addEventListener('click',closeModal);
  $('confirmYes').addEventListener('click',async()=>{const b=$('confirmYes');b.disabled=true;b.textContent='Se procesează...';try{await fn();}catch(e){setNotice('confirmMsg',errText(e),true);b.disabled=false;b.textContent=label;}});
}
async function afterReviewChange(productId){
  closeModal();const fresh=await fetchProductReviews(productId);statsCache.set(productId,statsOf(fresh));
  if(currentView==='productView'&&currentProduct?.id===productId)renderProduct(fresh);
  paintRatings();if(currentView==='profileView')loadProfile();else if(currentView==='userView'&&publicProfileUid)openUserProfile(publicProfileUid,true);
}
function openEditReview(id){
  const r=reviewIndex.get(id);if(!r||!currentUser||r.userId!==currentUser.uid)return;
  modalOpen(`<h2>Editează recenzia</h2><form id="reviewEditForm" class="edit-profile">${starPickerHtml(Number(r.rating)||5)}<label class="field">Comentariu<textarea name="comment" rows="4" maxlength="1000">${safe(r.comment||'')}</textarea></label>${r.imageUrl?'<label class="check-row"><input type="checkbox" name="removePhoto"> Elimină fotografia atașată</label>':''}<button class="button button-primary full" type="submit" id="saveReviewEdit">Salvează modificările</button><p id="reviewEditMsg" class="notice"></p></form>`);
  initStarPicker($('reviewEditForm'));
  $('reviewEditForm').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.currentTarget),comment=String(f.get('comment')||'').trim(),keep=!!r.imageUrl&&!f.get('removePhoto'),btn=$('saveReviewEdit');
    if(!comment&&!keep){setNotice('reviewEditMsg','Adaugă un comentariu sau păstrează fotografia.',true);return;}
    btn.disabled=true;btn.textContent='Se salvează...';
    try{await updateDoc(doc(db,'foodqr_reviews',id),{rating:Number(f.get('rating')),comment,imageUrl:keep?r.imageUrl:'',updatedAt:serverTimestamp()});await afterReviewChange(r.productId);toast('Recenzia a fost actualizată.','success');}
    catch(err){setNotice('reviewEditMsg',errText(err),true);btn.disabled=false;btn.textContent='Salvează modificările';}});
}
function confirmDeleteReview(id){const r=reviewIndex.get(id);if(!r||r.userId!==currentUser?.uid)return;confirmModal('Ștergi recenzia?','Recenzia va fi ștearsă definitiv.','Șterge recenzia',async()=>{await deleteDoc(doc(db,'foodqr_reviews',id));reviewIndex.delete(id);await afterReviewChange(r.productId);toast('Recenzia a fost ștearsă.','success');});}
function forgetProduct(id){productMap.delete(id);statsCache.delete(id);shownProducts=shownProducts.filter(x=>x.id!==id);compareCache.t=0;compareCache.items=compareCache.items.filter(x=>x.id!==id);}
function confirmDeleteProduct(){
  const p=currentProduct;if(!p||p.creatorUid!==currentUser?.uid)return;
  confirmModal('Ștergi produsul?',`„${safe(p.name)}” va fi șters definitiv. Codurile QR deja tipărite nu vor mai funcționa.`,'Șterge produsul',async()=>{await deleteDoc(doc(db,'foodqr_products',p.id));forgetProduct(p.id);currentProduct=null;closeModal();showView('homeView');renderGrid();paintRatings();toast('Produsul a fost șters.','success');});
}
const REPORT_REASONS=['Informații false sau înșelătoare','Alergeni sau ingrediente greșite','Conținut ofensator sau nepotrivit','Spam sau publicitate','Alt motiv'];
function openReport(type,targetId,productId){
  if(!requireAuth()||!targetId)return;
  modalOpen(`<h2>Raportează ${type==='product'?'produsul':'recenzia'}</h2><form id="reportForm" class="edit-profile"><label class="field">Motiv<select name="reason" required>${REPORT_REASONS.map(x=>`<option>${x}</option>`).join('')}</select></label><label class="field">Detalii (opțional)<textarea name="details" rows="3" maxlength="500" placeholder="Descrie pe scurt problema"></textarea></label><p class="field-hint">Raportarea ajunge la administratorii FoodQR. Autorul nu vede cine a raportat.</p><button class="button button-primary full" type="submit" id="sendReport">Trimite raportarea</button><p id="reportMsg" class="notice"></p></form>`);
  $('reportForm').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.currentTarget),btn=$('sendReport');btn.disabled=true;btn.textContent='Se trimite...';
    try{await setDoc(doc(db,'foodqr_reports',`${currentUser.uid}_${type}_${targetId}`),{type,targetId,productId:productId||'',reason:String(f.get('reason')),details:String(f.get('details')||'').trim().slice(0,500),reporterUid:currentUser.uid,status:'open',createdAt:serverTimestamp()});closeModal();toast('Mulțumim! Raportarea a fost trimisă.','success');}
    catch(err){setNotice('reportMsg',err?.code==='permission-denied'?'Ai raportat deja acest conținut sau nu ai permisiunea.':errText(err),true);btn.disabled=false;btn.textContent='Trimite raportarea';}});
}
const adminReportMap=new Map();
async function loadAdminReports(){
  if(!isFoodQrAdmin)return;const box=$('adminReports');box.innerHTML='<p>Se încarcă raportările...</p>';
  try{
    const snap=await getDocs(query(collection(db,'foodqr_reports'),where('status','==','open'),limit(100)));
    const reps=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));
    const targets=await Promise.all(reps.map(r=>getDoc(doc(db,r.type==='product'?'foodqr_products':'foodqr_reviews',r.targetId)).then(sn=>sn.exists()?{id:sn.id,...sn.data()}:null).catch(()=>null)));
    adminReportMap.clear();
    box.innerHTML=reps.length?reps.map((r,i)=>{const t=targets[i];adminReportMap.set(r.id,{r,t});const id=safe(r.id);return `<article class="form-card admin-request"><h3>${r.type==='product'?'Produs raportat':'Recenzie raportată'} <span class="request-status">${safe(r.reason)}</span></h3>${r.details?`<p><b>Detalii:</b> ${safe(r.details)}</p>`:''}<div class="report-target">${t?(r.type==='product'?`<b>${safe(t.name)}</b> · ${safe(t.brand||'')}<br>${safe(t.ingredients||'')}`:`<b>${safe(nm(t.userName))}</b> · ${'★'.repeat(Number(t.rating)||0)}<br>${safe(t.comment||'(fără text)')}`):'<i>Conținutul nu mai există.</i>'}</div><p class="field-hint">Raportat pe ${dateRo(r.createdAt,{day:'numeric',month:'short',year:'numeric'})||'—'}</p><div class="qr-actions">${t?`<button class="button button-light" data-rep-act="open" data-rep-id="${id}">Vezi produsul</button><button class="button button-danger" data-rep-act="delete" data-rep-id="${id}">Șterge conținutul</button>`:''}<button class="button button-primary" data-rep-act="resolve" data-rep-id="${id}">Marchează rezolvat</button><button class="button button-light" data-rep-act="dismiss" data-rep-id="${id}">Respinge raportarea</button></div></article>`;}).join(''):emptyHtml('Nicio raportare deschisă.','Conținutul raportat de utilizatori apare aici.');
  }catch(e){box.innerHTML=`<p class="notice error">Nu am putut încărca raportările: ${safe(e.message)}</p>`;}
}
async function adminReportAction(act,id){
  if(!isFoodQrAdmin)return;const it=adminReportMap.get(id);if(!it)return;const {r,t}=it,pid=r.type==='product'?r.targetId:r.productId;
  const close=async(status,extra={})=>{await updateDoc(doc(db,'foodqr_reports',id),{status,resolvedBy:currentUser.uid,resolvedAt:serverTimestamp(),...extra});};
  try{
    if(act==='open'){if(pid)openProduct(pid);return;}
    if(act==='delete'){confirmModal('Ștergi conținutul raportat?','Acțiunea este definitivă. Raportarea va fi marcată ca rezolvată.','Șterge conținutul',async()=>{await deleteDoc(doc(db,r.type==='product'?'foodqr_products':'foodqr_reviews',r.targetId));if(r.type==='product')forgetProduct(r.targetId);await close('resolved',{action:'deleted'});closeModal();toast('Conținutul a fost șters.','success');loadAdminReports();});return;}
    await close(act==='resolve'?'resolved':'dismissed');toast(act==='resolve'?'Raportarea a fost marcată rezolvată.':'Raportarea a fost respinsă.','success');loadAdminReports();
  }catch(e){toast(errText(e),'error');}
}
// Meniu utilizator (antet)
const setMenu=o=>{$('userMenuPanel').hidden=!o;$('userMenuBtn').setAttribute('aria-expanded',String(o));};
$('userMenuBtn').addEventListener('click',e=>{e.stopPropagation();setMenu($('userMenuPanel').hidden);});
document.addEventListener('click',e=>{if(!e.target.closest('#userMenu')||e.target.closest('.menu-item'))setMenu(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape')setMenu(false);});
$('menuLogout').addEventListener('click',()=>$('authButton').click());
const params=new URLSearchParams(location.search),initialProduct=params.get('product');history.replaceState({view:'homeView'},'',location.pathname);const initialUser=params.get('user');if(initialProduct&&db)openProduct(initialProduct);else if(initialUser&&db)openUserProfile(initialUser);
