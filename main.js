// Diario Personal. Inspirado en Historia Clínica y HealthDeck (fjordor-dev, MIT).
const {
  Plugin,
  ItemView,
  PluginSettingTab,
  Setting,
  Notice,
  TFile,
  TFolder,
  normalizePath,
  setIcon,
  MarkdownRenderer,
  Component,
  stringifyYaml,
  requestUrl,
  Platform,
} = require("obsidian");
// Experimental iCal reader: individual events only; no recurrence expansion.
function dpIcalUrl(s) {
  const u=new URL(s.trim());
  if(u.protocol!=="https:" || u.hostname!=="calendar.google.com" || u.port || u.username || u.password || u.search || u.hash || !/^\/calendar\/ical\/[^/]+\/private-[^/]+\/basic\.ics$/.test(u.pathname)) throw Error("Usá la dirección secreta iCal de Google Calendar.");
  return u.href;
}
function dpIcalParse(raw) {
  if(!/^BEGIN:VCALENDAR\s*$/m.test(raw.replace(/\r/g,"")))throw Error("Formato iCal inválido.");
  const events=[];let e=null, recurring=0, nested=0;
  const zone="America/Argentina/Buenos_Aires";
  const fmt=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  function stamp(v,k){
    const a=/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v);
    if(!a)return null;
    const day=a[1]+"-"+a[2]+"-"+a[3];
    if(!validDate(day))return null;
    if(!a[4])return {day,time:"",all:true};
    if(!a[7] && !k.includes("TZID="))return {day,time:a[4]+":"+a[5]};
    let ms=Date.UTC(+a[1],+a[2]-1,+a[3],+a[4],+a[5],+a[6]);
    if(!a[7]){
      const tz=k.match(/TZID="?([^";]+)"?/)?.[1];
      try{
        const f=new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
        const target=ms;
        for(let i=0;i<3;i++){const p=Object.fromEntries(f.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));ms+=target-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);}
      }catch{return null;}
    }
    const p=Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));
    return {day:p.year+"-"+p.month+"-"+p.day,time:p.hour+":"+p.minute};
  }
  for(const line of raw.replace(/\r\n/g,"\n").replace(/\n[ \t]/g,"").split("\n")){
    if(line==="BEGIN:VEVENT"){e={};nested=0;continue;}
    if(line==="END:VEVENT"){
      if(e && e.STATUS!=="CANCELLED"){
        if(e.RRULE || e.RDATE)recurring++;
        else if(e.start){const end=e.end;events.push({day:e.start.day,last:end?(end.all||end.time==="00:00"?dateShift(end.day,-1):end.day):e.start.day,time:e.start.time,title:e.SUMMARY||"Sin título"});}
      }e=null;continue;
    }
    if(!e)continue;
    if(line.startsWith("BEGIN:")){nested++;continue;}
    if(line.startsWith("END:")){nested=Math.max(0,nested-1);continue;}
    if(nested)continue;
    const i=line.indexOf(":");if(i<0)continue;
    const k=line.slice(0,i),v=line.slice(i+1),name=k.split(";")[0];
    if(name==="DTSTART")e.start=stamp(v,k);
    else if(name==="DTEND")e.end=stamp(v,k);
    else if(name==="SUMMARY")e.SUMMARY=v.replace(/\\[nN]/g," ").replace(/\\([,;\\])/g,"$1");
    else if(["STATUS","RRULE","RDATE"].includes(name))e[name]=v;
  }
  return {events,recurring};
}
const VIEW = "diario-personal-view";
const defaults = {
  root: "01_diario",
  subfolder: "01_personal",
  menu: true,
  serif: false,
};
function today() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Argentina/Buenos_Aires",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return p.year + "-" + p.month + "-" + p.day;
}
function clock() {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
}
function validDate(s) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !isNaN(Date.parse(s)) &&
    new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s
  );
}
function week(s) {
  const d = new Date(s + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  return Math.ceil(
    ((d - new Date(Date.UTC(d.getUTCFullYear(), 0, 1))) / 86400000 + 1) / 7,
  );
}
function dateShift(s, n) {
  const d = new Date(s + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function monthShift(s, n) {
  const d = new Date(s.slice(0, 7) + "-01T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}
function period(kind, day) {
  if (kind === "Semana") {
    const d = new Date(day + "T00:00:00Z");
    const start = dateShift(day, -((d.getUTCDay() + 6) % 7));
    return [start, dateShift(start, 6)];
  }
  if (kind === "Mes")
    return [day.slice(0, 7) + "-01", dateShift(monthShift(day, 1), -1)];
  return [day.slice(0, 4) + "-01-01", day.slice(0, 4) + "-12-31"];
}
function esc(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
function energy(r) {
  const v = r.fm.energia ?? r.fm.energy;
  return v !== null && v !== undefined && /^[1-5]$/.test(String(v))
    ? Number(v)
    : null;
}
function mood(r) {
  return String(r.fm.estado_animo || r.fm.mood || "").trim();
}
function reportData(rows, from, to) {
  if (!validDate(from) || !validDate(to) || from > to)
    throw Error("Intervalo no válido.");
  const ordered = rows
    .filter((r) => r.date >= from && r.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date));
  const moods = new Map();
  for (const r of ordered) {
    const m = mood(r);
    if (m) moods.set(m, (moods.get(m) || 0) + 1);
  }
  return {
    ordered,
    days: new Set(ordered.map((r) => r.date)).size,
    moods: [...moods],
    energies: ordered
      .filter((r) => energy(r) !== null)
      .map((r) => ({ date: r.date, value: energy(r) })),
  };
}
function reportFiles(rows, from, to) {
  const d = reportData(rows, from, to);
  const title = "Diario personal · " + from + " a " + to;
  const stats = [
    "Días con entradas: " + d.days,
    "Archivos seleccionados: " + d.ordered.length,
  ];
  if (d.moods.length)
    stats.push(
      "Estados de ánimo: " +
        d.moods.map(([k, v]) => k + " (" + v + ")").join(", "),
    );
  if (d.energies.length)
    stats.push(
      "Energía media registrada: " +
        (
          d.energies.reduce((a, r) => a + r.value, 0) / d.energies.length
        ).toFixed(1) +
        "/5",
    );
  const markdown =
    "# " +
    title +
    "\n\n" +
    stats.map((s) => "- " + s).join("\n") +
    "\n\n" +
    d.ordered
      .map((r) => "## " + r.date + "\n\n" + body(r.raw).trim())
      .join("\n\n") +
    "\n";
  const chart = d.energies.length
    ? "<h2>Energía registrada</h2>" +
      d.energies
        .map(
          (r) =>
            '<div class="bar"><span>' +
            esc(r.date) +
            '</span><svg viewBox="0 0 100 10" role="img" aria-label="' +
            r.value +
            ' de 5"><rect width="100" height="10" rx="2" fill="#e4e8ed"/><rect width="' +
            r.value * 20 +
            '" height="10" rx="2" fill="#287a62"/></svg><span>' +
            r.value +
            "/5</span></div>",
        )
        .join("")
    : "";
  const moodChart = d.moods.length
    ? "<h2>Frecuencia de estados de ánimo</h2>" +
      d.moods
        .map(
          ([k, v]) =>
            '<div class="bar"><span>' +
            esc(k) +
            '</span><svg viewBox="0 0 100 10" role="img" aria-label="' +
            v +
            ' registros"><rect width="100" height="10" rx="2" fill="#e4e8ed"/><rect width="' +
            (100 * v) / Math.max(...d.moods.map((x) => x[1])) +
            '" height="10" rx="2" fill="#466d9e"/></svg><span>' +
            v +
            "</span></div>",
        )
        .join("")
    : "";
  const html =
    '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;"><title>' +
    esc(title) +
    "</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:780px;margin:auto;padding:20px;color:#24313d;background:#fff}article{border-top:1px solid #d8dee4;padding:12px 0;break-inside:avoid}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}.bar{display:grid;grid-template-columns:minmax(85px,1fr) 2fr 45px;gap:8px;align-items:center;margin:6px 0}.bar svg{width:100%;height:14px}h1,h2{line-height:1.25}@media print{article{break-inside:auto}}</style></head><body><h1>" +
    esc(title) +
    "</h1><ul>" +
    stats.map((s) => "<li>" + esc(s) + "</li>").join("") +
    "</ul>" +
    chart +
    moodChart +
    d.ordered
      .map(
        (r) =>
          "<article><h2>" +
          esc(r.date) +
          "</h2><pre>" +
          esc(body(r.raw).trim()) +
          "</pre></article>",
      )
      .join("") +
    "</body></html>";
  return { markdown, html, stats };
}
function body(s) {
  return s.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "");
}
function arr(v) {
  return Array.isArray(v)
    ? v.map(String)
    : v
      ? String(v)
          .split(",")
          .map((x) => x.trim())
      : [];
}
function safePart(s) {
  return (
    typeof s === "string" &&
    s.trim() &&
    !s.startsWith("/") &&
    s
      .split("/")
      .every(
        (x) =>
          x &&
          x !== "." &&
          x !== ".." &&
          !x.startsWith(".") &&
          !/[\\:*?"<>|]/.test(x),
      )
  );
}
function button(p, label, icon, fn, cls = "") {
  const b = p.createEl("button", {
    cls,
    attr: { type: "button", "aria-label": label, title: label },
  });
  if (icon) setIcon(b, icon);
  else b.setText(label);
  b.onclick = () =>
    Promise.resolve()
      .then(fn)
      .catch((e) => new Notice(e.message || String(e)));
  return b;
}
const SECTIONS = [
  ["Hoy", "book-open"],
  ["Historial", "history"],
  ["Calendario", "calendar"],
  ["Resumen", "chart-column"],
];
const LIBRARY = [
  ["Bandeja", "00_inbox", "inbox"],
  ["Notas", "01_diario/00_notas", "notebook-pen"],
  ["Conceptos", "01_diario/01_personal/Notas", "network"],
  ["Bitácora", "01_diario/02_bitacora", "book-open"],
  ["Proyectos", "02_proyectos", "briefcase"],
  ["Objetivos", "03_objetivos", "target"],
  ["Áreas", "04_areas", "layers"],
  ["Recursos", "05_recursos", "library"],
  ["Personas", "06_personas", "users"],
];
function libraryPath(path, root) {
  return path.startsWith(root + "/") && !path.slice(root.length + 1).split("/").some(p => /^(\.|adjuntos$|informes$|11_adjuntos$)/i.test(p));
}
function healthFolder(vault) {
  // Prefer the current clinical archive until it has actually been moved.
  if (vault.getAbstractFileByPath("04_areas/salud") instanceof TFolder) return "04_areas/salud";
  return "400_salud";
}
function directLibraryChildren(folder, root) {
  return folder.children.filter(f=>libraryPath(f.path,root)&&((f instanceof TFolder)||(f instanceof TFile&&f.extension==="md"))).sort((a,b)=>Number(b instanceof TFolder)-Number(a instanceof TFolder)||a.name.localeCompare(b.name,"es",{numeric:true}));
}
function linkedEntries(rows, target, resolve) {
  const hits = [];
  for (const r of rows) {
    for (const e of pieces(r)) {
      const links = [...e.text.matchAll(/(?<!!)\[\[([^\]\n]+)\]\]/g)];
      if (links.some(m => resolve(m[1].split("|")[0].split("#")[0], r.file.path) === target)) hits.push({r,e});
    }
  }
  return hits;
}
const fmtDate = (date, opts) =>
  new Intl.DateTimeFormat("es-AR", { ...opts, timeZone: "UTC" }).format(
    new Date(date + "T00:00:00Z"),
  );
function labelDate(d) {
  const label = fmtDate(d, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return label[0].toUpperCase() + label.slice(1);
}
function shortDate(d) {
  const now = today();
  return d === now
    ? "Hoy"
    : d === dateShift(now, -1)
      ? "Ayer"
      : fmtDate(d, { day: "numeric", month: "short", year: "numeric" });
}
function titleOf(r) {
  return String(r.fm.titulo || r.fm.title || (!r.date ? r.file.basename : "")).trim();
}
function action(p, label, icon, fn, cls = "") {
  const b = button(p, label, icon, fn, cls);
  if (icon) b.createSpan({ text: label });
  return b;
}
// Los límites siempre apuntan al texto original, incluso con tildes descompuestas.
function fold(s, map) {
  if (!map)
    return s
      .toLowerCase()
      .normalize("NFD")
      .replace(/n\u0303/g, "ñ")
      .replace(/\p{M}/gu, "")
      .replace(/\s+/g, " ");
  let value = "";
  for (const part of s.matchAll(/\s+|\P{M}\p{M}*|\p{M}+/gu)) {
    const t = part[0];
    const chunk = /^\s/.test(t)
      ? " "
      : t
          .toLowerCase()
          .normalize("NFD")
          .replace(/n\u0303/g, "ñ")
          .replace(/\p{M}/gu, "");
    for (let i = 0; i < chunk.length; i++) map.push(part.index);
    value += chunk;
  }
  map.push(s.length);
  return value;
}
function findStart(hay, q, whole, i = 0) {
  if (!q) return -1;
  while ((i = hay.indexOf(q, i)) !== -1) {
    if (
      !whole ||
      (!/[\p{L}\p{N}_]/u.test(hay[i - 1] || "") &&
        !/[\p{L}\p{N}_]/u.test(hay[i + q.length] || ""))
    )
      return i;
    i++;
  }
  return -1;
}
function matches(s, q, whole = false) {
  if (!q) return [];
  const map = [],
    hay = fold(s, map),
    hits = [];
  for (let i = 0; (i = findStart(hay, q, whole, i)) !== -1; i += q.length) {
    hits.push([map[i], map[i + q.length]]);
  }
  return hits;
}
function pieces(r) {
  // No dividir bloques de código que incluyan ejemplos de horas.
  const text = body(r.raw),
    result = [];
  let current = { time: "", text: "" },
    fence = null;
  for (const line of text.split(/\r?\n/)) {
    const code = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (code) {
      if (!fence) fence = code[1];
      else if (code[1].startsWith(fence) && !line.slice(code[0].length).trim())
        fence = null;
    }
    const m = !fence && /^((?:[01]\d|2[0-3]):[0-5]\d)\s*→\s?(.*)$/.exec(line);
    if (m) {
      if (current.time || current.text.trim()) result.push(current);
      current = { time: m[1], text: m[2] };
    } else current.text += line + "\n";
    if (m) current.text += "\n";
  }
  if (current.time || current.text.trim()) result.push(current);
  return result;
}
function fieldsFor(r) {
  return [
    ...pieces(r),
    ...[
      ["Título", titleOf(r)],
      ["Sumario", r.fm.sumario],
      ["Etiquetas", arr(r.fm.tags).join(", ")],
      ["Ánimo", mood(r)],
      ["Categoría", r.fm.categoria || r.fm.category],
      ["Fecha", r.date],
    ]
      .filter(([, v]) => v)
      .map(([label, v]) => ({ label, text: String(v) })),
  ];
}
function indexFor(r) {
  return (r.index ??= fieldsFor(r).map((p) => ({ ...p, key: fold(p.text) })));
}
function searchDay(r, q, whole) {
  for (const p of indexFor(r)) {
    if (!p.key.includes(q)) continue;
    const hits = matches(p.text, q, whole);
    if (hits.length) return { p, hits };
  }
  return null;
}
function highlight(el, text, hits, clip = false) {
  const doc = el.ownerDocument,
    marks = [];
  const add = (t) => el.appendChild(doc.createTextNode(t));
  let i = clip ? Math.max(0, hits[0][0] - 56) : 0;
  const limit = clip
    ? Math.min(text.length, Math.max(i + 156, hits[0][1] + 42))
    : text.length;
  if (i) add("…");
  for (const [a, b] of hits) {
    if (a >= limit) break;
    add(text.slice(i, a));
    marks.push(el.createEl("mark", { text: text.slice(a, b) }));
    i = b;
  }
  add(text.slice(i, limit));
  if (limit < text.length) add("…");
  return marks;
}
function monthRecords(rows, month) {
  const start = month.slice(0, 7) + "-01",
    end = dateShift(monthShift(start, 1), -1);
  return {
    start,
    end,
    rows: rows.filter((r) => r.date >= start && r.date <= end),
  };
}
class DiaryView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.limit = 40;
    this.section = "Hoy";
    this.query = "";
    this.from = "";
    this.to = "";
    this.mood = "";
    this.tag = "";
    this.category = "";
    this.day = today();
    this.rows = [];
    this.ticket = 0;
    this.dirty = false;
    this.saving = false;
    this.month = this.day.slice(0, 7) + "-01";
  }
  getViewType() {
    return VIEW;
  }
  getDisplayText() {
    return "Diario Personal";
  }
  getIcon() {
    return "book-open";
  }
  async onOpen() {
    const changed = (f, old) => {
      if ([f.path, old].some(p => typeof p === "string" && p.startsWith("07_tareas/"))) {
        const panel = this.contentEl.querySelector(".dp-tasks");
        if (panel && !this.dirty && !this.saving) this.tasksPanel(panel, today());
      }
      const root = this.plugin.folder() + "/";
      if ([f.path, old].some(p => typeof p === "string" && (p.startsWith(root) || p.startsWith("01_diario/")))) this.invalidate();
    };
    for (const evt of ["create", "modify", "delete", "rename"])
      this.registerEvent(this.app.vault.on(evt, changed));
    this.registerEvent(this.app.metadataCache.on("changed", (f) => changed(f)));
    this.keyboardLayout();
    await this.reload();
  }
  async onClose() {
    this.keyboardCleanup?.();
    this.ticket++;
    clearTimeout(this.syncTimer);
    this.disposePreview();
    this.clearEditorLayout();
  }
  leaveDraft() {
    if (this.saving) return false;
    if (this.dirty && !window.confirm("¿Descartar los cambios sin guardar?"))
      return false;
    this.dirty = false;
    return true;
  }
  clearEditorLayout() {
    if (this.editorCleanup) {
      this.editorCleanup();
      this.editorCleanup = null;
    }
    this.contentEl.removeClass("dp-full-focus");
    this.contentEl.style.removeProperty("--dp-full-height");
    this.contentEl.removeClass("dp-editing");
    this.contentEl.removeClass("dp-keyboard");
    this.contentEl.style.removeProperty("--dp-visible-height");
  }
  editorLayout(area) {
    this.contentEl.addClass("dp-editing");
    area.addClass("dp-editor-area");
  }
  keyboardLayout() {
    const root = this.contentEl;
    const w = root.ownerDocument.defaultView;
    const vv = w.visualViewport;
    let frame = 0;
    const update = () => {
      const mobile = w.matchMedia("(max-width:768px), (hover:none) and (pointer:coarse)").matches;
      const active = root.ownerDocument.activeElement;
      const focused = !!active && root.contains(active) &&
        active.matches("textarea,input:not([type=button]):not([type=checkbox]):not([type=radio]),select,[contenteditable=true]");
      const height = vv?.height ?? w.innerHeight;
      if (root.querySelector(".dp-edit-full")) {
        root.removeClass("dp-keyboard");
        const top = root.getBoundingClientRect().top;
        const visible = Math.floor((vv?.offsetTop ?? 0) + height - top);
        if (mobile && focused && visible > 0) {
          root.addClass("dp-full-focus");
          root.style.setProperty("--dp-full-height", visible + "px");
        } else {
          root.removeClass("dp-full-focus");
          root.style.removeProperty("--dp-full-height");
        }
        return;
      }
      const keyboard = mobile && focused;
      root.toggleClass("dp-keyboard", keyboard);
      if (!keyboard) {
        root.style.removeProperty("--dp-visible-height");
        return;
      }
      const top = root.getBoundingClientRect().top;
      const visible = Math.floor((vv?.offsetTop ?? 0) + height - top);
      if (visible > 0) root.style.setProperty("--dp-visible-height", visible + "px");
      const rect = active.getBoundingClientRect();
      if (!active.closest(".dp-edit-full") && (rect.bottom > (vv?.offsetTop ?? 0) + height - 12 || rect.top < top))
        active.scrollIntoView({block:"nearest", inline:"nearest"});
    };
    const schedule = () => {
      if (frame) w.cancelAnimationFrame(frame);
      frame = w.requestAnimationFrame(() => { frame = 0; update(); });
    };
    root.addEventListener("focusin", schedule);
    root.addEventListener("focusout", schedule);
    w.addEventListener("resize", schedule);
    vv?.addEventListener("resize", schedule);
    vv?.addEventListener("scroll", schedule);
    this.keyboardCleanup = () => {
      if (frame) w.cancelAnimationFrame(frame);
      root.removeEventListener("focusin", schedule);
      root.removeEventListener("focusout", schedule);
      w.removeEventListener("resize", schedule);
      vv?.removeEventListener("resize", schedule);
      vv?.removeEventListener("scroll", schedule);
    };
    schedule();
  }
  disposePreview() {
    this.viewId = (this.viewId || 0) + 1;
    if (this.preview) {
      this.preview.unload();
      this.preview = null;
    }
    clearTimeout(this.searchTimer);
  }
  resetMain() {
    this.disposePreview();
    this.clearEditorLayout();
    this.main.empty();
    this.main.scrollTop = 0;
    this.contentEl.scrollTop = 0;
  }
  invalidate() {
    this.changeId = (this.changeId || 0) + 1;
    this.stale = true;
    if (this.searchInput?.isConnected && !this.dirty && !this.saving) {
      clearTimeout(this.syncTimer);
      this.syncTimer = setTimeout(() => this.refreshSearch(), 250);
    }
  }
  async refreshSearch() {
    const input = this.searchInput;
    if (!this.stale || !input?.isConnected || this.saving || this.dirty) return;
    const ticket = ++this.ticket,
      changeId = this.changeId;
    try {
      const [rows, searchRows] = await Promise.all([this.loadRows(), this.loadRows(true)]);
      if (ticket !== this.ticket || !input.isConnected) return;
      this.rows = rows;
      this.searchRows = searchRows;
      this.stale = changeId !== this.changeId;
      this.buildFilters();
      this.refreshResults();
    } catch (e) {
      new Notice("No se pudo actualizar el diario. " + e.message);
    }
  }
  async loadRows(search = false) {
    const root = this.plugin.folder();
    const files = this.app.vault
      .getMarkdownFiles()
      .filter((f) => search ? f.path.startsWith("01_diario/") && !f.path.split("/").slice(1,-1).some(p => /^(informes|adjuntos)$/i.test(p)) : f.path.startsWith(root + "/") && validDate(f.basename));
    const rows = await Promise.all(
      files.map(async (file) => {
        const raw =
          (await this.app.vault.cachedRead?.(file)) ??
          (await this.app.vault.read(file));
        return {
          file,
          raw,
          date: validDate(file.basename) ? file.basename : "",
          fm: this.app.metadataCache.getFileCache(file)?.frontmatter || {},
        };
      }),
    );
    return rows.sort(
      (a, b) =>
        b.date.localeCompare(a.date) || a.file.path.localeCompare(b.file.path),
    );
  }
  async reload() {
    const ticket = ++this.ticket,
      changeId = this.changeId;
    const [rows, searchRows] = await Promise.all([this.loadRows(), this.loadRows(true)]);
    if (ticket !== this.ticket) return;
    this.rows = rows;
      this.searchRows = searchRows;
    this.stale = changeId !== this.changeId;
    this.render();
  }
  go(section, focus = false) {
    if (!this.leaveDraft()) return;
    this.section = section;
    this.limit = 40;
    this.restore = null;
    this.render();
    if (focus) {
      this.searchInput.focus();
      this.searchInput.select();
    }
  }
  render() {
    this.disposePreview();
    this.clearEditorLayout();
    const root = this.contentEl;
    root.empty();
    root.addClass("dp-root");
    root.toggleClass("dp-serif", this.plugin.settings.serif === true);
    const head = root.createDiv("dp-head");
    const home = action(
      head,
      "Diario personal",
      "book-open",
      () => this.go("Hoy"),
      "dp-brand",
    );
    home.setAttribute("aria-label", "Diario personal · Ir a hoy");
    action(
      head,
      "Buscar",
      "search",
      () => this.go("Historial", true),
      "dp-find",
    );
    const exploreButton = button(head, "Explorar la bóveda", "folder-open", () => this.go("Explorar"));
    exploreButton.addClass("dp-explore-shortcut");
    exploreButton.setAttribute("aria-pressed", String(this.section === "Explorar"));
    button(head, "Mostrar u ocultar menú", "menu", async () => {
      this.plugin.settings.menu = !this.plugin.settings.menu;
      root.toggleClass("dp-hidden-nav", !this.plugin.settings.menu);
      await this.plugin.saveSettings();
    });
    root.toggleClass("dp-hidden-nav", !this.plugin.settings.menu);
    const nav = root.createDiv("dp-nav");
    for (const [label, icon] of SECTIONS) {
      const b = action(nav, label, icon, () => this.go(label));
      b.toggleClass("is-active", label === this.section);
      b.setAttribute("aria-pressed", String(label === this.section));
    }
    this.main = root.createDiv("dp-main");
    const p = this.main.createDiv("dp-page");
    if (this.section === "Hoy") this.home(p);
    if (this.section === "Historial") this.historyPage(p);
    if (this.section === "Calendario") this.calendar(p);
    if (this.section === "Resumen") this.summary(p);
    if (this.section === "Explorar") this.explore(p);
  }
  home(grid) {
    grid.addClass("dp-wide");
    grid.addClass("dp-bento");
    const p = grid.createDiv("dp-tile dp-today");
    const now = today(),
      rows = this.rows.filter((r) => r.date === now);
    const entries = rows.flatMap(pieces);
    p.createDiv({
      cls: "dp-kicker",
      text: "Hoy  ·  " + fmtDate(now, { weekday: "long" }),
    });
    p.createEl("h2", { text: fmtDate(now, { day: "numeric", month: "long" }) });
    const last = entries.at(-1)?.time;
    if (entries.length)
      p.createDiv({
        cls: "dp-muted",
        text:
          entries.length +
          (entries.length === 1 ? " anotación" : " anotaciones") +
          (last ? "  ·  Última a las " + last : ""),
      });
    action(
      p,
      rows.length ? "Agregar texto" : "Empezar el día",
      "plus",
      () => this.compose(now),
      "dp-primary dp-add",
    );
    const overview = grid.createDiv("dp-overview");
    const month = monthRecords(this.rows, now).rows;
    const days = new Set(month.map((r) => r.date)).size;
    for (const [label, value, icon, open] of [
      [
        "Días del mes con texto",
        days,
        "calendar",
        () => {
          this.month = now.slice(0, 7) + "-01";
          this.day = now;
          this.go("Calendario");
        },
      ],
      [
        "Anotaciones del mes",
        month.reduce((n, r) => n + pieces(r).length, 0),
        "chart-column",
        () => {
          this.summaryMonth = now.slice(0, 7) + "-01";
          this.go("Resumen");
        },
      ],
    ]) {
      const tile = button(overview, label, icon, open, "dp-tile dp-stat");
      tile.createEl("strong", { text: String(value) });
      tile.createSpan({ text: label });
      tile.setAttribute("aria-label", label + ": " + value);
    }
    if(this.plugin.agenda.enabled && this.plugin.agenda.today){
      const agenda=grid.createDiv("dp-tile dp-agenda");
      this.agendaPanel(agenda,now,now,"Mi agenda de hoy");
    }
    this.tasksPanel(grid.createDiv("dp-tile dp-tasks"), now);
    const journal = grid.createDiv("dp-tile dp-journal");
    journal.createEl("h3", { text: "Lo último de hoy" });
    if (!entries.length)
      journal.createEl("p", {
        cls: "dp-muted",
        text: "Acá vas a ver tus primeras líneas del día.",
      });
    if (rows.length === 1 && entries.length) {
      for (const e of entries.slice(-3)) {
        const row = journal.createDiv("dp-entry");
        if (e.time) row.createSpan({ cls: "dp-time", text: e.time });
        row.createDiv({ cls: "dp-prose dp-clamp", text: e.text.trim() });
      }
      action(
        journal,
        "Leer el día completo",
        "book-open",
        () => this.read(rows[0]),
        "dp-link",
      );
    } else this.cards(journal, rows);
    const prevMonth = monthShift(now, -1).slice(0, 7);
    const memories = this.rows
      .filter(
        (r) =>
          r.date < now &&
          (r.date.slice(5) === now.slice(5) ||
            (r.date.slice(0, 7) === prevMonth &&
              now.slice(-2) === r.date.slice(-2))),
      )
      .slice(0, 3);
    if (memories.length) {
      const p = grid.createDiv("dp-tile dp-memories");
      p.createEl("h3", { text: "Un día como hoy" });
      this.cards(p, memories);
    }
    const recent = grid.createDiv("dp-tile dp-recent");
    this.homeCalendar(recent);
  }
  tasksPanel(panel, now) {
    panel.empty();
    panel.createEl("h3", { text: "Mis tareas" });
    const counts = { today: 0, overdue: 0, pending: 0 };
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!file.path.startsWith("07_tareas/")) continue;
      const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (!fm) continue;
      const tags = Array.isArray(fm.tags) ? fm.tags : String(fm.tags || "").split(/[ ,]+/);
      if (!tags.some(t => String(t).replace(/^#/, "") === "task")) continue;
      if (["done", "completed", "cancelled", "canceled"].includes(String(fm.status || "").toLowerCase())) continue;
      counts.pending++;
      const due = String(fm.due || "").slice(0, 10);
      if (!validDate(due)) continue;
      if (due === now) counts.today++;
      else if (due < now) counts.overdue++;
    }
    const stats = panel.createDiv("dp-task-stats");
    for (const [label, count] of [["Hoy", counts.today], ["Vencidas", counts.overdue], ["Pendientes", counts.pending]]) {
      const item = stats.createDiv();
      item.createEl("strong", { text: String(count) });
      item.createSpan({ text: label });
    }
    action(panel, "Abrir gestor de tareas", "list-checks", async () => {
      const file = this.app.vault.getAbstractFileByPath("TaskNotes/Views/tasks-default.base");
      if (!(file instanceof TFile)) {
        new Notice("No se encontró la vista de TaskNotes.");
        return;
      }
      await this.app.workspace.getLeaf(true).openFile(file);
    }, "dp-link");
  }
  homeCalendar(p) {
    p.empty();
    const now = today();
    this.homeMonth ||= now.slice(0,7)+"-01";
    const head = p.createDiv("dp-row");
    head.createEl("h3",{text:"Días anteriores"});
    action(head,"Ver todos",null,()=>this.go("Historial"),"dp-link");
    const header = p.createDiv("dp-month");
    const refresh = () => this.homeCalendar(p);
    const shift = n => {this.homeMonth=monthShift(this.homeMonth,n);refresh();};
    button(header,"Mes anterior","chevron-left",()=>shift(-1));
    header.createEl("strong",{text:fmtDate(this.homeMonth,{month:"long",year:"numeric"})});
    button(header,"Mes siguiente","chevron-right",()=>shift(1));
    const grid=p.createDiv("dp-calendar dp-home-calendar");
    for(const x of ["L","M","X","J","V","S","D"])grid.createDiv({text:x,cls:"dp-muted"});
    const start=new Date(this.homeMonth+"T00:00:00Z");
    for(let i=0;i<(start.getUTCDay()+6)%7;i++)grid.createDiv();
    const recorded=new Set(this.rows.map(r=>r.date));
    const end=monthShift(this.homeMonth,1);
    const first=this.homeRangeStart;
    const last=this.homeRangeEnd;
    const lo=first && last && last<first?last:first;
    const hi=first && last && last>first?last:first;
    for(let d=this.homeMonth;d<end;d=dateShift(d,1)){
      const selected=!!lo && d>=lo && d<=hi;
      const b=button(grid,labelDate(d)+(recorded.has(d)?", con texto":""),null,()=>{
        if(!this.homeRangeStart || this.homeRangeEnd){this.homeRangeStart=d;this.homeRangeEnd=null;}
        else this.homeRangeEnd=d;
        refresh();
      },recorded.has(d)?"dp-recorded":"");
      b.dataset.agendaDay=d;
      b.setText(String(Number(d.slice(-2))));
      if(d===now)b.setAttribute("aria-current","date");
      b.setAttribute("aria-pressed",String(selected));
      if(selected && d!==lo && d!==hi)b.addClass("dp-range-middle");
    }
    const footer=p.createDiv("dp-row dp-home-calendar-footer");
    footer.createSpan({cls:"dp-legend-diary",text:"━ Diario"});
    if(this.plugin.agenda.enabled && this.plugin.agenda.calendar)footer.createSpan({cls:"dp-legend-agenda",text:"━ Agenda"});
    footer.createSpan({cls:"dp-legend-today",text:"□ Hoy"});
    action(footer,"Limpiar",null,()=>{this.homeRangeStart=null;this.homeRangeEnd=null;refresh();},"dp-link");
    action(footer,"Ir a hoy",null,()=>{this.homeMonth=now.slice(0,7)+"-01";this.homeRangeStart=null;this.homeRangeEnd=null;refresh();},"dp-link");
    const caption=lo?(lo===hi?labelDate(lo):shortDate(lo)+" – "+shortDate(hi)):fmtDate(this.homeMonth,{month:"long",year:"numeric"});
    p.createEl("h3",{text:caption,cls:"dp-home-range-title"});

    if(this.plugin.agenda.enabled && this.plugin.agenda.calendar){
      const panel=p.createDiv("dp-agenda");
      this.agendaPanel(panel,lo||this.homeMonth,hi||dateShift(end,-1),"Agenda",grid);
    }
    const rows=this.rows.filter(r=>r.date && (lo?r.date>=lo && r.date<=hi:r.date>=this.homeMonth && r.date<end)).sort((a,b)=>b.date.localeCompare(a.date));
    if(!rows.length)p.createEl("p",{cls:"dp-muted",text:"Sin anotaciones."});
    else this.cards(p,rows);
  }
  openAgendaDate(day,webOnly=false){
    if(!validDate(day))return;
    const web="https://calendar.google.com/calendar/u/0/r/day/"+day.replace(/-/g,"/");
    if(Platform.isAndroid && !webOnly){
      const ms=Date.parse(day+"T12:00:00-03:00");
      const intent="intent://com.android.calendar/time/"+ms+"#Intent;scheme=content;action=android.intent.action.VIEW;package=com.google.android.calendar;end";
      try{window.open(intent,"_system");}catch{new Notice("No se pudo abrir la aplicación Google Calendar.");}
    }else window.open(web,"_blank");
  }
  agendaPanel(panel,from,to,title,grid){
    const plugin=this.plugin;
    const draw=async(force=false)=>{
      panel.empty();const head=panel.createDiv("dp-agenda-head");head.createEl("h3",{text:title});
      button(head,"Actualizar agenda","refresh-cw",()=>draw(true));
      const content=panel.createDiv({cls:"dp-muted",text:"Consultando calendario…"});
      try{
        const data=await plugin.loadAgenda(force);
        if(!panel.isConnected || !content.isConnected || !plugin.agenda.enabled)return;
        content.empty();
        const events=data.events.filter(e=>e.day<=to && (e.last>=from || e.day>=from)).sort((a,b)=>(a.day+a.time).localeCompare(b.day+b.time));
        if(grid)for(const b of grid.querySelectorAll("[data-agenda-day]")){
          const d=b.dataset.agendaDay;b.toggleClass("dp-agenda-day",data.events.some(e=>e.day<=d && (e.last>=d || e.day===d)));
        }
        if(!events.length)content.createDiv({text:"Sin eventos individuales."});
        for(const e of events){
          const day=e.day<from?from:e.day;
          const row=content.createEl("button",{cls:"dp-agenda-event dp-agenda-open",attr:{"aria-label":"Abrir calendario: "+e.title}});
          const info=row.createDiv("dp-agenda-info");
          info.createSpan({text:(from!==to?shortDate(day)+" · ":"")+(e.time||"Todo el día"),cls:"dp-agenda-time"});
          info.createDiv({text:e.title});
          setIcon(row.createSpan({cls:"dp-agenda-external"}),"external-link");
          row.onclick=()=>this.openAgendaDate(day);
          if(Platform.isAndroid)action(content,"Abrir en Google Calendar",null,()=>this.openAgendaDate(day,true),"dp-link dp-agenda-web");
        }
        
      }catch{if(content.isConnected)content.setText("No se pudo consultar el calendario. Revisá la conexión y la configuración.");}
    };draw();
  }
  async openHealthDashboard() {
    if(!this.leaveDraft() || this.openingHealth)return;
    this.openingHealth=true;
    try {
      const plugin=this.app.plugins?.getPlugin?.("historia-clinica");
      if(!plugin || typeof plugin.activateView!=="function"){
        new Notice("Activá el complemento Historia Clínica para abrir su panel.");
        return;
      }
      await plugin.activateView();
      const view=this.app.workspace.getLeavesOfType("historia-clinica-view")[0]?.view;
      if(view && typeof view.openSummarySection==="function")view.openSummarySection("overview");
    }catch(e){new Notice("No se pudo abrir Historia Clínica: "+(e.message||String(e)));}
    finally{this.openingHealth=false;}
  }
  explore(p) {
    p.createEl("h2", {text:"Mi espacio personal"});
    p.createDiv({cls:"dp-muted",text:"Navegá por las carpetas de tu bóveda."});
    const vault=this.app.vault;
    const healthRoot=healthFolder(vault);
    const categories=p.createDiv("dp-library-grid");
    const roots=[...LIBRARY,["Salud",healthRoot,"heart-pulse"]];
    for(const [label,root,icon] of roots){
      const b=action(categories,label,icon,()=>{if(label==="Salud")return this.openHealthDashboard();this.libraryRoot=root;this.libraryFolder=root;this.exploreRefresh();},"dp-library-tile");
      b.setAttribute("aria-pressed",String(this.libraryRoot===root));
    }
    if(!this.libraryRoot)return;
    const category=roots.find(x=>x[1]===this.libraryRoot);
    if(!category){this.libraryRoot=null;return;}
    let folderPath=this.libraryFolder||this.libraryRoot;
    if(folderPath!==this.libraryRoot&&!folderPath.startsWith(this.libraryRoot+"/"))folderPath=this.libraryRoot;
    let folder=vault.getAbstractFileByPath(folderPath);
    if(!(folder instanceof TFolder)){folderPath=this.libraryRoot;folder=vault.getAbstractFileByPath(folderPath);}
    this.libraryFolder=folderPath;
    const bar=p.createDiv("dp-row dp-tools");
    const back=action(bar,"Volver","arrow-left",()=>{
      if(folderPath===this.libraryRoot){this.libraryRoot=null;this.libraryFolder=null;}
      else this.libraryFolder=folderPath.slice(0,folderPath.lastIndexOf("/"));
      this.exploreRefresh();
    });
    bar.createSpan({text:category[0]+folderPath.slice(this.libraryRoot.length).replaceAll("/"," / ")});
    if(!(folder instanceof TFolder)){p.createDiv({cls:"dp-muted",text:"La carpeta no existe todavía."});return;}
    const input=p.createEl("input",{attr:{type:"search",placeholder:"Filtrar esta carpeta…","aria-label":"Filtrar carpeta"}});
    const list=p.createDiv();
    const children=directLibraryChildren(folder,this.libraryRoot);
    const draw=()=>{
      list.empty();
      const q=fold(input.value.trim());
      const matches=children.filter(f=>!q||fold(f.name).includes(q));
      for(const f of matches){
        if(f instanceof TFolder){
          const b=action(list,f.name,"folder",()=>{this.libraryFolder=f.path;this.exploreRefresh();},"dp-card dp-folder-row");
          setIcon(b.createSpan({cls:"dp-folder-chevron"}),"chevron-right");
        }else{
          const b=button(list,f.basename,null,()=>this.libraryNote(f),"dp-card");
        }
      }
      if(!matches.length)list.createDiv({cls:"dp-muted",text:"No hay elementos que coincidan."});
    };
    input.oninput=draw;
    draw();
  }
  exploreRefresh() {
    this.resetMain();
    this.explore(this.main.createDiv("dp-page"));
  }
  // Control internal links before the native renderer can open another workspace leaf.
  bindPreviewLinks(el, source) {
    el.addEventListener("click", (event) => {
      const link = event.target?.closest?.("a.internal-link");
      if (!link || !el.contains(link)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const target = link.getAttribute("data-href") || link.getAttribute("href") || "";
      const path = target.split("#")[0];
      const dest = path ? this.app.metadataCache.getFirstLinkpathDest(path, source.path) : source;
      if (!dest) {
        new Notice("La nota vinculada no existe: " + target);
        return;
      }
      if (dest.extension !== "md") {
        Promise.resolve(this.app.workspace.openLinkText(target, source.path, false))
          .catch(e => new Notice(e.message || String(e)));
        return;
      }
      if (this.followingLink) return;
      this.followingLink = true;
      Promise.resolve(this.libraryNote(dest, () => this.libraryNote(source))).catch(e => new Notice(e.message || String(e)))
        .finally(() => { this.followingLink = false; });
    }, true);
  }
  async libraryNote(file, back = () => this.exploreRefresh()) {
    if(!this.leaveDraft())return;
    this.resetMain();
    const p=this.main.createDiv("dp-page");
    const id=this.viewId;
    const bar=p.createDiv("dp-row dp-tools");
    action(bar,"Volver","arrow-left",back);
    action(bar,"Abrir nota original","file-text",()=>this.app.workspace.getLeaf(true).openFile(file));
    p.createEl("h2",{text:file.basename});
    p.createDiv({cls:"dp-muted",text:file.path});
    const raw=await this.app.vault.read(file);
    if(id!==this.viewId)return;
    this.preview=new Component();
    this.preview.load();
    const rendered=p.createDiv("markdown-rendered dp-prose");
    this.bindPreviewLinks(rendered,file);
    await MarkdownRenderer.render(this.app,body(raw),rendered,file.path,this.preview);
    if(id!==this.viewId)return;
    p.createEl("h3",{text:"Menciones en el diario"});
    const rows=await this.loadRows();
    if(id!==this.viewId)return;
    const hits=linkedEntries(rows,file.path,(link,source)=>this.app.metadataCache.getFirstLinkpathDest(link,source)?.path);
    if(!hits.length)p.createDiv({cls:"dp-muted",text:"Todavía no hay menciones vinculadas."});
    const list=p.createDiv();
    let limit=40;
    const draw=()=>{
      list.empty();
      for(const {r,e} of hits.slice(0,limit)){
        const b=button(list,r.date+(e.time?" · "+e.time:""),null,()=>this.read(r),"dp-card");
        b.createSpan({cls:"dp-excerpt",text:e.text.trim().slice(0,300)});
      }
      if(hits.length>limit)action(list,"Mostrar más",null,()=>{limit+=40;draw();},"dp-link");
    };
    draw();
  }
  cards(p, rows, q = "") {
    for (const r of rows) {
      const hit = q ? searchDay(r, q, this.whole) : null;
      const b = p.createEl("button", {
        cls: "dp-card",
        attr: { type: "button" },
      });
      const sub = hit?.p.time || hit?.p.label;
      b.createSpan({
        cls: "dp-date",
        text: (r.date ? shortDate(r.date) : r.file.basename) + (sub ? "  ·  " + sub : ""),
      });
      if (!r.file.path.startsWith(this.plugin.folder()+"/")) b.createSpan({cls:"dp-muted",text:r.file.parent?.path || r.file.path});
      if (titleOf(r) && hit?.p.label !== "Título")
        b.createEl("strong", { text: titleOf(r) });
      const excerpt = b.createSpan({ cls: "dp-excerpt" });
      if (hit) highlight(excerpt, hit.p.text, hit.hits, true);
      else
        excerpt.setText(
          String(r.fm.sumario || body(r.raw).trim() || "Sin texto").slice(
            0,
            170,
          ),
        );
      b.onclick = () => {
        this.restore = { top: this.main.scrollTop, path: r.file.path };
        this.read(r, q, this.whole).catch((e) => new Notice(e.message));
      };
      b.dataset.path = r.file.path;
    }
  }
  historyPage(p) {
    const bar = p.createDiv("dp-row dp-search");
    const input = (this.searchInput = bar.createEl("input", {
      attr: {
        type: "search",
        placeholder: "Buscar en todo el diario…",
        "aria-label": "Buscar en el diario",
        autocomplete: "off",
        enterkeyhint: "search",
        spellcheck: "false",
      },
    }));
    input.value = this.query;
    const filter = button(bar, "Filtros", "sliders-horizontal", () => {
      this.openFilters = !this.openFilters;
      this.main.scrollTop = 0;
      this.buildFilters();
    });
    const caption = filter.createSpan();
    const form = p.createDiv("dp-filters");
    const status = p.createDiv({
      cls: "dp-muted dp-status",
      attr: { role: "status", "aria-live": "polite" },
    });
    const results = p.createDiv();
    const update = () => {
      this.main.scrollTop = 0;
      this.limit = 40;
      this.restore = null;
      this.refreshResults();
    };
    this.buildFilters = () => {
      form.empty();
      form.hidden = !this.openFilters;
      const count = ["from", "to", "tag", "mood", "category", "whole"].filter(
        (k) => this[k],
      ).length;
      caption.setText("Filtros" + (count ? " (" + count + ")" : ""));
      filter.setAttribute("aria-expanded", String(!!this.openFilters));
      filter.toggleClass("is-active", !!count);
      if (!this.openFilters) return;
      for (const [k, label] of [
        ["from", "Desde"],
        ["to", "Hasta"],
      ]) {
        const i = form
          .createEl("label", { text: label })
          .createEl("input", { attr: { type: "date" } });
        i.value = this[k];
        i.onchange = () => {
          this[k] = i.value;
          this.buildFilters();
          update();
        };
      }
      for (const [key, label, values] of [
        ["mood", "Ánimo", (this.searchRows || this.rows).map(mood)],
        ["tag", "Etiqueta", (this.searchRows || this.rows).flatMap((r) => arr(r.fm.tags))],
        [
          "category",
          "Categoría",
          (this.searchRows || this.rows).map((r) => String(r.fm.categoria || r.fm.category || "")),
        ],
      ]) {
        const s = form.createEl("label", { text: label }).createEl("select");
        s.createEl("option", { text: "Cualquiera", value: "" });
        for (const v of [
          ...new Set([...values, this[key]].filter(Boolean)),
        ].sort())
          s.createEl("option", { text: v, value: v });
        s.value = this[key];
        s.onchange = () => {
          this[key] = s.value;
          this.buildFilters();
          update();
        };
      }
      const l = form.createEl("label", { cls: "dp-check" }),
        check = l.createEl("input", { attr: { type: "checkbox" } });
      check.checked = !!this.whole;
      l.createSpan({ text: "Palabra completa" });
      check.onchange = () => {
        this.whole = check.checked;
        this.buildFilters();
        update();
      };
      action(
        form,
        "Quitar filtros",
        null,
        () => {
          this.from = this.to = this.tag = this.category = this.mood = "";
          this.whole = false;
          this.buildFilters();
          update();
        },
        "dp-link",
      );
    };
    this.refreshResults = () => {
      const q = fold(this.query.trim());
      const rows = (this.searchRows || this.rows).filter(
        (r) =>
          (!this.from || r.date >= this.from) &&
          (!this.to || r.date <= this.to) &&
          (!this.mood || mood(r) === this.mood) &&
          (!this.tag || arr(r.fm.tags).includes(this.tag)) &&
          (!this.category ||
            String(r.fm.categoria || r.fm.category || "") === this.category) &&
          (!q ||
            indexFor(r).some((p) => findStart(p.key, q, this.whole) !== -1)),
      );
      results.empty();
      status.setText(
        this.from && this.to && this.from > this.to
          ? "Revisá el orden de las fechas."
          : rows.length
            ? rows.length + (rows.length === 1 ? " resultado" : " resultados")
            : "Sin resultados. Probá otro término o revisá los filtros.",
      );
      this.cards(results, rows.slice(0, this.limit), q);
      if (rows.length > this.limit)
        action(results, "Mostrar más", null, () => {
          this.limit += 40;
          this.refreshResults();
        });
    };
    input.oninput = () => {
      this.query = input.value;
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(update, 100);
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        clearTimeout(this.searchTimer);
        update();
        input.blur();
      }
    };
    this.buildFilters();
    this.refreshResults();
    if (this.restore) {
      const { path, top } = this.restore;
      this.restore = null;
      Array.from(results.querySelectorAll(".dp-card"))
        .find((b) => b.dataset.path === path)
        ?.focus({ preventScroll: true });
      this.main.scrollTop = top;
    }
    this.refreshSearch();
  }
  async read(r, q = "", whole = false) {
    const id = this.viewId;
    const raw = await this.app.vault.read(r.file);
    if (this.viewId !== id) return;
    if (raw !== r.raw) {
      r.raw = raw;
      r.index = null;
      r.fm = this.app.metadataCache.getFileCache(r.file)?.frontmatter || {};
    }
    this.resetMain();
    const p = this.main.createDiv("dp-page");
    const bar = p.createDiv("dp-row dp-tools");
    bar.toggleClass("dp-hits", !!q);
    action(bar, "Volver", "arrow-left", () => this.render());
    if (q) button(bar, "Leer día", "book-open", () => this.read(r));
    if (!q)
      button(bar, "Abrir nota original", "file-text", () =>
        this.app.workspace.getLeaf(true).openFile(r.file),
      );
    p.createEl("h2", { text: r.date ? labelDate(r.date) : r.file.basename });
    if (titleOf(r) && !(q && matches(titleOf(r), q, whole).length))
      p.createEl("h3", { text: titleOf(r) });
    const meta = [
      mood(r),
      energy(r) ? "Energía " + energy(r) + "/5" : "",
      arr(r.fm.tags)
        .map((t) => "#" + t)
        .join(" "),
    ].filter(Boolean);
    if (!q && meta.length)
      p.createDiv({ cls: "dp-muted", text: meta.join("  ·  ") });
    if (!q) {
      const nav=p.createDiv("dp-reading-nav");
      const older=r.date && this.rows.find(x=>x.date<r.date);
      const newer=r.date && [...this.rows].reverse().find(x=>x.date>r.date);
      const prev=action(nav,"Día anterior","chevron-left",()=>this.read(older));
      const next=action(nav,"Día siguiente","chevron-right",()=>this.read(newer));
      prev.disabled=!older;next.disabled=!newer;
      this.preview = new Component();
      this.preview.load();
      const rendered = p.createDiv("markdown-rendered dp-prose");
      this.bindPreviewLinks(rendered,r.file);
      await MarkdownRenderer.render(
        this.app,
        body(raw),
        rendered,
        r.file.path,
        this.preview,
      );
      return;
    }
    // Vista de coincidencias en texto plano para que incluso la sintaxis Markdown se pueda encontrar.
    const controls = bar,
      marks = [];
    let pos = 0;
    const move = (n) => {
      if (!marks.length) return;
      marks[pos].removeClass("is-current");
      pos = (n + marks.length) % marks.length;
      const el = marks[pos];
      el.addClass("is-current");
      status.setText(pos + 1 + " de " + marks.length);
      const main = this.main,
        rect = main.getBoundingClientRect();
      main.scrollTop +=
        el.getBoundingClientRect().top -
        rect.top -
        Math.max(controls.offsetHeight + 12, rect.height * 0.42);
    };
    const prev = button(controls, "Coincidencia anterior", "chevron-up", () =>
      move(pos - 1),
    );
    const status = controls.createSpan({ attr: { role: "status" } });
    const next = button(
      controls,
      "Coincidencia siguiente",
      "chevron-down",
      () => move(pos + 1),
    );
    for (const part of indexFor(r)) {
      const hits = matches(part.text, q, whole);
      if (part.label && !hits.length) continue;
      const row = p.createDiv("dp-entry");
      if (part.time || part.label)
        row.createSpan({ cls: "dp-time", text: part.time || part.label });
      const el = row.createDiv("dp-prose dp-plain");
      for (const mark of highlight(el, part.text, hits)) marks.push(mark);
    }
    prev.disabled = next.disabled = marks.length < 2;
    if (marks.length) move(0);
    else status.setText("Ya no está en la nota");
  }
  calendar(p) {
    p.addClass("dp-wide");
    const layout = p.createDiv("dp-columns"),
      left = layout.createDiv(),
      right = layout.createDiv();
    left.addClass("dp-tile");
    right.addClass("dp-tile");
    const header = left.createDiv("dp-month");
    const shift = (n) => {
      this.month = monthShift(this.month, n);
      const { rows, start } = monthRecords(this.rows, this.month);
      this.day = today().startsWith(start.slice(0, 7))
        ? today()
        : rows[0]?.date || start;
      this.render();
    };
    button(header, "Mes anterior", "chevron-left", () => shift(-1));
    header.createEl("strong", {
      text: fmtDate(this.month, { month: "long", year: "numeric" }),
    });
    button(header, "Mes siguiente", "chevron-right", () => shift(1));
    const grid = left.createDiv("dp-calendar");
    for (const x of ["L", "M", "X", "J", "V", "S", "D"])
      grid.createDiv({ text: x, cls: "dp-muted" });
    const start = new Date(this.month + "T00:00:00Z");
    for (let i = 0; i < (start.getUTCDay() + 6) % 7; i++) grid.createDiv();
    const recorded = new Set(this.rows.map((r) => r.date));
    const now = today(),
      end = monthShift(this.month, 1);
    for (let d = this.month; d < end; d = dateShift(d, 1)) {
      const b = button(
        grid,
        labelDate(d) + (recorded.has(d) ? ", con texto" : ""),
        null,
        () => {
          this.day = d;
          this.render();
        },
        recorded.has(d) ? "dp-recorded" : "",
      );
      b.setText(String(Number(d.slice(-2))));
      if (d === now) b.setAttribute("aria-current", "date");
      b.setAttribute("aria-pressed", String(d === this.day));
    }
    const footer = left.createDiv("dp-row");
    footer.createSpan({ cls: "dp-muted", text: "━ Con texto" });
    action(
      footer,
      "Ir a hoy",
      null,
      () => {
        this.day = today();
        this.month = this.day.slice(0, 7) + "-01";
        this.render();
      },
      "dp-link",
    );
    right.createEl("h2", { text: labelDate(this.day) });
    action(
      right,
      "Agregar al " + fmtDate(this.day, { day: "numeric", month: "short" }),
      "plus",
      () => this.compose(this.day),
      "dp-primary",
    );
    const rows = this.rows.filter((r) => r.date === this.day);
    if (!rows.length)
      right.createEl("p", {
        cls: "dp-muted",
        text: "Todavía no escribiste ese día.",
      });
    for (const r of rows) {
      if (titleOf(r)) right.createEl("h3", { text: titleOf(r) });
      for (const e of pieces(r)) {
        const row = right.createDiv("dp-entry");
        if (e.time) row.createSpan({ cls: "dp-time", text: e.time });
        row.createDiv({ cls: "dp-prose dp-plain", text: e.text.trim() });
      }
      action(
        right,
        "Leer el día completo",
        "book-open",
        () => this.read(r),
        "dp-link",
      );
    }
  }
  summary(p) {
    p.addClass("dp-tile");
    p.createEl("h2", { text: "Resumen" });
    const all = new Set(this.rows.map((r) => r.date)).size;
    p.createDiv({
      cls: "dp-muted",
      text:
        all +
        (all === 1 ? " día registrado en total" : " días registrados en total"),
    });
    const month = this.summaryMonth || today().slice(0, 7) + "-01";
    const { rows, start, end } = monthRecords(this.rows, month);
    const change = (n) => {
      this.summaryMonth = monthShift(month, n);
      this.render();
    };
    const bar = p.createDiv("dp-month");
    button(bar, "Mes anterior", "chevron-left", () => change(-1));
    bar.createEl("strong", {
      text: fmtDate(start, { month: "long", year: "numeric" }),
    });
    button(bar, "Mes siguiente", "chevron-right", () => change(1));
    const { days, moods, energies } = reportData(rows, start, end);
    const counts = new Map();
    for (const r of rows)
      counts.set(r.date, (counts.get(r.date) || 0) + pieces(r).length);
    const total = Array.from(counts.values()).reduce((a, b) => a + b, 0);
    p.createEl("h3", {
      text:
        days +
        (days === 1 ? " día" : " días") +
        "  ·  " +
        total +
        (total === 1 ? " anotación" : " anotaciones"),
    });
    const activity = p.createDiv("dp-activity");
    for (let d = start; d <= end; d = dateShift(d, 1)) {
      const n = counts.get(d) || 0;
      const b = button(
        activity,
        labelDate(d) + ", " + n + " anotaciones",
        null,
        () => {
          this.day = d;
          this.month = start;
          this.go("Calendario");
        },
      );
      b.setText(String(Number(d.slice(-2))));
      b.dataset.level = String(Math.min(3, n));
    }
    p.createEl("p", {
      cls: "dp-muted",
      text: "Más intensidad indica más anotaciones. Elegí un día para leerlo.",
    });
    const meterIn = (parent, name, value, max, detail) => {
      const row = parent.createDiv("dp-meter");
      row.createSpan({ text: name });
      const track = row.createDiv();
      track.createDiv().style.width = (100 * value) / max + "%";
      row.createSpan({ text: detail });
    };
    if (moods.length) {
      p.createEl("h3", { text: "Ánimo" });
      for (const [name, n] of moods)
        meterIn(p, name, n, rows.length, String(n));
    }
    if (energies.length) {
      const avg = energies.reduce((s, r) => s + r.value, 0) / energies.length;
      p.createEl("h3", { text: "Energía media" });
      meterIn(
        p,
        energies.length + (energies.length === 1 ? " registro" : " registros"),
        avg,
        5,
        avg.toFixed(1).replace(".", ",") + "/5",
      );
    }
    const months = new Map();
    for (const r of this.rows) {
      const key = r.date.slice(0, 7);
      if (!months.has(key)) months.set(key, new Set());
      months.get(key).add(r.date);
    }
    if (months.size) {
      const history = p.createEl("details");
      history.createEl("summary", { text: "Frecuencia por mes" });
      for (const [key, dates] of months) {
        const d = key + "-01";
        const label = fmtDate(d, { month: "short", year: "numeric" });
        meterIn(
          history,
          label,
          dates.size,
          Number(dateShift(monthShift(d, 1), -1).slice(-2)),
          dates.size + " d",
        );
      }
    }
    action(
      p,
      "Recopilar y exportar",
      "download",
      () => this.report(),
      "dp-link",
    );
  }
  report() {
    if (!this.leaveDraft()) return;
    this.resetMain();
    const p = this.main.createDiv("dp-page");
    button(p, "Volver", "arrow-left", () => this.render());
    p.createEl("h3", { text: "Recopilación del diario" });
    const form = p.createDiv("dp-filters");
    const kind = form.createEl("select", { attr: { "aria-label": "Período" } });
    for (const k of ["Semana", "Mes", "Año", "Personalizado"])
      kind.createEl("option", { text: k, value: k });
    const from = form.createEl("input", {
        attr: { type: "date", "aria-label": "Desde" },
      }),
      to = form.createEl("input", {
        attr: { type: "date", "aria-label": "Hasta" },
      });
    const setPeriod = () => {
      if (kind.value !== "Personalizado") {
        [from.value, to.value] = period(kind.value, today());
      }
    };
    kind.onchange = setPeriod;
    setPeriod();
    const selection = p.createDiv("dp-selection");
    const preview = p.createDiv();
    const picked = new Set();
    const refresh = () => {
      selection.empty();
      preview.empty();
      picked.clear();
      if (
        !validDate(from.value) ||
        !validDate(to.value) ||
        from.value > to.value
      )
        return;
      for (const r of this.rows.filter(
        (r) => r.date >= from.value && r.date <= to.value,
      )) {
        picked.add(r.file.path);
        const l = selection.createEl("label");
        const c = l.createEl("input", { attr: { type: "checkbox" } });
        c.checked = true;
        l.createSpan({
          text: r.date + " · " + String(r.fm.titulo || r.fm.title || "Entrada"),
        });
        c.onchange = () => {
          if (c.checked) picked.add(r.file.path);
          else picked.delete(r.file.path);
          preview.empty();
        };
      }
    };
    const reset = () => {
      kind.value = "Personalizado";
      refresh();
    };
    from.onchange = reset;
    to.onchange = reset;
    kind.onchange = () => {
      setPeriod();
      refresh();
    };
    refresh();
    button(p, "Vista previa", null, () => {
      preview.empty();
      const rows = this.rows.filter((r) => picked.has(r.file.path));
      const report = reportFiles(rows, from.value, to.value);
      preview.createEl("pre", {
        text: report.markdown,
        cls: "dp-report-preview",
      });
      for (const ext of ["md", "html"])
        button(preview, "Guardar " + ext.toUpperCase(), null, async () => {
          const fresh = await Promise.all(
            rows.map(async (r) => ({
              ...r,
              raw: await this.app.vault.read(r.file),
            })),
          );
          if (fresh.some((r, i) => r.raw !== rows[i].raw))
            throw Error(
              "Hay notas modificadas. Volvé a abrir el diario y generá una nueva vista previa.",
            );
          const path = await this.plugin.saveReport(
            from.value,
            to.value,
            ext,
            ext === "md" ? report.markdown : report.html,
          );
          new Notice("Guardado: " + path);
        });
    });
  }
  async edit(r) {
    if (!this.leaveDraft()) return;
    const id = this.viewId;
    const original = await this.app.vault.read(r.file);
    if (id !== this.viewId) return;
    const content = body(original);
    const prefix = original.slice(0, original.length - content.length);
    this.resetMain();
    const p = this.main.createDiv("dp-page dp-edit-full");
    p.createEl("h3", { text: "Editar · " + (r.date ? labelDate(r.date) : r.file.basename) });
    const area = p.createEl("textarea", {
      attr: { rows: "14", "aria-label": "Contenido Markdown" },
    });
    area.value = content;
    this.editorLayout(area);
    const w = area.ownerDocument.defaultView;
    let frame = 0;
    const fit = () => {
      area.style.height = "0px";
      const border = area.offsetHeight - area.clientHeight;
      area.style.height = Math.ceil(area.scrollHeight + border) + "px";
    };
    const scheduleFit = () => {
      if (frame) w.cancelAnimationFrame(frame);
      frame = w.requestAnimationFrame(() => { frame = 0; fit(); });
    };
    let width = -1;
    const observer = new w.ResizeObserver(() => {
      if (p.clientWidth !== width) { width = p.clientWidth; scheduleFit(); }
    });
    observer.observe(p);
    this.editorCleanup = () => { observer.disconnect(); if (frame) w.cancelAnimationFrame(frame); };
    area.oninput = () => {
      this.dirty = area.value !== content;
      fit();
    };
    scheduleFit();
    area.ownerDocument.fonts?.ready.then(() => { if (area.isConnected) scheduleFit(); });
    const actions = p.createDiv("dp-actions");
    button(actions, "Guardar cambios", null, async () => {
      if (this.saving) return;
      if (!area.value.trim() && content.trim())
        throw Error("No se permite vaciar una nota desde este editor.");
      if (!window.confirm("¿Guardar los cambios en la nota existente?")) return;
      this.saving = true;
      try {
        await this.app.vault.process(r.file, (raw) => {
          if (raw !== original)
            throw Error(
              "La nota cambió desde que la abriste. No se sobrescribió.",
            );
          return prefix + area.value;
        });
        this.dirty = false;
        await this.reload();
      } finally {
        this.saving = false;
      }
    });
    button(actions, "Cancelar", null, () => {
      if (this.leaveDraft()) this.render();
    });
  }
  async compose(date) {
    if (!this.leaveDraft()) return;
    if (!validDate(date)) throw Error("Fecha no válida.");
    const root = this.plugin.folder();
    const files = this.app.vault
      .getMarkdownFiles()
      .filter((f) => f.path.startsWith(root + "/") && f.basename === date);
    if (files.length > 1)
      throw Error(
        "Hay más de un archivo para ese día. Revisalos antes de escribir.",
      );
    const host = this.main;
    const id = this.viewId;
    this.saving = true;
    let previous;
    try {
      previous = files.length ? await this.app.vault.read(files[0]) : null;
    } finally {
      this.saving = false;
    }
    if (this.main !== host || id !== this.viewId) return;
    this.resetMain();
    const p = this.main.createDiv("dp-page");
    p.addClass("dp-writing");
    p.createEl("h3",{text:labelDate(date)});
    const status=p.createDiv({cls:"dp-muted"});
    const key="dp-draft:"+this.app.vault.getName()+":"+root+":"+date;
    let storage,draft={};
    try{storage=p.ownerDocument.defaultView.localStorage;draft=JSON.parse(storage.getItem(key)||"{}")||{};}catch(e){status.setText("Borrador no disponible");}
    if (previous !== null) {
      const history = p.createEl("details", { cls: "dp-compose-history" });
      history.createEl("summary", {
        text: "Ver lo escrito antes (" + pieces({ raw: previous }).length + ")",
      });
      history.createEl("div", {
        text: body(previous).trim() || "Todavía no hay texto.",
        cls: "dp-compose-previous",
      });
    }
    const time = p
      .createEl("label", { cls: "dp-hour", text: "Hora" })
      .createEl("input", { attr: { type: "time", "aria-label": "Hora" } });
    time.value = draft.time || clock();
    const area = p.createEl("textarea", {
      attr: {
        placeholder: "Escribí lo que quieras recordar…",
        "aria-label": "Texto del diario",
        rows: "12",
      },
    });
    this.editorLayout(area);
    const fields = {};
    area.oninput = () => {
      this.dirty = !!area.value || Object.values(fields).some((f) => !!f.value);
    };
    if (previous === null) {
      const more = p.createEl("details");
      more.createEl("summary", {
        text: "Campos opcionales (solo al crear el día)",
      });
      for (const [key, label] of [
        ["titulo", "Título"],
        ["estado_animo", "Estado de ánimo"],
        ["energia", "Energía (1–5)"],
        ["tags", "Etiquetas separadas por coma"],
      ]) {
        const l = more.createEl("label", { text: label });
        fields[key] = l.createEl("input", {
          attr: {
            type: key === "energia" ? "number" : "text",
            ...(key === "energia" ? { min: "1", max: "5", step: "1" } : {}),
          },
        });
        fields[key].oninput = () => {
          this.dirty =
            !!area.value || Object.values(fields).some((f) => !!f.value);
        };
      }
    }
    area.value=typeof draft.text==="string"?draft.text:"";
    for(const [k,v] of Object.entries(fields))v.value=draft.fields?.[k]||"";
    const tools=p.createDiv("dp-writing-tools");
    const count=tools.createSpan({cls:"dp-muted"});
    const persist=()=>{
      this.dirty=!!area.value||Object.values(fields).some(f=>!!f.value);
      count.setText((area.value.trim()?area.value.trim().split(/\s+/).length:0)+" palabras");
      try{
        if(this.dirty)storage.setItem(key,JSON.stringify({text:area.value,time:time.value,fields:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]))}));
        else storage.removeItem(key);
        status.setText(this.dirty?"Borrador guardado en este dispositivo":"Sin borrador");
      }catch(e){status.setText("No se pudo guardar el borrador");}
    };
    area.oninput=persist;time.onchange=persist;
    for(const v of Object.values(fields))v.oninput=persist;
    action(tools,"Dictar","mic",()=>{area.focus();new Notice("Usá el micrófono del teclado o el dictado del sistema.");});
    let locating=false;
    action(tools,"Ubicación","map-pin",()=>{
      if(locating)return;
      const geo=p.ownerDocument.defaultView.navigator.geolocation;
      if(!geo){new Notice("Geolocalización no disponible en Obsidian.");return;}
      locating=true;
      new Notice("Solicitando ubicación…");
      const fail=e=>{locating=false;if(p.isConnected)new Notice(e.code===1?"Permiso de ubicación denegado o no disponible en Obsidian.":e.code===3?"Tiempo de espera agotado.":"No se pudo obtener la ubicación.");};
      try{
        geo.getCurrentPosition(pos=>{
          locating=false;
          if(!p.isConnected || this.saving)return;
          const {latitude,longitude,accuracy}=pos.coords;
          if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180){new Notice("Coordenadas no válidas.");return;}
          const line="📍 "+latitude.toFixed(5)+", "+longitude.toFixed(5)+(Number.isFinite(accuracy)?" (precisión aprox. "+Math.round(accuracy)+" m)":"");
          area.value+=(area.value.trim()?"\n\n":"")+line+"\n";
          persist();
          new Notice("Ubicación añadida al borrador.");
        },fail,{enableHighAccuracy:true,timeout:20000,maximumAge:0});
      }catch(e){locating=false;new Notice("No se pudo solicitar la ubicación.");}
    });
    const picker=tools.createEl("input",{attr:{type:"file",accept:"image/jpeg,image/png,image/webp,image/gif"}});
    picker.hidden=true;
    action(tools,"Foto","image-plus",()=>picker.click());
    picker.onchange=async()=>{
      const file=picker.files?.[0];if(!file)return;
      const ext=({"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif"})[file.type];
      if(!ext||file.size>20971520){new Notice("Elegí una imagen de hasta 20 MB.");return;}
      this.saving=true;
      try{
        const folder=root+"/Adjuntos";await this.plugin.ensureFolder(folder);
        const path=folder+"/"+date+"-"+Date.now()+"-"+Math.random().toString(36).slice(2,8)+"."+ext;
        await this.app.vault.createBinary(path,await file.arrayBuffer());
        area.value+=(area.value?"\n\n":"")+"![["+path+"]]\n";persist();
      }catch(e){new Notice(e.message)}finally{this.saving=false;picker.value="";}
    };
    persist();
    let busy = false;
    const actions = p.createDiv("dp-actions");
    const save = button(actions, "Guardar anotación", null, async () => {
      if (busy) return;
      if (!area.value.trim()) throw Error("Escribí algo antes de guardar.");
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time.value))
        throw Error("Hora no válida.");
      const values = Object.fromEntries(
        Object.entries(fields).map(([k, v]) => [k, v.value.trim()]),
      );
      if (values.energia && !/^[1-5]$/.test(values.energia))
        throw Error("La energía debe estar entre 1 y 5.");
      busy = true;
      this.saving = true;
      save.disabled = true;
      try {
        await this.plugin.append(date, time.value, area.value, values);
        try{storage.removeItem(key)}catch(e){new Notice("No se pudo limpiar el borrador local");}
        this.dirty = false;
        new Notice("Entrada guardada");
        this.section = date === today() ? "Hoy" : "Calendario";
        this.day = date;
        this.month = date.slice(0, 7) + "-01";
        await this.reload();
      } finally {
        busy = false;
        this.saving = false;
        save.disabled = false;
      }
    });
    button(actions, "Salir", null, () => {if(this.saving)return;persist();this.dirty=false;this.render();});
  }
}
class DiarySettings extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    this.containerEl.empty();
    const plugin=this.plugin,a=plugin.agenda;
    new Setting(this.containerEl).setName("Google Calendar").setDesc("Solo este dispositivo · acceso de lectura").addToggle(t=>t.setValue(a.enabled).onChange(v=>{plugin.setAgenda({enabled:v});this.display();}));
    if(a.enabled){
      new Setting(this.containerEl).setName("Dirección secreta iCal").setDesc("No se guarda en la bóveda.").addText(t=>{
        t.inputEl.type="password";t.setValue(a.url||"").onChange(v=>plugin.setAgenda({url:v.trim()},false));
      }).addButton(b=>b.setButtonText("X").onClick(()=>{plugin.setAgenda({url:""});this.display();}));
      new Setting(this.containerEl).setName("Probar conexión").setDesc("Versión experimental: las series recurrentes aún no se expanden.").addButton(b=>b.setButtonText("Probar").onClick(async()=>{try{const d=await plugin.loadAgenda(true);new Notice("Conexión correcta: "+d.events.length+" eventos individuales.");}catch{new Notice("No se pudo conectar. Revisá la dirección secreta.");}}));
      for(const [key,label] of [["today","Mostrar agenda de hoy"],["calendar","Mostrar eventos en el calendario"]])new Setting(this.containerEl).setName(label).addToggle(t=>t.setValue(a[key]).onChange(v=>plugin.setAgenda({[key]:v})));
    }
    new Setting(this.containerEl).setName(
      "Diario Personal · v" + this.plugin.manifest.version,
    );
    for (const [key, label] of [
      ["root", "Carpeta raíz"],
      ["subfolder", "Subcarpeta personal"],
    ])
      new Setting(this.containerEl).setName(label).addText((t) =>
        t.setValue(this.plugin.settings[key]).onChange(async (v) => {
          if (!safePart(v)) return;
          this.plugin.settings[key] = normalizePath(v);
          await this.plugin.saveSettings();
        }),
      );
  }
}
module.exports = class DiarioPersonal extends Plugin {
  agendaKey(){return "dp-agenda-local:"+this.app.vault.getName();}
  setAgenda(patch,redraw=true){
    Object.assign(this.agenda,patch);this.agendaCache=null;this.agendaGeneration++;
    try{window.localStorage.setItem(this.agendaKey(),JSON.stringify(this.agenda));}catch{new Notice("No se pudo guardar la configuración local.");}
    if(redraw)for(const leaf of this.app.workspace.getLeavesOfType(VIEW)){const v=leaf.view;if(v.section==="Hoy" && !v.dirty && !v.saving && !v.main?.querySelector(".dp-writing"))v.render();}
  }
  async loadAgenda(force=false){
    if(!this.agenda.enabled)throw Error("Desactivado");
    const url=dpIcalUrl(this.agenda.url||""),generation=this.agendaGeneration;
    if(!force && this.agendaCache && Date.now()-this.agendaCache.at<300000)return this.agendaCache.data;
    if(!force && this.agendaPending?.generation===generation)return this.agendaPending.promise;
    const promise=(async()=>{
      const response=await requestUrl({url,method:"GET",throw:false});
      if(response.status!==200 || response.text.length>15000000)throw Error("Respuesta inválida");
      const data=dpIcalParse(response.text);
      if(generation!==this.agendaGeneration || !this.agenda.enabled)throw Error("Configuración modificada");
      this.agendaCache={at:Date.now(),data};return data;
    })();
    this.agendaPending={generation,promise};
    try{return await promise;}finally{if(this.agendaPending?.promise===promise)this.agendaPending=null;}
  }
  async onload() {
    this.agenda={enabled:false,url:"",today:true,calendar:true};this.agendaGeneration=0;
    try{Object.assign(this.agenda,JSON.parse(window.localStorage.getItem(this.agendaKey())||"{}"));}catch{}
    this.settings = { ...defaults, ...(await this.loadData()) };
    this.registerView(VIEW, (leaf) => new DiaryView(leaf, this));
    this.addRibbonIcon("book-open", "Diario Personal", () => this.openDiary());
    this.addCommand({
      id: "open-diary",
      name: "Abrir diario",
      callback: () => this.openDiary(),
    });
    this.addCommand({
      id: "search-diary",
      name: "Buscar en el diario",
      callback: () => this.openDiary(true),
    });
    this.addSettingTab(new DiarySettings(this.app, this));
  }
  async saveSettings() {
    await this.saveData(this.settings);
  }
  folder() {
    const { root, subfolder } = this.settings;
    if (!safePart(root) || !safePart(subfolder))
      throw Error("Carpetas no válidas.");
    return normalizePath(root + "/" + subfolder);
  }
  async openDiary(search = false) {
    let leaf = this.app.workspace.getLeavesOfType(VIEW)[0];
    if (!leaf) {
      leaf = this.app.workspace.getLeaf(true);
      await leaf.setViewState({ type: VIEW, active: true });
    }
    await this.app.workspace.revealLeaf(leaf);
    if (search) leaf.view.go("Historial", true);
  }
  async ensureFolder(path) {
    let current = "";
    for (const part of path.split("/")) {
      current = current ? current + "/" + part : part;
      const existing = this.app.vault.getAbstractFileByPath(current);
      if (!existing) await this.app.vault.createFolder(current);
      else if (!(existing instanceof TFolder))
        throw Error("La ruta está ocupada por un archivo.");
    }
  }
  async saveReport(from, to, ext, content) {
    if (
      !validDate(from) ||
      !validDate(to) ||
      from > to ||
      !["md", "html"].includes(ext)
    )
      throw Error("Informe no válido.");
    const folder = normalizePath(this.settings.root + "/Informes");
    if (folder === this.folder() || folder.startsWith(this.folder() + "/"))
      throw Error("La carpeta de informes coincide con el diario.");
    await this.ensureFolder(folder);
    const stem = folder + "/Diario-" + from + "-a-" + to;
    for (let i = 0; i < 1000; i++) {
      const path = stem + (i ? "-" + i : "") + "." + ext;
      if (
        this.app.vault.getAbstractFileByPath(path) ||
        (await this.app.vault.adapter.exists(path))
      )
        continue;
      try {
        await this.app.vault.create(path, content);
        return path;
      } catch (e) {
        if (!(await this.app.vault.adapter.exists(path))) throw e;
      }
    }
    throw Error("No se encontró un nombre libre.");
  }
  async append(date, time, text, values) {
    if (!validDate(date)) throw Error("Fecha no válida.");
    const root = this.folder();
    const folder = root + "/" + date.slice(0, 4) + "/" + date.slice(5, 7);
    const path = folder + "/" + date + ".md";
    const matches = this.app.vault
      .getMarkdownFiles()
      .filter((f) => f.path.startsWith(root + "/") && f.basename === date);
    if (matches.length > 1)
      throw Error(
        "Hay más de un archivo para ese día. Revisalos antes de escribir.",
      );
    let file = matches[0] || this.app.vault.getAbstractFileByPath(path);
    const entry = time + " → " + text.trimEnd() + "\n";
    if (file) {
      if (!(file instanceof TFile)) throw Error("La ruta no es una nota.");
      if (Object.values(values).some(Boolean))
        throw Error(
          "El día ya existe; quitá los campos opcionales o editá las propiedades desde Obsidian.",
        );
      await this.app.vault.process(
        file,
        (raw) => raw + (raw.endsWith("\n") ? "\n" : "\n\n") + entry,
      );
      return;
    }
    await this.ensureFolder(folder);
    const fm = {
      categoria: "Diario",
      fecha: date,
      semana: week(date),
      tags: [...new Set(["diario", ...arr(values.tags)])],
      sumario: "",
    };
    if (values.titulo) fm.titulo = values.titulo;
    if (values.estado_animo) fm.estado_animo = values.estado_animo;
    if (values.energia) fm.energia = Number(values.energia);
    await this.app.vault.create(
      path,
      "---\n" + stringifyYaml(fm) + "---\n\n" + entry,
    );
  }
};
