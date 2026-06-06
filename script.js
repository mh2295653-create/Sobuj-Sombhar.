
/* ---------- V14 Security/UI Upgrade ---------- */
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_KEY = "sobuj_sombhar_login_lock_v14";
const ATTEMPT_KEY = "sobuj_sombhar_login_attempts_v14";
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
let sessionTimer = null;

function getLockUntil(){
  return Number(localStorage.getItem(LOCK_KEY) || 0);
}
function isLocked(){
  return Date.now() < getLockUntil();
}
function registerFailedLogin(){
  const attempts = Number(localStorage.getItem(ATTEMPT_KEY) || 0) + 1;
  localStorage.setItem(ATTEMPT_KEY, String(attempts));
  if(attempts >= MAX_LOGIN_ATTEMPTS){
    localStorage.setItem(LOCK_KEY, String(Date.now() + 5 * 60 * 1000));
    localStorage.setItem(ATTEMPT_KEY, "0");
    toast("৫ বার ভুল login হয়েছে। ৫ মিনিট পর আবার চেষ্টা করুন।");
    return;
  }
  toast(`Login ভুল। বাকি চেষ্টা: ${MAX_LOGIN_ATTEMPTS - attempts}`);
}
function clearFailedLogin(){
  localStorage.removeItem(ATTEMPT_KEY);
  localStorage.removeItem(LOCK_KEY);
}
function resetSessionTimer(){
  if(sessionTimer) clearTimeout(sessionTimer);
  if(!currentUser) return;
  sessionTimer = setTimeout(()=>{
    sessionStorage.removeItem(SESSION_KEY);
    currentUser = null;
    $("app").classList.add("hidden");
    $("loginPage").classList.remove("hidden");
    if($("securityFooter")) $("securityFooter").classList.add("hidden");
    toast("নিরাপত্তার জন্য session timeout হয়েছে। আবার login করুন।");
  }, SESSION_TIMEOUT_MS);
}
["click","keydown","mousemove","touchstart"].forEach(evt=>document.addEventListener(evt, resetSessionTimer, {passive:true}));
document.addEventListener("DOMContentLoaded", ()=>{
  const toggle = $("togglePassword");
  if(toggle){
    toggle.addEventListener("click", ()=>{
      const p = $("loginPassword");
      p.type = p.type === "password" ? "text" : "password";
      toggle.textContent = p.type === "password" ? "দেখুন" : "লুকান";
    });
  }
});

const DB_KEY = "sobuj_sombhar_v8";
const SESSION_KEY = "sobuj_sombhar_session_v8";
let db = loadDB();
ensureNewStructures();
let currentUser = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
let dashboardSelectedMemberId = null;

const $ = id => document.getElementById(id);
const fmt = n => "৳" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);
const nowTime = () => new Date().toLocaleTimeString("en-US", {hour:"2-digit", minute:"2-digit"});
const ymNow = () => new Date().toISOString().slice(0, 7);
const BN_MONTHS = ["জানুয়ারি","ফেব্রুয়ারি","মার্চ","এপ্রিল","মে","জুন","জুলাই","আগস্ট","সেপ্টেম্বর","অক্টোবর","নভেম্বর","ডিসেম্বর"];
const BN_DAYS = ["রবিবার","সোমবার","মঙ্গলবার","বুধবার","বৃহস্পতিবার","শুক্রবার","শনিবার"];


function ensureNewStructures(){
  let changed = false;
  if(!Array.isArray(db.runningProjects)){ db.runningProjects = [{id:"rp1",name:"চলমান Agro Project - গরু মোটা-তাজা করণ",startDate:"2026-06-01",initialInvestment:0,status:"running",details:"Final sale/result এখনো হয়নি। খরচগুলো running expense হিসেবে update করা হবে।"}]; changed = true; }
  if(!Array.isArray(db.runningExpenses)){ db.runningExpenses = []; changed = true; }
  if(!Array.isArray(db.addAccountDues)){ db.addAccountDues = []; changed = true; }
  if(!Array.isArray(db.memberSettlements)){ db.memberSettlements = []; changed = true; }
  if(changed) saveDB();
}
function runningProjectCost(projectId){
  const p = db.runningProjects.find(x=>x.id===projectId);
  const init = Number(p?.initialInvestment || 0);
  const exp = db.runningExpenses.filter(e=>e.projectId===projectId).reduce((s,e)=>s+Number(e.amount||0),0);
  return init + exp;
}
function runningProjectsTotalCost(){
  return db.runningProjects.filter(p=>p.status==="running").reduce((s,p)=>s+runningProjectCost(p.id),0);
}
function paidAddAccountTotal(){
  return db.addAccountDues.filter(d=>d.paid).reduce((s,d)=>s+Number(d.amount||0),0);
}
function settlementTotal(){
  return (db.memberSettlements || []).filter(s=>s.status==="paid").reduce((sum,s)=>sum+Number(s.amount||0),0);
}
function grossSocietyFund(){
  return totalDepositAll() + projectNet() + paidAddAccountTotal();
}
function memberAccountDueTotal(memberId){
  return db.addAccountDues.filter(d=>d.memberId===memberId && !d.paid).reduce((s,d)=>s+Number(d.amount||0),0);
}
function memberAccountDueRows(memberId){
  return db.addAccountDues.filter(d=>d.memberId===memberId && !d.paid);
}
function completedProjectNetUntil(untilMonth){
  return db.projects.reduce((s,p)=>{
    const pm = (p.date || "").slice(0,7);
    if(untilMonth && pm && pm > untilMonth) return s;
    return s + (p.type === "loss" ? -Number(p.amount||0) : Number(p.amount||0));
  },0);
}
function addAccountMonthlyDueAmount(addShares, fromYm, untilYm){
  if(!addShares || !fromYm || !untilYm) return 0;
  return monthRange(fromYm, untilYm).length * Number(addShares) * Number(db.settings.monthlyPerName || 1000);
}
function addAccountProfitLossAdjustment(addShares, untilYm){
  const currentShares = totalShares();
  const net = completedProjectNetUntil(untilYm);
  return currentShares ? (net / currentShares) * Number(addShares || 0) : 0;
}
function addAccountFinalPayable(addShares, fromYm, untilYm){
  return addAccountMonthlyDueAmount(addShares, fromYm, untilYm) + addAccountProfitLossAdjustment(addShares, untilYm);
}

