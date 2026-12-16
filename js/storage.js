// Parte IA — safe storage of reports in this browser only (localStorage).
(function () {
  var KEY = "parteia.reports.v1";

  function loadAll() {
    try {
      var raw = window.localStorage.getItem(KEY);
      if (!raw) return [];
      var list = JSON.parse(raw);
      return Array.isArray(list) ? list.filter(function (r) { return r && r.id && r.data; }) : [];
    } catch (e) {
      return [];
    }
  }

  function writeAll(list) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      return false;
    }
  }

  // Returns "ok", "noPhotos" (saved without photos because storage is full) or "fail".
  function save(report) {
    var list = loadAll().filter(function (r) { return r.id !== report.id; });
    list.unshift(report);
    if (writeAll(list)) return "ok";
    var slim = Object.assign({}, report, { photos: [] });
    list[0] = slim;
    if (writeAll(list)) return "noPhotos";
    return "fail";
  }

  function get(id) {
    var list = loadAll();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function remove(id) {
    return writeAll(loadAll().filter(function (r) { return r.id !== id; }));
  }

  function getPref(name, fallback) {
    try { var v = window.localStorage.getItem("parteia." + name); return v === null ? fallback : v; }
    catch (e) { return fallback; }
  }

  function setPref(name, value) {
    try { window.localStorage.setItem("parteia." + name, value); } catch (e) { /* ignore */ }
  }

  window.ParteStorage = { loadAll: loadAll, save: save, get: get, remove: remove, getPref: getPref, setPref: setPref };
})();
