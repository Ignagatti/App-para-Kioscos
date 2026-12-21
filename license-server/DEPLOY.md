# Despliegue del Servidor de Licencias en Cloudflare (Plan Gratis)

Con estos pasos dejás tu API de licencias + Base de Datos D1 + Panel Admin móvil andando en ~5 minutos con **$0 de costo**.

## 1. Instalar dependencias e iniciar sesión en Cloudflare
```powershell
cd license-server
npm install
npx wrangler login
```
*(Te abre el navegador para loguearte en Cloudflare gratis, sin tarjeta.)*

## 2. Crear la base de datos D1
```powershell
npx wrangler d1 create kiosco-licencias
```
Copiá el `database_id` que te muestra en consola y pegalo en `license-server/wrangler.toml`.

Luego creá la tabla en la nube:
```powershell
npm run db:init:remote
```

## 3. Generar tus claves Ed25519
```powershell
npm run generate-keys
```
* **Clave Privada (base64):** guardala como secreto en Cloudflare (NUNCA la subas a GitHub):
  ```powershell
  npx wrangler secret put LICENSE_PRIVATE_KEY
  ```
* **Clave Pública (PEM):** pegala en `Kiosco-Electron/electron/license.ts` en `PUBLIC_KEY_PEM`.

## 4. Definir tu contraseña del Panel Admin
```powershell
npx wrangler secret put ADMIN_SECRET
```
*(Elegí una contraseña fuerte para entrar desde tu celular al panel `/admin`.)*

## 5. Publicar el servidor
```powershell
npm run deploy
```
Te va a devolver tu URL definitiva, por ejemplo:
`https://kiosco-licencias.tuusuario.workers.dev`

1. Pegá esa URL en `Kiosco-Electron/electron/license.ts` en `LICENSE_SERVER_URL`.
2. Abrí `https://kiosco-licencias.tuusuario.workers.dev/admin` desde tu celular o PC para crear códigos de activación y renovar kioscos con 1 clic.