function loadDB(){
  const saved = localStorage.getItem(DB_KEY);
  if(saved) return JSON.parse(saved);
  localStorage.setItem(DB_KEY, JSON.stringify(INITIAL_DATA));
  return JSON.parse(JSON.stringify(INITIAL_DATA));
}
function saveDB(){ localStorage.setItem(DB_KEY, JSON.stringify(db)); }
function toast(msg){ const t=$("toast"); t.textContent=msg; t.classList.add("show"); setTimeout(()=>t.classList.remove("show"),3000); }
function activeMembers(){ return db.members.filter(m => m.active); }
function totalShares(){ return activeMembers().reduce((s,m)=>s+Number(m.shareCount||0),0); }
function totalDepositAll(){ return db.deposits.reduce((s,d)=>s+Number(d.amount||0),0); }
function projectNet(){ return db.projects.reduce((s,p)=>s + (p.type === "loss" ? -Number(p.amount||0) : Number(p.amount||0)),0); }
function societyFund(){ return grossSocietyFund() - runningProjectsTotalCost() - settlementTotal(); }
function memberDeposits(memberId){ return db.deposits.filter(d=>d.memberId===memberId).reduce((s,d)=>s+Number(d.amount||0),0); }
function memberPaidMonths(memberId){ return [...new Set(db.deposits.filter(d=>d.memberId===memberId).map(d=>d.month))].sort(); }
function lastPaidMonth(memberId){ const paid = memberPaidMonths(memberId); return paid.length ? paid[paid.length-1] : ""; }
function memberProfitLoss(m){ const sh=totalShares(); return sh ? projectNet() * Number(m.shareCount||0) / sh : 0; }
function memberBalance(m){ return memberDeposits(m.id) + memberProfitLoss(m); }
function ymLabel(ym){ if(!ym) return "এখনও জমা নেই"; const [y,m]=ym.split("-").map(Number); return `${BN_MONTHS[m-1]} ${y}`; }
function monthRange(startYm, endYm){
  let [y,m] = startYm.split("-").map(Number), [ey,em] = endYm.split("-").map(Number), arr=[];
  while(y < ey || (y===ey && m<=em)){ arr.push(`${y}-${String(m).padStart(2,"0")}`); m++; if(m===13){y++;m=1;} }
  return arr;
}
function futureEndMonth(){
  const [y,m] = ymNow().split("-").map(Number);
  return `${y + Number(db.settings.futureYearLimit || 20)}-${String(m).padStart(2,"0")}`;
}
function dueEndMonth(){
  const now = new Date();
  let [y,m] = ymNow().split("-").map(Number);
  if(now.getDate() < Number(db.settings.dueDay || 15)){ m--; if(m===0){y--;m=12;} }
  return `${y}-${String(m).padStart(2,"0")}`;
}
function dueMonthsForMember(m){
  const months = monthRange(db.settings.startMonth, dueEndMonth());
  return months.filter(ym => {
    const paid = db.deposits.filter(d => d.memberId===m.id && d.month===ym).reduce((s,d)=>s+Number(d.amount||0),0);
    return paid < Number(m.monthlyDeposit||0);
  });
}
function penaltyFor(m){
  const perDay = Number(db.settings.penaltyPerDay || 10), dueDay = Number(db.settings.dueDay || 15);
  const now = new Date();
  let penalty = 0;
  dueMonthsForMember(m).forEach(ym=>{
    const dueDate = new Date(`${ym}-${String(dueDay).padStart(2,"0")}T00:00:00`);
    if(now > dueDate){
      const days = Math.floor((now - dueDate)/(1000*60*60*24));
      penalty += days * perDay;
    }
  });
  return penalty;
}
function dateMeta(){
  const d = new Date();
  return {
    date: d.toISOString().slice(0,10),
    time: nowTime(),
    dayName: BN_DAYS[d.getDay()],
    monthName: BN_MONTHS[d.getMonth()],
    year: d.getFullYear()
  };
}

function login(username,password){
  const admin = db.admins.find(a=>a.username===username && a.password===password);
  if(admin) return {...admin, type:"admin"};
  const member = db.members.find(m=>m.username===username && m.password===password && m.active);
  if(member) return {...member, type:"user"};
  return null;
}

$("loginForm").addEventListener("submit", e=>{
  e.preventDefault();
  if(isLocked()){
    const mins = Math.ceil((getLockUntil() - Date.now()) / 60000);
    return toast(`Login temporarily locked. ${mins} মিনিট পর চেষ্টা করুন।`);
  }
  const user = login($("loginUsername").value.trim(), $("loginPassword").value);
  if(!user) return registerFailedLogin();
  clearFailedLogin();
  currentUser = user;
  if(currentUser.type === "admin") dashboardSelectedMemberId = activeMembers()[0]?.id || null;
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
  initApp();
});
$("logoutBtn").addEventListener("click", ()=>{
  sessionStorage.removeItem(SESSION_KEY);
  currentUser=null; dashboardSelectedMemberId=null;
  $("app").classList.add("hidden"); $("loginPage").classList.remove("hidden"); if($("securityFooter")) $("securityFooter").classList.add("hidden");
});
document.querySelectorAll(".nav").forEach(btn=>{
  btn.addEventListener("click", ()=>{
    document.querySelectorAll(".nav").forEach(b=>b.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".page").forEach(p=>p.classList.remove("active"));
    $(btn.dataset.page).classList.add("active");
    $("pageTitle").textContent = btn.textContent;
    renderAll();
  });
});

function initApp(){
  if(!currentUser) return;
  $("loginPage").classList.add("hidden"); $("app").classList.remove("hidden");
  $("roleBadge").textContent = currentUser.type === "admin" ? "Admin" : "Member";
  $("welcome").textContent = `স্বাগতম, ${currentUser.name}`;
  document.querySelectorAll(".admin-only").forEach(el => el.style.display = currentUser.type === "admin" ? "" : "none");
  if(currentUser.type === "admin" && !dashboardSelectedMemberId) dashboardSelectedMemberId = activeMembers()[0]?.id || null;
  renderAll();
  if($("securityFooter")) $("securityFooter").classList.remove("hidden");
  resetSessionTimer();
}
function renderAll(){
  renderDashboardMemberSelect(); renderDashboard(); renderMembers(); renderCredentials(); renderDepositOptions(); renderDeposits(); renderProjects(); renderRunningProjects(); renderRunningExpenseOptions(); renderRunningExpenses(); renderAddAccountOptions(); renderAddAccountTable(); renderSettlementOptions(); renderSettlementTable(); renderReports(); renderSettings();
}
function viewedMember(){
  if(currentUser.type === "admin") return db.members.find(m=>m.id===dashboardSelectedMemberId) || activeMembers()[0] || null;
  return db.members.find(m=>m.id===currentUser.id);
}
function renderDashboardMemberSelect(){
  const sel = $("dashboardMemberSelect");
  if(!sel || currentUser?.type !== "admin") return;
  sel.innerHTML = activeMembers().map(m=>`<option value="${m.id}" ${m.id===dashboardSelectedMemberId?"selected":""}>${m.sl}. ${m.name} - ${m.shareCount} নাম</option>`).join("");
}
$("dashboardMemberSelect")?.addEventListener("change", e=>{
  dashboardSelectedMemberId = e.target.value;
  renderDashboard();
});

