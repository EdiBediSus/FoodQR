import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-app.js';
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, updateProfile } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-auth.js';
import { getFirestore, collection, addDoc, getDoc, doc, getDocs, query, orderBy, limit, serverTimestamp, where, setDoc, deleteDoc, updateDoc } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

const $ = id => document.getElementById(id);
const configReady = firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.apiKey !== 'PASTE_API_KEY_HERE' && firebaseConfig.projectId !== 'PASTE_PROJECT_ID';
let auth, db, currentUser = null, currentBusiness = null, currentBusinessRequest = null, isFoodQrAdmin = false, scanner = null, authMode = 'login', currentProduct = null, reviewSubmitting = false, editProductId = null, productCache = [];
const openFoodFactsCache = new Map(); // Cache în memorie pentru a evita cereri repetate pentru același cod.
const productsGrid = $('productsGrid');

function toast(message){const el=$('toast');el.textContent=message;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),3000);}
function setNotice(id,message,isError=false){const el=$(id);if(el){el.textContent=message;el.style.color=isError?'#b43b35':'#285c40';}}
function showView(id){document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));$(id)?.classList.add('active');document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('selected',b.dataset.nav===id));if(id!=='scannerView')stopScanner();window.scrollTo({top:0,behavior:'smooth'});if(id==='profileView')loadProfile();}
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
    $('userLabel').innerHTML=`${safe(label)}${currentBusiness?partnerBadge():''}`;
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
function imageMarkup(url,alt,cls=''){return url?`<img class="${cls}" src="${safe(url)}" alt="${safe(alt)}" loading="lazy">`:'🥗';}

if(!configReady){productsGrid.innerHTML='<div class="empty-state"><b>Conectează Firebase pentru a începe.</b><p>Deschide firebase-config.js și verifică setările proiectului Firebase.</p></div>';}
else{
  const app=initializeApp(firebaseConfig);auth=getAuth(app);db=getFirestore(app);
  onAuthStateChanged(auth,async user=>{currentUser=user;currentBusiness=null;currentBusinessRequest=null;isFoodQrAdmin=false;$('userLabel').textContent=user?(user.displayName||user.email):'Neconectat';$('authButton').textContent=user?'Deconectare':'Conectare';$('profileButton').hidden=!user;$('businessPanelButton').hidden=true;$('adminPanelButton').hidden=true;await refreshAccountAccess();loadProducts();});
}

$('authButton').addEventListener('click',async()=>{if(currentUser){await signOut(auth);toast('Te-ai deconectat.');}else showView('authView');});
$('profileButton').addEventListener('click',()=>{if(requireAuth())showView('profileView');});
document.querySelectorAll('[data-home]').forEach(b=>b.addEventListener('click',()=>showView('homeView')));
document.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>{const id=b.dataset.nav;if(id==='createView'){openCreateFlow();return;}if(id==='profileView'&&!requireAuth())return;showView(id);if(id==='scannerView')startScanner();if(id==='compareView')populateCompareSelects();}));
$('openScanner').addEventListener('click',()=>{showView('scannerView');startScanner();});
$('openCreate').addEventListener('click',openCreateFlow);
$('refreshProducts').addEventListener('click',loadProducts);

async function fetchProductReviews(productId){const snap=await getDocs(query(collection(db,'foodqr_reviews'),where('productId','==',productId)));return snap.docs.map(d=>({id:d.id,...d.data()}));}
async function loadProducts(){
  if(!db)return;
  const refreshButton=$('refreshProducts');
  if(refreshButton){refreshButton.disabled=true;refreshButton.textContent='Se actualizează...';}
  try{
    const snap=await getDocs(query(collection(db,'foodqr_products'),orderBy('createdAt','desc'),limit(50)));
    productCache=snap.docs.map(d=>({id:d.id,...d.data()}));
    if(!productCache.length){
      productsGrid.innerHTML='<div class="empty-state"><b>Încă nu există produse.</b><p>FoodQR va afișa aici produsele companiilor partenere.</p></div>';
      return;
    }
    // Încarcă recenziile pentru produsele afișate în cel mult două cereri,
    // în loc de câte o cerere separată pentru fiecare produs.
    const reviewsByProduct=new Map(productCache.map(p=>[p.id,[]]));
    const ids=productCache.map(p=>p.id);
    for(let i=0;i<ids.length;i+=30){
      const chunk=ids.slice(i,i+30);
      const reviewSnap=await getDocs(query(collection(db,'foodqr_reviews'),where('productId','in',chunk)));
      reviewSnap.docs.forEach(d=>{
        const review={id:d.id,...d.data()};
        if(reviewsByProduct.has(review.productId))reviewsByProduct.get(review.productId).push(review);
      });
    }
    const cards=productCache.map(p=>{
      const reviews=reviewsByProduct.get(p.id)||[];
      const avg=reviews.length?reviews.reduce((s,r)=>s+(Number(r.rating)||0),0)/reviews.length:0;
      return `<article class="product-card" data-product="${safe(p.id)}"><div class="product-photo">${imageMarkup(p.imageUrl,p.name)}</div><div class="product-info"><h3>${safe(p.name||'Produs fără nume')}</h3>${productPartnerBadge(p)}<p>${safe(p.brand||'Aliment')} · ${safe(p.creatorName||'Comunitatea FoodQR')}</p><div class="rating">${reviews.length?`★ ${avg.toFixed(1)} · ${reviews.length} ${reviews.length===1?'recenzie':'recenzii'}`:'☆ Fără recenzii'}</div></div></article>`;
    });
    productsGrid.innerHTML=cards.join('');
    productsGrid.querySelectorAll('[data-product]').forEach(el=>el.addEventListener('click',()=>openProduct(el.dataset.product)));
  }catch(e){
    productsGrid.innerHTML=`<div class="empty-state">Nu am putut încărca produsele. Verifică regulile Firestore și conexiunea.<br><small>${safe(e.message)}</small></div>`;
  }finally{
    if(refreshButton){refreshButton.disabled=false;refreshButton.textContent='Reîncarcă';}
  }
}

