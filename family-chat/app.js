import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendPasswordResetEmail, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager,
  doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc, onSnapshot, collection, query, orderBy,
  limit, limitToLast, serverTimestamp, writeBatch, arrayUnion, arrayRemove
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  getStorage, connectStorageEmulator, ref, uploadBytes, getDownloadURL, deleteObject
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import { getMessaging, getToken, deleteToken, isSupported } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js";

/* ---------- أدوات صغيرة ---------- */
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const off = f => { if (f) f(); };
const ms = t => t?.toMillis?.() ?? Date.now();
const two = n => String(n).padStart(2, "0");
const hhmm = t => { const d = new Date(ms(t)); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const dayKey = t => new Date(ms(t)).toDateString();
function dayLabel(t) {
  const d = new Date(ms(t)), now = new Date(), y = new Date(now - 864e5);
  if (d.toDateString() === now.toDateString()) return "النهارده";
  if (d.toDateString() === y.toDateString()) return "إمبارح";
  return d.toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long" });
}
function shortTime(t) { return dayKey(t) === new Date().toDateString() ? hhmm(t) : dayLabel(t); }
const initial = s => (s || "؟").trim().charAt(0);
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const genCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => CODE_CHARS[b % CODE_CHARS.length]).join("");

function show(id) { for (const s of document.querySelectorAll(".screen")) s.classList.toggle("hide", s.id !== id); }
function toast(t, alert = false, dur = 3200) {
  const x = $("toast"); x.textContent = t; x.classList.toggle("alert", alert); x.classList.add("on");
  clearTimeout(x._t); x._t = setTimeout(() => x.classList.remove("on"), dur);
}
const ERR = {
  "auth/invalid-email": "الإيميل مش مظبوط",
  "auth/missing-password": "اكتب كلمة السر",
  "auth/invalid-credential": "الإيميل أو كلمة السر غلط",
  "auth/wrong-password": "كلمة السر غلط",
  "auth/user-not-found": "مفيش حساب بالإيميل ده",
  "auth/email-already-in-use": "الإيميل ده عليه حساب بالفعل — اضغط دخول",
  "auth/weak-password": "كلمة السر لازم 6 حروف على الأقل",
  "auth/too-many-requests": "محاولات كتير، استنى شوية وجرّب تاني",
  "auth/network-request-failed": "مفيش إنترنت",
  "permission-denied": "مش مسموح",
  "unavailable": "مفيش اتصال دلوقتي"
};
const userErr = m => Object.assign(new Error(m), { userMsg: m });
async function run(btn, fn) {
  if (btn) btn.disabled = true;
  try { await fn(); }
  catch (e) { console.error(e); toast(e.userMsg || ERR[e.code] || "حصلت مشكلة، جرّب تاني"); }
  finally { if (btn) btn.disabled = false; }
}

/* ---------- تشغيل Firebase ---------- */
const cfg = self.FIREBASE_CONFIG;
if (!cfg || !cfg.apiKey || cfg.apiKey === "REPLACE_ME") show("cfg");
else start();