function renderDashboard(){
  const m = viewedMember();
  $("societyFund").textContent = fmt(societyFund());
  $("totalMembers").textContent = activeMembers().length;
  $("totalNames").textContent = totalShares();
  if($("runningBlockedFund")) $("runningBlockedFund").textContent = fmt(runningProjectsTotalCost());

  if(m){
    const paidMonths = memberPaidMonths(m.id);
    const ownDeposit = memberDeposits(m.id);
    const ownPL = memberProfitLoss(m);
    if($("ownDeposit")) $("ownDeposit").textContent = fmt(ownDeposit);
    if($("ownProfitLoss")) $("ownProfitLoss").textContent = fmt(ownPL);

    $("memberDetails").innerHTML = `
      <div class="info-line"><span>নাম</span><strong>${m.name}</strong></div>
      <div class="info-line"><span>ইউজার নাম</span><strong>${currentUser.type==="admin" ? m.username : "নিজস্ব লগইন"}</strong></div>
      <div class="info-line"><span>নাম/শেয়ার</span><strong>${m.shareCount}</strong></div>
      <div class="info-line"><span>মাসিক জমা</span><strong>${fmt(m.monthlyDeposit)}</strong></div>
      <div class="info-line"><span>কয় মাস জমা দিয়েছে</span><strong>${paidMonths.length} মাস</strong></div>
      <div class="info-line"><span>সর্বশেষ জমা মাস</span><strong>${ymLabel(lastPaidMonth(m.id))}</strong></div>
      <div class="info-line"><span>জমা দেওয়া টাকার পরিমাণ</span><strong>${fmt(ownDeposit)}</strong></div>
      <div class="info-line"><span>নিজের net profit/loss</span><strong>${fmt(ownPL)}</strong></div>
      <div class="info-line add-account-payable"><span>নাম বৃদ্ধি payable</span><strong>${fmt(memberAccountDueTotal(m.id))}</strong></div>
      <div class="add-account-note">${memberAccountDueRows(m.id).length ? memberAccountDueRows(m.id).map(d=>`<div>+${d.addedShares} নাম, ${ymLabel(d.fromMonth)} থেকে ${ymLabel(d.untilMonth)}: ${fmt(d.amount)} <small>(Penalty নেই)</small></div>`).join("") : "নাম বৃদ্ধি বাবদ কোনো payable নেই।"}</div>
      <div class="big-result">
        <span>নিজের বড় হিসাব / Total Balance</span>
        <h2>${fmt(memberBalance(m))}</h2>
      </div>
      <div class="info-line"><span>মোবাইল</span><strong>${m.contact || "পরে আপডেট হবে"}</strong></div>
      <div class="info-line"><span>ঠিকানা</span><strong>${m.address || "পরে আপডেট হবে"}</strong></div>
    `;
  }

  const dues = activeMembers().map(m=>({m,months:dueMonthsForMember(m), extraDue: memberAccountDueTotal(m.id)})).filter(x=>x.months.length || x.extraDue>0);
  $("dueList").innerHTML = dues.length ? dues.map(x=>`<div class="row-card"><b>${x.m.name}</b><span>${x.months.length ? x.months.map(ymLabel).join(", ") : ""}${x.extraDue>0 ? ` | নাম বৃদ্ধি payable: ${fmt(x.extraDue)} (Penalty নেই)` : ""}</span></div>`).join("") : `<p class="ok">বর্তমানে কোনো জমা বাকি নেই।</p>`;
  // Penalty only applies to late regular monthly payment, not add-more-account/payable adjustment.
  const pens = dues.map(x=>({m:x.m, amount:penaltyFor(x.m)})).filter(x=>x.amount>0);
  $("penaltyList").innerHTML = pens.length ? pens.map(x=>`<div class="row-card danger-row"><b>${x.m.name}</b><span>${fmt(x.amount)}</span></div>`).join("") : `<p class="ok">বর্তমানে কোনো পেনাল্টি নেই।</p>`;
}

function renderMembers(){
  const q = ($("memberSearch")?.value || "").toLowerCase();
  const list = activeMembers().filter(m=>`${m.name} ${m.contact} ${m.address}`.toLowerCase().includes(q));
  const isAdmin = currentUser.type === "admin";
  $("membersTable").innerHTML = `
    <thead><tr>
      <th>SL</th><th>সদস্যের নাম</th><th>মাসিক জমা</th><th>নাম/শেয়ার</th><th>Last Paid</th><th>Contact</th><th>Address</th>
      ${isAdmin?'<th>User ID</th><th>Password</th><th>NID</th><th>Action</th>':''}
    </tr></thead>
    <tbody>${list.map(m=>`
      <tr>
        <td>${m.sl}</td><td>${m.name}</td><td>${fmt(m.monthlyDeposit)}</td><td>${m.shareCount}</td><td>${ymLabel(lastPaidMonth(m.id))}</td><td>${m.contact||"—"}</td><td>${m.address||"—"}</td>
        ${isAdmin?`<td>${m.username}</td><td>${m.password}</td><td>${m.nidData?`<button class="action-btn download" onclick="downloadNid('${m.id}')">Download</button>`:"—"}</td>
        <td><button class="action-btn edit" onclick="editMember('${m.id}')">Edit</button><button class="action-btn delete" onclick="removeMember('${m.id}')">Remove</button></td>`:''}
      </tr>`).join("")}</tbody>`;
}
$("memberSearch")?.addEventListener("input", renderMembers);

