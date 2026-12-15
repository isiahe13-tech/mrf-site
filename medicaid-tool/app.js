(() => {
"use strict";
const $ = id => document.getElementById(id);
const money = n => new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(Number(n)||0);
const pct = n => `${Number(n||0).toFixed(0)}%`;
const now = () => new Date().toISOString();
const storeKey = "medicaid-market-intelligence-v2";
const blankStore = {scenarios:[], opportunities:[], stakeholders:[], pilots:[], knowledge:[], briefs:[], pipeline:[]};
let db = loadStore();
let applyingPilotPreset=false;
let currentCalc = null, currentOpportunity = null, currentPilot = "", currentKnowledge = null, currentBrief = "";

function loadStore(){
  try { return {...blankStore, ...JSON.parse(localStorage.getItem(storeKey)||"{}")}; }
  catch { return structuredClone(blankStore); }
}
function persist(){ localStorage.setItem(storeKey, JSON.stringify(db)); renderSaved(); }
function saveItem(type, item){ db[type].unshift({...item,id:crypto.randomUUID?.()||String(Date.now()),savedAt:now()}); persist(); }
function escapeHtml(v=""){return String(v).replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[m]));}
function download(name, text, type="text/plain"){
  const blob=new Blob([text],{type}); const a=document.createElement("a");
  a.href=URL.createObjectURL(blob); a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),500);
}
// Renders a generated report INLINE (never a pop-up — pop-up blockers were eating the reports).
// Print/Save-PDF prints just the report iframe; Download saves the standalone HTML file.
function showReport(html, mountId, filename){
  const mount=$(mountId);
  if(!mount){ download(filename, html, "text/html"); return; }
  mount.innerHTML=`<div class="reportBar"><span class="reportBarLabel">Report ready — live below.</span><button class="primary" data-act="print">Print / Save as PDF</button><button class="ghost" data-act="dl">Download HTML</button></div><iframe class="reportFrame" title="Generated report"></iframe>`;
  const frame=mount.querySelector("iframe");
  frame.srcdoc=html;
  mount.querySelector('[data-act="print"]').addEventListener("click",()=>{ frame.contentWindow.focus(); frame.contentWindow.print(); });
  mount.querySelector('[data-act="dl"]').addEventListener("click",()=>download(filename, html, "text/html"));
  mount.scrollIntoView({behavior:"smooth",block:"nearest"});
}
async function copyText(text){ try{await navigator.clipboard.writeText(text); alert("Copied.");}catch{alert("Copy was blocked. Select the text and copy manually.");}}
function stateOptions(){
  return Object.entries(TOOL_DATA.states).map(([k,v])=>`<option value="${k}">${v.name}</option>`).join("");
}
function cohortOptions(){
  return Object.entries(TOOL_DATA.cohorts).map(([k,v])=>`<option value="${k}">${v.label}</option>`).join("");
}
["matchState","econState","oppState","stakeState","pilotState","screenState","briefState"].forEach(id=>$(id).innerHTML=stateOptions());
["matchCohort","cohort","pilotCohort","briefCohort"].forEach(id=>$(id).innerHTML=cohortOptions());
$("pilotPitch").innerHTML=[...new Set(TOOL_DATA.pilotPresets.filter(p=>p.id!=="custom").map(p=>p.state))].map(st=>`<optgroup label="${TOOL_DATA.states[st]?.name||st}">${TOOL_DATA.pilotPresets.filter(p=>p.state===st&&p.id!=="custom").map(p=>`<option value="${p.id}">${p.label}</option>`).join("")}</optgroup>`).join("")+`<optgroup label="Custom"><option value="custom">Custom configuration</option></optgroup>`;

document.querySelectorAll(".tab").forEach(btn=>btn.addEventListener("click",()=>{
  document.querySelectorAll(".tab,.panel").forEach(x=>x.classList.remove("active"));
  btn.classList.add("active"); $(btn.dataset.panel).classList.add("active");
}));

function statusClass(status){return status==="active"?"activeB":status==="conditional"?"conditional":status==="inactive"?"inactive":"verify";}
function statusLabel(status){return {active:"Active",conditional:"Conditional",inactive:"Not currently funded",verify:"Verify / policy path"}[status]||status;}

function fundingScore(route, cohort, objective){
  const status={active:25,conditional:18,verify:8,inactive:2}[route.status]||0;
  const fit=(route.fits[cohort]||0)*8;
  const speed=route.speed*4;
  const obj=route.objectives.includes(objective)?15:route.objectives.includes("pilot")&&objective==="bridge"?6:0;
  return Math.min(100,status+fit+speed+obj);
}
function renderFunding(){
  const state=$("matchState").value, cohort=$("matchCohort").value, objective=$("matchObjective").value;
  const s=TOOL_DATA.states[state];
  $("stateSummary").innerHTML=`<b>${s.name} market note:</b> ${escapeHtml(s.summary)}`;
  const ranked=s.funding.map(r=>({...r,score:fundingScore(r,cohort,objective)})).sort((a,b)=>b.score-a.score);
  $("fundingMatches").innerHTML=ranked.map((r,i)=>`
    <article class="card fundcard">
      <div class="fundhead"><div><h3><span class="rank">${i+1}</span>${escapeHtml(r.name)}</h3><span class="badge ${statusClass(r.status)}">${statusLabel(r.status)}</span></div><div class="routeScore">${r.score}/100</div></div>
      <p>${escapeHtml(r.description)}</p>
      <p><b>Likely buyer:</b> ${escapeHtml(r.buyer)}</p>
      <p><b>Evidence needed:</b> ${escapeHtml(r.evidence)}</p>
      <div class="callout ${r.status==="inactive"?"danger":"amber"}"><b>Caution:</b> ${escapeHtml(r.caution)}</div>
    </article>`).join("");
  updatePilotFunding();
}
$("runMatch").addEventListener("click",renderFunding);
["matchState","matchCohort","matchObjective"].forEach(id=>$(id).addEventListener("change",renderFunding));

function cohortSavingsProfile(state, cohort){
  const c=TOOL_DATA.states[state].cohorts[cohort];
  const p=TOOL_DATA.cohortSavings[cohort];
  return {annual:c.annualCost, ...p};
}
function resolvedEvidenceBasis(state, cohort, selected, presetId){
  if(selected && selected!=="auto") return selected;
  return presetId ? "pitch" : "planning";
}
function evidenceScenario(state, cohort, scenario, basisSelected, programPmpm, annualOverride, customGross, presetId){
  const basis=resolvedEvidenceBasis(state,cohort,basisSelected,presetId);
  const annual=Number(annualOverride)||TOOL_DATA.states[state].cohorts[cohort].annualCost;

  if(basis==="custom" || scenario==="custom"){
    const gross=Number(customGross)||0;
    return {basis:"custom",grossPmpm:gross,netPmpm:gross-programPmpm,rate:annual?gross*12/annual:0,targetBcr:programPmpm?gross/programPmpm:0,label:"Custom payer-claims assumption",description:"User-entered gross medical reduction.",limitation:"Requires payer claims, evaluation design and approval."};
  }

  if(basis==="pitch"){
    const preset=TOOL_DATA.pilotPresets.find(p=>p.id===presetId);
    if(!preset) return evidenceScenario(state,cohort,scenario,"planning",programPmpm,annual,customGross,null);
    const targetBcr=Number(preset.bcr?.[scenario]??preset.bcr?.base??1);
    const grossPmpm=programPmpm*targetBcr;
    return {
      basis:"pitch",grossPmpm,netPmpm:grossPmpm-programPmpm,rate:annual?grossPmpm*12/annual:0,targetBcr,
      label:`${preset.label} — profitability target`,
      description:`Required performance for this exact pitch design: ${targetBcr.toFixed(2)}x gross benefit per program dollar.`,
      limitation:"Commercial performance target, not a published or guaranteed savings result."
    };
  }

  if(basis==="planning"){
    const model=TOOL_DATA.stateCohortProfitability[state][cohort];
    const targetBcr=Number(model.bcr?.[scenario]??model.bcr?.base??1);
    const grossPmpm=programPmpm*targetBcr;
    return {
      basis:"planning",grossPmpm,netPmpm:grossPmpm-programPmpm,rate:annual?grossPmpm*12/annual:0,targetBcr,
      label:model.label,
      description:`${model.anchor} Required ${scenario} performance: ${targetBcr.toFixed(2)}x gross benefit per program dollar.`,
      limitation:model.limitation
    };
  }

  const e=TOOL_DATA.evidenceBases[basis];
  const published=Number(e.scenarios[scenario]??e.scenarios.base);
  if(e.resultType==="net"){
    const grossPmpm=programPmpm+published;
    return {basis,grossPmpm,netPmpm:published,rate:annual?grossPmpm*12/annual:0,targetBcr:programPmpm?grossPmpm/programPmpm:0,label:e.label,description:e.description,limitation:e.limitation};
  }
  return {basis,grossPmpm:published,netPmpm:published-programPmpm,rate:annual?published*12/annual:0,targetBcr:programPmpm?published/programPmpm:0,label:e.label,description:e.description,limitation:e.limitation};
}
function economicProgramPmpm(){
  const members=+$("pilotMembers").value, weeks=+$("weeks").value, meals=+$("mealsWeek").value, meal=+$("mealCost").value, overhead=+$("programOverhead").value/100;
  const months=weeks/4.345, program=members*weeks*meals*meal*(1+overhead);
  return members&&months?program/(members*months):0;
}
function syncEconomicSavings(){
  const state=$("econState").value, cohort=$("cohort").value, scenario=$("savingsScenario").value;
  const annual=+$("annualCost").value, programPmpm=economicProgramPmpm();
  const result=evidenceScenario(state,cohort,scenario,$("evidenceBasis").value,programPmpm,annual,+$("pmpm").value);
  const editable=result.basis==="custom" || scenario==="custom";
  if(!editable) $("pmpm").value=Math.round(result.grossPmpm);
  $("pmpm").readOnly=!editable;
  $("savingRate").value=(result.rate*100).toFixed(1);
  $("netPmpmDisplay").value=`${money(result.netPmpm)} PMPM`; $("economicTargetBcrDisplay").value=`${result.targetBcr.toFixed(2)}x`;
  $("savingsBasis").innerHTML=`<b>${escapeHtml(result.label)}:</b> ${escapeHtml(result.description)}<br><span class="mini"><b>Selected interpretation:</b> ${money(result.grossPmpm)} gross medical reduction PMPM − ${money(programPmpm)} program PMPM = ${money(result.netPmpm)} net PMPM.<br><b>Limitation:</b> ${escapeHtml(result.limitation)}</span>`;
  return result;
}
function loadEconomicDefaults(){
  const state=$("econState").value, cohort=$("cohort").value;
  const s=TOOL_DATA.states[state], c=s.cohorts[cohort], model=TOOL_DATA.stateCohortProfitability[state][cohort], d=model.design;
  $("affected").value=c.affected; $("annualCost").value=c.annualCost; $("targetRate").value=c.targetRate;
  $("pilotMembers").value=d.members; $("weeks").value=d.weeks; $("mealsWeek").value=d.meals;
  $("mealCost").value=d.mealCost; $("programOverhead").value=d.overhead; $("savingsScenario").value="base";
  $("evidenceBasis").value="auto";
  $("evidenceNote").innerHTML=`<b>Design logic:</b> ${escapeHtml(model.anchor)}<br><b>Source limitation:</b> ${escapeHtml(c.sourceNote)}<br><span class="mini">The automatic model sets a positive return requirement by adjusting service intensity and target BCR by state and cohort. It is not a claim that every enrolled member will generate savings.</span>`;
  syncEconomicSavings(); calculate();
}
function calculate(){
  const state=$("econState").value, cohort=$("cohort").value;
  const affected=+$("affected").value, annual=+$("annualCost").value, target=+$("targetRate").value/100;
  const members=+$("pilotMembers").value, weeks=+$("weeks").value, meals=+$("mealsWeek").value, mealCost=+$("mealCost").value, overhead=+$("programOverhead").value/100;
  const months=weeks/4.345, foodCost=members*weeks*meals*mealCost, program=foodCost*(1+overhead), programPmpm=members&&months?program/(members*months):0;
  const selected=syncEconomicSavings();
  const gross=members*months*selected.grossPmpm, net=members*months*selected.netPmpm;
  const burden=affected*annual, targetBurden=burden*target, roi=program?gross/program:0, netRoi=program?net/program:0;
  $("burdenOut").textContent=money(burden); $("targetOut").textContent=money(targetBurden);
  $("programOut").textContent=money(program); $("grossOut").textContent=money(gross);
  $("netOut").textContent=money(net); $("roiOut").textContent=`${roi.toFixed(2)}x`;
  $("mealPriceOut").textContent=money(mealCost); $("programPmpmOut").textContent=money(programPmpm); $("programPmpmDisplay").value=`${money(programPmpm)} PMPM`;
  const ranges=["low","base","high"].map(k=>{const x=evidenceScenario(state,cohort,k,$("evidenceBasis").value,programPmpm,annual,+$("pmpm").value);return [k,members*months*x.grossPmpm,members*months*x.netPmpm,x];});
  const maxGross=Math.max(...ranges.map(x=>x[1]),1);
  $("scenarioRange").innerHTML=ranges.map(([l,g,n,x])=>`<div class="rangeRow"><b>${l[0].toUpperCase()+l.slice(1)}</b><div class="smallbar"><span style="width:${Math.min(100,g/maxGross*100)}%"></span></div><span>${money(n)} net</span><div class="mini">${money(x.grossPmpm)} gross · ${money(x.netPmpm)} net PMPM</div></div>`).join("");
  $("scenarioRange").innerHTML+=`<div class="callout"><b>Program break-even:</b> ${money(programPmpm)} gross medical reduction PMPM. Under an NC HOP net benchmark, gross reduction equals program PMPM plus the published net result.</div>`;
  currentCalc={type:"Cohort economics",state,cohort,affected,annual,targetRate:+$("targetRate").value,members,weeks,meals,mealCost,overheadPercent:overhead*100,foodCost,program,programPmpm,gross,net,roi,netRoi,pmpm:selected.grossPmpm,netPmpm:selected.netPmpm,scenario:$("savingsScenario").value,evidenceBasis:selected.basis,evidenceLabel:selected.label};
}
$("calculate").addEventListener("click",calculate);
$("saveScenario").addEventListener("click",()=>{calculate();saveItem("scenarios",currentCalc);alert("Scenario saved.");});
["econState","cohort"].forEach(id=>$(id).addEventListener("change",loadEconomicDefaults));
["savingsScenario","evidenceBasis"].forEach(id=>$(id).addEventListener("change",calculate));
$("pmpm").addEventListener("input",()=>{if($("savingsScenario").value==="custom"||$("evidenceBasis").value==="custom") calculate();});
["affected","annualCost","targetRate","pilotMembers","weeks","mealsWeek","mealCost","programOverhead"].forEach(id=>$(id).addEventListener("input",calculate));


