const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");const vm=require("node:vm");const code=fs.readFileSync("main.js","utf8");const base=class{};const ctx={require:()=>({Plugin:base,ItemView:base,PluginSettingTab:base}),module:{exports:{}}};vm.createContext(ctx);vm.runInContext(code+"\nthis.helpers={validDate,week,period,body,reportFiles,reportData,today,energy,libraryPath,linkedEntries};",ctx);const h=ctx.helpers;
test("fechas y semana ISO",()=>{assert.equal(h.validDate("2026-02-30"),false);assert.equal(h.validDate("2024-02-29"),true);assert.equal(h.week("2026-12-27"),52);assert.match(h.today(),/^\d{4}-\d{2}-\d{2}$/);});
test("intervalos",()=>{assert.equal(JSON.stringify(h.period("Semana","2026-12-27")),'["2026-12-21","2026-12-27"]');assert.equal(JSON.stringify(h.period("Mes","2024-02-12")),'["2024-02-01","2024-02-29"]');});
test("YAML preservable",()=>{assert.equal(h.body("---\r\nfecha: 2026-12-27\r\n---\r\ntexto"),"texto");});
test("informe local sin ejecución y sin datos inventados",()=>{const rows=[{date:"2026-12-27",fm:{energia:4,estado_animo:"tranquilo"},raw:"<script>alert(1)</script>"},{date:"2026-12-26",fm:{},raw:"texto"}];const r=h.reportFiles(rows,"2026-12-26","2026-12-27");assert.ok(r.html.includes("&lt;script&gt;"));assert.ok(!r.html.includes("<script>"));assert.ok(r.markdown.includes("4.0/5"));assert.equal(h.reportData(rows,"2026-12-26","2026-12-27").energies.length,1);assert.throws(()=>h.reportFiles(rows,"2026-12-28","2026-12-27"));});

test("vista de escritura conserva contenido previo sin YAML",()=>{const raw="---\nfecha: 2026-12-27\n---\n\n13:47 → Primera entrada\n\n13:48 → Segunda entrada\n";assert.equal(h.body(raw).trim(),"13:47 → Primera entrada\n\n13:48 → Segunda entrada");});

test("explorador limita categorías y excluye adjuntos",()=>{
 assert.equal(h.libraryPath("05_recursos/ideas/Concepto.md","05_recursos"),true);
 assert.equal(h.libraryPath("05_recursos/Adjuntos/a.md","05_recursos"),false);
 assert.equal(h.libraryPath("docs/llm-wiki/a.md","05_recursos"),false);
});
test("menciones resuelven alias y ruta sin confundir homónimos",()=>{
 const rows=[{file:{path:"01_diario/dia.md"},raw:"09:00 → [[proyectos/Nombre|alias]]\n10:00 → [[Nombre]]\n11:00 → ![[proyectos/Nombre]]"}];
 const result=h.linkedEntries(rows,"proyectos/Nombre.md",link=>link==="proyectos/Nombre"?"proyectos/Nombre.md":"otra/Nombre.md");
 assert.equal(result.length,1);assert.equal(result[0].e.time,"09:00");
});

test("wikilink interno interceptado antes de navegación nativa",async()=>{
 const source={path:"01_diario/dia.md",extension:"md"},dest={path:"01_diario/Notas/Concepto.md",extension:"md"};
 const fn=vm.runInContext("DiaryView.prototype.bindPreviewLinks",ctx);
 let handler,opened,prevented=false,stopped=false;
 const view={app:{metadataCache:{getFirstLinkpathDest:(p,s)=>p==="Concepto"&&s===source.path?dest:null}},libraryNote:async f=>{opened=f;}};
 const link={getAttribute:k=>k==="data-href"?"Concepto":null};
 const el={contains:()=>true,addEventListener:(name,cb,capture)=>{assert.equal(name,"click");assert.equal(capture,true);handler=cb;}};
 fn.call(view,el,source);
 handler({target:{closest:()=>link},preventDefault:()=>{prevented=true;},stopImmediatePropagation:()=>{stopped=true;}});
 assert.equal(prevented,true);assert.equal(stopped,true);assert.equal(opened,dest);
});
