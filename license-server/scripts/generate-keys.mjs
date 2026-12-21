import crypto from 'node:crypto';

// Genera un par de claves Ed25519:
// - PRIVATE_KEY_PKCS8_B64 -> guardar SOLO como secret en Cloudflare (`npx wrangler secret put LICENSE_PRIVATE_KEY`)
// - PUBLIC_KEY_SPKI_PEM   -> pegar en Kiosco-Electron/electron/license.ts (es publica, solo verifica firmas)

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');

const privatePkcs8Der = privateKey.export({ type: 'pkcs8', format: 'der' });
const publicSpkiPem = publicKey.export({ type: 'spki', format: 'pem' });

console.log('====================================================================');
console.log('1) CLAVE PRIVADA (NUNCA subir a GitHub - guardar en Cloudflare Secret)');
console.log('   Comando: npx wrangler secret put LICENSE_PRIVATE_KEY');
console.log('====================================================================');
console.log(Buffer.from(privatePkcs8Der).toString('base64'));
console.log('\n====================================================================');
console.log('2) CLAVE PUBLICA (pegar en Kiosco-Electron/electron/license.ts)');
console.log('====================================================================');
console.log(publicSpkiPem);