function calculateTam(){
  const total=+$("tamTotal").value||0;
  const riskLow=(+$("tamRiskLow").value||0)/100;
  const riskHigh=(+$("tamRiskHigh").value||0)/100;
  const food=(+$("tamFood").value||0)/100;
  const trigger=(+$("tamTrigger").value||0)/100;
  const eligible=(+$("tamEligible").value||0)/100;
  const riskLowCount=Math.round(total*riskLow);
  const riskHighCount=Math.round(total*riskHigh);
  const riskBase=Math.round(total*((riskLow+riskHigh)/2));
  const base=Math.round(riskBase*food*trigger*eligible);
  const low=Math.round(riskLowCount*Math.max(.05,food-.05)*Math.max(.10,trigger-.05)*Math.max(.20,eligible-.10));
  const high=Math.round(riskHighCount*Math.min(.30,food+.05)*Math.min(.40,trigger+.05)*Math.min(.60,eligible+.10));
  window.currentTam={riskLowCount,riskHighCount,base,low,high};
  $("tamResult").innerHTML=`<b>Separate domain estimates:</b> Risk score above 1.00: ${riskLowCount.toLocaleString()}–${riskHighCount.toLocaleString()} members. LOCUS 3+ / SPMI planning range: 40,000–60,000 adults. High-acuity ICF/IID planning ceiling: fewer than 5,000.<br><br><b>Likely MTM proof-cohort funnel:</b> ${low.toLocaleString()} low · <b>${base.toLocaleString()} base</b> · ${high.toLocaleString()} high candidates.<br><span class="mini">The base estimate applies the selected food barrier, recent trigger and clinical/operational eligibility percentages to the midpoint of the risk-score range. It is an interview scenario—not a published Louisiana headcount.</span>`;
}
$("calculateTam").addEventListener("click",calculateTam);
$("useTamEstimate").addEventListener("click",()=>{
  calculateTam();
  $("affected").value=window.currentTam.base;
  $("targetRate").value=100;
  calculate();
});
["tamTotal","tamRiskLow","tamRiskHigh","tamFood","tamTrigger","tamEligible"].forEach(id=>$(id).addEventListener("input",calculateTam));

function renderCohortTable(){
  const rows=Object.entries(TOOL_DATA.cohorts).map(([id,meta])=>{
    const c=TOOL_DATA.states.LA.cohorts[id];
    return `<tr><td><b>${escapeHtml(meta.label)}</b></td><td>${escapeHtml(c.costLogic)}</td><td>${escapeHtml(c.nutritionFit)}</td><td>${escapeHtml(c.buyerQuestion)}</td></tr>`;
  }).join("");
  $("cohortTable").innerHTML=rows;
}

function renderOpportunityQuestions(){
  $("opportunityQuestions").innerHTML=TOOL_DATA.opportunityFactors.map(f=>`
    <div class="questionrow" data-factor="${f.id}">
      <p>${escapeHtml(f.label)} <span class="mini">(${f.weight}% weight)</span></p>
      <div class="options">
        ${[0,1,2,3,4,5].map(n=>`<label><input type="radio" name="opp_${f.id}" value="${n}" ${n===0?"checked":""}>${n}</label>`).join("")}
      </div>
      <div class="mini">0: ${escapeHtml(f.zero)} · 5: ${escapeHtml(f.five)}</div>
    </div>`).join("");
}
function scoreOpportunity(){
  let score=0, lows=[];
  TOOL_DATA.opportunityFactors.forEach(f=>{
    const val=+(document.querySelector(`input[name="opp_${f.id}"]:checked`)?.value||0);
    score+=(val/5)*f.weight; if(val<3) lows.push(f.label);
  });
  score=Math.round(score);
  let band,next;
  if(score<40){band="Research—not qualified";next="Do not propose. Confirm funding route, economic buyer and targetable cohort.";}
  else if(score<65){band="Discovery";next="Multithread the account and close the three lowest-scoring evidence gaps.";}
  else if(score<80){band="Pilot design";next="Build a mutual action plan, pilot protocol and data-sharing path.";}
  else{band="Advance to proposal";next="Validate final economics, procurement and executive approval path.";}
  currentOpportunity={type:"Opportunity score",state:$("oppState").value,account:$("oppAccount").value||"Unnamed account",score,band,lows,next};
  $("opportunityResult").className="";
  $("opportunityResult").innerHTML=`<div class="score">${score}/100</div><div class="scoreband">${band}</div><div class="bar"><span style="width:${score}%"></span></div><p><b>Next best action:</b> ${escapeHtml(next)}</p><p><b>Priority gaps:</b> ${escapeHtml(lows.slice(0,3).join("; ")||"No major low-scoring factors.")}</p>`;
}
$("scoreOpportunity").addEventListener("click",scoreOpportunity);
$("saveOpportunity").addEventListener("click",()=>{scoreOpportunity();saveItem("opportunities",currentOpportunity);alert("Opportunity scorecard saved.");});