function renderCredentials(){
  if(!$("credentialTable")) return;
  $("credentialTable").innerHTML = `<thead><tr><th>SL</th><th>নাম</th><th>User ID</th><th>Password</th><th>মাসিক জমা</th><th>Action</th></tr></thead>
  <tbody>${activeMembers().map(m=>`<tr><td>${m.sl}</td><td>${m.name}</td><td>${m.username}</td><td>${m.password}</td><td>${fmt(m.monthlyDeposit)}</td><td><button class="action-btn edit" onclick="editMember('${m.id}')">Edit</button></td></tr>`).join("")}</tbody>`;
}
$("shareCount").addEventListener("input", ()=>{ $("monthlyAmount").value = Number($("shareCount").value||0) * Number(db.settings.monthlyPerName||1000); });
$("memberForm").addEventListener("submit", async e=>{
  e.preventDefault();
  const id = $("memberId").value || `m${Date.now()}`;
  const file = $("nidFile").files[0];
  const old = db.members.find(m=>m.id===id);
  let nidData = old?.nidData || "", nidName = old?.nidName || "";
  if(file){ nidData = await fileToData(file); nidName = file.name; }
  const obj = {
    id, sl: old?.sl || (Math.max(0,...db.members.map(m=>Number(m.sl||0)))+1),
    name:$("memberName").value.trim(), username:$("memberUsername").value.trim(), password:$("memberPassword").value.trim(),
    shareCount:Number($("shareCount").value), monthlyDeposit:Number($("monthlyAmount").value),
    contact:$("contact").value.trim(), address:$("address").value.trim(), nidName, nidData,
    createdAt: old?.createdAt || today(), active:true
  };
  if(obj.monthlyDeposit < obj.shareCount * Number(db.settings.monthlyPerName)) return toast("মাসিক জমা কম দেওয়া যাবে না");
  const duplicate = db.members.find(m=>m.id!==id && m.username===obj.username && m.active);
  if(duplicate) return toast("এই user name আগে থেকেই আছে");
  const idx = db.members.findIndex(m=>m.id===id);
  if(idx>=0) db.members[idx]=obj; else db.members.push(obj);
  saveDB(); resetMemberForm(); renderAll(); toast("সদস্য তথ্য সেভ হয়েছে");
});
function fileToData(file){ return new Promise(res=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.readAsDataURL(file); }); }
function editMember(id){
  const m=db.members.find(x=>x.id===id); if(!m) return;
  document.querySelector(`[data-page="memberFormPage"]`).click();
  $("memberFormTitle").textContent="সদস্য তথ্য এডিট করুন";
  $("memberId").value=m.id; $("memberName").value=m.name; $("memberUsername").value=m.username; $("memberPassword").value=m.password;
  $("shareCount").value=m.shareCount; $("monthlyAmount").value=m.monthlyDeposit; $("contact").value=m.contact||""; $("address").value=m.address||"";
}
function resetMemberForm(){ $("memberFormTitle").textContent="নতুন সদস্য যোগ করুন"; $("memberForm").reset(); $("memberId").value=""; }
$("resetMemberForm").addEventListener("click", resetMemberForm);
function removeMember(id){ if(confirm("এই সদস্য remove করবেন?")){ const m=db.members.find(x=>x.id===id); if(m) m.active=false; saveDB(); renderAll(); toast("সদস্য remove হয়েছে"); } }
function downloadNid(id){ const m=db.members.find(x=>x.id===id); if(!m?.nidData) return; const a=document.createElement("a"); a.href=m.nidData; a.download=m.nidName || `${m.name}-NID`; a.click(); }

function renderDepositOptions(){
  const sel=$("depositMember"), monthSel=$("depositMonth");
  if(!sel) return;
  const currentMember = sel.value;
  sel.innerHTML = activeMembers().map(m=>`<option value="${m.id}" ${m.id===currentMember?"selected":""}>${m.name} - ${fmt(m.monthlyDeposit)}</option>`).join("");
  const selectedMonth = monthSel.value || ymNow();
  const months = monthRange(db.settings.startMonth, futureEndMonth());
  monthSel.innerHTML = months.map(m=>`<option value="${m}" ${m===selectedMonth?"selected":""}>${ymLabel(m)}</option>`).join("");
  const m = db.members.find(x=>x.id===sel.value) || activeMembers()[0];
  if(m && !$("depositAmount").value) $("depositAmount").value=m.monthlyDeposit;
  updateSelectedMonthText();
}
function updateSelectedMonthText(){ 
  if($("selectedMonthText") && $("depositMonth")) $("selectedMonthText").value = ymLabel($("depositMonth").value); 
}
$("depositMonth").addEventListener("change", updateSelectedMonthText);
$("depositMember").addEventListener("change",()=>{ const m=db.members.find(x=>x.id===$("depositMember").value); $("depositAmount").value=m?.monthlyDeposit||0; });
$("depositForm").addEventListener("submit", e=>{
  e.preventDefault();
  const depositId = $("depositId").value;
  const memberId = $("depositMember").value;
  const month = $("depositMonth").value;
  const m = db.members.find(x=>x.id===memberId);
  const amount = Number($("depositAmount").value);

  const duplicate = db.deposits.some(d => d.id !== depositId && d.memberId === memberId && d.month === month);
  if(duplicate){
    return toast("এই সদস্যের এই মাসের জমা আগে নেওয়া হয়েছে। Advance হলে পরের মাস select করুন।");
  }
  if(amount < Number(m.monthlyDeposit)){
    return toast("মাসিক জমা পরিমাণের কম টাকা নেওয়া যাবে না");
  }

  const [yy,mm] = month.split("-").map(Number);
  if(depositId){
    const d = db.deposits.find(x=>x.id===depositId);
    d.memberId = memberId;
    d.month = month;
    d.monthName = BN_MONTHS[mm-1];
    d.year = yy;
    d.amount = amount;
    d.receivedBy = $("receivedBy").value.trim();
    d.note = $("depositNote").value.trim();
    d.editedAt = `${today()} ${nowTime()}`;
  } else {
    const meta = dateMeta();
    db.deposits.push({
      id:`d${Date.now()}`, memberId, month, monthName: BN_MONTHS[mm-1], year: yy,
      amount, date: meta.date, time: meta.time, dayName: meta.dayName,
      receivedBy:$("receivedBy").value.trim(), note:$("depositNote").value.trim()
    });
  }
  saveDB(); resetDepositForm(); renderAll(); toast(depositId ? "জমা তথ্য edit হয়েছে" : "জমা সেভ হয়েছে");
});
function resetDepositForm(){
  $("depositFormTitle").textContent = "জমা গ্রহণ";
  $("depositForm").reset();
  $("depositId").value = "";
  renderDepositOptions();
}
$("resetDepositForm").addEventListener("click", resetDepositForm);

