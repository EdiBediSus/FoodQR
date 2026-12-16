# Descărcare QR în Android WebView

Un WebView nu salvează singur fișiere create în pagină (blob:). Aplicația web detectează o punte
JavaScript numită `FoodQRAndroid` și îi trimite imaginea. Fără punte, în WebView apare un ecran
cu imaginea QR, buton „Descarcă” și „Distribuie”. Browserele normale nu au nevoie de nimic.

## 1. Kotlin (în Activity-ul cu WebView)

```kotlin
class FoodQrBridge(private val ctx: Context) {
    @JavascriptInterface
    fun saveFile(base64: String, fileName: String, mime: String): Boolean = try {
        val bytes = Base64.decode(base64, Base64.DEFAULT)
        val safeName = fileName.replace(Regex("[^A-Za-z0-9._-]"), "_")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/FoodQR")
            }
            val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)!!
            ctx.contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }
        } else {
            val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "FoodQR")
            dir.mkdirs()
            File(dir, safeName).writeBytes(bytes)
            MediaScannerConnection.scanFile(ctx, arrayOf(File(dir, safeName).absolutePath), arrayOf(mime), null)
        }
        true
    } catch (e: Exception) { false }
}

// în onCreate, după setarea WebView-ului:
webView.settings.javaScriptEnabled = true
webView.addJavascriptInterface(FoodQrBridge(this), "FoodQRAndroid")
```

## 2. AndroidManifest.xml
Android 10+ (API 29+): nu e nevoie de nicio permisiune. Doar pentru Android 9 și mai vechi:
```xml
<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28"/>
```
Pe API ≤ 28, cere permisiunea la runtime înainte de prima salvare. Camera rămâne cum e acum.

## 3. Opțional: DownloadListener pentru link-uri data:
```kotlin
webView.setDownloadListener { url, _, _, mime, _ ->
    if (url.startsWith("data:")) {
        val name = "FoodQR-" + System.currentTimeMillis() + if (mime.contains("pdf")) ".pdf" else ".png"
        FoodQrBridge(this).saveFile(url.substringAfter(","), name, mime)
    }
}
```
Fișierele salvate apar în Descărcări/FoodQR (și în Galerie pentru PNG).
Dacă APK-ul e generat de un convertor fără acces la cod, cere funcția „JavaScript interface / download handler” sau adaugă codul de mai sus.
