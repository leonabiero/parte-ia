// Parte IA — ready-made example report (no AI call). Texts come from js/i18n.js.
(function () {
  // Placeholder "photo": a simple drawing of a wall-mounted EV charger (no text).
  var svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">' +
    '<rect width="400" height="300" fill="#cfd8e3"/>' +
    '<rect y="230" width="400" height="70" fill="#8a96a3"/>' +
    '<path d="M0 262h400" stroke="#f5f5f5" stroke-width="4" stroke-dasharray="26 18"/>' +
    '<rect x="150" y="40" width="110" height="170" rx="14" fill="#0f2a4a"/>' +
    '<rect x="166" y="58" width="78" height="46" rx="6" fill="#1d4f82"/>' +
    '<path d="M209 64l-14 20h11l-4 14 16-22h-11z" fill="#f59e0b"/>' +
    '<circle cx="205" cy="140" r="18" fill="#173a63" stroke="#f59e0b" stroke-width="3"/>' +
    '<circle cx="198" cy="136" r="3" fill="#cfd8e3"/><circle cx="212" cy="136" r="3" fill="#cfd8e3"/><circle cx="205" cy="147" r="3" fill="#cfd8e3"/>' +
    '<path d="M205 210c0 30 50 20 70 40" fill="none" stroke="#111" stroke-width="8" stroke-linecap="round"/>' +
    '<rect x="196" y="206" width="18" height="10" rx="3" fill="#9aa5b1"/>' +
    '<circle cx="232" cy="190" r="10" fill="#b45309" opacity=".55"/>' +
    '</svg>';
  var PHOTO = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);

  window.buildExampleReport = function (lang) {
    var tr = function (k) { return window.t(k, null, lang); };
    return {
      id: "example",
      isExample: true,
      createdAt: new Date().toISOString(),
      jobType: "ev",
      reportLang: lang,
      notes: tr("example.notes"),
      answers: [],
      photos: [PHOTO],
      data: {
        ubicacion: tr("example.ubicacion"),
        equipo: tr("example.equipo"),
        averia: tr("example.averia"),
        trabajos_realizados: tr("example.trabajos_realizados"),
        materiales: tr("example.materiales"),
        tiempo: tr("example.tiempo"),
        seguridad: tr("example.seguridad"),
        pendientes: tr("example.pendientes"),
        observaciones: tr("example.observaciones"),
        preguntas: [tr("example.q1"), tr("example.q2")],
        hay_pendientes: true,
        alerta_seguridad: true
      }
    };
  };
})();