function editDeposit(id){
  const d = db.deposits.find(x=>x.id===id);
  if(!d) return;
  document.querySelector(`[data-page="depositPage"]`).click();
  $("depositFormTitle").textContent = "জমা তথ্য এডিট করুন";
  $("depositId").value = d.id;
  $("depositMember").value = d.memberId;
  $("depositMonth").value = d.month;
  $("depositAmount").value = d.amount;
  $("receivedBy").value = d.receivedBy || "";
  $("depositNote").value = d.note || "";
  updateSelectedMonthText();
  window.scrollTo({top:0, behavior:"smooth"});
}
function deleteDeposit(id){
  if(!confirm("এই জমা record delete করবেন?")) return;
  db.deposits = db.deposits.filter(d=>d.id!==id);
  saveDB(); renderAll(); toast("জমা record delete হয়েছে");
}
function renderDeposits(){
  $("depositTable").innerHTML = `<thead><tr><th>জমা তারিখ</th><th>বার</th><th>সময়</th><th>জমার মাস</th><th>Member</th><th>Amount</th><th>Received By</th><th>Note</th><th class="admin-only">Action</th></tr></thead><tbody>${
    db.deposits.slice(-80).reverse().map(d=>{const m=db.members.find(x=>x.id===d.memberId); return `<tr><td>${d.date}</td><td>${d.dayName||"—"}</td><td>${d.time||"—"}</td><td>${d.monthName || ymLabel(d.month)} ${d.year || d.month?.slice(0,4)}</td><td>${m?.name||"—"}</td><td>${fmt(d.amount)}</td><td>${d.receivedBy}</td><td>${d.note||"—"}${d.editedAt?`<br><small>Edited: ${d.editedAt}</small>`:""}</td><td class="admin-only"><button class="action-btn edit" onclick="editDeposit('${d.id}')">Edit</button><button class="action-btn delete" onclick="deleteDeposit('${d.id}')">Delete</button></td></tr>`}).join("")
  }</tbody>`;
}

$("projectForm").addEventListener("submit", async e=>{
  e.preventDefault();
  const id=$("projectId").value || `p${Date.now()}`;
  const old=db.projects.find(p=>p.id===id);
  let csvName=old?.csvName||"", csvData=old?.csvData||"";
  const f=$("projectCsv").files[0]; if(f){ csvName=f.name; csvData=await f.text(); }
  const p={id,date:$("projectDate").value,name:$("projectName").value.trim(),type:$("projectType").value,amount:Number($("projectAmount").value),investment:Number($("projectInvestment").value||0),details:$("projectDetails").value.trim(),csvName,csvData};
  const idx=db.projects.findIndex(x=>x.id===id); if(idx>=0) db.projects[idx]=p; else db.projects.push(p);
  saveDB(); resetProjectForm(); renderAll(); toast("প্রকল্প সেভ হয়েছে");
});
function renderProjects(){
  $("projectsTable").innerHTML = `<thead><tr><th>Date</th><th>Project</th><th>Type</th><th>Amount</th><th>Investment</th><th>Per Share</th><th>CSV</th>${currentUser.type==="admin"?"<th>Action</th>":""}</tr></thead><tbody>${
    db.projects.map(p=>`<tr><td>${p.date}</td><td>${p.name}<br><small>${p.details||""}</small></td><td><span class="badge ${p.type==='profit'?'profit':'loss'}">${p.type}</span></td><td>${fmt(p.amount)}</td><td>${fmt(p.investment)}</td><td>${fmt((p.type==="loss"?-p.amount:p.amount)/Math.max(1,totalShares()))}</td><td>${p.csvData?`<button class="action-btn download" onclick="downloadCsv('${p.id}')">CSV</button>`:"—"}</td>${currentUser.type==="admin"?`<td><button class="action-btn edit" onclick="editProject('${p.id}')">Edit</button><button class="action-btn delete" onclick="deleteProject('${p.id}')">Delete</button></td>`:""}</tr>`).join("")
  }</tbody>`;
}
function editProject(id){
  const p=db.projects.find(x=>x.id===id); if(!p) return;
  document.querySelector(`[data-page="projectsPage"]`).click();
  $("projectId").value=p.id;$("projectDate").value=p.date;$("projectName").value=p.name;$("projectType").value=p.type;$("projectAmount").value=p.amount;$("projectInvestment").value=p.investment;$("projectDetails").value=p.details||"";
}
function resetProjectForm(){ $("projectForm").reset(); $("projectId").value=""; $("projectInvestment").value=0; }
$("resetProjectForm").addEventListener("click", resetProjectForm);
function deleteProject(id){ if(confirm("প্রকল্প delete করবেন?")){ db.projects=db.projects.filter(p=>p.id!==id); saveDB(); renderAll(); } }
function downloadCsv(id){ const p=db.projects.find(x=>x.id===id); const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([p.csvData],{type:"text/csv"})); a.download=p.csvName||"project.csv"; a.click(); }


