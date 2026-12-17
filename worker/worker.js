// Parte IA — Cloudflare Worker (secure middleman between the website and the Claude API).
// The API key is read ONLY from the Cloudflare secret ANTHROPIC_API_KEY. It never appears in this file.
// Photos and notes are never logged or stored.

const ALLOWED_ORIGINS = ["https://leonabiero.github.io"];
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

const MODEL = "claude-sonnet-5-5";
const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2026-10-21";

const MAX_BODY_BYTES = 8 * 1024 * 1024; // 8 MB
const MAX_IMAGES = 4;
const MAX_IMAGE_B64 = 2_500_000;        // ~1.8 MB per photo (they are shrunk to ~1200px in the browser)
const MAX_NOTES = 8000;
const MAX_ANSWERS = 10;
const MAX_ANSWER = 2000;

const JOB_TYPES = {
  ev: "Cargador de vehículo eléctrico (punto de recarga)",
  power: "Red eléctrica (baja/media tensión: líneas, centros de transformación, acometidas)",
  fibre: "Red de fibra óptica (FTTH: cajas, empalmes, arquetas, acometidas)"
};
const LANGUAGES = { es: "Spanish (Spain)", eu: "Basque (euskara)", en: "English" };

const SECTION_KEYS = ["ubicacion", "equipo", "averia", "trabajos_realizados", "materiales", "tiempo", "seguridad", "pendientes", "observaciones"];

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    ubicacion: { type: "string" },
    equipo: { type: "string" },
    averia: { type: "string" },
    trabajos_realizados: { type: "string" },
    materiales: { type: "string" },
    tiempo: { type: "string" },
    seguridad: { type: "string" },
    pendientes: { type: "string" },
    observaciones: { type: "string" },
    preguntas: { type: "array", items: { type: "string" } },
    hay_pendientes: { type: "boolean" },
    alerta_seguridad: { type: "boolean" }
  },
  required: [...SECTION_KEYS, "preguntas", "hay_pendientes", "alerta_seguridad"]
};

const SYSTEM_PROMPT = `You write field work reports ("partes de trabajo") for technicians of an engineering company that builds and maintains electricity networks, fibre-optic networks and electric-vehicle chargers in Spain.

You receive the job type, the technician's photos and their notes (often a voice transcript: informal, possibly in any language, possibly with recognition errors). Produce a complete, professional, concise report.

Rules:
- Write every text field in the REPORT LANGUAGE given in the request, in a formal technical register. Translate notes written in other languages.
- Terminology: the app's name "Parte IA" is never translated. When the report language is English, call the document a "work report" (or "report"), never a "part"; call safety measures "safety checks"; write "Not given" when something is not given, "None" when there is no follow-up work, and "From the photos:" for the photo sentence. When the report language is Basque, use "lan-partea" and "segurtasun-egiaztapenak".
- Use ONLY information from the notes, the answers and what is clearly visible in the photos. Never invent addresses, serial numbers, part numbers, times, measurements or materials. If something is not given, write the equivalent of "No indicado" in the report language.
- ubicacion: place, address, site/bay/box identifiers if given.
- equipo: type of equipment, make/model/serial if given or legible in the photos.
- averia: the fault reported and found. Include a sentence that starts with the equivalent of "Según las fotos:" describing what the photos show (condition, damage, burn marks, water, broken parts…), only if photos were provided.
- trabajos_realizados, materiales, seguridad, pendientes: use short lines starting with "- " when there is more than one item.
- tiempo: time spent, as stated.
- seguridad: list the safety measures that were stated. Typical expected checks — EV charger: power cut at the panel, verification of absence of voltage, lockout/tagging, PPE, signage of the area. Electricity network: the "5 reglas de oro" (cut off all sources, prevent reconnection/lockout, verify absence of voltage, earth and short-circuit, signal and delimit the work zone), PPE. Fibre network: never look into fibres/laser safety, work at height or manhole safety (gas check, ventilation, signage), PPE. If important checks are not stated, say they are not recorded and set alerta_seguridad to true; otherwise false.
- pendientes: follow-up work still needed; the equivalent of "Ninguno" if none. Set hay_pendientes true only if follow-up work is needed.
- observaciones: other useful remarks (recommendations, customer comments). Keep it brief.
- preguntas: up to 5 short, specific follow-up questions (in the report language) about the most important missing or unclear information, prioritising safety, then equipment identification, materials and time. Empty list if the report is complete.
- If a previous report and answers are provided, update the previous report with the answers, keep everything still valid, and do not repeat questions that were answered.`;

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...(headers || {}) }
  });
}

function isAllowedOrigin(origin) {
  return !!origin && (ALLOWED_ORIGINS.includes(origin) || LOCAL_ORIGIN.test(origin));
}