function start() {
  const app = initializeApp(cfg);
  const auth = getAuth(app);
  const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  const st = getStorage(app);
  // للتجربة المحلية فقط: افتح الصفحة بـ ?emu=1 على localhost
  if (location.hostname === "localhost" && new URLSearchParams(location.search).has("emu")) {
    connectAuthEmulator(auth, "http://localhost:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "localhost", 8080);
    connectStorageEmulator(st, "localhost", 9199);
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(console.warn);

  let me = null, fid = null, fam = null, cur = null;
  let unUser = null, unFam = null, unChat = null, unLast = [];
  let lastSig = "", lastMsg = {}, nodes = new Map(), scrollNext = false;
  const appStart = Date.now(), alerted = new Set();

  const famRef = () => doc(db, "families", fid);
  const msgsCol = cid => collection(db, "families", fid, "chats", cid, "messages");
  const dmId = u => [me.uid, u].sort().join("_");
  const nameOf = u => fam?.names?.[u] || "فرد سابق";
  const readKey = cid => `read:${me.uid}:${cid}`;

  function chatsList() {
    if (!fam) return [];
    const others = fam.members.filter(u => u !== me.uid);
    return [{ id: "family", name: fam.name, av: "👨‍👩‍👧‍👦" },
      ...others.map(u => ({ id: dmId(u), name: nameOf(u), av: initial(nameOf(u)) }))];
  }

  function stopLast() { unLast.forEach(off); unLast = []; lastSig = ""; lastMsg = {}; }
  function stopAll() {
    off(unUser); off(unFam); off(unChat); stopLast();
    unUser = unFam = unChat = null; fid = null; fam = null; cur = null;
  }

  /* ---------- الدخول ---------- */
  const email = () => $("email").value.trim(), pass = () => $("pass").value;
  $("login").onclick = () => run($("login"), () => signInWithEmailAndPassword(auth, email(), pass()));
  $("signup").onclick = () => run($("signup"), () => createUserWithEmailAndPassword(auth, email(), pass()));
  $("reset").onclick = () => run($("reset"), async () => {
    if (!email()) throw userErr("اكتب الإيميل الأول");
    await sendPasswordResetEmail(auth, email()); toast("بعتنالك لينك تغيير كلمة السر على الإيميل");
  });
  $("out1").onclick = () => logout();

  onAuthStateChanged(auth, u => {
    stopAll(); me = u;
    if (!u) { show("auth"); return; }
    show("loading");
    unUser = onSnapshot(doc(db, "users", u.uid), { includeMetadataChanges: true }, s => {
      // نستنى السيرفر يأكد الانضمام الأول، وإلا قراية العيلة هتترفض
      if (s.metadata.hasPendingWrites) return;
      const f = s.data()?.familyId || null;
      if (f === fid && (unFam || !f)) { if (!f) show("setup"); return; }
      off(unFam); unFam = null; off(unChat); unChat = null; stopLast(); fam = null; fid = f;
      if (!f) { show("setup"); return; }
      let first = true;
      unFam = onSnapshot(famRef(), fs => {
        fam = fs.data() || null;
        if (!fam) return; // لسه بيتكتب
        if (!fam.members.includes(me.uid)) { leftFamily(); return; }
        renderHome();
        if (first) { first = false; route(); checkPush(); refreshPush(); }
        else {
          if (cur && !chatsList().some(c => c.id === cur)) goBack();
          else if (cur) $("chatTitle").textContent = chatsList().find(c => c.id === cur).name;
          if (!$("settings").classList.contains("hide")) renderSettings();
        }
      }, err => { console.warn(err); if (err.code === "permission-denied") leftFamily(); });
    }, err => { console.error(err); toast("مش قادر أوصل للسيرفر"); });
  });

  function leftFamily() {
    toast("إنت مبقيتش في العيلة دي");
    setDoc(doc(db, "users", me.uid), { familyId: null }, { merge: true }).catch(console.warn);
  }

  /* ---------- إنشاء عيلة / انضمام ---------- */
  const myName = () => {
    const n = $("myName").value.trim();
    if (!n) throw userErr("اكتب اسمك الأول");
    return n.slice(0, 30);
  };
  $("create").onclick = () => run($("create"), async () => {
    const name = myName(), fname = $("famName").value.trim().slice(0, 40);
    if (!fname) throw userErr("اكتب اسم العيلة");
    const code = genCode(), fref = doc(collection(db, "families")), b = writeBatch(db);
    b.set(fref, { name: fname, owner: me.uid, members: [me.uid], names: { [me.uid]: name }, joinCode: code, createdAt: serverTimestamp() });
    b.set(doc(db, "invites", code), { familyId: fref.id });
    b.set(doc(db, "users", me.uid), { familyId: fref.id }, { merge: true });
    await b.commit();
    toast("تمام! ابعت كود الدعوة للعيلة من الإعدادات ⚙️", false, 5000);
  });
  $("join").onclick = () => run($("join"), async () => {
    const name = myName(), code = $("code").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < 8) throw userErr("الكود مش كامل");
    const inv = await getDoc(doc(db, "invites", code));
    if (!inv.exists()) throw userErr("الكود ده مش موجود أو اتغيّر — اطلب كود جديد");
    const f = inv.data().familyId, b = writeBatch(db);
    b.update(doc(db, "families", f), { members: arrayUnion(me.uid), [`names.${me.uid}`]: name, joinedWith: `${me.uid}:${code}` });
    b.set(doc(db, "users", me.uid), { familyId: f }, { merge: true });
    await b.commit();
    toast("أهلاً بيك في العيلة 🎉");
  });

  /* ---------- التنقل (بيشتغل مع زرار الرجوع في الموبايل) ---------- */
  function nav(h) { if (location.hash.slice(1) !== h) history.pushState({ inApp: 1 }, "", "#" + h); route(); }
  function goBack() {
    if (history.state?.inApp) history.back();
    else { history.replaceState(null, "", location.pathname + location.search); route(); }
  }
  addEventListener("popstate", route);
  function route() {
    if (!fam) return;
    const h = decodeURIComponent(location.hash.slice(1));
    if (h && h !== "settings" && chatsList().some(c => c.id === h)) { if (cur !== h) openChat(h); return; }
    leaveChat();
    if (h === "settings") { renderSettings(); show("settings"); }
    else { show("home"); drawList(); }
  }
  $("back").onclick = $("back2").onclick = goBack;
  $("openSettings").onclick = () => nav("settings");
  navigator.serviceWorker?.addEventListener("message", e => { if (e.data?.open) nav(e.data.open); });

  /* ---------- الرئيسية ---------- */
  function renderHome() {
    $("famTitle").textContent = fam.name;
    const chats = chatsList(), sig = chats.map(c => c.id).join(",");
    if (sig !== lastSig) {
      stopLast(); lastSig = sig;
      for (const c of chats) {
        unLast.push(onSnapshot(query(msgsCol(c.id), orderBy("at", "desc"), limit(1)), s => {
          const d = s.docs[0];
          lastMsg[c.id] = d ? { id: d.id, ...d.data({ serverTimestamps: "estimate" }) } : null;
          noticeAlert(c.id, lastMsg[c.id]);
          drawList();
        }, e => console.warn(e)));
      }
    }
    drawList();
  }
  function isUnread(cid) {
    const m = lastMsg[cid];
    return !!m && m.from !== me.uid && ms(m.at) > (+localStorage.getItem(readKey(cid)) || 0);
  }
  function preview(cid, m) {
    if (!m) return "لسه مفيش رسايل";
    const who = m.from === me.uid ? "إنت: " : cid === "family" ? nameOf(m.from) + ": " : "";
    const body = m.type === "voice" ? "🎤 رسالة صوتية" : m.type === "alert" ? "🚨 " + m.text : m.text;
    return who + body;
  }
  function drawList() {
    if (!fam || !me) return;
    const ul = $("list"), chats = chatsList();
    chats.sort((a, b) => a.id === "family" ? -1 : b.id === "family" ? 1 : ms(lastMsg[b.id]?.at ?? { toMillis: () => 0 }) - ms(lastMsg[a.id]?.at ?? { toMillis: () => 0 }));
    let unread = 0;
    ul.replaceChildren(...chats.map(c => {
      const m = lastMsg[c.id], li = el("li"), u = isUnread(c.id);
      if (u) { li.classList.add("unread"); unread++; }
      const n = el("div", "li-n"); n.append(el("span", null, c.name), el("span", "li-t", m ? shortTime(m.at) : ""));
      const b = el("div", "li-b"); b.append(n, el("div", "li-p", preview(c.id, m)));
      li.append(el("div", "av", c.av), b);
      if (u) li.append(el("span", "dot"));
      li.onclick = () => nav(c.id);
      return li;
    }));
    if (navigator.setAppBadge) (unread ? navigator.setAppBadge(unread) : navigator.clearAppBadge()).catch(() => {});
  }
  function noticeAlert(cid, m) {
    if (!m || m.type !== "alert" || m.from === me.uid || alerted.has(m.id)) return;
    alerted.add(m.id);
    if (ms(m.at) < appStart - 5000 || cur === cid) return;
    navigator.vibrate?.([300, 100, 300, 100, 600]);
    toast(`🚨 ${nameOf(m.from)}: ${m.text}`, true, 7000);
  }

  /* ---------- المحادثة ---------- */
  function openChat(cid) {
    const c = chatsList().find(x => x.id === cid);
    leaveChat();
    cur = cid; nodes = new Map(); scrollNext = true;
    $("chatTitle").textContent = c.name; $("chatAv").textContent = c.av;
    $("msgs").replaceChildren(); show("chat");
    unChat = onSnapshot(query(msgsCol(cid), orderBy("at"), limitToLast(150)), s => {
      drawMsgs(s); markRead();
    }, e => { console.warn(e); toast("مش قادر أفتح المحادثة"); });
  }
  function leaveChat() {
    off(unChat); unChat = null;
    if (rec) stopRec(false);
    if (cur) markRead();
    cur = null;
  }
  function markRead() { if (cur) localStorage.setItem(readKey(cur), String(Math.max(Date.now(), ms(lastMsg[cur]?.at)))); }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { markRead(); drawList(); } });

  function drawMsgs(s) {
    const box = $("msgs");
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    const seen = new Set(), out = [];
    let prevDay = "";
    for (const d of s.docs) {
      const m = { id: d.id, ...d.data({ serverTimestamps: "estimate" }) };
      seen.add(d.id);
      let n = nodes.get(d.id);
      if (!n) { n = msgNode(m); nodes.set(d.id, n); }
      n.querySelector(".time").textContent = hhmm(m.at);
      const dk = dayKey(m.at);
      if (dk !== prevDay) { out.push(el("div", "sep", dayLabel(m.at))); prevDay = dk; }
      out.push(n);
    }
    for (const id of [...nodes.keys()]) if (!seen.has(id)) nodes.delete(id);
    if (!out.length) out.push(el("div", "sep", "ابدأ الكلام 👋"));
    box.replaceChildren(...out);
    if (atBottom || scrollNext) { box.scrollTop = box.scrollHeight; scrollNext = false; }
  }

  const urls = new Map();
  const audioUrl = p => { if (!urls.has(p)) urls.set(p, getDownloadURL(ref(st, p))); return urls.get(p); };

  function msgNode(m) {
    const mine = m.from === me.uid;
    const w = el("div", "msg " + (mine ? "me" : "them") + (m.type === "alert" ? " alert" : ""));
    if (cur === "family" && !mine) w.append(el("div", "who", nameOf(m.from)));
    if (m.type === "voice") {
      const a = document.createElement("audio");
      a.controls = true; a.preload = "none";
      w.append(a);
      audioUrl(m.path).then(u => { a.src = u; }).catch(() => a.replaceWith(el("div", "mut", "🎤 الرسالة الصوتية مش متاحة")));
    } else {
      w.append(el("div", "txt", (m.type === "alert" ? "🚨 " : "") + m.text));
    }
    w.append(el("div", "time"));
    if (mine) {
      const ask = () => { if (confirm("تمسح الرسالة دي عند الكل؟")) run(null, () => delMsg(m)); };
      let t;
      w.addEventListener("contextmenu", e => { e.preventDefault(); clearTimeout(t); ask(); });
      w.addEventListener("touchstart", e => { if (e.target.tagName !== "AUDIO") t = setTimeout(ask, 650); }, { passive: true });
      for (const ev of ["touchend", "touchmove", "touchcancel"]) w.addEventListener(ev, () => clearTimeout(t), { passive: true });
    }
    return w;
  }
  async function delMsg(m) {
    const cid = cur;
    if (m.type === "voice") await deleteObject(ref(st, m.path)).catch(e => console.warn(e));
    await deleteDoc(doc(msgsCol(cid), m.id));
  }

  function addMsg(cid, data) {
    scrollNext = true;
    // مش بنستنى الرفع عشان الرسالة تظهر فورًا حتى لو النت ضعيف
    return addDoc(msgsCol(cid), { ...data, from: me.uid, at: serverTimestamp() })
      .catch(e => { console.error(e); toast("الرسالة موصلتش — جرّب تاني"); });
  }

  const txt = $("txt");
  function syncComposer() {
    txt.style.height = "auto"; txt.style.height = Math.min(txt.scrollHeight, 130) + "px";
    const has = !!txt.value.trim();
    $("sendBtn").classList.toggle("hide", !has); $("mic").classList.toggle("hide", has);
  }
  txt.oninput = syncComposer;
  txt.onkeydown = e => {
    if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer:coarse)").matches) { e.preventDefault(); $("composer").requestSubmit(); }
  };
  $("composer").onsubmit = e => {
    e.preventDefault();
    const t = txt.value.trim();
    if (!t || !cur) return;
    txt.value = ""; syncComposer(); txt.focus();
    addMsg(cur, { type: "text", text: t.slice(0, 2000) });
  };

  /* ---------- الفويس ---------- */
  let rec = null, recStream = null, chunks = [], recStart = 0, recTimer = null;
  const MAX_SEC = 180;
  $("mic").onclick = () => run($("mic"), startRec);
  $("recCancel").onclick = () => stopRec(false);
  $("recSend").onclick = () => stopRec(true);

  async function startRec() {
    if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) throw userErr("المتصفح ده مش بيدعم تسجيل الصوت");
    try { recStream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { throw userErr("لازم تسمح للتطبيق يستخدم المايك"); }
    const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg"].find(t => MediaRecorder.isTypeSupported(t));
    rec = new MediaRecorder(recStream, mime ? { mimeType: mime } : undefined);
    chunks = [];
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.start(250);
    recStart = Date.now();
    $("composer").classList.add("hide"); $("recBar").classList.remove("hide");
    const tick = () => {
      const s = Math.floor((Date.now() - recStart) / 1000);
      $("recTime").textContent = `${Math.floor(s / 60)}:${two(s % 60)}`;
      if (s >= MAX_SEC) stopRec(true);
    };
    tick(); recTimer = setInterval(tick, 500);
    navigator.vibrate?.(40);
  }
  function stopRec(send) {
    const r = rec, cid = cur, dur = Math.round((Date.now() - recStart) / 1000);
    if (!r) return;
    rec = null; clearInterval(recTimer);
    $("recBar").classList.add("hide"); $("composer").classList.remove("hide");
    r.onstop = () => {
      recStream?.getTracks().forEach(t => t.stop()); recStream = null;
      if (!send || !cid) return;
      if (dur < 1) { toast("التسجيل قصير أوي"); return; }
      const type = (r.mimeType || chunks[0]?.type || "audio/webm").split(";")[0];
      run(null, () => sendVoice(cid, new Blob(chunks, { type }), Math.min(dur, 300)));
    };
    r.stop();
  }
  async function sendVoice(cid, blob, dur) {
    const ext = { "audio/mp4": "m4a", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/aac": "aac" }[blob.type] || "webm";
    const path = `families/${fid}/chats/${cid}/${me.uid}_${Date.now()}.${ext}`;
    toast("بيتبعت… 🎤", false, 1500);
    await uploadBytes(ref(st, path), blob, { contentType: blob.type });
    await addMsg(cid, { type: "voice", path, dur });
  }

  /* ---------- التنبيهات السريعة ---------- */
  const PRESETS = ["وصلت بالسلامة ✅", "أنا في الطريق 🚗", "اتصلوا بيا ضروري ☎️", "محتاج مساعدة دلوقتي 🆘", "الأكل جاهز 🍽️", "كلّموني لما تفضوا"];
  let sheetTarget = "family";
  function openSheet(cid) {
    sheetTarget = cid;
    $("sheetTo").textContent = cid === "family" ? "— لكل العيلة" : "— لـ " + chatsList().find(c => c.id === cid)?.name;
    $("presets").replaceChildren(...PRESETS.map(p => {
      const b = el("button", "preset", p); b.onclick = () => sendAlert(p); return b;
    }));
    $("customAlert").value = "";
    $("sheet").classList.remove("hide");
  }
  function sendAlert(text) {
    text = text.trim().slice(0, 200);
    if (!text) return;
    $("sheet").classList.add("hide");
    addMsg(sheetTarget, { type: "alert", text });
    toast("🚨 التنبيه اتبعت");
  }
  $("sos").onclick = () => openSheet("family");
  $("alertBtn").onclick = () => openSheet(cur || "family");
  $("sendCustom").onclick = () => sendAlert($("customAlert").value);
  $("closeSheet").onclick = () => $("sheet").classList.add("hide");
  $("sheet").onclick = e => { if (e.target.id === "sheet") $("sheet").classList.add("hide"); };

  /* ---------- الإعدادات ---------- */
  function renderSettings() {
    const owner = fam.owner === me.uid;
    $("setName").value = fam.names?.[me.uid] || "";
    $("myCode").textContent = fam.joinCode;
    $("newCode").classList.toggle("hide", !owner);
    $("leave").classList.toggle("hide", owner);
    $("members").replaceChildren(...fam.members.map(u => {
      const r = el("div", "mem");
      r.append(el("div", "av", initial(nameOf(u))), el("span", null, nameOf(u) + (u === me.uid ? " (إنت)" : "")));
      if (u === fam.owner) r.append(el("span", "tag", "المسؤول"));
      if (owner && u !== me.uid) {
        const x = el("button", null, "إزالة");
        x.onclick = () => { if (confirm(`تشيل ${nameOf(u)} من العيلة؟ هنغيّر كود الدعوة كمان.`)) run(x, () => removeMember(u)); };
        r.append(x);
      }
      return r;
    }));
    pushStateText();
  }
  $("saveName").onclick = () => run($("saveName"), async () => {
    const n = $("setName").value.trim().slice(0, 30);
    if (!n) throw userErr("الاسم فاضي");
    await updateDoc(famRef(), { [`names.${me.uid}`]: n });
    toast("اتحفظ ✅");
  });
  $("shareCode").onclick = async () => {
    const link = location.origin + location.pathname;
    const text = `انضم لعيلتنا على تطبيق "عيلتنا" 🏠\n1) افتح: ${link}\n2) اعمل حساب\n3) اكتب كود الدعوة: ${fam.joinCode}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast("اتنسخ — ابعته لأي حد من العيلة"); }
    } catch {}
  };
  async function rotateCode() {
    const old = fam.joinCode, code = genCode(), b = writeBatch(db);
    b.update(famRef(), { joinCode: code });
    b.delete(doc(db, "invites", old));
    b.set(doc(db, "invites", code), { familyId: fid });
    await b.commit();
  }
  $("newCode").onclick = () => {
    if (confirm("الكود القديم هيبطل يشتغل. تكمّل؟")) run($("newCode"), async () => { await rotateCode(); toast("اتعمل كود جديد"); });
  };
  async function removeMember(u) {
    await updateDoc(famRef(), { members: arrayRemove(u) });
    await rotateCode();
    toast("اتشال من العيلة واتغيّر الكود");
  }
  $("leave").onclick = () => {
    if (!confirm("متأكد إنك عايز تسيب العيلة؟")) return;
    run($("leave"), async () => {
      const f = famRef();
      await setDoc(doc(db, "users", me.uid), { familyId: null }, { merge: true });
      await updateDoc(f, { members: arrayRemove(me.uid) });
      history.replaceState(null, "", location.pathname + location.search);
    });
  };
  $("logout").onclick = () => logout();
  async function logout() {
    // نشيل جهازك من الإشعارات قبل الخروج عشان محدش يوصله رسايل العيلة على الجهاز ده
    const t = localStorage.getItem("pushToken");
    if (t && me) {
      await setDoc(doc(db, "users", me.uid), { tokens: arrayRemove(t) }, { merge: true }).catch(() => {});
      if (msging) await deleteToken(msging).catch(() => {});
      localStorage.removeItem("pushToken");
    }
    history.replaceState(null, "", location.pathname + location.search);
    await signOut(auth);
  }

  /* ---------- الإشعارات ---------- */
  let msging = null;
  const pushReady = isSupported().then(ok => { if (ok) msging = getMessaging(app); return ok; }).catch(() => false);
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;

  async function enablePush(silent) {
    const ok = await pushReady;
    if (!ok) {
      if (!silent) throw userErr(isIOS && !standalone
        ? "على الآيفون: من Safari اضغط زرار المشاركة ⬆️ ثم «Add to Home Screen»، وافتح التطبيق من الأيقونة وفعّل الإشعارات"
        : "المتصفح ده مش بيدعم الإشعارات");
      return;
    }
    if (!self.VAPID_KEY || self.VAPID_KEY === "REPLACE_ME") { if (!silent) throw userErr("مفتاح الإشعارات (VAPID) لسه متحطش في الإعدادات"); return; }
    if (Notification.permission !== "granted") {
      if (silent) return;
      if (await Notification.requestPermission() !== "granted") throw userErr("الإشعارات مقفولة — افتحها من إعدادات المتصفح");
    }
    const reg = await navigator.serviceWorker.ready;
    const t = await getToken(msging, { vapidKey: self.VAPID_KEY, serviceWorkerRegistration: reg });
    const old = localStorage.getItem("pushToken");
    if (t && t !== old) {
      const upd = { tokens: arrayUnion(t) };
      await setDoc(doc(db, "users", me.uid), upd, { merge: true });
      if (old) await setDoc(doc(db, "users", me.uid), { tokens: arrayRemove(old) }, { merge: true }).catch(() => {});
      localStorage.setItem("pushToken", t);
    }
    if (!silent) toast("الإشعارات اتفعّلت 🔔");
    checkPush();
  }
  function pushOn() { return "Notification" in window && Notification.permission === "granted" && !!localStorage.getItem("pushToken"); }
  function checkPush() {
    $("pushHint").classList.toggle("hide", pushOn());
    if (isIOS && !standalone) $("pushHintTxt").textContent = "📲 على الآيفون: ضيف التطبيق للشاشة الرئيسية (مشاركة ⬆️ ← Add to Home Screen) عشان الإشعارات تشتغل";
    pushStateText();
  }
  function refreshPush() { if (window.Notification?.permission === "granted") enablePush(true).catch(console.warn); } // تجديد التوكن
  function pushStateText() { $("pushState").textContent = pushOn() ? "✅ مفعّلة على الجهاز ده" : "❌ مش مفعّلة على الجهاز ده"; }
  $("pushBtn").onclick = () => run($("pushBtn"), () => enablePush(false));
  $("pushBtn2").onclick = () => run($("pushBtn2"), () => enablePush(false));
}
