# Mis finanzas

App personal de presupuesto en colones y dólares. Lee los avisos del BAC en Gmail, clasifica los gastos, lleva los pagos fijos y compara el tipo de cambio de BAC, Banco Nacional y Davibank. Los fijos se crean, editan y quitan desde la app: un cambio de monto vale desde el mes que estás viendo.

Es una página estática (HTML, CSS y JavaScript, sin compilar). Firebase pone el login de Google y la base de datos (Firestore). No tiene servidor: Gmail y los bancos se consultan desde el navegador.

> **Este repo es público.** No subas las copias de datos (`mis-finanzas-*.json`): tus gastos van solo en Firestore.

## Conectar Firebase (una vez)

1. **Proyecto:** crea uno en [Firebase](https://console.firebase.google.com). Analytics no hace falta.
2. **Login:** Authentication > Sign-in method > Google > Habilitar.
3. **Base de datos:** Firestore Database > Crear, en modo de producción. En la pestaña Reglas, pega [`firestore.rules`](firestore.rules) y publica.
4. **App web:** Configuración del proyecto > Tus apps > Web. Copia `firebaseConfig` en [`js/config.js`](js/config.js).
5. **Dominio:** Authentication > Settings > Authorized domains > agrega `ames89.github.io`.
6. **Gmail:** en Google Cloud, con el mismo proyecto, activa [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com). Activa también [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com) si vas a usar la hoja como respaldo.
7. **Permiso:** en [Audience](https://console.cloud.google.com/auth/audience), si el estado es *Testing*, agrega tu correo en *Test users*.
8. **Publicar:** en GitHub, Settings > Pages > Deploy from a branch > `main`, carpeta `/ (root)`.
9. Entra a la app e importa tu archivo de datos.
10. **Cerrar la puerta:** Authentication > Settings > User actions > desactiva *Enable create (sign-up)*. Así nadie más puede crear una cuenta.

Google puede avisar que la app no está verificada. Es normal en una app personal: Configuración avanzada > Continuar.

## Cómo funciona

- **Gmail:** el permiso es de solo lectura y dura una hora. Después, el botón "Leer correos del BAC" lo vuelve a pedir. El permiso se guarda solo en la pestaña abierta.
- **Tasas:** la app consulta a cada banco al abrir. El BAC responde directo. Davibank no, y se lee de la hoja de cálculo. El Banco Nacional tampoco, y se actualiza copiando su tasa y tocando "Pegar la tasa copiada".
- **Datos:** todo vive en `users/{uid}/`, y las reglas solo dejan entrar a su dueño.
- **Versiones:** `version.txt` lleva el commit publicado y la app pide sus archivos con ese valor, así que cada cambio aparece sin limpiar la caché. Pages debe publicar desde la rama (no con `.nojekyll`). Si agregas un archivo en `js/`, inclúyelo en `MODULES` de `index.html`.

## Desarrollo

```sh
npm install
npm test            # lectura de correos, tasas y clasificación
npm run test:rules  # reglas de Firestore (requiere Java)
npm start           # http://localhost:5000
```

Con los emuladores de Firebase corriendo, abre `http://localhost:5000/?emulador`.
