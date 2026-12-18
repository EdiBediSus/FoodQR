FOODQR - PROIECT EXISTENT (HTML / CSS / JavaScript + Firebase)

IMPORTANT
- Aceasta este o actualizare a proiectului FoodQR existent, nu o aplicație nouă.
- firebase-config.js și proiectul Firebase existent au fost păstrate neschimbate.
- Colecțiile existente foodqr_products și foodqr_reviews sunt păstrate.
- Fotografiile sunt comprimate în browser și salvate ca data URL în Firestore; Firebase Storage nu este folosit de implementarea curentă.
- Nu șterge și nu redenumi colecțiile existente.

FUNCȚIONALITĂȚI
- Înregistrare și conectare cu email/parolă prin Firebase Authentication.
- Listă de produse și pagină publică pentru fiecare produs.
- Fotografii de produs afișate complet, fără decupare.
- Scanare QR cu camera telefonului.
- Mai multe recenzii per utilizator și produs, cu fotografie opțională.
- Media ratingului și numărul recenziilor sunt calculate din documentele de recenzie.
- Produsele noi pot fi publicate numai de conturi Business aprobate; butonul „Creează un produs” rămâne vizibil tuturor și conduce conturile normale la solicitarea statutului Business.
- Creatorul unui produs îl poate edita; Firestore Rules verifică dreptul.
- Favorite salvate în colecția foodqr_favorites și afișate în profil.
- Profil cu produsele create, recenziile scrise și produsele favorite.
- Comparare a două produse pentru calorii, grăsimi, carbohidrați, proteine, fibre și sare.
- Descărcare QR PNG la rezoluție înaltă și export PDF A4 pentru imprimare.
- Partajare QR / link și copiere QR unde browserul permite.

1. FIREBASE
- Configurația existentă este în firebase-config.js. Nu o înlocui cu alt proiect.
- Authentication -> Sign-in method -> Email/Password trebuie să fie activat.
- Firestore Database trebuie să fie activ.
- Configurația web Firebase (apiKey, authDomain, projectId etc.) este destinată aplicației web și nu este o cheie privată de service account.

2. FIRESTORE RULES
- Deschide Firestore Database -> Rules.
- Integrează match-urile din FIRESTORE_RULES.txt în interiorul blocului match /databases/{database}/documents.
- Dacă există deja alte colecții/reguli, păstrează-le. Nu înlocui întregul set de reguli fără să verifici ce mai folosește proiectul.
- Publică regulile după integrare.
- Noua colecție foodqr_favorites va fi creată automat la prima adăugare la favorite.
- Recenziile foto sunt salvate în câmpul imageUrl din foodqr_reviews; recenziile vechi fără acest câmp rămân compatibile.

3. FIREBASE STORAGE
- Codul actual stochează imaginile comprimate direct în Firestore, nu în Storage. Fișierul STORAGE_RULES.txt este păstrat pentru referință, dar nu este necesar pentru fluxurile actuale.
- Nu activa reguli publice de scriere în Storage.

4. GITHUB PAGES
- Publică index.html, app.js, style.css, firebase-config.js și fișierele de documentație în rădăcina repository-ului.
- Repository -> Settings -> Pages -> Deploy from a branch -> main -> /(root).
- Camera necesită HTTPS. Linkurile QR folosesc domeniul și calea curentă + ?product=ID.

5. APK / WEBVIEW
- Încarcă URL-ul HTTPS GitHub Pages în aplicația WebView și permite accesul la internet și cameră.
- Descărcarea în WebView depinde și de aplicația-convertor: aceasta trebuie să implementeze suportul DownloadListener / descărcări. Codul pornește descărcarea standard prin atributul download; un WebView care blochează descărcările poate necesita configurare în builder.
- PDF-ul folosește biblioteca jsPDF încărcată prin CDN; este necesară conexiune la internet.

6. NOTE DESPRE DATE ȘI LIMITE
- Datele nutriționale sunt introduse de utilizatori și nu sunt verificate automat.
- Pentru imagini, fișierul original poate avea maximum 5 MB și este comprimat înainte de salvare. Documentele Firestore au limită de dimensiune; fotografiile din recenzii sunt comprimate mai agresiv.
- Lista de pe pagina principală afișează ultimele 50 de produse. Profilul încarcă până la 100 de elemente din fiecare categorie.
- Media ratingului este calculată pe baza recenziilor returnate (maximum 200 per produs în pagina produsului și cardurile încărcate). Pentru cataloage foarte mari, se recomandă ulterior agregare controlată prin backend.
- GitHub Pages este hosting static; nu păstra service-account JSON sau chei private în repository.