// Scannerul suportă explicit QR și formatele uzuale EAN/UPC.
// Formatele trebuie declarate la crearea instanței Html5Qrcode (nu în scanner.start).
async function startScanner(){
  if(!window.Html5Qrcode){setNotice('scanMessage','Biblioteca de scanare nu s-a încărcat. Verifică internetul și reîncarcă pagina.',true);return;}
  try{
    const formats=window.Html5QrcodeSupportedFormats;
    const wanted=['QR_CODE','EAN_13','EAN_8','UPC_A','UPC_E','UPC_EAN_EXTENSION','CODE_128','CODE_39','ITF'];
    const formatsToSupport=formats?wanted.map(name=>formats[name]).filter(value=>value!==undefined):undefined;
    // Dacă instanța exista dintr-o versiune anterioară, o recreăm cu formatele corecte.
    if(scanner){try{if(scanner.isScanning)await scanner.stop();}catch{};try{scanner.clear();}catch{};scanner=null;}
    scanner=new Html5Qrcode('reader',formatsToSupport?{formatsToSupport,verbose:false}:{verbose:false});
    const cameras=await Html5Qrcode.getCameras();
    if(!cameras.length)throw new Error('Nu am găsit nicio cameră.');
    const camera=cameras.find(c=>/back|rear|environment|world/i.test(c.label))||cameras[cameras.length-1];
    await scanner.start(camera.id,{
      fps:15,
      // O zonă lată și joasă este mult mai potrivită pentru codurile EAN/UPC.
      qrbox:(width,height)=>({width:Math.max(240,Math.min(Math.floor(width*0.94),520)),height:Math.max(90,Math.min(Math.floor(height*0.28),150))}),
      aspectRatio:1.777,
      disableFlip:true
    },async decoded=>{
      await stopScanner();
      await handleScannedCode(decoded);
    },()=>{});
    setNotice('scanMessage','Camera este pornită. Așază codul de bare orizontal în zona de scanare sau scanează un QR FoodQR.');
  }catch(e){
    console.error('Scanner start failed:',e);
    setNotice('scanMessage',`Nu pot porni camera: ${e.message}. Deschide aplicația prin HTTPS și permite accesul la cameră.`,true);
  }
}
async function stopScanner(){if(scanner){try{if(scanner.isScanning)await scanner.stop();}catch{}}}

// Curăță doar separatoarele introduse de unele scanere; păstrează zerourile inițiale.
function normalizeBarcode(value){return String(value??'').trim().replace(/[\s-]/g,'');}