function cleanText(value, max) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function validate(input) {
  if (!input || typeof input !== "object") return null;
  const jobType = input.jobType;
  if (!JOB_TYPES[jobType]) return null;
  const reportLang = LANGUAGES[input.reportLang] ? input.reportLang : "es";
  const notes = cleanText(input.notes, MAX_NOTES);

  const images = Array.isArray(input.images) ? input.images : [];
  if (images.length > MAX_IMAGES) return null;
  for (const img of images) {
    if (typeof img !== "string" || img.length < 100 || img.length > MAX_IMAGE_B64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(img)) return null;
  }

  const answers = (Array.isArray(input.answers) ? input.answers : []).slice(0, MAX_ANSWERS)
    .map(a => ({ q: cleanText(a && a.q, MAX_ANSWER), a: cleanText(a && a.a, MAX_ANSWER) }))
    .filter(a => a.a.trim());

  let previous = null;
  if (input.previous && typeof input.previous === "object") {
    previous = {};
    for (const k of SECTION_KEYS) previous[k] = cleanText(input.previous[k], 4000);
  }

  if (!images.length && !notes.trim() && !previous) return null;
  return { jobType, reportLang, notes, images, answers, previous };
}

function buildUserContent(req) {
  const content = req.images.map(data => ({
    type: "image",
    source: { type: "base64", media_type: "image/jpeg", data }
  }));
  let text = `REPORT LANGUAGE: ${LANGUAGES[req.reportLang]}\n`;
  text += `JOB TYPE: ${JOB_TYPES[req.jobType]}\n`;
  text += `NUMBER OF PHOTOS: ${req.images.length}\n\n`;
  text += `TECHNICIAN NOTES:\n${req.notes.trim() || "(no notes)"}\n`;
  if (req.previous) {
    text += `\nPREVIOUS REPORT (update it):\n${JSON.stringify(req.previous, null, 2)}\n`;
  }
  if (req.answers.length) {
    text += `\nTECHNICIAN ANSWERS TO FOLLOW-UP QUESTIONS:\n`;
    req.answers.forEach((a, i) => { text += `${i + 1}. Q: ${a.q}\n   A: ${a.a}\n`; });
  }
  text += `\nReturn the report as JSON matching the schema.`;
  content.push({ type: "text", text });
  return content;
}

function checkReport(r) {
  if (!r || typeof r !== "object") return null;
  const out = {};
  for (const k of SECTION_KEYS) {
    if (typeof r[k] !== "string") return null;
    out[k] = r[k];
  }
  out.preguntas = Array.isArray(r.preguntas) ? r.preguntas.filter(q => typeof q === "string" && q.trim()).slice(0, 5) : [];
  out.hay_pendientes = r.hay_pendientes === true;
  out.alerta_seguridad = r.alerta_seguridad === true;
  return out;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = isAllowedOrigin(origin);
    const cors = allowed ? corsHeaders(origin) : { "Vary": "Origin" };

    // Simple health check (opening the Worker address in a browser).
    if (request.method === "GET" && !origin) {
      return new Response("Parte IA worker OK", { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    }
    if (!allowed) return json({ error: "forbidden" }, 403, cors);
    if (request.method !== "POST") return json({ error: "bad_request" }, 405, cors);

    const declared = Number(request.headers.get("Content-Length") || 0);
    if (declared > MAX_BODY_BYTES) return json({ error: "too_large" }, 413, cors);

    let input;
    try {
      const raw = await request.text();
      if (raw.length > MAX_BODY_BYTES) return json({ error: "too_large" }, 413, cors);
      input = JSON.parse(raw);
    } catch {
      return json({ error: "bad_request" }, 400, cors);
    }

    const req = validate(input);
    if (!req) return json({ error: "bad_request" }, 400, cors);
    if (!env.ANTHROPIC_API_KEY) return json({ error: "not_configured" }, 500, cors);

    let apiRes;
    try {
      apiRes = await fetch(API_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": env.ANTHROPIC_API_KEY,
          "anthropic-version": API_VERSION
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 16000,
          system: SYSTEM_PROMPT,
          output_config: {
            effort: "medium",
            format: { type: "json_schema", schema: SCHEMA }
          },
          messages: [{ role: "user", content: buildUserContent(req) }]
        })
      });
    } catch {
      return json({ error: "busy" }, 502, cors);
    }

    if (!apiRes.ok) {
      // Log only the status code — never request content.
      console.log("Anthropic API status", apiRes.status);
      if (apiRes.status === 429 || apiRes.status === 529 || apiRes.status >= 500) return json({ error: "busy" }, 503, cors);
      if (apiRes.status === 401 || apiRes.status === 403) return json({ error: "not_configured" }, 500, cors);
      if (apiRes.status === 413) return json({ error: "too_large" }, 413, cors);
      return json({ error: "ai_error" }, 502, cors);
    }

    let message;
    try {
      message = await apiRes.json();
    } catch {
      return json({ error: "ai_error" }, 502, cors);
    }

    if (message.stop_reason === "refusal") return json({ error: "refused" }, 422, cors);
    if (message.stop_reason === "max_tokens") return json({ error: "ai_error" }, 502, cors);

    const text = (message.content || []).filter(b => b.type === "text").map(b => b.text).join("").trim();
    let report = null;
    try {
      report = checkReport(JSON.parse(text));
    } catch {
      // Safety net: try to extract a JSON object from the text.
      const start = text.indexOf("{");
      const end = text.lastIndexOf("}");
      if (start !== -1 && end > start) {
        try { report = checkReport(JSON.parse(text.slice(start, end + 1))); } catch { report = null; }
      }
    }
    if (!report) return json({ error: "ai_error" }, 502, cors);

    return json({ report }, 200, cors);
  }
};