/* ---------- Running Project System ---------- */
function renderRunningProjects(){
  if(!$("runningProjectsTable")) return;
  $("runningProjectsTable").innerHTML = `<thead><tr><th>Project</th><th>Start Date</th><th>Status</th><th>Suggested By</th><th>Project Holder</th><th>Initial Investment</th><th>Running Expense</th><th>Total Cost</th><th>Details</th><th>${currentUser.type==="admin"?"Action":"Report"}</th></tr></thead><tbody>${
    db.runningProjects.map(p=>{
      const exp = db.runningExpenses.filter(e=>e.projectId===p.id).reduce((s,e)=>s+Number(e.amount||0),0);
      const adminActions = `<button class="action-btn edit" onclick="editRunningProject('${p.id}')">Edit</button><button class="action-btn delete" onclick="deleteRunningProject('${p.id}')">Delete</button><button class="action-btn download" onclick="completeRunningProject('${p.id}')">Final Result</button><button class="action-btn download" onclick="downloadRunningProjectPdf('${p.id}')">PDF</button>`;
      const userActions = `<button class="action-btn download" onclick="downloadRunningProjectPdf('${p.id}')">PDF</button>`;
      return `<tr><td>${p.name}</td><td>${p.startDate}</td><td><span class="badge neutral">${p.status==="running"?"চলমান":"Completed"}</span></td><td>${p.suggestedBy||"—"}</td><td>${p.holder||"—"}</td><td>${fmt(p.initialInvestment)}</td><td>${fmt(exp)}</td><td>${fmt(runningProjectCost(p.id))}</td><td>${p.details||"—"}</td><td>${currentUser.type==="admin"?adminActions:userActions}</td></tr>`;
    }).join("")
  }</tbody>`;
}
function editRunningProject(id){
  const p = db.runningProjects.find(x=>x.id===id); if(!p) return;
  document.querySelector(`[data-page="runningProjectsPage"]`).click();
  $("runningProjectFormTitle").textContent = "চলমান প্রকল্প এডিট করুন";
  $("runningProjectId").value = p.id;
  $("runningProjectName").value = p.name;
  $("runningProjectStartDate").value = p.startDate;
  $("runningProjectInitialInvestment").value = p.initialInvestment;
  $("runningProjectSuggestedBy").value = p.suggestedBy || "";
  $("runningProjectHolder").value = p.holder || "";
  $("runningProjectStatus").value = p.status;
  $("runningProjectDetails").value = p.details || "";
}
function resetRunningProjectForm(){
  $("runningProjectFormTitle").textContent = "চলমান প্রকল্প তৈরি / এডিট";
  $("runningProjectForm").reset();
  $("runningProjectId").value = "";
  $("runningProjectInitialInvestment").value = 0;
}
$("resetRunningProjectForm")?.addEventListener("click", resetRunningProjectForm);
$("runningProjectForm")?.addEventListener("submit", e=>{
  e.preventDefault();
  const id = $("runningProjectId").value || `rp${Date.now()}`;
  const obj = {
    id,
    name: $("runningProjectName").value.trim(),
    startDate: $("runningProjectStartDate").value,
    initialInvestment: Number($("runningProjectInitialInvestment").value || 0),
    suggestedBy: $("runningProjectSuggestedBy").value.trim(),
    holder: $("runningProjectHolder").value.trim(),
    status: $("runningProjectStatus").value,
    details: $("runningProjectDetails").value.trim()
  };
  const idx = db.runningProjects.findIndex(p=>p.id===id);
  if(idx>=0) db.runningProjects[idx]=obj; else db.runningProjects.push(obj);
  saveDB(); resetRunningProjectForm(); renderAll(); toast("চলমান প্রকল্প সেভ হয়েছে");
});
function deleteRunningProject(id){
  if(db.runningExpenses.some(e=>e.projectId===id)) return toast("এই project-এর expense আছে। আগে expense delete করুন।");
  if(confirm("চলমান প্রকল্প delete করবেন?")){
    db.runningProjects = db.runningProjects.filter(p=>p.id!==id);
    saveDB(); renderAll(); toast("চলমান প্রকল্প delete হয়েছে");
  }
}
function completeRunningProject(id){
  const p = db.runningProjects.find(x=>x.id===id); if(!p) return;
  const sale = Number(prompt(`Final sale amount লিখুন। Total cost: ${runningProjectCost(id)}`, ""));
  if(!Number.isFinite(sale) || sale < 0) return;
  const result = sale - runningProjectCost(id);
  db.projects.push({
    id:`p${Date.now()}`,
    date: today(),
    name: p.name + " - Final Result",
    type: result >= 0 ? "profit" : "loss",
    amount: Math.abs(result),
    investment: runningProjectCost(id),
    details:`Running project final sale: ${sale}. Total cost: ${runningProjectCost(id)}.`,
    csvName:"",
    csvData:""
  });
  p.status = "completed";
  saveDB(); renderAll(); toast("Final profit/loss completed project-এ যোগ হয়েছে");
}