// Caută produsul în mai multe baze de date. Open Food Facts este prima opțiune;
// dacă nu găsește produsul, încercăm UPCitemdb ca sursă secundară.
async function lookupOpenFoodFacts(rawBarcode){
  const barcode=normalizeBarcode(rawBarcode);
  if(openFoodFactsCache.has(barcode))return openFoodFactsCache.get(barcode);
  const candidates=[barcode];
  // UPC-A poate fi reprezentat și ca EAN-13 cu zero în față.
  if(/^0\d{12}$/.test(barcode))candidates.push(barcode.slice(1));
  if(/^\d{12}$/.test(barcode))candidates.push(`0${barcode}`);
  const fields='code,product_name,product_name_en,generic_name,brands,image_front_url,ingredients_text,allergens,nutriments,quantity,product_quantity,product_quantity_unit';
  const lookupErrors=[];

  // Open Food Facts: nu setăm manual User-Agent în browser, deoarece acesta este
  // un header interzis browserelor și poate declanșa eșecul cererii/CORS.
  for(const candidate of [...new Set(candidates)]){
    try{
      const response=await fetch(`https://world.openfoodfacts.org/api/v3/product/${encodeURIComponent(candidate)}.json?fields=${encodeURIComponent(fields)}`,{
        method:'GET',headers:{'Accept':'application/json'}
      });
      if(!response.ok)throw new Error(`Open Food Facts HTTP ${response.status}`);
      const data=await response.json();
      if(data.status===1&&data.product){
        const item=data.product,n=item.nutriments||{};
        const mappedProduct={
          id:`off_${barcode}`,barcode,isExternal:true,source:'Open Food Facts',
          name:item.product_name||item.product_name_en||item.generic_name||`Produs cu codul ${barcode}`,
          brand:item.brands||'',imageUrl:item.image_front_url||'',description:item.quantity||'',
          ingredients:item.ingredients_text||'',allergens:item.allergens||'',
          nutrition:{
            calories:num(n['energy-kcal_100g']??(Number(n['energy_100g'])/4.184)),
            fat:num(n.fat_100g),carbs:num(n.carbohydrates_100g),protein:num(n.proteins_100g),
            fiber:num(n.fiber_100g),salt:num(n.salt_100g)
          }
        };
        openFoodFactsCache.set(barcode,mappedProduct);
        return mappedProduct;
      }
    }catch(error){
      lookupErrors.push(error.message||'Eroare Open Food Facts');
      console.warn('Open Food Facts lookup failed:',error);
    }
  }

  // UPCitemdb acceptă EAN/UPC prin parametrul upc.
  for(const candidate of [...new Set(candidates)]){
    try{
      const response=await fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(candidate)}`,{
        method:'GET',headers:{'Accept':'application/json'}
      });
      if(response.status===404)continue;
      if(response.status===429)throw new Error('UPCitemdb: limita gratuită de cereri a fost atinsă (HTTP 429).');
      if(!response.ok)throw new Error(`UPCitemdb HTTP ${response.status}`);
      const data=await response.json();
      const item=data.items?.[0];
      if(item?.title){
        const mappedProduct={
          id:`off_${barcode}`,barcode,isExternal:true,source:'UPCitemdb',
          name:item.title,brand:item.brand||'',imageUrl:item.images?.[0]||'',
          description:[item.weight,item.dimension,item.category].filter(Boolean).join(' · '),
          ingredients:'',allergens:'',nutrition:{calories:null,fat:null,carbs:null,protein:null,fiber:null,salt:null}
        };
        openFoodFactsCache.set(barcode,mappedProduct);
        return mappedProduct;
      }
    }catch(error){
      lookupErrors.push(error.message||'Eroare UPCitemdb');
      console.warn('UPCitemdb lookup failed:',error);
    }
  }

  // Catalog de rezervă pentru coduri verificate, folosit numai dacă serviciile
  // externe nu returnează produsul. Nu inventăm ingrediente sau valori nutriționale.
  const verifiedLocalProducts={
    '5941142007777':{
      id:`off_${barcode}`,barcode,isExternal:true,source:'Catalog FoodQR',
      name:'Făină superioară Băneasa pentru cozonac, 1 kg',brand:'Băneasa',
      imageUrl:'',description:'Făină superioară pentru cozonac · 1 kg',
      ingredients:'',allergens:'',
      nutrition:{calories:null,fat:null,carbs:null,protein:null,fiber:null,salt:null}
    }
  };
  if(verifiedLocalProducts[barcode]){
    const product=verifiedLocalProducts[barcode];
    openFoodFactsCache.set(barcode,product);
    return product;
  }

  if(lookupErrors.length){
    throw new Error(`Nu am putut contacta serviciile de căutare. ${[...new Set(lookupErrors)].join(' | ')}`);
  }
  openFoodFactsCache.set(barcode,null);
  return null;
}
async function handleScannedCode(value){
  const scannedValue=String(value??'').trim();
  const barcode=normalizeBarcode(scannedValue);
  // Codurile EAN/UPC sunt identificatori numerici; codurile QR pot conține linkuri sau ID-uri.
  if(/^\d{8,14}$/.test(barcode)){
    setNotice('scanMessage',`Cod citit: ${barcode}. Caut produsul în mai multe baze de date...`);
    try{
      const externalProduct=await lookupOpenFoodFacts(barcode);
      if(externalProduct){currentProduct=externalProduct;await renderProduct();showView('productView');return;}
      setNotice('scanMessage',`Codul ${barcode} a fost citit, dar produsul nu a fost găsit în bazele de date consultate.`,true);
      toast('Produsul nu a fost găsit în bazele de date consultate.');
      showView('scannerView');return;
    }catch(e){
      console.error('Product database lookup failed:',e);
      setNotice('scanMessage',`Codul ${barcode} a fost citit, dar căutarea a eșuat: ${e.message}. Verifică internetul.`,true);
      showView('scannerView');return;
    }
  }
  // Codurile QR FoodQR continuă să deschidă produsele existente în Firebase.
  let id=scannedValue;
  try{const u=new URL(scannedValue);id=u.searchParams.get('product')||u.searchParams.get('id')||id;}catch{}
  if(id.startsWith('FQ:'))id=id.slice(3);
  if(!db){toast('Firebase nu este configurat.');return;}
  try{const scanned=await getDoc(doc(db,'foodqr_products',id));if(scanned.exists()&&scanned.data().businessUid&&currentUser){await addDoc(collection(db,'foodqr_scans'),{productId:id,businessUid:scanned.data().businessUid,createdAt:serverTimestamp(),scannerUid:currentUser.uid});}}catch(e){console.warn('Statistica de scanare nu a putut fi salvată:',e);}
  await openProduct(id);
}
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
 editProductId=null;await loadProducts();
 }catch(err){setNotice('createMessage',err.message||'A apărut o eroare.',true);}finally{btn.disabled=false;btn.textContent=editProductId?'Salvează modificările':(original.includes('modificări')?'Salvează modificările':'Salvează produsul și generează QR');}});

async function openProduct(id,showQr=false){
  try{
    // Recenziile produselor externe folosesc ID-ul stabil off_{barcode}; la redeschidere refacem lookup-ul.
    if(String(id).startsWith('off_')){
      const barcode=String(id).slice(4),externalProduct=await lookupOpenFoodFacts(barcode);
      if(!externalProduct){toast('Produsul nu mai este disponibil în Open Food Facts.');return;}
      currentProduct=externalProduct;await renderProduct();showView('productView');return;
    }
    const snap=await getDoc(doc(db,'foodqr_products',id));
    if(!snap.exists()){toast('Nu am găsit produsul pentru acest cod QR.');showView('homeView');return;}
    currentProduct={id,...snap.data()};await renderProduct();showView('productView');if(showQr)setTimeout(openQrModal,100);
  }catch(e){toast('Eroare la încărcarea produsului: '+e.message);}
}
async function renderProduct(){const p=currentProduct,n=p.nutrition||{},nutrition=[['Calorii',n.calories,'kcal'],['Grăsimi',n.fat,'g'],['Carbohidrați',n.carbs,'g'],['Proteine',n.protein,'g'],['Fibre',n.fiber,'g'],['Sare',n.salt,'g']].filter(x=>x[1]!==null&&x[1]!==undefined);let reviews=[];try{reviews=await fetchProductReviews(p.id);}catch{}const avg=reviews.length?reviews.reduce((s,r)=>s+(Number(r.rating)||0),0)/reviews.length:0;let favorite=false;if(currentUser){try{const favSnap=await getDocs(query(collection(db,'foodqr_favorites'),where('userId','==',currentUser.uid),limit(100)));favorite=favSnap.docs.some(d=>d.data().productId===p.id);}catch{}}
 $('productDetails').innerHTML=`<article class="product-detail"><div class="detail-hero"><div class="detail-image">${imageMarkup(p.imageUrl,p.name)}</div><div class="detail-copy"><span class="eyebrow dark">PRODUS FOODQR</span><h1>${safe(p.name)}</h1>${productPartnerBadge(p)}<b>${safe(p.brand||'Marcă nespecificată')}</b><p>${safe(p.description||'Nu a fost adăugată o descriere.')}</p><div class="product-rating-summary">${reviews.length?`★ ${avg.toFixed(1)} / 5 · ${reviews.length} ${reviews.length===1?'recenzie':'recenzii'}`:'☆ Încă nu există recenzii'}</div>${p.isExternal?`<div class="external-source-note">Informații preluate din <a href="${p.source==='UPCitemdb'?'https://www.upcitemdb.com/':'https://world.openfoodfacts.org/'}" target="_blank" rel="noopener">${safe(p.source||'baza de date externă')}</a> pentru codul ${safe(p.barcode)}. Datele pot fi incomplete sau incorecte. Fotografiile și datele au licențe proprii. Recenziile de mai jos aparțin comunității FoodQR.</div>`:`<div class="qr-actions"><button class="button button-primary" id="showQr">▦ Codul meu QR</button><button class="button button-light" id="shareProduct">↗ Distribuie produsul</button><button class="button button-light" id="favoriteProduct">${favorite?'♥ Elimină de la favorite':'♡ Adaugă la favorite'}</button>${p.creatorUid===currentUser?.uid?'<button class="button button-light" id="editProduct">✎ Editează produsul</button>':''}<button class="button button-light" id="compareThis">⇄ Compară</button></div><p class="field-hint">Adăugat de ${safe(p.businessName||p.creatorName||'utilizator FoodQR')} ${productPartnerBadge(p)}</p>`}</div></div><section class="detail-section"><h3>Ingrediente</h3><p>${safe(p.ingredients||'Informațiile nu au fost completate.')}</p></section><section class="detail-section"><h3>Alergeni</h3><p>${safe(p.allergens||'Informațiile nu au fost completate.')}</p></section><section class="detail-section"><h3>Valori nutriționale</h3><p>Valorile sunt per 100 g / 100 ml, dacă au fost introduse de creator.</p><div class="nutrition-list">${nutrition.length?nutrition.map(x=>`<div class="nutrition-item"><b>${safe(x[1])} ${x[2]}</b><span>${x[0]}</span></div>`).join(''):'<p>Nu au fost adăugate valori nutriționale.</p>'}</div></section><section class="detail-section"><h3>Recenzii (${reviews.length}) · ${reviews.length?`Media ${avg.toFixed(1)} / 5`:'Fără rating'}</h3><div id="reviewsList">${renderReviewList(reviews)}</div><form id="reviewForm" class="review-form"><label class="field">Nota ta<select name="rating" required><option value="5">★★★★★ - Excelent</option><option value="4">★★★★ - Bun</option><option value="3">★★★ - Acceptabil</option><option value="2">★★ - Slab</option><option value="1">★ - Foarte slab</option></select></label><textarea name="comment" rows="3" maxlength="1000" placeholder="Scrie o recenzie..."></textarea><label class="field">Fotografie pentru recenzie<input type="file" name="reviewImage" id="reviewImage" accept="image/*"><span class="field-hint">Opțional · maximum 5 MB înainte de comprimare.</span></label><div id="reviewImagePreview" class="image-preview" hidden><img id="reviewImagePreviewImg" alt="Previzualizare fotografie recenzie"><span>Fotografia va apărea alături de recenzia ta.</span></div><button class="button button-primary" type="submit">Trimite recenzia</button><p id="reviewMessage" class="notice"></p></form></section></article>`;
 if(!p.isExternal){$('showQr').addEventListener('click',openQrModal);$('shareProduct').addEventListener('click',()=>shareProductLink(p));$('favoriteProduct').addEventListener('click',toggleFavorite);$('compareThis').addEventListener('click',()=>{showView('compareView');populateCompareSelects().then(()=>$('compareProductA').value=p.id);});if($('editProduct'))$('editProduct').addEventListener('click',startEditProduct);}$('reviewForm').addEventListener('submit',submitReview);
 $('reviewImage').addEventListener('change',()=>{const file=$('reviewImage').files?.[0];if(!file)return;$('reviewImagePreviewImg').src=URL.createObjectURL(file);$('reviewImagePreview').hidden=false;});
}
function renderReviewList(reviews){if(!reviews.length)return '<p>Încă nu există recenzii. Poți fi primul!</p>';return reviews.sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0)).map(r=>`<div class="review-item"><b>${'★'.repeat(Number(r.rating)||0)}${'☆'.repeat(5-(Number(r.rating)||0))} · ${safe(r.userName||'Utilizator')}</b><p>${safe(r.comment||'Fără comentariu.')}</p>${r.imageUrl?`<img class="review-photo" src="${safe(r.imageUrl)}" alt="Fotografie atașată recenziei" loading="lazy">`:''}</div>`).join('');}
async function submitReview(e){e.preventDefault();if(!requireAuth()||reviewSubmitting)return;const form=e.currentTarget,button=form.querySelector('button[type="submit"]'),productId=currentProduct?.id;if(!productId)return;const f=new FormData(form),comment=String(f.get('comment')||'').trim(),file=f.get('reviewImage');if(!comment&&!file?.size){setNotice('reviewMessage','Adaugă un comentariu sau o fotografie.',true);return;}reviewSubmitting=true;button.disabled=true;const original=button.textContent;button.textContent='Se publică...';setNotice('reviewMessage','');try{const imageUrl=file?.size?await imageToDataUrl(file,260*1024):'';await addDoc(collection(db,'foodqr_reviews'),{productId,userId:currentUser.uid,userName:currentUser.displayName||currentUser.email,rating:Number(f.get('rating')),comment,imageUrl,createdAt:serverTimestamp()});form.reset();$('reviewImagePreview').hidden=true;setNotice('reviewMessage','Recenzia a fost publicată cu succes.');await renderProduct();await loadProducts();}catch(err){setNotice('reviewMessage',err.message||'Nu am putut publica recenzia. Încearcă din nou.',true);}finally{reviewSubmitting=false;button.disabled=false;button.textContent=original;}}

async function toggleFavorite(){if(!requireAuth())return;const ref=doc(db,'foodqr_favorites',favoriteId(currentUser.uid,currentProduct.id));try{const existing=await getDocs(query(collection(db,'foodqr_favorites'),where('userId','==',currentUser.uid),limit(100)));const match=existing.docs.find(d=>d.data().productId===currentProduct.id);if(match){await deleteDoc(match.ref);toast('Produs eliminat din favorite.');}else{await setDoc(ref,{userId:currentUser.uid,productId:currentProduct.id,createdAt:serverTimestamp()});toast('Produs adăugat la favorite.');}await renderProduct();}catch(e){toast('Nu am putut actualiza favoritele: '+e.message);}}
async function loadProfile(){if(!currentUser||!db)return;$('profileEmail').innerHTML=currentBusiness?`${safe(currentBusiness.companyName)} ${partnerBadge()}<br>${safe(currentUser.email||'')}`:safe(currentUser.email||'');$('myProducts').innerHTML='<p>Se încarcă...</p>';$('myReviews').innerHTML='<p>Se încarcă...</p>';$('myFavorites').innerHTML='<p>Se încarcă...</p>';try{const [products,reviews,favs]=await Promise.all([getDocs(query(collection(db,'foodqr_products'),where('creatorUid','==',currentUser.uid),limit(100))),getDocs(query(collection(db,'foodqr_reviews'),where('userId','==',currentUser.uid),limit(100))),getDocs(query(collection(db,'foodqr_favorites'),where('userId','==',currentUser.uid),limit(100)))]);
 const productDocs=products.docs.map(d=>({id:d.id,...d.data()}));$('myProducts').innerHTML=productDocs.length?productDocs.map(p=>profileProductCard(p)).join(''):'<p>Nu ai creat încă produse.</p>';$('myProducts').querySelectorAll('[data-product]').forEach(el=>el.addEventListener('click',()=>openProduct(el.dataset.product)));
 const reviewDocs=reviews.docs.map(d=>({id:d.id,...d.data()}));$('myReviews').innerHTML=reviewDocs.length?reviewDocs.map(r=>`<div class="review-item"><b>${safe(r.userName||'Tu')} · ${'★'.repeat(Number(r.rating)||0)}</b><p>${safe(r.comment||'Recenzie cu fotografie')}</p>${r.imageUrl?`<img class="review-photo" src="${safe(r.imageUrl)}" alt="Fotografia recenziei">`:''}<button class="text-button" data-review-product="${safe(r.productId)}">Deschide produsul</button></div>`).join(''):'<p>Nu ai scris încă recenzii.</p>';$('myReviews').querySelectorAll('[data-review-product]').forEach(b=>b.addEventListener('click',()=>openProduct(b.dataset.reviewProduct)));
 const favProducts=await Promise.all(favs.docs.map(async d=>{const id=d.data().productId;const snap=await getDoc(doc(db,'foodqr_products',id));return snap.exists()?{id:snap.id,...snap.data()}:null;}));const valid=favProducts.filter(Boolean);$('myFavorites').innerHTML=valid.length?valid.map(p=>profileProductCard(p,true)).join(''):'<p>Nu ai produse favorite.</p>';$('myFavorites').querySelectorAll('[data-product]').forEach(el=>el.addEventListener('click',()=>openProduct(el.dataset.product)));$('myFavorites').querySelectorAll('[data-remove-fav]').forEach(el=>el.addEventListener('click',async e=>{e.stopPropagation();await deleteDoc(doc(db,'foodqr_favorites',favoriteId(currentUser.uid,el.dataset.removeFav)));loadProfile();}));
 }catch(e){toast('Nu am putut încărca profilul: '+e.message);}}
function profileProductCard(p,showRemove=false){return `<article class="product-card" data-product="${safe(p.id)}"><div class="product-photo">${imageMarkup(p.imageUrl,p.name)}</div><div class="product-info"><h3>${safe(p.name)}</h3>${productPartnerBadge(p)}<p>${safe(p.brand||'Produs FoodQR')}</p>${showRemove?`<button class="text-button" data-remove-fav="${safe(p.id)}">Elimină de la favorite</button>`:''}</div></article>`;}

async function populateCompareSelects(){try{const snap=await getDocs(query(collection(db,'foodqr_products'),orderBy('createdAt','desc'),limit(200)));productCache=snap.docs.map(d=>({id:d.id,...d.data()}));}catch(e){toast('Nu am putut încărca produsele pentru comparație.');}const opts=productCache.map(p=>`<option value="${safe(p.id)}">${safe(p.name)}</option>`).join('');['compareProductA','compareProductB'].forEach(id=>{const el=$(id),old=el.value;el.innerHTML='<option value="">Alege produsul</option>'+opts;if(old)el.value=old;});}
$('runCompare').addEventListener('click',async()=>{const a=productCache.find(p=>p.id===$('compareProductA').value),b=productCache.find(p=>p.id===$('compareProductB').value),target=$('compareResults');if(!a||!b){target.innerHTML='<p class="notice">Alege două produse pentru comparație.</p>';return;}if(a.id===b.id){target.innerHTML='<p class="notice">Alege două produse diferite.</p>';return;}const labels=[['Calorii','calories','kcal'],['Grăsimi','fat','g'],['Carbohidrați','carbs','g'],['Proteine','protein','g'],['Fibre','fiber','g'],['Sare','salt','g']];target.innerHTML=`<h3>${safe(a.name)} vs. ${safe(b.name)}</h3><div class="compare-table"><div class="compare-head"><b>Valoare</b><b>${safe(a.name)}</b><b>${safe(b.name)}</b></div>${labels.map(([label,key,unit])=>{const av=a.nutrition?.[key],bv=b.nutrition?.[key];return `<div class="compare-row"><span>${label}</span><b>${av??'—'} ${av==null?'':unit}</b><b>${bv??'—'} ${bv==null?'':unit}</b></div>`;}).join('')}</div><p class="field-hint">Valorile lipsă sunt afișate cu „—”. Comparația folosește datele introduse de creatorii produselor.</p>`;});

function makeQr(container,text,size=1024){container.innerHTML='';new QRCode(container,{text,width:size,height:size,colorDark:'#10251d',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.H});}
function openQrModal(){if(!currentProduct)return;$('modalLayer').hidden=false;$('modalContent').innerHTML=`<span class="eyebrow dark">COD QR UNIC</span><h2>${safe(currentProduct.name)}</h2><p class="field-hint">Scanează codul pentru a deschide pagina produsului.</p><div class="qr-box" id="qrRender"></div><div class="qr-actions"><button class="button button-primary" id="downloadQr">↓ Descarcă PNG</button><button class="button button-light" id="downloadQrPdf">PDF pentru imprimare</button><button class="button button-light" id="copyQr">▣ Copiază QR</button><button class="button button-light" id="whatsappQr">WhatsApp ↗</button></div><p class="field-hint" style="margin-top:12px">PNG-ul este generat la rezoluție înaltă. PDF-ul include codul QR și numele produsului.</p>`;makeQr($('qrRender'),productUrl(currentProduct.id),240);$('downloadQr').addEventListener('click',downloadQr);$('downloadQrPdf').addEventListener('click',downloadQrPdf);$('copyQr').addEventListener('click',copyQr);$('whatsappQr').addEventListener('click',shareQrWhatsApp);}
async function generateQrBlob(size=1200){if(!currentProduct)return null;const holder=document.createElement('div');holder.style.cssText='position:fixed;left:-10000px;top:0;width:1px;height:1px;overflow:hidden';document.body.appendChild(holder);try{makeQr(holder,productUrl(currentProduct.id),size);await new Promise(r=>setTimeout(r,80));const canvas=holder.querySelector('canvas');if(canvas)return await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));const img=holder.querySelector('img');if(!img)return null;const c=document.createElement('canvas');c.width=size;c.height=size;const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,size,size);ctx.drawImage(img,0,0,size,size);return await new Promise(resolve=>c.toBlob(resolve,'image/png'));}finally{holder.remove();}}
function saveBlob(blob,filename){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.style.display='none';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
async function downloadQr(){try{const blob=await generateQrBlob(1600);if(!blob)throw new Error('Nu am putut genera PNG-ul.');saveBlob(blob,`FoodQR-${currentProduct.id}.png`);toast('Descărcarea PNG a fost pornită.');}catch(e){toast(e.message||'Descărcarea nu a reușit.');}}
async function downloadQrPdf(){try{if(!window.jspdf?.jsPDF)throw new Error('Biblioteca PDF nu s-a încărcat. Verifică internetul.');const blob=await generateQrBlob(1600);if(!blob)throw new Error('Nu am putut genera codul QR.');const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});const {jsPDF}=window.jspdf, pdf=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});pdf.setFont('helvetica','bold');pdf.setFontSize(20);pdf.text('FoodQR',105,25,{align:'center'});pdf.setFont('helvetica','normal');pdf.setFontSize(14);pdf.text(currentProduct.name,105,38,{align:'center',maxWidth:170});pdf.addImage(data,'PNG',45,55,120,120);pdf.setFontSize(9);pdf.text('Scanează codul pentru informațiile produsului.',105,188,{align:'center'});pdf.save(`FoodQR-${currentProduct.id}.pdf`);toast('PDF-ul pentru imprimare a fost generat.');}catch(e){toast(e.message||'Nu am putut genera PDF-ul.');}}
async function copyQr(){const blob=await generateQrBlob(800);try{if(!blob||!navigator.clipboard?.write||!window.ClipboardItem)throw new Error('no image clipboard');await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);toast('Imaginea QR a fost copiată.');}catch{try{await navigator.clipboard.writeText(productUrl(currentProduct.id));toast('Browserul nu permite copierea imaginii. Am copiat linkul.');}catch{toast('Nu pot copia automat. Folosește Descarcă PNG.');}}}
async function shareQrWhatsApp(){const blob=await generateQrBlob(1000),file=blob?new File([blob],`FoodQR-${currentProduct.id}.png`,{type:'image/png'}):null,text=`${currentProduct.name} - ${productUrl(currentProduct.id)}`;try{if(file&&navigator.canShare?.({files:[file]})&&navigator.share){await navigator.share({files:[file],title:currentProduct.name,text});return;}}catch(e){if(e.name==='AbortError')return;}window.open(`https://wa.me/?text=${encodeURIComponent(text+' (Poți atașa imaginea PNG descărcată.)')}`,'_blank','noopener');toast('WhatsApp s-a deschis.');}
async function shareProductLink(p){const url=productUrl(p.id);try{if(navigator.share)await navigator.share({title:p.name,text:`Vezi informațiile despre ${p.name} în FoodQR`,url});else{await navigator.clipboard.writeText(url);toast('Linkul produsului a fost copiat.');}}catch(e){if(e.name!=='AbortError')toast('Nu am putut distribui linkul.');}}
$('closeModal').addEventListener('click',()=>$('modalLayer').hidden=true);$('modalLayer').addEventListener('click',e=>{if(e.target===$('modalLayer'))$('modalLayer').hidden=true;});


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
  $('businessCompanyInfo').innerHTML=`<p><b>${safe(currentBusiness.companyName)}</b> ${partnerBadge()}</p><p>${safe(currentBusiness.description||'')}</p><p>${safe(currentBusiness.contactEmail||'')}</p>${currentBusiness.phone?`<p>${safe(currentBusiness.phone)}</p>`:''}${currentBusiness.website?`<p><a href="${safe(currentBusiness.website)}" target="_blank" rel="noopener">Website companie</a></p>`:''}`;
  $('businessProducts').innerHTML='<p>Se încarcă produsele...</p>';$('businessReviews').innerHTML='<p>Se încarcă recenziile...</p>';
  try{
    const productsSnap=await getDocs(query(collection(db,'foodqr_products'),where('businessUid','==',currentUser.uid),limit(100)));
    const products=productsSnap.docs.map(d=>({id:d.id,...d.data()}));
    $('businessProductCount').textContent=String(products.length);
    $('businessProducts').innerHTML=products.length?products.map(p=>profileProductCard(p)).join(''):'<p>Nu ai publicat încă produse prin companie. Folosește butonul „Creează”.</p>';
    $('businessProducts').querySelectorAll('[data-product]').forEach(el=>el.addEventListener('click',()=>openProduct(el.dataset.product)));
    const reviewGroups=await Promise.all(products.map(async p=>({product:p,reviews:await fetchProductReviews(p.id).catch(()=>[])})));
    const reviews=reviewGroups.flatMap(g=>g.reviews.map(r=>({...r,productName:g.product.name})));
    $('businessReviewCount').textContent=String(reviews.length);
    $('businessReviews').innerHTML=reviews.length?reviews.slice(0,100).map(r=>`<div class="review-item"><b>${safe(r.productName)} · ${'★'.repeat(Number(r.rating)||0)}</b><p>${safe(r.userName||'Utilizator')}</p><p>${safe(r.comment||'Recenzie cu fotografie')}</p>${r.imageUrl?`<img class="review-photo" src="${safe(r.imageUrl)}" alt="Fotografie recenzie">`:''}</div>`).join(''):'<p>Produsele companiei nu au primit încă recenzii.</p>';
    const scans=await getDocs(query(collection(db,'foodqr_scans'),where('businessUid','==',currentUser.uid),limit(1000)));
    $('businessScanCount').textContent=String(scans.size);
  }catch(err){toast('Nu am putut încărca panoul Business: '+err.message);}
}
async function loadAdminRequests(){
  if(!isFoodQrAdmin)return;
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

$('toggleAuth').addEventListener('click',()=>{authMode=authMode==='login'?'register':'login';$('authTitle').textContent=authMode==='login'?'Conectează-te':'Creează un cont';$('authSubmit').textContent=authMode==='login'?'Conectare':'Creează cont';$('nameField').hidden=authMode==='login';$('toggleAuth').textContent=authMode==='login'?'Nu ai cont? Creează unul':'Ai deja cont? Conectează-te';setNotice('authMessage','');});
$('authForm').addEventListener('submit',async e=>{e.preventDefault();if(!auth){setNotice('authMessage','Verifică firebase-config.js.',true);return;}const f=new FormData(e.currentTarget),email=String(f.get('email')).trim(),password=String(f.get('password'));try{if(authMode==='register'){const name=String(f.get('displayName')||'').trim();if(!name)throw new Error('Introdu numele tău.');const cred=await createUserWithEmailAndPassword(auth,email,password);await updateProfile(cred.user,{displayName:name});}else await signInWithEmailAndPassword(auth,email,password);showView('homeView');toast('Autentificare reușită!');}catch(err){setNotice('authMessage',friendlyAuthError(err),true);}});
function friendlyAuthError(e){const map={'auth/email-already-in-use':'Acest email are deja un cont.','auth/invalid-email':'Adresa de email nu este validă.','auth/weak-password':'Parola trebuie să aibă minimum 6 caractere.','auth/invalid-credential':'Email sau parolă incorectă.','auth/too-many-requests':'Prea multe încercări. Încearcă mai târziu.'};return map[e.code]||e.message||'Nu am putut realiza autentificarea.';}
const params=new URLSearchParams(location.search),initialProduct=params.get('product');if(initialProduct&&db)openProduct(initialProduct);
