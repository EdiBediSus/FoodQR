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
- Creatorul unui produs îl poate edita; alt utilizator nu primește butonul de editare, iar Firestore Rules verifică dreptul.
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
