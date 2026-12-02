// Proteção do PIN da área do barbeiro contra tentativa e erro.
//
// - Por IP: 5 PINs errados seguidos bloqueiam esse IP por 15 minutos.
// - Geral: 20 PINs errados (de qualquer IP) em 1 hora bloqueiam a área do
//   barbeiro para todos por 15 minutos (protege contra ataque vindo de vários IPs).
// - PIN certo zera o contador do IP.
//
// As tentativas ficam na tabela admin_attempts do D1, criada sozinha na
// primeira chamada (não precisa rodar migração antes do deploy).

export const IP_MAX_FAILURES = 5;
export const GLOBAL_MAX_FAILURES = 20;
export const GLOBAL_WINDOW_MS = 60 * 60 * 1000;
export const LOCK_MS = 15 * 60 * 1000;
const GLOBAL_KEY = "*";

export class AdminLockedError extends Error {
  constructor(retryAfterMs) {
    super("ADMIN_LOCKED");
    this.retryAfterMs = retryAfterMs;
  }
}

let tableReady = false;
async function ensureTable(db) {
  if (tableReady) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS admin_attempts (
        key TEXT PRIMARY KEY,
        failures INTEGER NOT NULL DEFAULT 0,
        window_start INTEGER NOT NULL DEFAULT 0,
        locked_until INTEGER NOT NULL DEFAULT 0
      )`
    )
    .run();
  tableReady = true;
}

async function readRow(db, key) {
  return (
    (await db
      .prepare("SELECT failures, window_start, locked_until FROM admin_attempts WHERE key = ?")
      .bind(key)
      .first()) || { failures: 0, window_start: 0, locked_until: 0 }
  );
}

async function writeRow(db, key, row) {
  await db
    .prepare(
      `INSERT INTO admin_attempts (key, failures, window_start, locked_until) VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET failures = excluded.failures,
         window_start = excluded.window_start, locked_until = excluded.locked_until`
    )
    .bind(key, row.failures, row.window_start, row.locked_until)
    .run();
}

function samePin(given, expected) {
  // Compara em tempo constante sem revelar o tamanho do PIN configurado.
  const length = Math.max(given.length, expected.length);
  let diff = given.length ^ expected.length;
  for (let i = 0; i < length; i++) diff |= (given.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  return diff === 0;
}

export function clientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    (request.headers.get("X-Forwarded-For") || "").split(",")[0].trim() ||
    "desconhecido"
  );
}

/**
 * Confere o PIN do barbeiro. Lança ADMIN_NOT_CONFIGURED, ADMIN_LOCKED
 * (AdminLockedError, com retryAfterMs) ou INVALID_PIN.
 */
export async function assertAdmin({ db, env, request, pin, now = Date.now() }) {
  const configuredPin = String(env.ADMIN_PIN || "").trim();
  if (!configuredPin) throw new Error("ADMIN_NOT_CONFIGURED");

  await ensureTable(db);
  const ipKey = "ip:" + clientIp(request);
  const [ipRow, globalRow] = await Promise.all([readRow(db, ipKey), readRow(db, GLOBAL_KEY)]);

  const lockedUntil = Math.max(ipRow.locked_until, globalRow.locked_until);
  if (lockedUntil > now) throw new AdminLockedError(lockedUntil - now);

  if (samePin(String(pin || "").trim(), configuredPin)) {
    if (ipRow.failures || ipRow.locked_until) await writeRow(db, ipKey, { failures: 0, window_start: 0, locked_until: 0 });
    return;
  }

  // PIN errado: conta no IP e no contador geral.
  const ipFailures = ipRow.failures + 1;
  await writeRow(db, ipKey, {
    failures: ipFailures >= IP_MAX_FAILURES ? 0 : ipFailures,
    window_start: ipRow.window_start || now,
    locked_until: ipFailures >= IP_MAX_FAILURES ? now + LOCK_MS : 0
  });

  const windowExpired = now - globalRow.window_start > GLOBAL_WINDOW_MS;
  const globalFailures = (windowExpired ? 0 : globalRow.failures) + 1;
  await writeRow(db, GLOBAL_KEY, {
    failures: globalFailures >= GLOBAL_MAX_FAILURES ? 0 : globalFailures,
    window_start: windowExpired ? now : globalRow.window_start,
    locked_until: globalFailures >= GLOBAL_MAX_FAILURES ? now + LOCK_MS : globalRow.locked_until
  });

  // Limpa registros velhos de vez em quando para a tabela não crescer.
  if (Math.random() < 0.05) {
    await db
      .prepare("DELETE FROM admin_attempts WHERE key != ? AND locked_until < ? AND window_start < ?")
      .bind(GLOBAL_KEY, now, now - GLOBAL_WINDOW_MS)
      .run();
  }

  throw new Error("INVALID_PIN");
}
