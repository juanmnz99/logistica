# Hoja de Entrega con QR

Sitio estático (sin backend) para armar la hoja que acompaña al remito con los datos de Cliente, Ubicación de entrega y Máquina, más 4 códigos QR grandes para que logística escanee.

## Uso

Abrí `index.html` en el navegador (doble clic, o servido desde GitHub Pages / cualquier hosting estático). Requiere conexión a internet la primera vez que carga, porque las librerías de QR (`qrcodejs`) y lectura de PDF (`pdf.js`) se traen desde cdnjs.

1. En cada sección (Cliente, Ubicación, Máquina) pegá el texto correspondiente o cargá un PDF — el texto se extrae automáticamente del PDF.
2. Apretá "Extraer datos automáticamente": intenta completar los campos (nombre, teléfono, mail, dirección, número de serie, características) buscando patrones típicos (etiquetas como "Cliente:", "Teléfono:", "Dirección:", "N° de serie:", links de Google Maps, etc.).
3. **Revisá y corregí los campos a mano** — la extracción es por patrones (regex), no es 100% infalible.
4. Ajustá el código de país / si es celular argentino (para armar bien los links de WhatsApp) si hace falta.
5. Apretá "Generar hoja de entrega". Se arma la hoja imprimible con:
   - 3 líneas grandes: Máquina, Cliente, Dirección de entrega.
   - 4 QR grandes: Ubicación (Google Maps), WhatsApp, Datos del cliente (vCard con teléfono/mail/nota de entrega), Teléfono directo (llamada).
6. "Imprimir / Guardar PDF" abre el diálogo de impresión del navegador (podés guardar como PDF desde ahí).

## Publicar en GitHub Pages

```
git init
git add .
git commit -m "Hoja de entrega con QR"
git branch -M main
git remote add origin <tu-repo>
git push -u origin main
```

Después activá GitHub Pages apuntando a la rama `main` (carpeta raíz) en Settings → Pages.

## Estructura

- `index.html` — estructura y formulario.
- `style.css` — estilos, incluida la hoja imprimible (`@media print`).
- `app.js` — extracción por regex, lectura de PDF, generación de QR y armado de la hoja.

## Limitaciones conocidas

- La extracción de datos es heurística (regex), no usa IA — funciona bien con textos que tengan etiquetas tipo "Cliente:", "Teléfono:", "Dirección:", "N° de serie:", pero conviene siempre revisar los campos antes de imprimir.
- Los links de WhatsApp asumen Argentina por defecto (código 54 + 9 para celulares); se puede cambiar el código de país en la configuración.