let stakeholderData=[];
function companyOptions(state){
  return TOOL_DATA.companies[state].map(c=>`<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
}
function refreshCompanyDropdown(){
  const state=$("stakeState").value;
  $("stakeCompany").innerHTML=companyOptions(state);
  selectCompany();
}
function selectedCompany(){
  const state=$("stakeState").value;
  return TOOL_DATA.companies[state].find(c=>c.id===$("stakeCompany").value)||TOOL_DATA.companies[state][0];
}
function selectCompany(){
  const company=selectedCompany();
  $("stakeAccount").value=company.name;
  $("contactFreshness").innerHTML=`<b>${escapeHtml(company.parent)}</b> · Public parent-company names are context, not assumed local buyers. Verify every local role immediately before outreach. <a href="${escapeHtml(company.accountSource)}" target="_blank" rel="noopener">Open account source</a>${company.hook?`<div class="topgap"><b>Live account intelligence:</b> ${escapeHtml(company.hook)}</div>`:""}`;
  defaultStakeholders();
}
function defaultStakeholders(){
  const company=selectedCompany();
  const publicRows=(company.contacts||[]).map(c=>({...c}));
  const covered=new Set(publicRows.map(c=>c.coversRole).filter(Boolean));
  const localRows=(company.exited?[]:TOOL_DATA.localBuyerRoles.filter(x=>!covered.has(x.role))).map(x=>({
    role:x.role,name:`${company.name} — public person not yet verified`,quality:"Research required",status:"Unknown",influence:x.influence,
    verified:"Not verified",source:company.accountSource,notes:"Company-specific role is pre-mapped. Confirm the current person from the plan site, state directory, press release or a user-verified relationship."
  }));
  stakeholderData=[...publicRows,...localRows];
  renderStakeholders();
}
function renderStakeholders(){
  $("stakeholderRows").innerHTML=stakeholderData.map((s,i)=>`
    <tr data-i="${i}">
      <td><input data-k="role" value="${escapeHtml(s.role)}"></td>
      <td><input data-k="name" value="${escapeHtml(s.name)}" placeholder="Name"></td>
      <td><select data-k="quality">${[...new Set(["Publicly verified","Company-level context","Company-level context — verify","Public plan team","Public plan fact","User-confirmed","Research required",...(s.quality?[s.quality]:[])])].map(v=>`<option ${v===s.quality?"selected":""}>${escapeHtml(v)}</option>`).join("")}</select></td>
      <td><select data-k="status">${["Unknown","Identified","Contacted","Engaged","Champion","Blocker"].map(v=>`<option ${v===s.status?"selected":""}>${v}</option>`).join("")}</select></td>
      <td><select data-k="influence">${[1,2,3,4,5].map(v=>`<option ${v==s.influence?"selected":""}>${v}</option>`).join("")}</select></td>
      <td><input data-k="verified" value="${escapeHtml(s.verified||"Not verified")}"><input data-k="source" value="${escapeHtml(s.source||"")}" placeholder="Source URL"></td>
      <td><textarea data-k="notes">${escapeHtml(s.notes||"")}</textarea></td>
      <td><button class="dangerbtn removeStake" data-i="${i}">×</button></td>
    </tr>`).join("");
  document.querySelectorAll("#stakeholderRows input,#stakeholderRows select,#stakeholderRows textarea").forEach(el=>el.addEventListener("change",e=>{
    const row=e.target.closest("tr"), i=+row.dataset.i, k=e.target.dataset.k;
    stakeholderData[i][k]=k==="influence"?+e.target.value:e.target.value; analyzeStakeholders();
  }));
  document.querySelectorAll(".removeStake").forEach(b=>b.addEventListener("click",()=>{stakeholderData.splice(+b.dataset.i,1);renderStakeholders();}));
  analyzeStakeholders();
}
function analyzeStakeholders(){
  if(!stakeholderData.length){$("stakeholderAnalysis").className="empty";$("stakeholderAnalysis").textContent="Load the company map.";return;}
  const engaged=stakeholderData.filter(s=>["Engaged","Champion"].includes(s.status)).length;
  const champions=stakeholderData.filter(s=>s.status==="Champion").length;
  const blockers=stakeholderData.filter(s=>s.status==="Blocker");
  const unverified=stakeholderData.filter(s=>s.quality==="Research required"||String(s.quality).includes("verify"));
  const critical=stakeholderData.filter(s=>s.influence>=4&&["Unknown","Identified"].includes(s.status));
  $("stakeholderAnalysis").className="";
  $("stakeholderAnalysis").innerHTML=`<div class="answer"><h3>${engaged}/${stakeholderData.length} roles engaged</h3><p><b>Champions:</b> ${champions} · <b>Blockers:</b> ${blockers.length} · <b>Contacts needing verification:</b> ${unverified.length}</p><p><b>Next best action:</b> ${critical.length?`Research and advance ${escapeHtml(critical[0].role)} from ${critical[0].status} to a live discovery conversation.`:"Strengthen the executive sponsor and procurement path."}</p><p><b>Coverage risk:</b> ${critical.slice(0,4).map(s=>escapeHtml(s.role)).join("; ")||"No critical unknowns detected."}</p><div class="callout amber"><b>Credibility rule:</b> A parent-company CEO is context—not the local buying committee. Local names remain “Research required” until sourced or user-confirmed.</div></div>`;
}
$("stakeState").addEventListener("change",refreshCompanyDropdown);
$("stakeCompany").addEventListener("change",selectCompany);
$("loadStakeholders").addEventListener("click",defaultStakeholders);
$("addStakeholder").addEventListener("click",()=>{stakeholderData.push({role:"Additional stakeholder",name:"Research required",quality:"Research required",status:"Unknown",influence:3,verified:"Not verified",source:"",notes:""});renderStakeholders();});
$("saveStakeholders").addEventListener("click",()=>{const company=selectedCompany();saveItem("stakeholders",{type:"Stakeholder map",state:$("stakeState").value,companyId:company.id,account:$("stakeAccount").value||company.name,stakeholders:stakeholderData});alert("Stakeholder map saved.");});

function updatePilotFunding(){
  const state=$("pilotState").value;
  $("pilotFunding").innerHTML=TOOL_DATA.states[state].funding.map(r=>`<option value="${r.id}">${r.name} — ${statusLabel(r.status)}</option>`).join("");
}
function populationBasesForState(state){return TOOL_DATA.populationBases[state]||[];}
function refreshPilotPopulationBases(selectedId){
  const state=$("pilotState").value,bases=populationBasesForState(state);
  $("pilotPopulationBasis").innerHTML=bases.map(b=>`<option value="${b.id}">${escapeHtml(b.label)}</option>`).join("");
  if(selectedId&&bases.some(b=>b.id===selectedId)) $("pilotPopulationBasis").value=selectedId;
  updatePilotPopulationMath();
}
function selectedPilotPopulationBase(){
  return populationBasesForState($("pilotState").value).find(b=>b.id===$("pilotPopulationBasis").value)||populationBasesForState($("pilotState").value)[0];
}
function updatePilotPopulationMath(){
  const b=selectedPilotPopulationBase(); if(!b)return;
  const share=+$('pilotEligibleShare').value||0;
  const candidates=Math.round((+b.count||0)*share/100);
  $("pilotUniverseCount").value=b.count?Number(b.count).toLocaleString():"Payer data required";
  $("pilotCandidatePool").value=b.count?candidates.toLocaleString():"Payer-defined";
  $("pilotPopulationStatus").value=b.status;
}
function pilotInterventionMultiplier(){
  const v=$("pilotIntervention").value;
  return v.startsWith("Medically tailored")?1:v.startsWith("Healthy home")?.9:v.startsWith("Healthy food")?.65:.45;
}
function applyPilotPreset(){
  const p=TOOL_DATA.pilotPresets.find(x=>x.id===$("pilotPitch").value)||TOOL_DATA.pilotPresets[0];
  applyingPilotPreset=true;
  $("pilotState").value=p.state;
  $("pilotCohort").value=p.cohort;
  updatePilotFunding();
  refreshPilotPopulationBases(p.populationBasis);
  $("pilotEligibleShare").value=p.eligibleShare;
  $("pilotSize").value=p.members;
  $("pilotWeeks").value=p.weeks;
  $("pilotMeals").value=p.meals;
  $("pilotIntervention").value=p.intervention;
  $("pilotMealCost").value=Number(p.mealCost).toFixed(2);
  $("pilotOverhead").value=p.overhead;
  $("pilotEvidenceBasis").value=p.evidenceBasis;
  $("pilotSavingsScenario").value=p.scenario;
  $("pilotAnnualCost").value=TOOL_DATA.states[p.state].cohorts[p.cohort].annualCost;
  if([...$("pilotFunding").options].some(o=>o.value===p.funding)) $("pilotFunding").value=p.funding;
  $("pilotGeo").value=p.geo;
  $("pilotTrigger").value=p.trigger;
  $("pilotPitchNote").innerHTML=`<b>${escapeHtml(p.label)}:</b> ${escapeHtml(p.note)}`;
  updatePilotPopulationMath();
  applyingPilotPreset=false;
  syncPilotEconomics();
}
function loadPilotDefaults(){
  const state=$("pilotState").value,cohort=$("pilotCohort").value;
  updatePilotFunding();
  refreshPilotPopulationBases();
  if(applyingPilotPreset)return;
  $("pilotMealCost").value=(TOOL_DATA.states[state].defaultMealCost*pilotInterventionMultiplier()).toFixed(2);
  $("pilotAnnualCost").value=TOOL_DATA.states[state].cohorts[cohort].annualCost;
  $("pilotOverhead").value=2; $("pilotSavingsScenario").value="base"; $("pilotEvidenceBasis").value="auto";
  $("pilotPitchNote").innerHTML='<b>Custom edit:</b> Values were reset for the selected state and cohort. Choose a pitch preset to reload its distinct profitability design.';
  syncPilotEconomics();
}
function pilotEconomics(){
  const state=$("pilotState").value,cohort=$("pilotCohort").value,members=+$("pilotSize").value,weeks=+$("pilotWeeks").value,meals=+$("pilotMeals").value;
  const mealCost=+$("pilotMealCost").value,overhead=+$("pilotOverhead").value/100,months=weeks/4.345,annual=+$("pilotAnnualCost").value,eventCost=+$("pilotEventCost").value;
  const foodCost=members*weeks*meals*mealCost,program=foodCost*(1+overhead),programPmpm=members&&months?program/(members*months):0;
  const selected=evidenceScenario(state,cohort,$("pilotSavingsScenario").value,$("pilotEvidenceBasis").value,programPmpm,annual,+$("pilotPmpm").value,$("pilotPitch").value);
  const gross=members*months*selected.grossPmpm,net=members*months*selected.netPmpm,roi=program?gross/program:0,netRoi=program?net/program:0;
  return {state,cohort,members,weeks,meals,mealCost,overheadPercent:overhead*100,foodCost,months,pmpm:selected.grossPmpm,netPmpm:selected.netPmpm,annual,eventCost,program,programPmpm,gross,net,roi,netRoi,breakEvenPmpm:programPmpm,events:eventCost?program/eventCost:0,impliedRate:selected.rate,evidence:selected};
}
function syncPilotEconomics(){
  const state=$("pilotState").value,cohort=$("pilotCohort").value,scenario=$("pilotSavingsScenario").value,s=TOOL_DATA.states[state],c=s.cohorts[cohort];
  if(!$("pilotMealCost").value) $("pilotMealCost").value=(s.defaultMealCost*pilotInterventionMultiplier()).toFixed(2);
  if(!$("pilotAnnualCost").value) $("pilotAnnualCost").value=c.annualCost;
  updatePilotPopulationMath();
  const e=pilotEconomics(),editable=e.evidence.basis==="custom"||scenario==="custom";
  if(!editable) $("pilotPmpm").value=Math.round(e.evidence.grossPmpm);
  $("pilotPmpm").readOnly=!editable; $("pilotNetPmpmDisplay").value=`${money(e.evidence.netPmpm)} PMPM`; $("pilotTargetBcrDisplay").value=`${e.evidence.targetBcr.toFixed(2)}x`; $("pilotProgramPmpmDisplay").value=`${money(e.programPmpm)} PMPM`;
  $("pilotEconomicsSummary").innerHTML=`<b>${escapeHtml(e.evidence.label)} — ${scenario[0].toUpperCase()+scenario.slice(1)}:</b> ${money(e.programPmpm)} program PMPM × ${e.evidence.targetBcr.toFixed(2)} target BCR = ${money(e.evidence.grossPmpm)} required gross reduction PMPM and ${money(e.evidence.netPmpm)} target net PMPM.<br><b>Pilot:</b> ${money(e.program)} program cost · ${money(e.gross)} required gross medical reduction · ${money(e.net)} target net savings.<br><span class="mini">${escapeHtml(e.evidence.description)} Limitation: ${escapeHtml(e.evidence.limitation)}</span>`;
  const positive=e.net>0;
  $("pilotCaseStatus").className=`callout ${positive?"positivecase":"danger"}`;
  $("pilotCaseStatus").innerHTML=positive?`<b>Positive benchmark case:</b> ${money(e.net)} modeled net savings over the pilot. This is positive because the preset sets a return requirement above break-even. It shows what the pilot must achieve—not what is guaranteed.`:`<b>Negative case:</b> The current custom settings cost more than the selected savings benchmark. Reload a pitch preset or revise the population, service intensity or evidence basis.`;
}

function presetEconomics(p, scenario="base"){
  const months=p.weeks/4.345;
  const foodCost=p.members*p.weeks*p.meals*p.mealCost;
  const program=foodCost*(1+p.overhead/100);
  const programPmpm=program/(p.members*months);
  const bcr=Number(p.bcr?.[scenario]??p.bcr?.base??1);
  const grossPmpm=programPmpm*bcr;
  const netPmpm=grossPmpm-programPmpm;
  const net=netPmpm*p.members*months;
  return {months,program,programPmpm,bcr,grossPmpm,netPmpm,net};
}
function renderPresetComparison(){
  const rows=TOOL_DATA.pilotPresets.filter(p=>p.id!=="custom").map(p=>{
    const e=presetEconomics(p,"base");
    return `<tr>
      <td><b>${escapeHtml(p.label)}</b></td>
      <td>${p.state}</td>
      <td>${p.members.toLocaleString()} / ${p.weeks}</td>
      <td>${p.meals}</td>
      <td>${money(p.mealCost)}</td>
      <td>${money(e.programPmpm)}</td>
      <td>${e.bcr.toFixed(2)}x</td>
      <td>${money(e.grossPmpm)}</td>
      <td>${money(e.netPmpm)}</td>
      <td>${money(e.net)}</td>
    </tr>`;
  }).join("");
  $("presetComparisonRows").innerHTML=rows;
}

function buildPilot(){
  syncPilotEconomics();
  const state=$("pilotState").value, cohort=$("pilotCohort").value;
  const s=TOOL_DATA.states[state], c=s.cohorts[cohort], route=s.funding.find(r=>r.id===$("pilotFunding").value);
  const e=pilotEconomics(), intervention=$("pilotIntervention").value, geo=$("pilotGeo").value||"Regional proof market";
  const ranges=["low","base","high"].map(k=>{const x=evidenceScenario(state,cohort,k,$("pilotEvidenceBasis").value,e.programPmpm,e.annual,+$("pilotPmpm").value,$("pilotPitch").value);const g=e.members*e.months*x.grossPmpm,n=e.members*e.months*x.netPmpm;return {k,pmpm:x.grossPmpm,netPmpm:x.netPmpm,rate:x.rate,gross:g,net:n,roi:e.program?g/e.program:0,netRoi:e.program?n/e.program:0};});
  const profile=e.evidence;
  currentPilot=`MEDICAID NUTRITION PILOT — WORKING DESIGN
Generated: ${new Date().toLocaleString()}

STATE
${s.name}

COMMERCIAL POSITION
Funding route: ${route.name}
Current status: ${statusLabel(route.status)}
Route caution: ${route.caution}
Likely buyer: ${route.buyer}

TARGET POPULATION
Pitch preset: ${(TOOL_DATA.pilotPresets.find(x=>x.id===$("pilotPitch").value)||{}).label||"Custom configuration"}
Cohort: ${TOOL_DATA.cohorts[cohort].label}
Population universe: ${selectedPilotPopulationBase()?.label||"Payer-defined"}
Official / selected universe count: ${selectedPilotPopulationBase()?.count?Number(selectedPilotPopulationBase().count).toLocaleString():"Payer data required"}
Estimated intervention-eligible share: ${$("pilotEligibleShare").value||0}%
Estimated addressable candidate pool: ${$("pilotCandidatePool").value}
Working pilot size: ${e.members} members
Geography: ${geo}
Duration: ${e.weeks} weeks
Intervention: ${intervention}
Service intensity: ${e.meals} units per member per week
Account trigger: ${$("pilotTrigger").value||"To be established in discovery"}
Population source/status: ${selectedPilotPopulationBase()?.source||"Payer data"} — ${selectedPilotPopulationBase()?.status||"Verification required"}

ILLUSTRATIVE ECONOMICS — NOT A SAVINGS GUARANTEE
Annual attributable cost / member: ${money(e.annual)}
Food-service cost / unit: ${money(e.mealCost)}
Illustrative food and delivery cost: ${money(e.foodCost)}
Program-cost benchmark check: approximately ${money(e.program/e.members/e.months)} PMPM versus the published JAMA benchmark of about $350 PMPM
Implementation, clinical and technology allowance: ${pct(e.overheadPercent)}
Total illustrative program cost: ${money(e.program)}
Economic design: ${profile.label}
Target benefit-cost ratio: ${profile.targetBcr.toFixed(2)}x
Required gross medical reduction: ${money(e.pmpm)} PMPM (${pct(e.impliedRate*100)} of annual attributable cost)
Target net savings after program cost: ${money(e.netPmpm)} PMPM
Selected gross modeled medical reduction: ${money(e.gross)}
Selected net modeled savings: ${money(e.net)}
Selected benefit-cost ratio: ${e.roi.toFixed(2)}x
Selected net ROI: ${(e.netRoi*100).toFixed(0)}%
Break-even savings requirement: ${money(e.breakEvenPmpm)} PMPM
Break-even avoided-event equivalent: ${e.events.toFixed(1)} events at ${money(e.eventCost)} each

SCENARIO RANGE
Low: ${money(ranges[0].pmpm)} gross PMPM | ${money(ranges[0].netPmpm)} net PMPM | ${money(ranges[0].net)} pilot net | ${ranges[0].roi.toFixed(2)}x BCR
Base: ${money(ranges[1].pmpm)} gross PMPM | ${money(ranges[1].netPmpm)} net PMPM | ${money(ranges[1].net)} pilot net | ${ranges[1].roi.toFixed(2)}x BCR
High: ${money(ranges[2].pmpm)} gross PMPM | ${money(ranges[2].netPmpm)} net PMPM | ${money(ranges[2].net)} pilot net | ${ranges[2].roi.toFixed(2)}x BCR
Performance-target logic: ${profile.description}
Important limitation: ${profile.limitation}

WORKING ELIGIBILITY
1. Medicaid enrollment and account-specific eligibility confirmed.
2. Target clinical condition and acuity confirmed by the payer/clinical workflow.
3. Documented food-access, preparation or nutrition barrier.
4. Delivery address, storage, contact and consent requirements satisfied.
5. No duplicative service or clinical contraindication.

PARTNER ROLES
Payer/MCO: cohort data, authorization, funding, compliance and outcome evaluation.
Clinical team: eligibility, referral, dietary protocol and escalation.
Community/HRSN partner: barrier intelligence, trusted engagement and warm handoffs.
CookUnity: configuration, onboarding, meals, delivery, service recovery and reporting.

MEASUREMENT PLAN
Operational: referral volume, eligibility pass rate, enrollment conversion, time to first delivery, successful delivery rate, issue resolution and completion.
Engagement/Equity: reach, contact success, member choice, satisfaction, reported barriers and geography.
Clinical: condition-appropriate measures where available and approved.
Utilization/Financial: ED visits, admissions/readmissions, condition-related utilization, total-cost trend, program cost and net savings.
Evaluation: baseline and definitions before launch; comparison method when feasible; attrition and missing-data reporting.

DATA QUALITY GATES
${TOOL_DATA.dataQualityGates.map((x,i)=>`${i+1}. ${x}`).join("\n")}

GO / NO-GO GATES
Feasible: members can be identified, enrolled and served reliably.
Valuable: engagement and outcome signals justify continued investment.
Scalable: funding, economics, delivery and data can expand without rebuilding the model.

OPEN QUESTIONS
- Is this funding route legally and contractually available for this account?
- Who owns the budget and final authorization?
- What procurement, credentialing and data-sharing requirements apply?
- Which outcome threshold triggers renewal or expansion?
- What CookUnity delivery coverage and clinical capabilities are confirmed?
- Which claims period, runout, comparison group and attribution method will be used?
- How will overlapping diabetes, heart-failure and CKD members be de-duplicated?

IMPORTANT
Public burden and savings inputs are starter assumptions. Replace them with payer claims and total program cost before presenting ROI. This is not an approved benefit, contract, clinical protocol or savings guarantee.`;
  $("pilotOutput").textContent=currentPilot;
}
$("buildPilot").addEventListener("click",buildPilot);
// v15.2 — Fit-to-Budget: size the cohort backward from the buyer's wallet
function fitToBudget(){
  const budget=+$("pilotBudget").value||0;
  const weeks=+$("pilotWeeks").value||0, meals=+$("pilotMeals").value||0;
  const cost=+$("pilotMealCost").value||0, oh=(+$("pilotOverhead").value||0)/100;
  const note=$("fitBudgetNote"); note.style.display="block";
  if(budget<=0){ note.className="callout amber"; note.innerHTML="<b>Enter the plan's budget first.</b> Real anchor: a Louisiana plan committed $400,000 to community food this year — discretionary money like that is what version-one pilots run on."; return; }
  if(weeks<=0||meals<=0||cost<=0){ note.className="callout amber"; note.innerHTML="<b>Set weeks, meals/week and cost/meal first</b> (pick a state preset or enter them manually) — then fit."; return; }
  const perMember=weeks*meals*cost*(1+oh);
  const members=Math.floor(budget/perMember);
  if(members<1){ note.className="callout amber"; note.innerHTML=`<b>This budget doesn't cover one member at these settings</b> ($${perMember.toLocaleString(undefined,{maximumFractionDigits:0})}/member for ${weeks} weeks). Shorten the pilot, reduce meals/week, or revisit the price.`; return; }
  $("pilotSize").value=members;
  const total=members*perMember, headroom=budget-total, pct=Math.round(total/budget*100);
  note.className="callout";
  note.innerHTML=`<b>Sized to the wallet:</b> $${budget.toLocaleString()} funds <b>${members.toLocaleString()} members</b> × ${weeks} weeks × ${meals} meals/week ≈ <b>$${total.toLocaleString(undefined,{maximumFractionDigits:0})}</b> (${pct}% of budget; $${headroom.toLocaleString(undefined,{maximumFractionDigits:0})} headroom for outreach/implementation). Buyer line: "You already proved the budget exists — I sized the program to fit inside it." Trade cohort size for duration by changing weeks and re-fitting.`;
  buildPilot();
}
if($("fitBudget")) $("fitBudget").addEventListener("click",fitToBudget);
$("savePilot").addEventListener("click",()=>{buildPilot();const e=pilotEconomics();saveItem("pilots",{type:"Pilot design",state:$("pilotState").value,cohort:$("pilotCohort").value,program:e.program,gross:e.gross,net:e.net,roi:e.roi,text:currentPilot});alert("Pilot saved.");});
$("copyPilot").addEventListener("click",()=>copyText(currentPilot||$("pilotOutput").textContent));
$("downloadPilot").addEventListener("click",()=>download("Medicaid_Pilot_Design.txt",currentPilot||$("pilotOutput").textContent));
if($("onePagerPilot")) $("onePagerPilot").addEventListener("click",buildOnePager);
$("pilotPitch").addEventListener("change",applyPilotPreset);
$("pilotState").addEventListener("change",loadPilotDefaults);
$("pilotCohort").addEventListener("change",loadPilotDefaults);
$("pilotPopulationBasis").addEventListener("change",updatePilotPopulationMath);
$("pilotEligibleShare").addEventListener("input",updatePilotPopulationMath);
["pilotSavingsScenario","pilotEvidenceBasis"].forEach(id=>$(id).addEventListener("change",syncPilotEconomics));
$("pilotIntervention").addEventListener("change",()=>{$("pilotMealCost").value=(TOOL_DATA.states[$("pilotState").value].defaultMealCost*pilotInterventionMultiplier()).toFixed(2);syncPilotEconomics();});
["pilotSize","pilotWeeks","pilotMeals","pilotMealCost","pilotPmpm","pilotAnnualCost","pilotEventCost","pilotOverhead"].forEach(id=>$(id).addEventListener("input",syncPilotEconomics));

function renderHighAcuityScreen(){
  const groups=[...new Set(TOOL_DATA.highAcuityScreen.questions.map(q=>q.domain))];
  $("screenQuestions").innerHTML=groups.map(group=>`
    <div class="screenGroup">
      <h3>${escapeHtml(group)}</h3>
      ${TOOL_DATA.highAcuityScreen.questions.filter(q=>q.domain===group).map(q=>`
        <div class="questionrow screenQuestion" data-question="${q.id}">
          <p>${escapeHtml(q.question)}</p>
          <div class="options">
            <label><input type="radio" name="screen_${q.id}" value="yes">Yes</label>
            <label><input type="radio" name="screen_${q.id}" value="no">No</label>
            <label><input type="radio" name="screen_${q.id}" value="unknown" checked>Unknown</label>
          </div>
          <div class="mini">${escapeHtml(q.proof)}</div>
        </div>`).join("")}
    </div>`).join("");
}
function screenAnswer(id){
  return document.querySelector(`input[name="screen_${id}"]:checked`)?.value||"unknown";
}
function scoreHighAcuityScreen(){
  const qs=TOOL_DATA.highAcuityScreen.questions;
  let total=0,medical=0,barrier=0,fit=0,unknown=0;
  const yes=[],missing=[],no=[];
  const flags={acute:false,clinical:false,barrier:false,delivery:false,consent:false,blocker:false};

  qs.forEach(q=>{
    const answer=screenAnswer(q.id);
    if(answer==="yes"){
      total+=q.points;
      if(q.domain==="Medical urgency") medical+=q.points;
      if(q.domain==="Nutrition / HRSN barrier") barrier+=q.points;
      if(q.domain==="Intervention fit") fit+=q.points;
      if(q.hard) flags[q.hard]=true;
      yes.push(q.question);
    }else if(answer==="unknown"){
      unknown++;
      missing.push(q.question);
    }else{
      no.push(q.question);
    }
  });

  const dietSensitive=screenAnswer("dietSensitive")==="yes";
  const majorBarrier=screenAnswer("cannotPrepare")==="yes" || screenAnswer("foodShortage")==="yes" || screenAnswer("dietUnavailable")==="yes";
  const deliveryReady=screenAnswer("deliveryReady")==="yes";
  const willing=screenAnswer("memberWilling")==="yes";
  const rapidRule=flags.acute && dietSensitive && majorBarrier && deliveryReady && willing;

  let tierKey="low";
  if(unknown>=6) tierKey="incomplete";
  else if(flags.blocker || screenAnswer("deliveryReady")==="no" || screenAnswer("memberWilling")==="no") tierKey="blocked";
  else if(rapidRule || (total>=20 && medical>=8 && barrier>=6 && fit>=5)) tierKey="high";
  else if(total>=13 && medical>=5 && barrier>=3) tierKey="review";
  else if(barrier>=5 && medical<5) tierKey="sdoh";

  const tier=TOOL_DATA.highAcuityScreen.tiers[tierKey];
  const state=$("screenState").value;
  const account=$("screenAccount").value||"Unspecified account";
  const ref=$("screenReference").value||"Unspecified non-PHI reference";
  const notes=$("screenNotes").value.trim();

  const qualifying=yes.length?yes.map(x=>`- ${x}`).join("\n"):"- No qualifying facts confirmed.";
  const unresolved=missing.length?missing.map(x=>`- ${x}`).join("\n"):"- None.";
  const rapidText=rapidRule?"YES — rapid high-priority rule met":"NO — use the full score and clinical review";

  currentKnowledge={
    type:"High-acuity service screen",
    state,account,reference:ref,total,medical,barrier,fit,unknown,tier:tier.label,
    qualifying:yes,missing,notes,rapidRule
  };

  $("screenResult").className="";
  $("screenResult").innerHTML=`
    <div class="answer">
      <div class="score">${Math.max(0,total)}</div>
      <div class="scoreband">${escapeHtml(tier.label)}</div>
      <div class="screenScores">
        <div><span>Medical</span><strong>${medical}</strong></div>
        <div><span>HRSN barrier</span><strong>${barrier}</strong></div>
        <div><span>Service fit</span><strong>${fit}</strong></div>
        <div><span>Unknown</span><strong>${unknown}</strong></div>
      </div>
      <p><b>Rapid rule:</b> ${rapidText}</p>
      <p><b>Suggested service:</b> ${escapeHtml(tier.service)}</p>
      <p><b>Next action:</b> ${escapeHtml(tier.next)}</p>
      <div class="callout amber"><b>Interpretation:</b> This result identifies a likely service-need tier for payer or clinical review. It does not independently authorize Medicaid service.</div>
    </div>`;

  currentKnowledge.text=`HIGH-ACUITY NUTRITION SERVICE-NEED SCREEN
Generated: ${new Date().toLocaleString()}

ACCOUNT
${account}
State: ${TOOL_DATA.states[state].name}
Case reference: ${ref}

RESULT
${tier.label}
Total score: ${Math.max(0,total)}
Medical urgency: ${medical}
Nutrition / HRSN barrier: ${barrier}
Intervention fit: ${fit}
Unknown responses: ${unknown}
Rapid high-priority rule met: ${rapidRule?"Yes":"No"}

SUGGESTED SERVICE
${tier.service}

NEXT ACTION
${tier.next}

QUALIFYING FACTS
${qualifying}

UNRESOLVED QUESTIONS
${unresolved}

ADDITIONAL NOTES
${notes||"- None recorded"}

SAFEGUARDS
${TOOL_DATA.highAcuityScreen.safeguards.map(x=>`- ${x}`).join("\n")}`;

  $("screenSummary").textContent=currentKnowledge.text;
  return currentKnowledge;
}
function resetHighAcuityScreen(){
  TOOL_DATA.highAcuityScreen.questions.forEach(q=>{
    const radio=document.querySelector(`input[name="screen_${q.id}"][value="unknown"]`);
    if(radio) radio.checked=true;
  });
  $("screenReference").value="";
  $("screenNotes").value="";
  $("screenResult").className="empty";
  $("screenResult").textContent="Complete the questions to identify the likely service tier.";
  $("screenSummary").textContent="The referral-ready summary will appear here.";
  currentKnowledge=null;
}
function loadHighAcuityDemo(){
  const answers={
    acute30:"yes",repeatUtil:"yes",dietSensitive:"yes",clinicalInstability:"yes",
    foodShortage:"yes",cannotPrepare:"yes",dietUnavailable:"yes",transportBarrier:"yes",
    transitionRisk:"yes",clinicalReferral:"yes",deliveryReady:"yes",memberWilling:"yes",
    noDuplicate:"yes",deliveryBlocker:"no"
  };
  Object.entries(answers).forEach(([id,value])=>{
    const radio=document.querySelector(`input[name="screen_${id}"][value="${value}"]`);
    if(radio) radio.checked=true;
  });
  $("screenReference").value="High-acuity demonstration case";
  $("screenNotes").value="Demonstration only: recent discharge, repeated acute utilization, prescribed diet and documented inability to shop or prepare appropriate meals.";
  scoreHighAcuityScreen();
}
function useScreenInPilot(){
  const result=scoreHighAcuityScreen();
  const preset={NC:"nc_tailored_complex",LA:"la_high_acuity",NY:"ny_cabs_real",CA:"ca_anthem_real"}[result.state]||"la_high_acuity";
  if([...$("pilotPitch").options].some(o=>o.value===preset)){
    $("pilotPitch").value=preset;
    applyPilotPreset();
  }
  $("pilotTrigger").value=`Service-need screen: ${result.tier}. Medical ${result.medical}; HRSN barrier ${result.barrier}; service fit ${result.fit}. ${result.rapidRule?"Rapid high-priority rule met.":"Requires further qualification."}`;
  document.querySelector('button[data-panel="pilot"]').click();
}
$("scoreScreen").addEventListener("click",scoreHighAcuityScreen);
$("loadDemoScreen").addEventListener("click",loadHighAcuityDemo);
$("resetScreen").addEventListener("click",resetHighAcuityScreen);
$("saveScreen").addEventListener("click",()=>{
  const result=scoreHighAcuityScreen();
  saveItem("knowledge",result);
  alert("Service-need screen saved.");
});
$("copyScreen").addEventListener("click",()=>copyText((currentKnowledge||scoreHighAcuityScreen()).text));
$("useScreenInPilot").addEventListener("click",useScreenInPilot);

function buildBrief(){
  const state=$("briefState").value, cohort=$("briefCohort").value;
  const matches=TOOL_DATA.states[state].funding.map(r=>({...r,score:fundingScore(r,cohort,"pilot")})).sort((a,b)=>b.score-a.score);
  currentBrief=`AE MEDICAID ACCOUNT BRIEF
Generated: ${new Date().toLocaleString()}

ACCOUNT
${$("briefAccount").value||"Unnamed account"}
State: ${TOOL_DATA.states[state].name}
Priority cohort: ${TOOL_DATA.cohorts[cohort].label}

KNOWN / CONFIRMED
${$("briefFacts").value||"- None recorded"}

ASSUMED — MUST VALIDATE
${$("briefAssumptions").value||"- Pilot size, economics, delivery coverage and savings assumptions remain unvalidated."}

OPEN QUESTIONS
${$("briefQuestions").value||"- Funding authority\n- Economic buyer\n- Cohort baseline\n- Procurement\n- Data-sharing and evaluation"}

RELATIONSHIP / TRIGGER
${$("briefTrigger").value||"- No trigger recorded"}

TOP FUNDING ROUTES TO INVESTIGATE
1. ${matches[0].name} (${matches[0].score}/100; ${statusLabel(matches[0].status)})
2. ${matches[1].name} (${matches[1].score}/100; ${statusLabel(matches[1].status)})
3. ${matches[2].name} (${matches[2].score}/100; ${statusLabel(matches[2].status)})

RECOMMENDED NEXT ACTION
Confirm the economic buyer, current funding authority and a claims-defined high-risk cohort before presenting pricing.

DISCOVERY AGENDA
1. Quantify the population and avoidable cost.
2. Confirm service and funding authority.
3. Map clinical referral, authorization and member operations.
4. Agree on data, baseline, evaluation and expansion gates.
5. Establish procurement and mutual action timeline.

GUARDRAIL
This brief separates known facts from assumptions. It is not an approved proposal or savings guarantee.`;
  $("briefOutput").textContent=currentBrief;
}
$("buildBrief").addEventListener("click",buildBrief);
$("saveBrief").addEventListener("click",()=>{buildBrief();saveItem("briefs",{type:"AE brief",state:$("briefState").value,account:$("briefAccount").value||"Unnamed account",text:currentBrief});alert("Brief saved.");});
$("copyBrief").addEventListener("click",()=>copyText(currentBrief||$("briefOutput").textContent));
$("downloadBrief").addEventListener("click",()=>download("Medicaid_AE_Account_Brief.txt",currentBrief||$("briefOutput").textContent));

let currentRfp = "";
/* ===== v14.4 RFP SHREDDER — paste RFP text -> requirement extraction + compliance matrix + response shell ===== */
function shredClassify(t){
  const s=t.toLowerCase();
  if(/(price|pricing|cost proposal|rate|budget|fee schedule|compensation)/.test(s)) return "PRICING";
  if(/(attachment|exhibit|appendix|certification form|\bform\b)/.test(s) && /(complete|completed|submit|include|sign|signed|attach|notariz)/.test(s)) return "FORM";
  if(/(experience|reference|financial statement|audited|insurance|licens|years in business|qualification|past performance)/.test(s)) return "QUALIFICATION";
  return "NARRATIVE";
}
function shredOwner(type,s){
  if(type==="PRICING") return "Finance (sales assembles)";
  if(type==="FORM") return "Legal / Compliance";
  if(type==="QUALIFICATION") return "Ops + Finance";
  if(/(dietitian|clinical|nutrition assessment|medical necessity)/.test(s)) return "Clinical (RD team)";
  if(/(hipaa|privacy|security|phi)/.test(s)) return "Data / Compliance (sales drafts)";
  return "Sales (drafts)";
}
function shredMatchBank(s){
  const low=s.toLowerCase();
  let best=null,score=0;
  (TOOL_DATA.rfpAnswerBank||[]).forEach(b=>{
    const hits=b.keywords.filter(k=>low.includes(k)).length;
    if(hits>score){score=hits;best=b;}
  });
  return best;
}
function shredRfp(){
  const raw=$("shredInput").value.trim();
  if(!raw){ alert("Paste the RFP text first, or load the sample."); return; }
  const lines=raw.split(/\n+/).flatMap(l=>l.split(/(?<=\.)\s+(?=[A-Z0-9])/)).map(x=>x.trim()).filter(x=>x.length>15);
  const reqRe=/\b(shall|must|is required|are required|required to|will provide|responsible for)\b/i;
  const promptRe=/^(?:section\s+\d+[\s\S]{0,40}?)?(?:\d+[\.\)\d]*\s*)?(describe|provide|explain|demonstrate|identify|list|detail|submit|include|attach|complete|state)\b/i;
  const reqs=[],deadlines=[],scoring=[],limits=[];
  const CAP=400; let capped=false;
  lines.forEach(l=>{
    const low=l.toLowerCase();
    if(/(points|weight|evaluation criteria|scored as follows|will be scored)/i.test(l)&&/\d/.test(l)) scoring.push(l);
    if(/(due|deadline|no later than|submitted by|submission date)/i.test(low)&&/\d/.test(l)) deadlines.push(l);
    if(/(not exceed|page limit|maximum of)/.test(low)&&/page/.test(low)) limits.push(l);
    if(reqRe.test(l)||promptRe.test(l)){
      if(reqs.length>=CAP){capped=true;return;}
      const type=shredClassify(l);
      reqs.push({text:l,type,owner:shredOwner(type,low),bank:shredMatchBank(l)});
    }
  });
  const forms=reqs.filter(r=>r.type==="FORM");
  const narr=reqs.filter(r=>r.type==="NARRATIVE"||r.type==="QUALIFICATION");
  const matrixRows=reqs.map((r,i)=>`<tr><td>R-${String(i+1).padStart(3,"0")}</td><td>${escapeHtml(r.text.length>260?r.text.slice(0,260)+"…":r.text)}</td><td><b>${r.type}</b></td><td>${escapeHtml(r.owner)}</td><td>${r.bank?escapeHtml(r.bank.label):"— (write fresh)"}</td><td>☐ Not started</td></tr>`).join("");
  const shellSections=narr.map((r,i)=>{
    const id="R-"+String(reqs.indexOf(r)+1).padStart(3,"0");
    return `<h3>${id} — response draft</h3><div class="req">"${escapeHtml(r.text)}"</div>${r.bank?`<div class="draft"><b>Draft block (${escapeHtml(r.bank.label)}):</b> ${escapeHtml(r.bank.block)}</div>`:`<div class="draft warn"><b>No library match — write fresh.</b> Answer their exact question, in their order, citing sourced facts only.</div>`}`;
  }).join("");
  const html=`<!doctype html><html><head><meta charset="utf-8"><title>RFP Shred — Compliance Matrix + Response Shell</title>
<style>body{font-family:Georgia,'Times New Roman',serif;color:#16212b;max-width:900px;margin:20px auto;padding:0 16px;line-height:1.45;font-size:13.5px}
h1{font-size:19px;margin:0 0 2px;color:#0b3d61}.sub{color:#5b6b7a;font-size:11.5px;margin-bottom:10px}
h2{font-size:13.5px;color:#0b3d61;border-bottom:1.5px solid #0b3d61;padding-bottom:2px;margin:16px 0 6px}
h3{font-size:12.5px;color:#0e7d6f;margin:12px 0 4px}
table{width:100%;border-collapse:collapse;font-size:12px}td,th{padding:5px 7px;border-bottom:1px solid #dfe7ec;text-align:left;vertical-align:top}
th{color:#5b6b7a;font-size:10.5px;text-transform:uppercase}
.tiles{display:flex;gap:10px;margin:10px 0;flex-wrap:wrap}.tile{flex:1;min-width:110px;border:1px solid #dfe7ec;border-radius:8px;padding:8px;text-align:center}
.tile b{display:block;font-size:17px;color:#0e7d6f}.tile span{font-size:10.5px;color:#5b6b7a}
.req{background:#f7fafb;border-left:3px solid #0b3d61;padding:8px 10px;font-size:12.5px;font-style:italic;margin:4px 0}
.draft{background:#f2f8f6;border-left:3px solid #0e7d6f;padding:8px 10px;font-size:12.5px;margin:4px 0 10px}
.draft.warn{background:#fff4e5;border-left-color:#b45309}
.sprint{background:#0d1923;color:#fff;border-radius:8px;padding:10px 14px;font-size:12.5px;margin:10px 0}
.foot{font-size:10px;color:#5b6b7a;margin-top:14px;border-top:1px solid #dfe7ec;padding-top:7px;line-height:1.5}
@media print{body{margin:8px auto}}</style></head><body>
<h1>RFP Shred — Compliance Matrix + Response Shell</h1>
<div class="sub">Generated by the RFP engine · requirement language auto-extracted · EVERY row verified by a human against the actual document before use</div>
<div class="tiles">
<div class="tile"><b>${reqs.length}${capped?"+":""}</b><span>Requirements extracted${capped?" (capped at 400 — shred in sections)":""}</span></div>
<div class="tile"><b>${forms.length}</b><span>Mandatory forms / attachments (miss one = disqualified)</span></div>
<div class="tile"><b>${deadlines.length}</b><span>Deadline lines found</span></div>
<div class="tile"><b>${scoring.length}</b><span>Scoring / evaluation lines</span></div>
</div>
<div class="sprint"><b>The days-not-weeks sprint:</b> Day 0 — shred + verify matrix. Day 1 — every row gets an owner and the mandatory-forms list goes out. Days 2–3 — facts come back. Day 4 — assemble + edit. Day 5 — red-team the draft AGAINST the matrix row by row. Submit at least 24 hours early: portals fail on deadline day.</div>
${deadlines.length?`<h2>Deadlines detected (verify against the document — the minute matters)</h2><table>${deadlines.map(d=>`<tr><td>${escapeHtml(d)}</td></tr>`).join("")}</table>`:""}
${limits.length?`<h2>Page / format limits detected</h2><table>${limits.map(d=>`<tr><td>${escapeHtml(d)}</td></tr>`).join("")}</table>`:""}
${scoring.length?`<h2>Scoring criteria — write to this rubric, allocate effort by the points</h2><table>${scoring.map(s=>`<tr><td>${escapeHtml(s)}</td></tr>`).join("")}</table>`:""}
<h2>Compliance matrix (${reqs.length} rows — this table is the audit trail)</h2>
<table><tr><th>Req #</th><th>Requirement (verbatim, truncated)</th><th>Type</th><th>Suggested owner</th><th>Library match</th><th>Status</th></tr>${matrixRows}</table>
<h2>Response shell — narrative sections with mapped draft blocks</h2>
${shellSections||"<p>No narrative requirements detected — check that requirement sentences were pasted.</p>"}
<div class="foot">DRAFT SCAFFOLD — not a submission. The parser flags requirement-signal language (shall/must/describe/provide…); it can miss requirements phrased another way, so the human read of the full document is mandatory. Every [COMPANY FACT NEEDED] flag is an internal hunt with an owner and a deadline. Every claim in the draft blocks traces to the tool's source registry. Pricing sections are finance sign-offs, never sales drafts.</div>
</body></html>`;
  showReport(html,"shredMount","RFP_Compliance_Matrix_and_Shell.html");
}
function initRfpShredder(){
  if(!$("shredBtn")) return;
  $("shredBtn").addEventListener("click",shredRfp);
  $("shredSample").addEventListener("click",()=>{ $("shredInput").value=TOOL_DATA.rfpSampleText||""; });
}
function initRfp(){
  if(!$("rfpType")) return;
  $("rfpType").innerHTML = TOOL_DATA.rfpTypes.map(t=>`<option value="${t.id}">${escapeHtml(t.label)}</option>`).join("");
  $("rfpState").innerHTML = stateOptions();
  $("rfpCohort").innerHTML = cohortOptions();
  $("rfpCohort").value = "complex";
  $("rfpChecklist").innerHTML = TOOL_DATA.rfpChecklist.map(x=>`<li>${escapeHtml(x)}</li>`).join("");
  if($("rfpPortalRows")) $("rfpPortalRows").innerHTML = (TOOL_DATA.procurementPortals||[]).map(p=>`<tr><td><a class="sourceurl" href="${escapeHtml(p.url)}" target="_blank" rel="noopener">${escapeHtml(p.name)}</a></td><td>${escapeHtml(p.note)}</td></tr>`).join("");
  const typeNote = () => {
    const t = TOOL_DATA.rfpTypes.find(x=>x.id===$("rfpType").value) || TOOL_DATA.rfpTypes[0];
    $("rfpTypeNote").innerHTML = `<b>Know the game:</b> ${escapeHtml(t.note)}`;
  };
  $("rfpType").addEventListener("change", typeNote); typeNote();
  $("rfpLoadPilot").addEventListener("click", () => {
    $("rfpState").value = $("pilotState").value;
    $("rfpCohort").value = $("pilotCohort").value;
    $("rfpMembers").value = $("pilotSize").value;
    $("rfpWeeks").value = $("pilotWeeks").value;
    $("rfpMeals").value = $("pilotMeals").value;
    $("rfpPrice").value = $("pilotMealCost").value;
    alert("Loaded the current Pilot Builder design.");
  });
  $("buildRfp").addEventListener("click", buildRfpDoc);
  $("saveRfp").addEventListener("click", () => { buildRfpDoc(); saveItem("briefs", {type:"RFP draft", state:$("rfpState").value, account:$("rfpEntity").value||"Unnamed opportunity", text:currentRfp}); alert("RFP draft saved."); });
  $("copyRfp").addEventListener("click", () => copyText(currentRfp || $("rfpOutput").textContent));
  $("downloadRfp").addEventListener("click", () => download("RFP_Response_Draft.txt", currentRfp || $("rfpOutput").textContent));
}
function buildRfpDoc(){
  const typeObj = TOOL_DATA.rfpTypes.find(x=>x.id===$("rfpType").value) || TOOL_DATA.rfpTypes[0];
  const state = $("rfpState").value, s = TOOL_DATA.states[state], cohort = $("rfpCohort").value;
  const entity = $("rfpEntity").value || "Unnamed issuing entity";
  const deadline = $("rfpDeadline").value || "Not entered — get this from the RFP cover page";
  const members = +$("rfpMembers").value||0, weeks = +$("rfpWeeks").value||0, meals = +$("rfpMeals").value||0, price = +$("rfpPrice").value||0;
  const months = weeks/4.345, food = members*weeks*meals*price, program = food*1.03;
  const programPmpm = members&&months ? program/(members*months) : 0;
  const pb = (TOOL_DATA.statePlaybook?.states||[]).find(r=>r.state===s.name);
  const diffs = [
    ["rfpD1","Chef-crafted quality as the adherence engine: members eat restaurant-quality meals, adherence drives outcomes, outcomes drive the payer's return."],
    ["rfpD2","Registered-dietitian oversight of every condition menu, aligned to clinical guidelines."],
    ["rfpD3","Cultural relevance across menus (Latin, Caribbean, South Asian, African, kosher, halal) — engagement for the members other programs miss."],
    ["rfpD4","National fresh (never frozen) logistics from regional kitchens; heat-and-eat delivery with insulated packaging."],
    ["rfpD5","Payer-facing reporting on adherence, member satisfaction and cost impact, with agreed attribution methods."],
    ["rfpD6","A community trusted-messenger enrollment layer — the difference between an offered benefit and a used one."]
  ].filter(d=>$(d[0]).checked).map(d=>d[1]);
  const refs = (TOOL_DATA.cookunityPrograms||[]).slice(0,3).map(p=>`- ${p.name} (${p.launched}; ${p.funding}). Documented design: ${p.design}`).join("\n");
  const gates = TOOL_DATA.dataQualityGates.slice(0,6).map((x,i)=>`${i+1}. ${x}`).join("\n");
  const anchors = (TOOL_DATA.mealRateAnchors||[]).slice(0,4).map(a=>`- ${a.program}: ${a.rate} (${a.date})`).join("\n");
  currentRfp = `DRAFT RFP RESPONSE SCAFFOLD — ${typeObj.label.toUpperCase()}
Generated: ${new Date().toLocaleString()}
Opportunity: ${entity}
State: ${s.name} · Priority cohort: ${TOOL_DATA.cohorts[cohort].label}
Response deadline: ${deadline}
STATUS: DRAFT SCAFFOLD — edit every section against the actual RFP document, its evaluation rubric, page limits and mandatory forms before submission.

1. COVER LETTER (skeleton)
[Addressee from the RFP cover page]
CookUnity respectfully submits this response to ${entity}. CookUnity delivers live Medicaid medically-tailored-meal programs in New York (with CABS Health Network under 1115 Social Care Network funding) and California (with Anthem Blue Cross under CalAIM Community Supports), and proposes to bring that live, documented program architecture to this opportunity.
[Signature block / authorized representative]

2. EXECUTIVE SUMMARY
${entity} seeks a partner who can convert a nutrition benefit into measurable medical outcomes. CookUnity's difference is adherence: chef-crafted, culturally relevant, dietitian-governed meals that members actually eat — because a meal benefit nobody eats saves nobody money. We propose a ${members}-member, ${weeks}-week program for the ${TOOL_DATA.cohorts[cohort].label.toLowerCase()} population at ${money(price)} per meal (${meals} meals/week), a total program investment of approximately ${money(program)} (~${money(programPmpm)} PMPM), measured against agreed utilization and cost outcomes.

3. UNDERSTANDING OF THE NEED — ${s.name.toUpperCase()}
${s.summary}
${pb ? "Market timing: " + pb.whyNow : ""}

4. PROPOSED PROGRAM DESIGN
- Population: ${TOOL_DATA.cohorts[cohort].label} — ${TOOL_DATA.states[state].cohorts[cohort].buyerQuestion}
- Scale: ${members} members · Duration: ${weeks} weeks · Intensity: ${meals} medically tailored meals/week (final dosing set with the payer's clinical team)
- Eligibility: payer-defined clinical + food-barrier + delivery-readiness criteria (screener framework available)
- Delivery: weekly fresh delivery, insulated packaging, ~4–7 day refrigerated shelf life, member support and service recovery
- Illustrative economics: ${money(food)} food/delivery + 3% implementation allowance = ${money(program)} total (~${money(programPmpm)} PMPM)

5. EVIDENCE BASE (peer-reviewed and program evidence — cited honestly)
- Berkowitz et al., JAMA Internal Medicine (2019): high-acuity MTM recipients showed a $753 PMPM net total-cost difference after program cost (~$939 in 2026 dollars; observational matched cohort).
- Nature Medicine (June 2026, Massachusetts Medicaid; observational, receipt-based, n=1,866 vs 1,372 comparators): 31% fewer hospitalizations, 20% fewer ED visits, $3,433 lower per-person cost; meal cost ~98% offset by reduced spending.
- North Carolina Healthy Opportunities summative evaluation (June 2026): $164.49 PMPM net Medicaid savings program-wide (all HRSN domains).
- National models (Health Affairs 2025; JAMA Network Open 2022) project multibillion-dollar net savings from MTM coverage at scale.
All figures are presented as published evidence, not guaranteed outcomes for this program.

6. PAST PERFORMANCE / REFERENCES (public anchors)
${refs}

7. IMPLEMENTATION PLAN (first 90 days)
Weeks 1–3: contracting, BAA/data-sharing, eligibility criteria and referral workflow agreed; delivery-area validation.
Weeks 4–6: care-management referral loop live; community enrollment layer engaged; first member cohort onboarded.
Weeks 7–12: full enrollment ramp; weekly operational reporting (delivery success, adherence, issues); first monthly program review.
Day 90: enrollment, engagement and early-utilization readout against the agreed baseline.

8. REPORTING & OUTCOMES MEASUREMENT
${gates}

9. PRICING APPROACH
Proposed: ${money(price)} per meal (${meals}/week × ${weeks} weeks × ${members} members). Published-market context:
${anchors}
CookUnity will discuss an outcomes-based component where the procurement permits — shared risk, not just spend.

10. COMPLIANCE & MEMBER SAFETY
Data handling designed for BAA-covered deployment; no PHI outside authorized workflows; non-duplication-of-benefits verification; delivery-safety and failed-delivery escalation protocols; member consent and choice throughout.

11. WIN THEMES (formula: buyer hot-button + discriminator + proof point — keep 3–4, thread everywhere)
${diffs.map(d=>"- "+d).join("\n")}
${$("rfpThemes").value ? "Account-specific:\n" + $("rfpThemes").value : ""}

12. COMPLIANCE MATRIX STARTER (rebuild from the ACTUAL RFP on day one — every requirement, a section, an owner)
Requirement → Maps to → Owner → Status
- Transmittal/cover letter, signed + binding → Sec. 1 → [name] → [ ]
- All mandatory forms: conflict-of-interest, debarment, non-collusion, addendum acknowledgments → Appendix → [name] → [ ]
- Corporate experience & qualifications → Sec. 6 → [name] → [ ]
- Key personnel + staffing plan → Sec. 7 → [name] → [ ]
- Technical approach (member services / eligibility / delivery / clinical oversight) → Sec. 4 → [name] → [ ]
- Evidence & outcomes → Sec. 5 → [name] → [ ]
- Reporting, data & encounter coding → Sec. 8 → [name] → [ ]
- Pricing (sealed separately if required) → Sec. 9 → [name] → [ ]
- Compliance, PHI & member safety → Sec. 10 → [name] → [ ]
- Financials / solvency / insurance certificates → Appendix → [name] → [ ]
- Format, fonts, page limits, portal mechanics verified → White Glove review → [name] → [ ]

13. BEFORE SUBMISSION (from the readiness checklist)
${TOOL_DATA.rfpChecklist.slice(0,6).map((x,i)=>`${i+1}. ${x}`).join("\n")}`;
  $("rfpOutput").textContent = currentRfp;
}
function renderRegWatch(){
  if(!$("regBaselineRows")) return;
  $("regBaselineRows").innerHTML = (TOOL_DATA.regBaseline||[]).map(b=>`<tr><td>${escapeHtml(b.fact)}</td><td>${escapeHtml(b.why)}</td><td><a class="sourceurl" href="${escapeHtml(b.url)}" target="_blank" rel="noopener">Open source</a></td></tr>`).join("");
  $("regSourcesRows").innerHTML = (TOOL_DATA.regSources||[]).map(x=>`<tr><td><a class="sourceurl" href="${escapeHtml(x.url)}" target="_blank" rel="noopener">${escapeHtml(x.name)}</a></td><td>${escapeHtml(x.what)}</td></tr>`).join("");
  const live = (typeof window!=="undefined" && window.REGWATCH_DATA && Array.isArray(window.REGWATCH_DATA.items)) ? window.REGWATCH_DATA : null;
  if(live && live.items.length){
    $("regwatchStamp").textContent = `Live feed last refreshed ${live.generated} · ${live.items.length} items. Refresh daily with Update_Regulatory_Watch.bat.`;
    $("regFeedRows").innerHTML = live.items.map(i=>`<tr><td>${escapeHtml(i.bucket||"")}</td><td>${escapeHtml(i.date||"")}</td><td><a class="sourceurl" href="${escapeHtml(i.url||"#")}" target="_blank" rel="noopener">${escapeHtml(i.title||"")}</a><div class="mini">${escapeHtml(i.note||"")}</div></td><td>${escapeHtml(i.source||"")}</td></tr>`).join("");
    if(live.errors && live.errors.length) $("regwatchErrors").innerHTML = `<div class="callout amber"><b>Updater warnings:</b> ${live.errors.map(escapeHtml).join(" · ")}</div>`;
  } else {
    const emptyErrs=(typeof window!=="undefined" && window.REGWATCH_DATA && Array.isArray(window.REGWATCH_DATA.errors) && window.REGWATCH_DATA.errors.length) ? window.REGWATCH_DATA.errors : null;
    $("regwatchStamp").textContent = emptyErrs ? `Feed file present but EMPTY — the last update failed on all sources (network?). Restore the .bak backup or re-run Update_Regulatory_Watch.bat on a working connection. First error: ${emptyErrs[0]}` : "Live feed not yet generated on this machine — double-click Update_Regulatory_Watch.bat, then reload.";
    $("regFeedRows").innerHTML = `<tr><td colspan="4" class="mini">No feed file found. The standing policy baseline above is always available.</td></tr>`;
  }
}
const PIPELINE_STAGES = ["Research","Outreach","Discovery","Pilot Design","Proposal / RFP","Won","Parked"];
// Pipeline lives in its OWN storage key so "Clear Saved Data" (which wipes
// the scenario/library store) can never take the working book with it.
const PIPE_KEY = "medicaid-pipeline-v1";
let pipelineData = (() => {
  try {
    const own = JSON.parse(localStorage.getItem(PIPE_KEY) || "null");
    if(Array.isArray(own)) return own;
  } catch {}
  // one-time migration from the old shared store
  const legacy = Array.isArray(db.pipeline) ? db.pipeline : [];
  if(legacy.length) localStorage.setItem(PIPE_KEY, JSON.stringify(legacy));
  return legacy.slice();
})();
function seedPipeline(){
  const have = new Set(pipelineData.map(r=>r.id));
  let added = 0;
  for(const st of Object.keys(TOOL_DATA.companies)){
    for(const c of TOOL_DATA.companies[st]){
      if(c.exited || have.has(c.id)) continue;
      pipelineData.push({id:c.id, account:c.name, state:st, stage:"Research", next:"", nextDate:"", notes:""});
      added++;
    }
  }
  if(added) persistPipeline(false);
  return added;
}
function persistPipeline(rerender=true){ localStorage.setItem(PIPE_KEY, JSON.stringify(pipelineData)); if(rerender) renderPipeline(); }
function renderPipeline(){
  const rows=$("pipelineRows"); if(!rows) return;
  const order = Object.fromEntries(PIPELINE_STAGES.map((s,i)=>[s,i]));
  const list=[...pipelineData].sort((a,b)=>(order[a.stage]??0)-(order[b.stage]??0) || (a.nextDate||"9999").localeCompare(b.nextDate||"9999") || (a.account||"").localeCompare(b.account||""));
  rows.innerHTML=list.map(r=>`<tr data-id="${escapeHtml(r.id)}">
    <td><b>${escapeHtml(r.account)}</b></td>
    <td>${escapeHtml(r.state)}</td>
    <td><select data-k="stage">${PIPELINE_STAGES.map(s=>`<option ${s===r.stage?"selected":""}>${s}</option>`).join("")}</select></td>
    <td><input data-k="next" value="${escapeHtml(r.next)}" placeholder="Next action — never blank"></td>
    <td><input data-k="nextDate" type="date" value="${escapeHtml(r.nextDate)}"></td>
    <td><textarea data-k="notes" placeholder="Discovery notes, champions, blockers...">${escapeHtml(r.notes)}</textarea></td>
  </tr>`).join("");
  rows.querySelectorAll("input,select,textarea").forEach(el=>el.addEventListener("change",e=>{
    const id=e.target.closest("tr").dataset.id, rec=pipelineData.find(x=>x.id===id);
    if(rec){ rec[e.target.dataset.k]=e.target.value; persistPipeline(false); renderPipelineStats(); }
  }));
  renderPipelineStats();
}
function renderPipelineStats(){
  const el=$("pipelineStats"); if(!el) return;
  const total=pipelineData.length;
  const byStage=PIPELINE_STAGES.map(s=>[s,pipelineData.filter(r=>r.stage===s).length]).filter(x=>x[1]>0);
  const active=pipelineData.filter(r=>!["Research","Won","Parked"].includes(r.stage)).length;
  const noNext=pipelineData.filter(r=>!["Won","Parked"].includes(r.stage) && !(r.next||"").trim()).length;
  const d=new Date(), today=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const overdue=pipelineData.filter(r=>r.nextDate && r.nextDate<today && !["Won","Parked"].includes(r.stage)).length;
  el.innerHTML=`<b>${total} accounts</b> · ${byStage.map(([s,n])=>`${s}: ${n}`).join(" · ")}<br><b>In motion:</b> ${active} · <b>Missing a next action:</b> ${noNext} · <b>Overdue:</b> ${overdue}${noNext?` <span class="mini">— close the gaps; an empty next action is a silent park.</span>`:""}`;
  const wrEl=$("pipelineWinRate"), covEl=$("pipelineCoverage");
  if(wrEl && covEl){
    const wr=Math.min(100,Math.max(1,+wrEl.value||20))/100;
    const needed=Math.ceil(1/wr);
    covEl.value=`1÷${Math.round(wr*100)}% = ~${needed} active pursuits per win · in motion: ${active}`;
  }
}
function pipelineCsv(){
  const head=["Account","State","Stage","Next action","By when","Notes"];
  const lines=[head.join(",")].concat(pipelineData.map(r=>[r.account,r.state,r.stage,r.next,r.nextDate,r.notes].map(v=>`"${String(v||"").replace(/"/g,'""')}"`).join(",")));
  download("Medicaid_Pipeline_CRM_Import.csv", lines.join("\n"), "text/csv");
}
function initDealDesk(){
  if(!$("pipelineRows")) return;
  seedPipeline(); renderPipeline();
  $("pipelineReset").addEventListener("click",()=>{const n=seedPipeline(); renderPipeline(); alert(n?`${n} account(s) added.`:"All mapped accounts already present.");});
  $("pipelineCsv").addEventListener("click",pipelineCsv);
  if($("pipelineWinRate")) $("pipelineWinRate").addEventListener("input",renderPipelineStats);
}

