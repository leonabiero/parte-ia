// Parte IA — application logic (no frameworks, no external libraries).
(function () {
  "use strict";

  var LANGS = ["es", "eu", "en"];
  var LOCALES = { es: "es-ES", eu: "eu-ES", en: "en-GB" };
  var VOICE_LANGS = ["es-ES", "eu-ES", "en-GB", "fr-FR", "pt-PT", "ca-ES", "gl-ES", "ro-RO", "ar-MA", "de-DE", "it-IT", "uk-UA"];
  var SECTIONS = ["ubicacion", "equipo", "averia", "trabajos_realizados", "materiales", "tiempo", "seguridad", "pendientes", "observaciones"];
  var JOB_KEYS = { ev: "job.ev", power: "job.power", fibre: "job.fibre" };
  var MAX_PHOTOS = 4;
  var TIMEOUT_MS = 120000;

  var Store = window.ParteStorage;
  var $ = function (id) { return document.getElementById(id); };

  // ---------- State ----------
  var uiLang = Store.getPref("lang", "es");
  if (LANGS.indexOf(uiLang) === -1) uiLang = "es";
  window.__uiLang = uiLang;

  var draft = { photos: [] };       // photos: [{ full: dataURL, thumb: dataURL }]
  var fullImages = {};              // report id -> [base64 jpeg] kept in memory for "Actualizar parte"
  var currentReportId = null;
  var flash = null;                 // { key, kind } message shown once on the report screen
  var busy = false;

  function t(key, vars, lang) { return window.t(key, vars, lang || uiLang); }

  // ---------- Small DOM helper (always textContent, never raw HTML) ----------
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.indexOf("on") === 0) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    });
    (children || []).forEach(function (c) {
      if (c === null || c === undefined) return;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  }

  function showMsg(node, text, kind) {
    if (!text) { node.hidden = true; node.textContent = ""; return; }
    node.textContent = text;
    node.className = "msg " + (kind || "info");
    node.hidden = false;
  }

  function overlay(text) {
    if (text) { $("overlay-text").textContent = text; $("overlay").hidden = false; }
    else { $("overlay").hidden = true; }
  }

  function formatDate(iso, lang) {
    try {
      return new Date(iso).toLocaleString(LOCALES[lang] || "es-ES", { dateStyle: "medium", timeStyle: "short" });
    } catch (e) {
      return String(iso || "").slice(0, 16).replace("T", " ");
    }
  }

  function isPending(r) { return !!(r.data.hay_pendientes || (r.data.preguntas || []).length); }
  function shortRef(id) { return id === "example" ? "EJ-0001" : "PI-" + String(id).slice(-6).toUpperCase(); }

  // ---------- Translation of the static page ----------
  function applyI18n() {
    document.documentElement.lang = uiLang;
    document.title = t("app.title");
    document.querySelectorAll("[data-i18n]").forEach(function (n) { n.textContent = t(n.getAttribute("data-i18n")); });
    document.querySelectorAll("[data-i18n-placeholder]").forEach(function (n) { n.placeholder = t(n.getAttribute("data-i18n-placeholder")); });
    document.querySelectorAll("[data-i18n-title]").forEach(function (n) {
      var s = t(n.getAttribute("data-i18n-title"));
      n.title = s; n.setAttribute("aria-label", s);
    });
    $("ui-lang").value = uiLang;
    fillVoiceLangs();
    updateMicButton();
    renderThumbs();
  }

  function fillVoiceLangs() {
    var sel = $("voice-lang");
    var current = sel.value || Store.getPref("voiceLang", "es-ES");
    sel.innerHTML = "";
    VOICE_LANGS.forEach(function (code) { sel.appendChild(el("option", { value: code, text: t("voiceLang." + code) })); });
    sel.value = VOICE_LANGS.indexOf(current) === -1 ? "es-ES" : current;
  }

  // ---------- Router ----------
  function route() {
    stopDictation();
    var hash = location.hash || "#/new";
    var parts = hash.replace(/^#\/?/, "").split("/");
    var name = parts[0] || "new";
    if (["new", "report", "panel", "about"].indexOf(name) === -1) name = "new";

    ["new", "report", "panel", "about"].forEach(function (v) { $("view-" + v).hidden = v !== name; });
    document.querySelectorAll(".tabs a").forEach(function (a) {
      a.classList.toggle("active", a.getAttribute("data-route") === name || (name === "report" && a.getAttribute("data-route") === "panel"));
    });

    if (name === "report") renderReport(decodeURIComponent(parts[1] || ""));
    if (name === "panel") renderPanel();
    window.scrollTo(0, 0);
  }

  // ---------- Photos ----------
  function shrink(file, maxSide, quality) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
          var w = Math.max(1, Math.round(img.naturalWidth * scale));
          var h = Math.max(1, Math.round(img.naturalHeight * scale));
          var canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          resolve(canvas.toDataURL("image/jpeg", quality));
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("decode")); };
      img.src = url;
    });
  }

  function makeThumb(dataUrl) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 480 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.7));
      };
      img.onerror = function () { resolve(dataUrl); };
      img.src = dataUrl;
    });
  }

  function addFiles(fileList) {
    var msg = $("photo-msg");
    showMsg(msg, "");
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var room = MAX_PHOTOS - draft.photos.length;
    if (room <= 0) { showMsg(msg, t("photos.max"), "error"); return; }
    if (files.length > room) { showMsg(msg, t("photos.max"), "error"); files = files.slice(0, room); }
    showMsg($("photo-count"), t("photos.processing"), "info");
    var failed = false;
    files.reduce(function (p, file) {
      return p.then(function () {
        return shrink(file, 1200, 0.8).then(function (full) {
          return makeThumb(full).then(function (thumb) {
            if (draft.photos.length < MAX_PHOTOS) draft.photos.push({ full: full, thumb: thumb });
          });
        }).catch(function () { failed = true; });
      });
    }, Promise.resolve()).then(function () {
      renderThumbs();
      if (failed) showMsg(msg, t("photos.error"), "error");
    });
  }

  function renderThumbs() {
    var box = $("thumbs");
    box.innerHTML = "";
    draft.photos.forEach(function (p, i) {
      box.appendChild(el("div", { class: "thumb" }, [
        el("img", { src: p.thumb, alt: t("photos.alt", { n: i + 1 }) }),
        el("button", {
          type: "button", "aria-label": t("photos.remove"), title: t("photos.remove"), text: "×",
          onclick: function () { draft.photos.splice(i, 1); showMsg($("photo-msg"), ""); renderThumbs(); }
        })
      ]));
    });
    var count = $("photo-count");
    count.className = "muted small";
    count.hidden = false;
    count.textContent = t("photos.count", { n: draft.photos.length });
  }

  // ---------- Voice dictation (Web Speech API) ----------
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  var dictation = null; // { rec, target, btn }

  function updateMicButton() {
    var btn = $("btn-mic");
    var recording = dictation && dictation.btn === btn;
    btn.classList.toggle("recording", !!recording);
    $("btn-mic-label").textContent = t(recording ? "voice.stop" : "voice.start");
    if (!SR) { btn.disabled = true; showMsg($("voice-msg"), t("voice.unsupported"), "info"); }
  }

  function stopDictation() {
    if (dictation) { try { dictation.rec.stop(); } catch (e) { /* ignore */ } }
  }

  function toggleDictation(target, btn, statusNode) {
    if (!SR) { showMsg(statusNode, t("voice.unsupported"), "info"); return; }
    if (dictation) {
      var same = dictation.target === target;
      stopDictation();
      if (same) return;
    }
    var rec;
    try { rec = new SR(); } catch (e) { showMsg(statusNode, t("voice.unsupported"), "info"); return; }
    rec.lang = $("voice-lang").value || "es-ES";
    rec.continuous = true;
    rec.interimResults = true;
    var base = target.value.trim() ? target.value.replace(/\s*$/, " ") : "";
    var finalText = "";
    var me = { rec: rec, target: target, btn: btn };

    rec.onresult = function (e) {
      var interim = "";
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var txt = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += (finalText && !/\s$/.test(finalText) ? " " : "") + txt.trim();
        else interim += txt;
      }
      target.value = base + finalText + (interim ? " " + interim : "");
    };
    rec.onerror = function (e) {
      if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture" || e.error === "network") {
        showMsg(statusNode, t("voice.error"), "error");
      }
    };
    rec.onend = function () {
      target.value = (base + finalText).trim() ? base + finalText : target.value;
      if (dictation === me) dictation = null;
      btn.classList.remove("recording");
      if (btn === $("btn-mic")) updateMicButton();
      if (statusNode.textContent === t("voice.listening")) showMsg(statusNode, "");
    };
    try {
      rec.start();
    } catch (e) {
      showMsg(statusNode, t("voice.error"), "error");
      return;
    }
    dictation = me;
    btn.classList.add("recording");
    if (btn === $("btn-mic")) updateMicButton();
    showMsg(statusNode, t("voice.listening"), "info");
  }

  // ---------- Talking to the Worker ----------
  var ERROR_KEYS = {
    forbidden: "err.forbidden", too_large: "err.tooLarge", bad_request: "err.badRequest",
    not_configured: "err.notConfigured", busy: "err.busy", refused: "err.refused",
    network: "err.network", timeout: "err.timeout"
  };
  function errorText(code) { return t(ERROR_KEYS[code] || "err.ai"); }

  function cleanData(d) {
    if (!d || typeof d !== "object") throw new Error("ai_error");
    var out = {};
    SECTIONS.forEach(function (k) {
      if (typeof d[k] !== "string") throw new Error("ai_error");
      out[k] = d[k].trim();
    });
    out.preguntas = Array.isArray(d.preguntas)
      ? d.preguntas.filter(function (q) { return typeof q === "string" && q.trim(); }).map(function (q) { return q.trim(); }).slice(0, 5)
      : [];
    out.hay_pendientes = d.hay_pendientes === true;
    out.alerta_seguridad = d.alerta_seguridad === true;
    return out;
  }

  function callWorker(payload) {
    var url = (window.PARTE_IA_CONFIG && window.PARTE_IA_CONFIG.workerUrl) || "";
    if (!url) return Promise.reject(new Error("not_configured"));
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok || !body || body.error) throw new Error((body && body.error) || (res.status === 413 ? "too_large" : "ai_error"));
        return cleanData(body.report);
      });
    }, function (err) {
      throw new Error(err && err.name === "AbortError" ? "timeout" : "network");
    }).finally(function () { if (timer) clearTimeout(timer); });
  }

  function b64(dataUrl) {
    var m = /^data:image\/jpeg;base64,(.+)$/.exec(dataUrl || "");
    return m ? m[1] : null;
  }

  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function saveAndFlash(report, okKey) {
    var result = Store.save(report);
    if (result === "ok") flash = { key: okKey, kind: "ok" };
    else if (result === "noPhotos") flash = { key: "err.storageNoPhotos", kind: "error" };
    else flash = { key: "err.storage", kind: "error" };
    return result;
  }

  // ---------- Generate ----------
  function generate() {
    if (busy) return;
    var msg = $("new-msg");
    showMsg(msg, "");
    stopDictation();
    var jobInput = document.querySelector('input[name="job"]:checked');
    var notes = $("notes").value.trim();
    if (!jobInput) { showMsg(msg, t("validate.job"), "error"); return; }
    if (!draft.photos.length && !notes) { showMsg(msg, t("validate.input"), "error"); return; }

    var images = draft.photos.map(function (p) { return b64(p.full); }).filter(Boolean);
    var reportLang = $("report-lang").value;
    busy = true; $("btn-generate").disabled = true;
    overlay(t("generate.loading"));

    callWorker({ jobType: jobInput.value, notes: notes, reportLang: reportLang, images: images, previous: null, answers: [] })
      .then(function (data) {
        var id = newId();
        var report = {
          id: id, createdAt: new Date().toISOString(), jobType: jobInput.value, reportLang: reportLang,
          notes: notes, answers: [], photos: draft.photos.map(function (p) { return p.thumb; }), data: data
        };
        fullImages[id] = images;
        currentReportId = id;
        var saved = saveAndFlash(report, "report.saved");
        if (saved === "fail") window.__unsaved = report;
        // reset the form for the next job
        draft.photos = []; renderThumbs(); $("notes").value = "";
        document.querySelectorAll('input[name="job"]').forEach(function (r) { r.checked = false; });
        location.hash = "#/report/" + encodeURIComponent(id);
      })
      .catch(function (err) { showMsg(msg, errorText(err && err.message), "error"); })
      .finally(function () { busy = false; $("btn-generate").disabled = false; overlay(null); });
  }

  // ---------- Update with answers ----------
  function updateReport(report) {
    if (busy) return;
    var msg = $("update-msg");
    showMsg(msg, "");
    stopDictation();
    var answers = [];
    document.querySelectorAll("#questions textarea").forEach(function (ta) {
      var a = ta.value.trim();
      if (a) answers.push({ q: ta.getAttribute("data-q"), a: a });
    });
    if (!answers.length) { showMsg(msg, t("update.needAnswer"), "error"); return; }

    var images = fullImages[report.id] || (report.photos || []).map(b64).filter(Boolean);
    busy = true; $("btn-update").disabled = true;
    overlay(t("update.loading"));

    callWorker({
      jobType: report.jobType, notes: report.notes || "", reportLang: report.reportLang,
      images: images, previous: report.data, answers: answers
    }).then(function (data) {
      report.data = data;
      report.answers = (report.answers || []).concat(answers);
      report.updatedAt = new Date().toISOString();
      if (Store.get(report.id)) saveAndFlash(report, "report.updated");
      else { window.__unsaved = report; flash = { key: "report.updated", kind: "ok" }; }
      renderReport(report.id);
      window.scrollTo(0, 0);
    }).catch(function (err) {
      showMsg(msg, errorText(err && err.message), "error");
    }).finally(function () { busy = false; $("btn-update").disabled = false; overlay(null); });
  }

  // ---------- Report screen ----------
  function findReport(id) {
    var r = Store.get(id);
    if (!r && window.__unsaved && window.__unsaved.id === id) r = window.__unsaved;
    return r;
  }

  function renderReport(id) {
    var report = findReport(id);
    var box = $("report");
    box.innerHTML = "";
    $("questions-card").hidden = true;
    var msgNode = $("report-msg");

    if (!report) {
      showMsg(msgNode, t("err.notFound"), "error");
      $("btn-delete").hidden = true;
      return;
    }
    currentReportId = report.id;
    $("btn-delete").hidden = false;
    if (flash) { showMsg(msgNode, t(flash.key), flash.kind); flash = null; } else showMsg(msgNode, "");

    var L = report.reportLang || "es";
    var rt = function (k) { return t(k, null, L); };
    var pending = isPending(report);
    var d = report.data;

    var titleBadges = [
      el("span", { class: "badge " + (pending ? "badge-pending" : "badge-ok"), text: rt(pending ? "status.pending" : "status.done") })
    ];
    if (report.isExample) titleBadges.push(el("span", { class: "badge badge-example", text: rt("report.example") }));

    box.appendChild(el("header", { class: "report-head" }, [
      el("h1", null, [rt("report.title")].concat(titleBadges)),
      el("dl", { class: "report-meta" }, [
        el("div", null, [el("dt", { text: rt("report.date") }), el("dd", { text: formatDate(report.updatedAt || report.createdAt, L) })]),
        el("div", null, [el("dt", { text: rt("report.jobType") }), el("dd", { text: rt(JOB_KEYS[report.jobType] || "job.ev") })]),
        el("div", null, [el("dt", { text: rt("report.status") }), el("dd", { text: rt(pending ? "status.pending" : "status.done") })]),
        el("div", null, [el("dt", { text: rt("report.reference") }), el("dd", { text: shortRef(report.id) })])
      ])
    ]));

    if (d.alerta_seguridad) {
      box.appendChild(el("p", { class: "msg error safety-alert", text: rt("report.safetyAlert") }));
    }

    if (report.photos && report.photos.length) {
      box.appendChild(el("div", { class: "report-photos" }, report.photos.map(function (src, i) {
        return el("img", { src: src, alt: t("photos.alt", { n: i + 1 }, L) });
      })));
    }

    SECTIONS.forEach(function (k) {
      var flag = (k === "seguridad" && d.alerta_seguridad) || (k === "pendientes" && d.hay_pendientes);
      box.appendChild(el("section", { class: "report-section" + (flag ? " flag" : "") }, [
        el("h3", { text: rt("section." + k) }),
        el("p", { text: d[k] || "—" })
      ]));
    });

    box.appendChild(el("p", { class: "report-foot", text: rt("report.footer") }));

    // Follow-up questions
    var qs = d.preguntas || [];
    if (qs.length) {
      var list = $("questions");
      list.innerHTML = "";
      var status = el("p", { class: "msg info", hidden: true });
      qs.forEach(function (q, i) {
        var areaId = "answer-" + i;
        var ta = el("textarea", { id: areaId, rows: "2", placeholder: t("questions.placeholder"), "data-q": q });
        var mic = el("button", {
          type: "button", class: "btn btn-mic-sm", title: t("questions.dictate"), "aria-label": t("questions.dictate"),
          disabled: SR ? null : true
        });
        mic.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
        mic.addEventListener("click", function () { toggleDictation(ta, mic, status); });
        list.appendChild(el("div", { class: "question" }, [
          el("label", { for: areaId, text: (i + 1) + ". " + q }),
          el("div", { class: "question-row" }, [ta, mic])
        ]));
      });
      list.appendChild(status);
      showMsg($("update-msg"), "");
      $("btn-update").onclick = function () { updateReport(report); };
      $("questions-card").hidden = false;
    }
  }

  // ---------- Supervisor panel ----------
  function renderPanel() {
    var reports = Store.loadAll();
    var stats = $("stats");
    var list = $("panel-list");
    stats.innerHTML = ""; list.innerHTML = "";

    var nPending = reports.filter(isPending).length;
    var nSafety = reports.filter(function (r) { return r.data.alerta_seguridad; }).length;
    [["panel.total", reports.length, false], ["panel.pending", nPending, nPending > 0], ["panel.safety", nSafety, nSafety > 0]]
      .forEach(function (s) {
        stats.appendChild(el("div", { class: "stat" + (s[2] ? " warn" : "") }, [el("b", { text: String(s[1]) }), el("span", { text: t(s[0]) })]));
      });

    if (!reports.length) {
      list.appendChild(el("div", { class: "empty", text: t("panel.empty") }));
      return;
    }

    reports.sort(function (a, b) { return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)); });
    reports.forEach(function (r) {
      var pending = isPending(r);
      var alert = pending || r.data.alerta_seguridad;
      var loc = (r.data.ubicacion || "").split("\n")[0];
      var badges = [el("span", { class: "badge " + (pending ? "badge-pending" : "badge-ok"), text: t(pending ? "status.pending" : "status.done") })];
      if (r.data.alerta_seguridad) badges.push(el("span", { class: "badge badge-safety", text: "⚠ " + t("panel.flagSafety") }));
      if (r.isExample) badges.push(el("span", { class: "badge badge-pending", text: t("report.example") }));
      list.appendChild(el("a", { class: "panel-item" + (alert ? " alert" : ""), href: "#/report/" + encodeURIComponent(r.id) }, [
        r.photos && r.photos[0] ? el("img", { src: r.photos[0], alt: "" }) : null,
        el("div", { class: "pi-body" }, [
          el("div", { class: "pi-title", text: t(JOB_KEYS[r.jobType] || "job.ev") + " · " + shortRef(r.id) }),
          el("div", { class: "pi-sub", text: formatDate(r.updatedAt || r.createdAt, uiLang) + " · " + (loc || t("panel.noLocation")) }),
          el("div", { class: "pi-badges" }, badges)
        ])
      ]));
    });
  }

  // ---------- Wire up ----------
  function init() {
    applyI18n();

    $("ui-lang").addEventListener("change", function () {
      uiLang = LANGS.indexOf(this.value) === -1 ? "es" : this.value;
      window.__uiLang = uiLang;
      Store.setPref("lang", uiLang);
      applyI18n();
      route();
    });
    $("voice-lang").addEventListener("change", function () { Store.setPref("voiceLang", this.value); });

    $("photo-camera").addEventListener("change", function () { addFiles(this.files); this.value = ""; });
    $("photo-gallery").addEventListener("change", function () { addFiles(this.files); this.value = ""; });
    $("btn-mic").addEventListener("click", function () { toggleDictation($("notes"), $("btn-mic"), $("voice-msg")); });
    $("btn-generate").addEventListener("click", generate);

    $("btn-example").addEventListener("click", function () {
      var ex = window.buildExampleReport(uiLang);
      saveAndFlash(ex, "report.saved");
      if (!Store.get("example")) window.__unsaved = ex;
      flash = null;
      if (location.hash === "#/report/example") route(); else location.hash = "#/report/example";
    });

    $("btn-print").addEventListener("click", function () { stopDictation(); window.print(); });
    $("btn-delete").addEventListener("click", function () {
      if (!currentReportId) return;
      if (!window.confirm(t("report.deleteConfirm"))) return;
      Store.remove(currentReportId);
      delete fullImages[currentReportId];
      if (window.__unsaved && window.__unsaved.id === currentReportId) window.__unsaved = null;
      currentReportId = null;
      location.hash = "#/panel";
    });

    window.addEventListener("hashchange", route);
    route();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
