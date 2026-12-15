import crypto from 'crypto';

// Criptografia reversível (AES-256-GCM) para o master poder ver a senha atual dos tenants.
// A chave deriva do SESSION_SECRET — sem ele não é possível ler as senhas do banco.
const KEY = crypto.createHash('sha256')
  .update((process.env.SESSION_SECRET || 'fallback-dev-secret-troque-em-producao') + ':tenant-password')
  .digest();

export function encryptText(text) {
  const iv  = crypto.randomBytes(12);
  const c   = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}

export function decryptText(payload) {
  try {
    if (!payload) return null;
    const [iv, tag, enc] = payload.split('.').map(s => Buffer.from(s, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch { return null; }
}