const OUTREACH_STATE_OPENERS = {
  LA: "Louisiana plans just absorbed roughly 330,000 reassigned members after UnitedHealthcare's exit — new high-risk members most plans haven't fully stratified yet.",
  NC: "With North Carolina's Healthy Opportunities restart funded, nutrition vendors are about to be selected again — and the evidence bar is higher this round.",
  NY: "With the NYHER waiver's clock running toward March 2027, every Social Care Network program needs renewal-proof evidence generated now.",
  CA: "With CalAIM's meal benefit priced and the first statewide Medi-Cal expansion underway, the question is which plans capture the adherence tier next."
};
function composeOutreach(){
  const state=$("orState").value, accountId=$("orAccount").value, channel=$("orChannel").value;
  const persona=TOOL_DATA.outreachPersonas.find(p=>p.id===$("orPersona").value)||TOOL_DATA.outreachPersonas[0];
  const company=(TOOL_DATA.companies[state]||[]).find(c=>c.id===accountId);
  const opener=OUTREACH_STATE_OPENERS[state]||"";
  const proof="CookUnity already runs live Medicaid meal programs in Brooklyn (1115 Social Care Network) and Sacramento (CalAIM) — and a 12-week, 200-member pilot breaks even at roughly 19 avoided admissions.";
  let out="";
  if(channel==="linote"){
    out=`Hi [First name] — ${opener.split(" — ")[0]}. I work with Medicaid plans on adherence-first medically tailored meals (live programs in Brooklyn + Sacramento). Worth 15 minutes on ${persona.angle.split(" + ")[0]}? — Isiah`;
  } else if(channel==="limsg"){
    out=`Hi [First name],

${opener}

I work with Medicaid plans on medically tailored meals — the adherence-first kind: chef-crafted, culturally relevant food members actually eat, which is where outcomes and ROI actually come from. For someone in your seat that usually means ${persona.angle}.

${proof}

Worth ${persona.ask}? I'll bring the math built on your numbers, not mine.

Isiah`;
  } else {
    out=`Subject: ${company?company.name.split(" — ")[0]:"Your plan"} + avoidable admissions

Hi [First name],

${opener}

I work with Medicaid plans on medically tailored meals — the adherence-first kind: chef-crafted, culturally relevant food members actually eat. Most meal benefits get used by fewer than 8% of eligible members; adherence is where the outcomes and the ROI actually live. For someone in your seat that usually means ${persona.angle}.

${proof}

Worth ${persona.ask}? If the math looks wrong to your actuaries, tell me and I'll fix the assumptions.

Isiah Edwards`;
  }
  const note = channel==="linote" ? `\n\n[${out.length} characters — keep under ~300]` : "";
  $("orOutput").value = out + note;
}
function initSalesKit(){
  if(!$("orState")) return;
  $("orState").innerHTML = stateOptions();
  $("orPersona").innerHTML = TOOL_DATA.outreachPersonas.map(p=>`<option value="${p.id}">${escapeHtml(p.label)}</option>`).join("");
  const fillAccounts = () => {
    const st=$("orState").value;
    $("orAccount").innerHTML = (TOOL_DATA.companies[st]||[]).filter(c=>!c.exited).map(c=>`<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
  };
  $("orState").addEventListener("change", fillAccounts); fillAccounts();
  $("orBuild").addEventListener("click", composeOutreach);
  $("orCopy").addEventListener("click", ()=>copyText($("orOutput").value));
  $("orRules").innerHTML = (TOOL_DATA.outreachRules||[]).map(r=>`<li>${escapeHtml(r)}</li>`).join("");
  $("discoveryBank").innerHTML = Object.entries(TOOL_DATA.discoveryBank||{}).map(([persona,qs])=>`<div class="card"><h4>${escapeHtml(persona)}</h4><ul>${qs.map(q=>`<li>${escapeHtml(q)}</li>`).join("")}</ul></div>`).join("");
  $("objectionRows").innerHTML = (TOOL_DATA.objections||[]).map(o=>`<tr><td><b>${escapeHtml(o.objection)}</b></td><td>${escapeHtml(o.response)}</td></tr>`).join("");
  $("battlecardRows").innerHTML = (TOOL_DATA.battlecards||[]).map(b=>`<tr><td><b>${escapeHtml(b.competitor)}</b></td><td>${escapeHtml(b.strength)}</td><td>${escapeHtml(b.gap)}</td><td>${escapeHtml(b.counter)}</td></tr>`).join("");
}

const AH_MODE_NOTES = {
  ma: "MA Renewal Defense: leads with activation vs. the <8% industry norm and the reorder rate (the adherence proof), closes with the notice-wave activation plan and the member-experience ammunition the plan's Stars team can use.",
  scn: "Medicaid Evidence Pack: waiver-renewal framing — NY's 1115 authority expires March 31, 2027, so the pack converts the program's quarter into renewal-proof evidence: enrollment, completion, loop closure, documented follow-through."
};
function buildHealthReport(){
  const mode=$("ahMode").value;
  const acct=$("ahAccount").value||"Demo Health Plan (DEMO)";
  const period=$("ahPeriod").value||"This quarter";
  const eligible=+$("ahEligible").value||0, act=+$("ahActivated").value||0, reorder=+$("ahReorder").value||0;
  const sat=+$("ahSat").value||0, screened=+$("ahScreened").value||0, pos=+$("ahPositive").value||0;
  const intv=+$("ahIntervened").value||0, refs=+$("ahReferrals").value||0;
  const activatedN=Math.round(eligible*act/100);
  const isMa = mode==="ma";
  const title = isMa ? "Meal Benefit — Renewal Defense Report" : "Nutrition Program — Evidence Pack (Waiver-Renewal Readiness)";
  const frame = isMa
    ? "At renewal, the question is never \"were meals shipped\" — it's \"did members value it, and can you prove follow-through.\" Engagement and adherence are the two numbers institutional food vendors cannot show. This report instruments them."
    : "Programs funded under time-limited authority survive on evidence. With New York's 1115 authority expiring March 31, 2027, the programs that get renewed are the ones that can hand the state and CMS a documented record: who enrolled, who completed, and what happened after every positive screen.";
  const closing = isMa
    ? `"Your meal benefit is used at ${act>0?Math.round(act/8*10)/10:0}x the industry norm, ${intv}% of positive screens got an intervention within 30 days, and members talk about it by name — this is the supplemental benefit to keep."`
    : `"This program can show the state a documented chain from screen to intervention for every member — ${intv}% loop closure inside 30 days — with engagement (${act}% activation, ${reorder}% reorder) no institutional vendor reports. That is what renewal-proof evidence looks like."`;
  const nextTable = isMa
    ? `<tr><td>Notice-wave follow-up: plan-sent, food-first outreach to eligible non-activators (mid-year unused-benefit letters mailed June 30–July 31)</td><td>Raise activation</td></tr>
       <tr><td>Caregiver-proxy enrollment path for members 75+</td><td>Reach the oldest cohort</td></tr>
       <tr><td>Reorder-lapse win-back (idle 3+ weeks)</td><td>Protect the adherence number</td></tr>`
    : `<tr><td>Close evidence gaps: baseline utilization pull + agreed attribution method with the plan/network lead</td><td>Renewal-grade rigor</td></tr>
       <tr><td>Quarterly evidence file to the SCN lead / state contact — enrollment, completion, loop closure</td><td>Continuous renewal case</td></tr>
       <tr><td>Member-story bank (consented, de-identified) for public-comment and legislative moments</td><td>The human record</td></tr>`;
  const html=`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{font-family:Georgia,'Times New Roman',serif;color:#16212b;max-width:760px;margin:22px auto;padding:0 18px;line-height:1.45;font-size:14px}
h1{font-size:20px;margin:0 0 2px;color:#0b3d61}.sub{color:#5b6b7a;font-size:12px;margin-bottom:12px}
h2{font-size:13.5px;color:#0b3d61;border-bottom:1.5px solid #0b3d61;padding-bottom:2px;margin:16px 0 6px}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{padding:5px 8px;border-bottom:1px solid #dfe7ec;text-align:left}
th{color:#5b6b7a;font-size:11px;text-transform:uppercase}
.tiles{display:flex;gap:10px;margin:10px 0;flex-wrap:wrap}.tile{flex:1;min-width:110px;border:1px solid #dfe7ec;border-radius:8px;padding:8px;text-align:center}
.tile b{display:block;font-size:17px;color:#0e7d6f}.tile span{font-size:10.5px;color:#5b6b7a}
.story{background:#f2f8f6;border-left:4px solid #0e7d6f;padding:10px 12px;margin:8px 0;font-size:13px}
.foot{font-size:10.5px;color:#5b6b7a;margin-top:14px;border-top:1px solid #dfe7ec;padding-top:8px}
@media print{body{margin:8px auto}}</style></head><body>
<h1>${escapeHtml(title)}</h1>
<div class="sub">${escapeHtml(acct)} · ${escapeHtml(period)} · Quarterly account-health instrument — demonstration data unless replaced with program data</div>
<div class="story">${frame}</div>
<h2>Engagement — the numbers renewals turn on</h2>
<div class="tiles">
<div class="tile"><b>${eligible.toLocaleString()}</b><span>Eligible members</span></div>
<div class="tile"><b>${act}%</b><span>Activated (${activatedN.toLocaleString()} members) — vs. &lt;8% industry norm (industry/company-reported context)</span></div>
<div class="tile"><b>${reorder}%</b><span>Reorder rate — the adherence proof</span></div>
<div class="tile"><b>${sat}/5</b><span>Member satisfaction</span></div>
</div>
<h2>Documented follow-through (screen → intervention)</h2>
<table>
<tr><th>Measure</th><th>${escapeHtml(period)}</th></tr>
<tr><td>Members screened (housing · food · transportation domains)</td><td>${screened.toLocaleString()}</td></tr>
<tr><td>Positive screens</td><td>${pos}%</td></tr>
<tr><td>Positive food screens receiving the meal intervention ≤ 30 days</td><td><b>${intv}%</b></td></tr>
<tr><td>Non-food flags routed to care management</td><td>${refs.toLocaleString()} referrals</td></tr>
</table>
<h2>Next quarter</h2>
<table><tr><th>Move</th><th>Objective</th></tr>${nextTable}</table>
<h2>The sentence this report earns</h2>
<div class="story">${closing}</div>
<div class="foot">CONCEPT INSTRUMENT — demonstration data unless populated from program systems. Benchmarks: &lt;8% meal-benefit utilization is industry/company-reported context; NC HOP $164 PMPM (summative evaluation) and the March 31, 2027 NYHER expiration are cited public reference points. Production version runs on real program data inside the company's reporting stack.</div>
</body></html>`;
  showReport(html, "ahReportMount", "Account_Health_Report.html");
}
function initAccountHealth(){
  if(!$("ahMode")) return;
  const note=()=>{$("ahModeNote").innerHTML=`<b>Mode:</b> ${AH_MODE_NOTES[$("ahMode").value]}`;};
  $("ahMode").addEventListener("change",note); note();
  $("ahBuild").addEventListener("click",buildHealthReport);
}

function buildOnePager(){
  buildPilot();
  const state=$("pilotState").value, s=TOOL_DATA.states[state], cohort=$("pilotCohort").value;
  const e=pilotEconomics();
  const preset=(TOOL_DATA.pilotPresets.find(x=>x.id===$("pilotPitch").value)||{}).label||"Custom configuration";
  const geo=$("pilotGeo").value||"Regional proof market";
  const today=new Date().toLocaleDateString();
  const html=`<!doctype html><html><head><meta charset="utf-8"><title>Medicaid Nutrition Pilot — One-Pager</title>
<style>body{font-family:Georgia,'Times New Roman',serif;color:#16212b;max-width:720px;margin:24px auto;padding:0 18px;line-height:1.45;font-size:14px}
h1{font-size:21px;margin:0 0 2px;color:#0b3d61}.sub{color:#5b6b7a;font-size:12px;margin-bottom:14px}
h2{font-size:14px;color:#0b3d61;border-bottom:1.5px solid #0b3d61;padding-bottom:2px;margin:16px 0 6px}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{padding:4px 8px;border-bottom:1px solid #dfe7ec;text-align:left}
.stats{display:flex;gap:10px;margin:10px 0}.stat{flex:1;border:1px solid #dfe7ec;border-radius:8px;padding:8px;text-align:center}
.stat b{display:block;font-size:17px;color:#0b3d61}.stat span{font-size:11px;color:#5b6b7a}
.foot{font-size:10.5px;color:#5b6b7a;margin-top:16px;border-top:1px solid #dfe7ec;padding-top:8px}
ul{margin:4px 0 4px 18px;padding:0}li{margin:3px 0}@media print{body{margin:8px auto}}</style></head><body>
<h1>Medicaid Nutrition Pilot — Working Design</h1>
<div class="sub">${escapeHtml(preset)} · ${escapeHtml(s.name)} · Prepared ${today} · Planning document — modeled targets, not guaranteed savings</div>
<h2>The Design</h2>
<table>
<tr><th>Population</th><td>${escapeHtml(TOOL_DATA.cohorts[cohort].label)}</td><th>Geography</th><td>${escapeHtml(geo)}</td></tr>
<tr><th>Members</th><td>${e.members}</td><th>Duration</th><td>${e.weeks} weeks</td></tr>
<tr><th>Intensity</th><td>${e.meals} medically tailored meals/week</td><th>Price basis</th><td>${money(e.mealCost)}/meal (published-market anchor; contracted pricing replaces)</td></tr>
</table>
<div class="stats">
<div class="stat"><b>${money(e.program)}</b><span>Total program investment</span></div>
<div class="stat"><b>${money(e.programPmpm)}</b><span>Program PMPM</span></div>
<div class="stat"><b>${e.evidence.targetBcr.toFixed(2)}x</b><span>Target benefit-cost ratio</span></div>
<div class="stat"><b>${money(e.netPmpm)}</b><span>Target net saving PMPM</span></div>
<div class="stat"><b>${e.events.toFixed(0)}</b><span>Avoided stays to break even (@${money(e.eventCost)})</span></div>
</div>
<h2>Why Meals, Why This Cohort</h2>
<ul>
<li>High-acuity MTM evidence: <b>$753 PMPM</b> net total-cost difference after program cost (JAMA Internal Medicine, matched cohort; ≈$939 in 2026 dollars) — driven by fewer admissions.</li>
<li>Massachusetts Medicaid (Nature Medicine, 2026; observational, receipt-based): <b>31% fewer hospitalizations</b>, 20% fewer ED visits, ~98% of meal cost offset by reduced spending.</li>
<li>North Carolina Healthy Opportunities evaluation (2026): <b>$164 PMPM</b> net Medicaid savings program-wide.</li>
<li>Adherence is the engine: chef-crafted, culturally relevant, dietitian-governed meals members actually eat — a meal benefit nobody eats saves nobody money.</li>
</ul>
<h2>Live, Documented Program Architecture</h2>
<ul>
<li><b>CABS Health Network × CookUnity (Brooklyn):</b> live Medicaid program — ≥500 members, up to 6 months each, NY 1115 Social Care Network funding.</li>
<li><b>Anthem Blue Cross × CookUnity (Sacramento):</b> live Medi-Cal program — weekly MTM delivery up to 90 days under CalAIM Community Supports.</li>
<li>This pilot applies the same architecture with payer-defined eligibility, care-management referral, and agreed outcome measurement.</li>
</ul>
<h2>What We Ask From the Plan</h2>
<ul>
<li>A claims-defined target cohort and baseline; an agreed attribution method before launch.</li>
<li>A named clinical owner for eligibility and referral; data-sharing under BAA.</li>
<li>An outcome threshold that triggers expansion — success should scale automatically.</li>
</ul>
<div class="foot">All savings figures are published evidence or modeled performance targets — not guarantees; payer claims decide results. Internal planning and buyer-education document — external or member-facing use requires marketing/legal claims review. Prepared with the Medicaid Market Intelligence &amp; AE Enablement Engine; every figure traces to a cited public source (registry available on request).</div>
</body></html>`;
  showReport(html, "onePagerMount", "Medicaid_Pilot_OnePager.html");
}

function renderStatePlaybook(){
  const rows=$("playbookRows"), weather=$("playbookWeather"), stamp=$("playbookUpdated");
  if(!rows||!TOOL_DATA.statePlaybook) return;
  const pb=TOOL_DATA.statePlaybook;
  if(stamp) stamp.textContent=`Compiled ${pb.updated} — every cell traces to the Source & Assumption Registry.`;
  if(weather) weather.innerHTML=`<b>Policy weather (read before prioritizing):</b> ${escapeHtml(pb.policyWeather)}`;
  const tierClass=t=>t.startsWith("1")?"activeB":t.startsWith("2")?"conditional":"verify";
  rows.innerHTML=pb.states.map(s=>`<tr>
    <td><b>${escapeHtml(s.state)}</b><div class="topgap"><span class="badge ${tierClass(s.tier)}">${escapeHtml(s.tier)}</span></div></td>
    <td>${escapeHtml(s.mechanism)}</td>
    <td>${escapeHtml(s.rate)}</td>
    <td>${escapeHtml(s.cookunity)}</td>
    <td>${escapeHtml(s.whyNow)}</td>
    <td>${escapeHtml(s.play)}</td>
  </tr>`).join("");
}
function renderCookunityPrograms(){
  const rows=$("cookunityProgramRows"), note=$("cookunityLaNote");
  if(!rows) return;
  const programs=TOOL_DATA.cookunityPrograms||[];
  if(note) note.innerHTML=TOOL_DATA.cookunityLouisianaNote?`<b>Louisiana reality check:</b> ${escapeHtml(TOOL_DATA.cookunityLouisianaNote)}`:"";
  rows.innerHTML=programs.map(p=>`<tr><td><b>${escapeHtml(p.name)}</b><div class="mini">${escapeHtml(p.confidence)}</div></td><td>${escapeHtml(p.launched)}</td><td>${escapeHtml(p.funding)}</td><td>${escapeHtml(p.design)}<div class="mini"><b>Conditions:</b> ${escapeHtml(p.conditions)}</div></td><td class="mini">${escapeHtml(p.notDisclosed)}</td><td><a class="sourceurl" href="${escapeHtml(p.url)}" target="_blank" rel="noopener">Open source</a></td></tr>`).join("");
}
function renderRateAnchors(){
  const el=$("rateAnchors");
  if(!el) return;
  const anchors=TOOL_DATA.mealRateAnchors||[];
  if(!anchors.length){el.style.display="none";return;}
  el.innerHTML=`<b>What real programs pay per meal (published anchors — contracted CookUnity pricing replaces this field):</b><div class="tablewrap"><table><thead><tr><th>Program</th><th>Rate</th><th>As of</th><th>Note</th></tr></thead><tbody>${anchors.map(a=>`<tr><td><a class="sourceurl" href="${escapeHtml(a.url)}" target="_blank" rel="noopener">${escapeHtml(a.program)}</a></td><td><b>${escapeHtml(a.rate)}</b></td><td>${escapeHtml(a.date)}</td><td class="mini">${escapeHtml(a.note)}</td></tr>`).join("")}</tbody></table></div>`;
}
/* ===== v15 Morning Intelligence — renders live-feed data if the nightly engine has run ===== */
function renderV15(){
  const mount=$("v15Brief");
  if(!mount || typeof window.V15_DATA==="undefined") return;
  const d=window.V15_DATA;
  const enr=d.enrollment&&d.enrollment.states?d.enrollment.states:{};
  const stateBlocks=Object.keys(enr).sort().map(st=>`
    <h4 style="margin:10px 0 4px">${escapeHtml(st)} — top comprehensive plans (federal file, ${d.enrollment.dataYear} report year)</h4>
    <div class="tablewrap"><table>
      <thead><tr><th>Plan</th><th>Parent</th><th>Total enrollment</th><th>Duals</th></tr></thead>
      <tbody>${enr[st].map(p=>`<tr><td>${escapeHtml(p.plan)}</td><td>${escapeHtml(p.parent||"—")}</td><td>${p.total.toLocaleString()}</td><td>${p.duals.toLocaleString()}</td></tr>`).join("")}</tbody>
    </table></div>`).join("");
  const bills=(d.bills||[]).map(b=>`<li>${b.changed?"<b style='color:#b45309'>STATUS CHANGED: </b>":""}<b>${escapeHtml(b.bill)}</b> — ${escapeHtml(b.status)}${b.date?` (as of ${escapeHtml(b.date)})`:""}${b.changed&&b.prior?` — was: ${escapeHtml(b.prior)}`:""}</li>`).join("");
  const kff=d.kff&&d.kff.changed
    ?`<b style="color:#b45309">THE KFF WAIVER TRACKER CHANGED since the last run</b> — open it and review (mechanism map may have moved). Checked ${escapeHtml(d.kff.lastChecked||"")}.`
    :`KFF waiver tracker: unchanged as of ${escapeHtml((d.kff&&d.kff.lastChecked)||"—")}.`;
  const errs=(d.errors&&d.errors.length)?`<div class="callout amber"><b>Feed issues last run (reported honestly, never hidden):</b> ${d.errors.map(escapeHtml).join(" · ")}</div>`:"";
  const trg=d.triggers||{};
  const trgRows=(trg.hits||[]).map(h=>`<tr><td><b>${escapeHtml(h.trigger)}</b></td><td><a href="${escapeHtml(h.url)}" target="_blank" rel="noopener">${escapeHtml(h.title)}</a><br><span class="muted" style="font-size:.78rem">${escapeHtml(h.source)} · ${escapeHtml(h.date)} · classifier: ${escapeHtml(h.why)} — click the headline to verify</span></td><td>${escapeHtml(h.move)}</td></tr>`).join("");
  const trgBlock = trg.scanned
    ? (trgRows
        ? `<h4 style="margin:8px 0 4px">Triggers detected in today's feed — the doctrine (Targeting tab) applied to the news automatically</h4>
           <div class="tablewrap"><table><thead><tr><th>Trigger</th><th>Item (with match reason — verify with one click)</th><th>The move</th></tr></thead><tbody>${trgRows}</tbody></table></div>
           ${trg.capped?'<p class="muted">More matches were found than shown (capped at 12) — scan the full feed below.</p>':""}`
        : `<p style="margin:8px 0"><b>Trigger scan:</b> ${trg.scanned} feed items checked against the trigger doctrine — no matches today. (The classifier ran; nothing actionable. Every match, when found, shows its rule and source link.)</p>`)
    : "";
  mount.classList.remove("empty");
  mount.innerHTML=`
    <p class="muted">Generated ${escapeHtml(d.generatedAt||"")}. Sources: the federal managed-care enrollment file (data.medicaid.gov API), GovTrack bill tracking, KFF tracker change-detection — and the trigger classifier, which reads every morning's Reg Watch feed against the trigger-event doctrine from the Targeting tab. Nothing here is generated blind: every claim links to its source.</p>
    ${trgBlock}
    <h4 style="margin:8px 0 4px">Bill watch — the mechanisms being born</h4><ul>${bills||"<li>No bill data last run.</li>"}</ul>
    <p style="margin:8px 0">${kff}</p>
    <p class="muted">Enrollment below is the latest PUBLISHED federal report year — directional TAM (Louisiana note: the ${d.enrollment.dataYear||""} file predates UnitedHealthcare's 4/1/2026 exit).</p>
    ${stateBlocks}
    ${errs}`;
}
function renderSources(){
  $("sourceTable").innerHTML=TOOL_DATA.sources.map(s=>`<tr><td><b>${escapeHtml(s.name)}</b></td><td>${escapeHtml(s.supports)}</td><td>${escapeHtml(s.date)}</td><td>${escapeHtml(s.confidence)}</td><td>${escapeHtml(s.limitation)}</td><td><a class="sourceurl" href="${escapeHtml(s.url)}" target="_blank" rel="noopener">Open source</a></td></tr>`).join("");
}
function summaryText(item){
  if(item.type==="Cohort economics") return `${TOOL_DATA.states[item.state].name} · ${TOOL_DATA.cohorts[item.cohort].label} · ${money(item.net)} modeled net`;
  if(item.type==="Opportunity score") return `${item.account} · ${item.score}/100 · ${item.band}`;
  if(item.type==="Stakeholder map") return `${item.account} · ${item.stakeholders.length} mapped roles`;
  if(item.type==="Pilot design") return `${TOOL_DATA.states[item.state].name} · ${TOOL_DATA.cohorts[item.cohort].label}`;
  if(item.type==="SDOH knowledge card") return `${item.state} · ${item.domain} · ${item.question}`;
  if(item.type==="High-acuity service screen") return `${item.account} · ${item.tier} · score ${item.total}`;
  if(item.type==="AE brief") return `${item.account} · ${TOOL_DATA.states[item.state]?.name||item.state}`;
  return item.type;
}
function removeSaved(category,id){db[category]=db[category].filter(x=>x.id!==id);persist();}
window.removeSaved=removeSaved;
function renderList(items,category){
  if(!items.length)return `<div class="empty">Nothing saved yet.</div>`;
  return items.map(x=>`<div class="saveditem"><h4>${escapeHtml(x.type)}</h4><p>${escapeHtml(summaryText(x))}</p><p class="mini">${new Date(x.savedAt).toLocaleString()}</p><div class="buttons"><button class="dangerbtn" onclick="removeSaved('${category}','${x.id}')">Delete</button></div></div>`).join("");
}
function renderSaved(){
  $("savedScenarios").innerHTML=renderList([...db.scenarios,...db.opportunities].sort((a,b)=>b.savedAt.localeCompare(a.savedAt)),"mixed");
  // mixed delete needs mapping; replace handlers below
  $("savedKnowledge").innerHTML=renderList([...db.stakeholders,...db.pilots,...db.knowledge,...db.briefs].sort((a,b)=>b.savedAt.localeCompare(a.savedAt)),"mixed2");
  document.querySelectorAll("#savedScenarios .dangerbtn").forEach((b,i)=>b.onclick=()=>{
    const all=[...db.scenarios,...db.opportunities].sort((a,b)=>b.savedAt.localeCompare(a.savedAt)); const x=all[i];
    const key=x.type==="Cohort economics"?"scenarios":"opportunities"; removeSaved(key,x.id);
  });
  document.querySelectorAll("#savedKnowledge .dangerbtn").forEach((b,i)=>b.onclick=()=>{
    const all=[...db.stakeholders,...db.pilots,...db.knowledge,...db.briefs].sort((a,b)=>b.savedAt.localeCompare(a.savedAt)); const x=all[i];
    const key=x.type==="Stakeholder map"?"stakeholders":x.type==="Pilot design"?"pilots":(x.type==="SDOH knowledge card"||x.type==="High-acuity service screen")?"knowledge":"briefs"; removeSaved(key,x.id);
  });
}
$("exportData").addEventListener("click",()=>download("Medicaid_Tool_Backup.json",JSON.stringify({...db, pipeline: pipelineData},null,2),"application/json"));
$("importData").addEventListener("change",e=>{
  const file=e.target.files[0]; if(!file)return;
  const reader=new FileReader(); reader.onload=()=>{try{const parsed=JSON.parse(reader.result); const clean={...blankStore}; Object.keys(blankStore).forEach(k=>{ if(Array.isArray(parsed[k])) clean[k]=parsed[k]; }); db=clean; persist(); if(Array.isArray(parsed.pipeline)&&parsed.pipeline.length){ pipelineData=parsed.pipeline; persistPipeline(); renderPipeline(); renderPipelineStats(); } alert("Backup imported.");}catch{alert("Invalid backup file.");}finally{e.target.value="";}};reader.readAsText(file);
});
$("clearData").addEventListener("click",()=>{if(confirm("Delete all saved scenarios, maps, pilots, screens and briefs? (The Pipeline tab is stored separately and is NOT affected.)")){db=structuredClone(blankStore);persist();}});

function applyEvidenceDefaults(){
  ["matchCohort","cohort","pilotCohort","briefCohort"].forEach(id=>{ if($(id) && [...$(id).options].some(o=>o.value==="complex")) $(id).value="complex"; });
}
function init(){
  applyEvidenceDefaults(); renderCohortTable(); renderOpportunityQuestions(); renderHighAcuityScreen(); renderSources(); renderRateAnchors(); renderCookunityPrograms(); renderStatePlaybook(); initRfp(); initRfpShredder(); renderRegWatch(); try{renderV15();}catch(e){} initDealDesk(); initSalesKit(); initAccountHealth();
  refreshCompanyDropdown(); applyPilotPreset(); renderPresetComparison(); loadEconomicDefaults(); renderFunding(); calculateTam(); renderSaved();
}
init();
})();