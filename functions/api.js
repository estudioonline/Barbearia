import {
  SERVICES,
  ALLOWED_TIMES,
  SLOT_CAPACITY,
  DAY_CAPACITY,
  PAYMENT_WINDOW_MINUTES,
  HOLD_MINUTES,
  ACTIVE_STATUSES,
  json,
  depositFor,
  paymentEnabled,
  expireHolds
} from "../lib/booking.js";
import { createDepositPreference } from "../lib/mercadopago.js";
// O PIN vem só do secret ADMIN_PIN no Cloudflare. Sem ele, a área do barbeiro fica fechada.
import { assertAdmin, AdminLockedError } from "../lib/admin-guard.js";

const normalizePhone = (value) => String(value || "").replace(/\D/g, "");

async function availability(db, date) {
  const rows = await db
    .prepare(`
      SELECT start_minute, COUNT(*) AS qty
      FROM appointments
      WHERE appointment_date = ?
        AND status IN ${ACTIVE_STATUSES}
      GROUP BY start_minute
    `)
    .bind(date)
    .all();

  const slotCounts = { "08:00": 0, "13:00": 0 };
  let total = 0;

  for (const row of rows.results || []) {
    const time = Object.keys(ALLOWED_TIMES).find(
      (key) => ALLOWED_TIMES[key] === Number(row.start_minute)
    );
    if (!time) continue;
    const qty = Number(row.qty || 0);
    slotCounts[time] = qty;
    total += qty;
  }

  return {
    date,
    slotCounts,
    total,
    full: total >= DAY_CAPACITY
  };
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const date = url.searchParams.get("date");

  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return json({ error: "Data inválida." }, 400);
  }

  try {
    await expireHolds(env.DB);
    return json(await availability(env.DB, date));
  } catch (error) {
    console.error("availability_error", error);
    return json({ error: "Não foi possível consultar a agenda." }, 500);
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Dados inválidos." }, 400);
  }

  try {
    if (body?.action === "admin-list") {
      await assertAdmin({ db: env.DB, env, request, pin: body.pin });
      await expireHolds(env.DB);

      const result = await env.DB
        .prepare(`
          SELECT
            id,
            service_id,
            appointment_date,
            start_minute,
            duration_minutes,
            customer_name,
            phone,
            status,
            price,
            deposit_amount,
            deposit_status,
            mp_payment_id,
            expires_at,
            created_at
          FROM appointments
          WHERE status != 'expirado'
          ORDER BY appointment_date ASC, start_minute ASC, created_at ASC
        `)
        .all();

      return json({ appointments: result.results || [] });
    }

    if (body?.action === "complete" || body?.action === "cancel") {
      await assertAdmin({ db: env.DB, env, request, pin: body.pin });
      const id = Number(body.id);
      if (!Number.isInteger(id) || id <= 0) {
        return json({ error: "Agendamento inválido." }, 400);
      }

      const nextStatus = body.action === "complete" ? "concluido" : "cancelado";
      const result = await env.DB
        .prepare("UPDATE appointments SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
        .bind(nextStatus, id)
        .run();

      if (!result.meta?.changes) {
        return json({ error: "Agendamento não encontrado." }, 404);
      }

      return json({ ok: true });
    }

    if (body?.action === "admin-edit" || body?.action === "admin-delete") {
      await assertAdmin({ db: env.DB, env, request, pin: body.pin });
      const id = Number(body.id);
      if (!Number.isInteger(id) || id <= 0) return json({ error: "Agendamento inválido." }, 400);

      if (body.action === "admin-delete") {
        const result = await env.DB.prepare("DELETE FROM appointments WHERE id = ?").bind(id).run();
        if (!result.meta?.changes) return json({ error: "Agendamento não encontrado." }, 404);
        return json({ ok: true });
      }

      const current = await env.DB.prepare("SELECT * FROM appointments WHERE id = ?").bind(id).first();
      if (!current) return json({ error: "Agendamento não encontrado." }, 404);
      const serviceId = String(body.service || "");
      const service = SERVICES[serviceId];
      const name = String(body.name || "").trim();
      const phone = normalizePhone(body.phone);
      const date = String(body.date || "");
      const time = String(body.time || "");
      const parsed = new Date(date + "T12:00:00Z");
      if (!service) return json({ error: "Serviço inválido." }, 400);
      if (name.length < 2 || name.length > 100) return json({ error: "Informe o nome do cliente." }, 400);
      if (phone.length < 10 || phone.length > 13) return json({ error: "Informe um WhatsApp válido com DDD." }, 400);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date) {
        return json({ error: "Data inválida." }, 400);
      }
      if (date !== current.appointment_date && (parsed.getUTCMonth() !== 11 || [0,1].includes(parsed.getUTCDay()) || parsed.getUTCDate() === 25)) {
        return json({ error: "Escolha uma data de dezembro, de terça a sábado, exceto 25/12." }, 400);
      }
      if (!(time in ALLOWED_TIMES)) return json({ error: "Horário inválido." }, 400);
      const changedService = serviceId !== current.service_id;
      if (changedService && current.deposit_status !== "none") {
        return json({ error: "Este agendamento tem histórico de pagamento. Mantenha o serviço para preservar os valores registrados." }, 409);
      }
      await expireHolds(env.DB);
      // Capacidade e alteração na mesma instrução, sem contar a própria reserva.
      const result = await env.DB.prepare(`
        UPDATE appointments SET customer_name = ?, phone = ?, service_id = ?,
          appointment_date = ?, start_minute = ?, duration_minutes = ?, price = ?,
          deposit_amount = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = ? AND (
          status NOT IN ${ACTIVE_STATUSES} OR (
            (SELECT COUNT(*) FROM appointments WHERE id != ? AND appointment_date = ?
              AND start_minute = ? AND status IN ${ACTIVE_STATUSES}) < ?
            AND (SELECT COUNT(*) FROM appointments WHERE id != ? AND appointment_date = ?
              AND status IN ${ACTIVE_STATUSES}) < ?
          )
        )
      `).bind(name, phone, serviceId, date, ALLOWED_TIMES[time], service.duration,
        changedService ? service.price : (current.price ?? service.price),
        changedService ? 0 : current.deposit_amount, id, current.status,
        id, date, ALLOWED_TIMES[time], SLOT_CAPACITY, id, date, DAY_CAPACITY).run();
      if (!result.meta?.changes) return json({ error: "O horário está lotado ou o agendamento mudou. Atualize a agenda e tente novamente." }, 409);
      return json({ ok: true });
    }

    if (body?.action === "clear-all") {
      await assertAdmin({ db: env.DB, env, request, pin: body.pin });
      await env.DB.prepare("DELETE FROM appointments").run();
      return json({ ok: true });
    }

    if (body?.action) return json({ error: "Ação inválida." }, 400);

    // ---- Novo agendamento ----
    const serviceId = String(body?.service || "");
    const service = SERVICES[serviceId];
    const date = String(body?.date || "");
    const time = String(body?.time || "");
    const name = String(body?.name || "").trim();
    const phone = normalizePhone(body?.phone);

    if (!service) return json({ error: "Serviço inválido." }, 400);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: "Data inválida." }, 400);
    if (!(time in ALLOWED_TIMES)) return json({ error: "Horário inválido." }, 400);
    if (name.length < 2 || name.length > 100) return json({ error: "Informe seu nome." }, 400);
    if (phone.length < 10 || phone.length > 13) return json({ error: "Informe um telefone válido." }, 400);

    await expireHolds(env.DB);

    const withPayment = paymentEnabled(env);
    const now = Date.now();
    const holdUntil = new Date(now + HOLD_MINUTES * 60_000);
    const payBy = new Date(now + PAYMENT_WINDOW_MINUTES * 60_000);
    const deposit = depositFor(service.price);
    const startMinute = ALLOWED_TIMES[time];

    // Checagem de vaga e gravação na MESMA instrução: dois clientes ao mesmo
    // tempo não conseguem passar do limite.
    const insert = await env.DB
      .prepare(`
        INSERT INTO appointments (
          service_id, appointment_date, start_minute, duration_minutes,
          customer_name, phone, status, price, deposit_amount, deposit_status, expires_at
        )
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE (
          SELECT COUNT(*) FROM appointments
          WHERE appointment_date = ? AND start_minute = ? AND status IN ${ACTIVE_STATUSES}
        ) < ?
        AND (
          SELECT COUNT(*) FROM appointments
          WHERE appointment_date = ? AND status IN ${ACTIVE_STATUSES}
        ) < ?
      `)
      .bind(
        serviceId, date, startMinute, service.duration,
        name, phone,
        withPayment ? "aguardando_pagamento" : "agendado",
        service.price,
        withPayment ? deposit : 0,
        withPayment ? "pending" : "none",
        withPayment ? holdUntil.toISOString() : null,
        date, startMinute, SLOT_CAPACITY,
        date, DAY_CAPACITY
      )
      .run();

    if (!insert.meta?.changes) {
      const current = await availability(env.DB, date);
      if (current.full) {
        return json({ error: "Este dia já atingiu o limite de 4 atendimentos." }, 409);
      }
      return json({ error: "Este horário já está lotado. Escolha outro." }, 409);
    }

    const id = insert.meta.last_row_id;

    if (!withPayment) {
      return json({ ok: true, id, status: "agendado", receipt: {
        id, status: "agendado", name, phone, service: service.name,
        barber: "Liedson", date, time, duration: service.duration,
        total: service.price, deposit: 0, balance: service.price,
        issuedAt: new Date().toISOString()
      } }, 201);
    }

    try {
      const origin = new URL(request.url).origin;
      const pref = await createDepositPreference(env, {
        appointment: {
          id,
          service_id: serviceId,
          appointment_date: date,
          time,
          customer_name: name,
          deposit_amount: deposit
        },
        serviceName: service.name,
        origin,
        payBy
      });

      await env.DB
        .prepare("UPDATE appointments SET mp_preference_id = ? WHERE id = ?")
        .bind(String(pref.preferenceId), id)
        .run();

      return json({
        ok: true,
        id,
        status: "aguardando_pagamento",
        checkoutUrl: pref.checkoutUrl,
        deposit,
        expiresAt: payBy.toISOString()
      }, 201);
    } catch (error) {
      // Não conseguiu abrir o pagamento: libera a vaga na hora.
      console.error("mp_preference_error", error?.message, JSON.stringify(error?.details || null));
      await env.DB.prepare("DELETE FROM appointments WHERE id = ?").bind(id).run();
      return json({ error: "Não foi possível iniciar o pagamento. Tente novamente em instantes." }, 502);
    }
  } catch (error) {
    if (error instanceof AdminLockedError) {
      const minutes = Math.max(1, Math.ceil(error.retryAfterMs / 60000));
      return new Response(
        JSON.stringify({ error: `Muitas tentativas de PIN. Tente de novo em ${minutes} min.` }),
        { status: 429, headers: { "content-type": "application/json; charset=utf-8", "retry-after": String(Math.ceil(error.retryAfterMs / 1000)) } }
      );
    }
    if (error?.message === "INVALID_PIN") {
      return json({ error: "PIN incorreto." }, 401);
    }
    if (error?.message === "ADMIN_NOT_CONFIGURED") {
      return json({ error: "PIN administrativo ainda não foi configurado no Cloudflare." }, 503);
    }

    console.error("booking_api_error", error);
    return json({ error: "Não foi possível concluir a operação." }, 500);
  }
}