function downloadRunningProjectPdf(id){
  const p = db.runningProjects.find(x=>x.id===id); if(!p) return;
  const expenses = db.runningExpenses.filter(e=>e.projectId===id).sort((a,b)=>(a.date||"").localeCompare(b.date||""));
  const expRows = expenses.map((e,i)=>`<tr><td>${i+1}</td><td>${e.date}</td><td>${e.category}</td><td>${fmt(e.amount)}</td><td>${e.note||""}</td></tr>`).join("");
  const expTotal = expenses.reduce((s,e)=>s+Number(e.amount||0),0);
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${p.name}</title>
  <style>
    body{font-family:Arial, sans-serif;padding:28px;color:#12301f}
    h1{color:#0b6b3a;margin-bottom:5px} h2{margin-top:0;color:#24543a}
    table{width:100%;border-collapse:collapse;margin-top:16px} th,td{border:1px solid #cfe3d4;padding:9px;text-align:left} th{background:#e8f7ef}
    .summary{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:16px 0}.box{border:1px solid #cfe3d4;padding:10px;border-radius:8px}
    .total{font-size:20px;font-weight:bold;color:#0b6b3a}
    @media print{button{display:none}}
  </style></head><body>
  <button onclick="window.print()">Download/Save as PDF</button>
  <h1>সবুজ সম্ভার</h1>
  <h2>চলমান প্রকল্প রিপোর্ট</h2>
  <div class="summary">
    <div class="box"><b>প্রকল্পের নাম:</b> ${p.name}</div>
    <div class="box"><b>শুরুর তারিখ:</b> ${p.startDate}</div>
    <div class="box"><b>Suggestion দিয়েছে:</b> ${p.suggestedBy||"—"}</div>
    <div class="box"><b>প্রকল্প কার কাছে আছে:</b> ${p.holder||"—"}</div>
    <div class="box"><b>Status:</b> ${p.status==="running"?"চলমান":"Completed"}</div>
    <div class="box"><b>Initial Investment:</b> ${fmt(p.initialInvestment)}</div>
    <div class="box"><b>Running Expense:</b> ${fmt(expTotal)}</div>
    <div class="box total"><b>Total Cost:</b> ${fmt(runningProjectCost(id))}</div>
  </div>
  <p><b>Details:</b> ${p.details||"—"}</p>
  <h3>খরচের বিস্তারিত</h3>
  <table><thead><tr><th>SL</th><th>Date</th><th>Category</th><th>Amount</th><th>Details</th></tr></thead><tbody>${expRows || `<tr><td colspan="5">No expense added yet.</td></tr>`}</tbody></table>
  <p style="margin-top:28px;color:#66796d">Generated: ${today()} ${nowTime()}</p>
  </body></html>`;
  const w = window.open("", "_blank");
  w.document.write(html);
  w.document.close();
  w.focus();
}

function renderRunningExpenseOptions(){
  const sel = $("expenseProjectSelect");
  if(!sel) return;
  const current = sel.value;
  const list = db.runningProjects.filter(p=>p.status==="running");
  sel.innerHTML = list.map(p=>`<option value="${p.id}" ${p.id===current?"selected":""}>${p.name}</option>`).join("");
}
$("runningExpenseForm")?.addEventListener("submit", e=>{
  e.preventDefault();
  const id = $("runningExpenseId").value || `re${Date.now()}`;
  const obj = {
    id,
    projectId: $("expenseProjectSelect").value,
    date: $("expenseDate").value,
    category: $("expenseCategory").value.trim(),
    amount: Number($("expenseAmount").value || 0),
    note: $("expenseNote").value.trim()
  };
  const idx = db.runningExpenses.findIndex(x=>x.id===id);
  if(idx>=0) db.runningExpenses[idx]=obj; else db.runningExpenses.push(obj);
  saveDB(); resetExpenseForm(); renderAll(); toast("চলমান project expense সেভ হয়েছে");
});
function renderRunningExpenses(){
  if(!$("runningExpensesTable")) return;
  $("runningExpensesTable").innerHTML = `<thead><tr><th>Date</th><th>Project</th><th>Category</th><th>Amount</th><th>Note</th>${currentUser.type==="admin"?"<th>Action</th>":""}</tr></thead><tbody>${
    db.runningExpenses.slice().reverse().map(e=>{
      const p = db.runningProjects.find(x=>x.id===e.projectId);
      return `<tr><td>${e.date}</td><td>${p?.name || "—"}</td><td>${e.category}</td><td>${fmt(e.amount)}</td><td>${e.note||"—"}</td>${currentUser.type==="admin"?`<td><button class="action-btn edit" onclick="editRunningExpense('${e.id}')">Edit</button><button class="action-btn delete" onclick="deleteRunningExpense('${e.id}')">Delete</button></td>`:""}</tr>`;
    }).join("")
  }</tbody>`;
}
function editRunningExpense(id){
  const e = db.runningExpenses.find(x=>x.id===id); if(!e) return;
  document.querySelector(`[data-page="runningProjectsPage"]`).click();
  $("runningExpenseId").value = e.id;
  $("expenseProjectSelect").value = e.projectId;
  $("expenseDate").value = e.date;
  $("expenseCategory").value = e.category;
  $("expenseAmount").value = e.amount;
  $("expenseNote").value = e.note || "";
}
function deleteRunningExpense(id){
  if(confirm("এই expense delete করবেন?")){
    db.runningExpenses = db.runningExpenses.filter(e=>e.id!==id);
    saveDB(); renderAll(); toast("Expense delete হয়েছে");
  }
}
function resetExpenseForm(){
  $("runningExpenseForm").reset();
  $("runningExpenseId").value = "";
}
$("resetExpenseForm")?.addEventListener("click", resetExpenseForm);

/* ---------- Add More Account / Name Increase ---------- */
function addAccountDueEndMonth(){
  return dueEndMonth();
}
function calculateAddAccountDue(){
  const memberId = $("addAccountMember").value;
  const addShares = Number($("additionalShareCount").value || 0);
  const fromYm = $("addAccountFromMonth").value;
  const untilYm = addAccountDueEndMonth();
  if(!memberId || addShares<=0 || !fromYm) return {monthlyDue:0, profitLossAdjustment:0, finalPayable:0};
  const monthlyDue = addAccountMonthlyDueAmount(addShares, fromYm, untilYm);
  const profitLossAdjustment = addAccountProfitLossAdjustment(addShares, untilYm);
  const finalPayable = monthlyDue + profitLossAdjustment;
  return {monthlyDue, profitLossAdjustment, finalPayable};
}
function renderAddAccountOptions(){
  const memberSel = $("addAccountMember");
  const fromSel = $("addAccountFromMonth");
  if(!memberSel || !fromSel) return;
  const cm = memberSel.value, fm = fromSel.value || db.settings.startMonth;
  memberSel.innerHTML = activeMembers().map(m=>`<option value="${m.id}" ${m.id===cm?"selected":""}>${m.name} - এখন ${m.shareCount} নাম</option>`).join("");
  const months = monthRange(db.settings.startMonth, dueEndMonth());
  fromSel.innerHTML = months.map(m=>`<option value="${m}" ${m===fm?"selected":""}>${ymLabel(m)}</option>`).join("");
  updateAddAccountPreview();
}
function updateAddAccountPreview(){
  if(!$("addAccountDueAmount")) return;
  const calc = calculateAddAccountDue();
  $("addAccountUntilMonth").value = ymLabel(addAccountDueEndMonth());
  $("addAccountMonthlyDue").value = fmt(calc.monthlyDue);
  $("addAccountProfitLossAdjustment").value = fmt(calc.profitLossAdjustment);
  $("addAccountDueAmount").value = fmt(calc.finalPayable);
}
$("addAccountMember")?.addEventListener("change", updateAddAccountPreview);
$("additionalShareCount")?.addEventListener("input", updateAddAccountPreview);
$("addAccountFromMonth")?.addEventListener("change", updateAddAccountPreview);
$("calculateAddAccountBtn")?.addEventListener("click", updateAddAccountPreview);
$("addAccountForm")?.addEventListener("submit", e=>{
  e.preventDefault();
  const memberId = $("addAccountMember").value;
  const m = db.members.find(x=>x.id===memberId);
  const addShares = Number($("additionalShareCount").value);
  const fromYm = $("addAccountFromMonth").value;
  const untilYm = addAccountDueEndMonth();
  const calc = calculateAddAccountDue();
  const amount = calc.finalPayable;
  if(!m || addShares<=0) return toast("সঠিক তথ্য দিন");
  m.shareCount += addShares;
  m.monthlyDeposit = m.shareCount * Number(db.settings.monthlyPerName || 1000);
  db.addAccountDues.push({
    id:`ad${Date.now()}`,
    memberId,
    addedShares:addShares,
    fromMonth:fromYm,
    untilMonth:untilYm,
    monthlyDue: calc.monthlyDue,
    profitLossAdjustment: calc.profitLossAdjustment,
    amount,
    paid:false,
    date:today(),
    note:$("addAccountNote").value.trim()
  });
  saveDB(); $("addAccountForm").reset(); renderAll(); toast("নাম বৃদ্ধি সেভ হয়েছে। Monthly due + previous profit/loss adjustment যোগ হয়েছে, penalty ছাড়া।");
});
function renderAddAccountTable(){
  if(!$("addAccountTable")) return;
  $("addAccountTable").innerHTML = `<thead><tr><th>Date</th><th>Member</th><th>Added Name</th><th>From</th><th>Until</th><th>Monthly Due</th><th>Profit/Loss Adjustment</th><th>Final Payable</th><th>Status</th><th>Note</th><th>Action</th></tr></thead><tbody>${
    db.addAccountDues.slice().reverse().map(d=>{
      const m = db.members.find(x=>x.id===d.memberId);
      return `<tr><td>${d.date}</td><td>${m?.name||"—"}</td><td>${d.addedShares}</td><td>${ymLabel(d.fromMonth)}</td><td>${ymLabel(d.untilMonth)}</td><td>${fmt(d.monthlyDue || 0)}</td><td>${fmt(d.profitLossAdjustment || 0)}</td><td>${fmt(d.amount)}</td><td>${d.paid?"Paid":"Payable, No Penalty"}</td><td>${d.note||"—"}</td><td><button class="action-btn download" onclick="markAddAccountPaid('${d.id}')">Mark Paid</button><button class="action-btn delete" onclick="deleteAddAccountDue('${d.id}')">Delete</button></td></tr>`;
    }).join("")
  }</tbody>`;
}
function markAddAccountPaid(id){
  const d = db.addAccountDues.find(x=>x.id===id); if(!d) return;
  d.paid = true;
  saveDB(); renderAll(); toast("নাম বৃদ্ধি due paid করা হয়েছে");
}
function deleteAddAccountDue(id){
  const d = db.addAccountDues.find(x=>x.id===id); if(!d) return;
  if(!confirm("এই নাম বৃদ্ধি record delete করলে share কমে যাবে। করবেন?")) return;
  const m = db.members.find(x=>x.id===d.memberId);
  if(m){
    m.shareCount = Math.max(1, Number(m.shareCount) - Number(d.addedShares || 0));
    m.monthlyDeposit = m.shareCount * Number(db.settings.monthlyPerName || 1000);
  }
  db.addAccountDues = db.addAccountDues.filter(x=>x.id!==id);
  saveDB(); renderAll(); toast("নাম বৃদ্ধি record delete হয়েছে");
}


/* ---------- Member Settlement / Remove ---------- */
function renderSettlementOptions(){
  const sel = $("settlementMember");
  if(!sel) return;
  const current = sel.value;
  sel.innerHTML = activeMembers().map(m=>`<option value="${m.id}" ${m.id===current?"selected":""}>${m.name} - Balance ${fmt(memberBalance(m))}</option>`).join("");
  if(sel.value) updateSettlementAmount();
}
function updateSettlementAmount(){
  const sel = $("settlementMember");
  if(!sel) return;
  const m = db.members.find(x=>x.id===sel.value);
  if(m && !$("settlementAmount").value) $("settlementAmount").value = Math.max(0, Math.round(memberBalance(m)));
  if($("settlementDate") && !$("settlementDate").value) $("settlementDate").value = today();
}
$("settlementMember")?.addEventListener("change", ()=>{ $("settlementAmount").value=""; updateSettlementAmount(); });
$("settlementForm")?.addEventListener("submit", e=>{
  e.preventDefault();
  const memberId = $("settlementMember").value;
  const m = db.members.find(x=>x.id===memberId);
  if(!m) return toast("সদস্য পাওয়া যায়নি");
  const amount = Number($("settlementAmount").value || 0);
  db.memberSettlements.push({
    id:`st${Date.now()}`,
    memberId,
    memberName:m.name,
    amount,
    date:$("settlementDate").value,
    status:$("settlementStatus").value,
    note:$("settlementNote").value.trim()
  });
  if($("settlementStatus").value === "paid") m.active = false;
  saveDB(); $("settlementForm").reset(); renderAll(); toast("Settlement saved. Member removed হলে fund থেকে amount বাদ হয়েছে।");
});
function renderSettlementTable(){
  if(!$("settlementTable")) return;
  $("settlementTable").innerHTML = `<thead><tr><th>Date</th><th>Member</th><th>Amount</th><th>Status</th><th>Note</th></tr></thead><tbody>${
    (db.memberSettlements || []).slice().reverse().map(s=>`<tr><td>${s.date}</td><td>${s.memberName}</td><td>${fmt(s.amount)}</td><td>${s.status}</td><td>${s.note||"—"}</td></tr>`).join("")
  }</tbody>`;
}

function renderReports(){
  $("reportDeposits").textContent=fmt(totalDepositAll());
  $("reportNet").textContent=fmt(projectNet());
  $("reportShares").textContent=totalShares();
  $("reportFund").textContent=fmt(societyFund());
  $("reportTable").innerHTML=`<thead><tr><th>SL</th><th>Member</th><th>Share</th><th>Monthly</th><th>Paid Months</th><th>Last Paid</th><th>Total Deposit</th><th>নাম বৃদ্ধি Payable<br><small>No Penalty</small></th><th>Profit/Loss Share</th><th>Total Balance</th></tr></thead><tbody>${
    activeMembers().map(m=>`<tr><td>${m.sl}</td><td>${m.name}</td><td>${m.shareCount}</td><td>${fmt(m.monthlyDeposit)}</td><td>${memberPaidMonths(m.id).length}</td><td>${ymLabel(lastPaidMonth(m.id))}</td><td>${fmt(memberDeposits(m.id))}</td><td>${fmt(memberAccountDueTotal(m.id))}</td><td>${fmt(memberProfitLoss(m))}</td><td>${fmt(memberBalance(m))}</td></tr>`).join("")
  }</tbody>`;
}
function renderSettings(){
  $("setMonthly").value=db.settings.monthlyPerName; $("setDueDay").value=db.settings.dueDay; $("setPenalty").value=db.settings.penaltyPerDay; $("setFutureYear").value=db.settings.futureYearLimit || 20;
}
$("settingsForm").addEventListener("submit", e=>{
  e.preventDefault();
  db.settings.monthlyPerName=Number($("setMonthly").value);
  db.settings.dueDay=Number($("setDueDay").value);
  db.settings.penaltyPerDay=Number($("setPenalty").value);
  db.settings.futureYearLimit=Number($("setFutureYear").value);
  saveDB(); renderAll(); toast("সেটিংস সেভ হয়েছে");
});
$("resetDataBtn").addEventListener("click",()=>{ if(confirm("সব local data reset হবে। করবেন?")){ localStorage.setItem(DB_KEY, JSON.stringify(INITIAL_DATA)); db=loadDB(); renderAll(); toast("Initial data restored"); }});
$("printBtn").addEventListener("click",()=>window.print());
$("backupBtn").addEventListener("click",()=>{ const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([JSON.stringify(db,null,2)],{type:"application/json"})); a.download="sobuj-sombhar-backup.json"; a.click(); });

if(currentUser) initApp();