7. FUNCȚII BUSINESS
- Contul aprobat rămâne un cont normal: poate scana, compara, salva favorite și scrie recenzii.
- Butonul „Creează un produs” este vizibil tuturor; conturile normale ajung la formularul de solicitare Business, iar conturile aprobate ajung la formularul de produs.
- Cererile în așteptare nu pot fi trimise repetat; formularul se reactivează dacă solicitarea este respinsă.
- Catalogul încarcă recenziile produselor afișate în loturi (maximum două cereri pentru 50 de produse), în locul unei cereri separate pentru fiecare produs.
- După aprobare, în antet apare numele companiei cu badge-ul „PARTENER FOODQR”, iar butonul Business deschide panoul privat.
- Produsele create de un cont Business sunt publice în catalog și afișează badge-ul companiei.
- Panoul Business afișează produsele companiei, recenziile lor și numărul orientativ de scanări făcute de utilizatori conectați în aplicație.
- Cererile de parteneriat sunt private. Un utilizator obișnuit nu poate vedea cererile altor utilizatori sau panoul de administrare.
- Statistica scanărilor este orientativă, nu este protejată împotriva utilizării abuzive și nu trebuie prezentată ca statistică oficială.

8. CONFIGURARE ADMIN ȘI PUBLICARE
1. Publică întâi fișierele actualizate pe GitHub Pages și verifică autentificarea.
2. În Firebase Console -> Firestore Database -> Rules, publică setul din FIRESTORE_RULES.txt. Acest fișier este un set complet pentru colecțiile folosite de această versiune. Dacă proiectul Firebase are și alte colecții, combină regulile lor înainte de publicare.
3. În Firebase Console -> Authentication -> Users, găsește contul care va administra FoodQR și copiază UID-ul exact.
4. În Firestore -> Data, creează manual colecția `foodqr_admins`, apoi document cu ID exact egal cu UID-ul contului tău. Poți adăuga câmpul `enabled: true`; simpla existență a documentului acordă drepturile de administrator.
5. Deconectează-te și conectează-te din nou. Butonul Admin va apărea numai pentru acel UID.
6. Testează mai întâi cu un cont obișnuit: trimite o cerere Business. Apoi intră în contul admin și aprobă cererea.
7. După aprobare, proprietarul companiei va vedea butonul Business și badge-ul. Utilizatorii obișnuiți nu văd panoul sau lista de cereri.
8. APK-ul WebView va primi versiunea nouă când încarcă pagina GitHub Pages actualizată. Dacă afișează versiunea veche, închide complet aplicația și redeschide-o; unele aplicații WebView păstrează cache.

IMPORTANT PENTRU SIGURANȚĂ
- Nu da nimănui acces de Editor/Owner la proiectul Firebase doar pentru a-i aproba compania.
- Nu crea documente `foodqr_admins` pentru utilizatori în care nu ai încredere.
- Nu publica service-account JSON sau chei private.
- Înainte de folosire reală cu firme, cere unui adult să te ajute să verifici cererile, datele de contact, termenii și responsabilitățile legale.


9. ACTUALIZARE v2 (design premium + optimizări)
- Datele, colecțiile Firestore, regulile și firebase-config.js sunt neschimbate.
- Lista de pe pagina principală se încarcă în pagini de 12 produse (buton „Arată mai multe produse”), iar recenziile pentru rating se cer în paralel doar pentru produsele afișate.
- Bibliotecile html5-qrcode, qrcode și jsPDF se încarcă la nevoie (la scanare / QR / PDF), nu la deschiderea aplicației.
- Butonul Înapoi (inclusiv Android WebView) funcționează între ecrane. Adresele ?product=ID rămân valide.
- După publicare, dacă WebView arată versiunea veche, închide complet aplicația; fișierele au parametru ?v=2 pentru a forța reîncărcarea.

10. ACTUALIZARE v3 (profiluri, recenzii, QR în WebView)
- OBLIGATORIU: publică din nou FIRESTORE_RULES.txt (colecție nouă foodqr_users, publică, fără email) și STORAGE_RULES.txt (folder foodqr-avatars).
- Firebase Storage trebuie activat în Console. Dacă nu e activ, aplicația salvează automat poza mică în Firestore.
- Pentru salvarea QR în Android WebView vezi ANDROID_WEBVIEW_QR_DOWNLOAD.md.
- Profilurile publice se deschid prin ?user=UID sau apăsând pe poza/numele din recenzii.


11. ACTUALIZARE v4 (căutare, editare/ștergere, raportări)
- OBLIGATORIU: publică din nou FIRESTORE_RULES.txt (colecție nouă foodqr_reports; adminul poate șterge produse/recenzii raportate). Storage rămâne neschimbat.
- Căutarea caută în cele mai noi 200 de produse, după nume, marcă sau creator, fără diacritice.
- Raportările apar în panoul Admin, secțiunea „Raportări".

12. ACTUALIZARE v5 (layout produs, meniu cont, parteneri)
- Antet: butoanele Profil / Business / Admin / Deconectare sunt acum într-un meniu al contului (poza + numele).
- Pagina produsului: acțiunea principală (Codul meu QR, Favorite), apoi unelte secundare (Distribuie, Compară, Editează/Șterge sau Raportează), apoi autorul.
- Partenerii FoodQR au numele verde cu bifă de verificare și avatar cu inel verde (recenzii, profil, antet, produse). Regulile Firestore nu se schimbă față de v4.
