import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { connectDB } from '@/lib/mongodb';
import { Tenant } from '@/lib/models/Tenant';
import { encryptText } from '@/lib/secretBox';

const SECRET = new TextEncoder().encode(
  process.env.SESSION_SECRET || 'fallback-dev-secret-troque-em-producao'
);

const COOKIE_NAME = 'df_session';
const MAX_AGE     = 60 * 60 * 24 * 7; // 7 dias

// Senhas de fallback para os tenants fixos (env vars)
const ENV_TENANTS = [
  { envKey: 'ADMIN_PASSWORD_MIGUEL', tenant: 'miguel', name: 'Miguel' },
  { envKey: 'ADMIN_PASSWORD_LOJA',   tenant: 'loja',   name: 'Loja'   },
];

/** Garante que os tenants do env estão no banco (seed inicial) */
async function seedEnvTenants() {
  for (const { envKey, tenant, name } of ENV_TENANTS) {
    const pw = process.env[envKey];
    if (!pw) continue;
    const exists = await Tenant.findOne({ tenant });
    if (!exists) {
      const hash = await bcrypt.hash(pw, 10);
      await Tenant.create({ tenant, name, passwordHash: hash });
    }
  }
}

/**
 * Resolve senha:
 * 1. Senha master → retorna { role: 'master' }
 * 2. Senha de tenant (MongoDB) → retorna { role: 'admin', tenant }
 * 3. null se inválida
 */
export async function resolveLogin(password) {
  if (!password) return null;

  // 1. Senha master
  const masterPw = process.env.MASTER_PASSWORD;
  if (masterPw && password === masterPw) {
    return { role: 'master' };
  }

  // 2. Tenants no MongoDB
  try {
    await connectDB();
    await seedEnvTenants();

    const tenants = await Tenant.find({});
    for (const t of tenants) {
      const match = await bcrypt.compare(password, t.passwordHash);
      if (match) {
        // Senhas antigas (só hash): guarda a cópia criptografada para o master visualizar
        if (!t.passwordEnc) {
          try { t.passwordEnc = encryptText(password); await t.save(); } catch { /* não bloqueia login */ }
        }
        return { role: 'admin', tenant: t.tenant };
      }
    }
  } catch (e) {
    // Fallback para env vars se DB falhar
    for (const { envKey, tenant } of ENV_TENANTS) {
      const stored = process.env[envKey];
      if (stored && password === stored) return { role: 'admin', tenant };
    }
  }

  return null;
}

/**
 * O login é feito só pela senha, então cada senha precisa ser única.
 * Retorna true se a senha já é usada pelo master ou por outro tenant.
 */
export async function passwordInUse(password, exceptTenant = null) {
  if (process.env.MASTER_PASSWORD && password === process.env.MASTER_PASSWORD) return true;
  await connectDB();
  const tenants = await Tenant.find(exceptTenant ? { tenant: { $ne: exceptTenant } } : {});
  for (const t of tenants) {
    if (await bcrypt.compare(password, t.passwordHash)) return true;
  }
  return false;
}

/** Cria JWT */
export async function createSessionToken(payload) {
  return await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(SECRET);
}

export async function verifySessionToken(token) {
  try {
    const { payload } = await jwtVerify(token, SECRET);
    return payload;
  } catch {
    return null;
  }
}

export function sessionCookieOptions(token) {
  return {
    name:     COOKIE_NAME,
    value:    token,
    httpOnly: true,
    secure:   process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge:   MAX_AGE,
    path:     '/',
  };
}

export function clearCookieOptions() {
  return {
    name:     COOKIE_NAME,
    value:    '',
    httpOnly: true,
    secure:   process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge:   0,
    path:     '/',
  };
}

// Mantido para compatibilidade — usa o novo resolveLogin
export async function resolveTenant(password) {
  const result = await resolveLogin(password);
  return result?.role === 'admin' ? result.tenant : null;
}
