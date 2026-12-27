const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");const vm=require("node:vm");const code=fs.readFileSync("main.js","utf8");const base=class{};class TestFolder{constructor(path,children=[]){this.path=path;this.name=path.split('/').at(-1);this.children=children;}}class TestFile{constructor(path){this.path=path;this.name=path.split('/').at(-1);this.extension=this.name.split('.').at(-1);}}const ctx={require:()=>({Plugin:base,ItemView:base,PluginSettingTab:base,TFolder:TestFolder,TFile:TestFile}),module:{exports:{}}};vm.createContext(ctx);vm.runInContext(code+"\nthis.helpers={validDate,week,period,body,reportFiles,reportData,today,energy,libraryPath,linkedEntries,healthFolder,directLibraryChildren};",ctx);const h=ctx.helpers;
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

test("explorador conserva la jerarquía y muestra solo hijos directos",()=>{
 const health=new TestFolder("04_areas/salud",[new TestFile("04_areas/salud/consulta.md")]);
 const folder=new TestFolder("04_areas",[new TestFile("04_areas/Referencia.md"),health,new TestFolder("04_areas/fe"),new TestFile("04_areas/a.pdf")]);
 assert.equal(Array.from(h.directLibraryChildren(folder,"04_areas"),x=>x.name).join(","),"fe,salud,Referencia.md");
 assert.equal(h.directLibraryChildren(folder,"04_areas").some(x=>x.name==="consulta.md"),false);
});
test("Salud mantiene ruta anterior hasta que se traslade",()=>{
 const old=new TestFolder("04_areas/salud"),next=new TestFolder("400_salud");
 assert.equal(h.healthFolder({getAbstractFileByPath:p=>p==="04_areas/salud"?old:next}),"04_areas/salud");
 assert.equal(h.healthFolder({getAbstractFileByPath:p=>p==="400_salud"?next:null}),"400_salud");
});

test("Salud abre el dashboard existente de Historia Clínica",async()=>{
 const fn=vm.runInContext("DiaryView.prototype.openHealthDashboard",ctx);
 let calls=[];
 const plugin={activateView:async()=>calls.push("open")};
 const view={leaveDraft:()=>true,app:{plugins:{getPlugin:id=>{assert.equal(id,"historia-clinica");return plugin;}},workspace:{getLeavesOfType:id=>{assert.equal(id,"historia-clinica-view");return [{view:{openSummarySection:tab=>calls.push(tab)}}];}}}};
 await fn.call(view);
 assert.deepEqual(calls,["open","overview"]);
 assert.equal(view.openingHealth,false);
});
test("Salud respeta borradores sin guardar",async()=>{
 const fn=vm.runInContext("DiaryView.prototype.openHealthDashboard",ctx);
 const view={leaveDraft:()=>false};
 await fn.call(view);
 assert.equal(view.openingHealth,undefined);
});
