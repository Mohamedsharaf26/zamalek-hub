// بيبعت إشعار لكل فرد في المحادثة لما توصل رسالة جديدة (والتطبيق مقفول)
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");

initializeApp();

// لو عايز خصوصية أكتر: خليها false والإشعار هيقول "رسالة جديدة" من غير نص الرسالة
const SHOW_PREVIEW = true;

exports.notifyFamily = onDocumentCreated(
  { document: "families/{fid}/chats/{cid}/messages/{mid}", region: "europe-west1" },
  async event => {
    const m = event.data?.data();
    if (!m) return;
    const { fid, cid } = event.params;
    const db = getFirestore();

    const fam = (await db.doc(`families/${fid}`).get()).data();
    if (!fam) return;
    const audience = cid === "family" ? fam.members : cid.split("_");
    const to = audience.filter(u => u !== m.from && fam.members.includes(u));
    if (!to.length) return;

    const users = await db.getAll(...to.map(u => db.doc(`users/${u}`)));
    const targets = [];
    for (const s of users) for (const t of s.get("tokens") || []) targets.push({ uid: s.id, token: t });
    if (!targets.length) return;

    const sender = fam.names?.[m.from] || "حد من العيلة";
    const title = cid === "family" ? `${sender} · ${fam.name}` : sender;
    const body =
      m.type === "alert" ? `🚨 ${m.text}` :
      m.type === "voice" ? "🎤 رسالة صوتية" :
      SHOW_PREVIEW ? String(m.text).slice(0, 140) : "رسالة جديدة";

    // data-only عشان الـ service worker هو اللي يعرض الإشعار بشكلنا
    const res = await getMessaging().sendEachForMulticast({
      tokens: targets.map(t => t.token),
      data: { title, body, cid, type: m.type },
      webpush: { headers: { Urgency: m.type === "alert" ? "high" : "normal", TTL: "86400" } }
    });

    // تنظيف الأجهزة اللي اتشالت أو التوكن بتاعها بقى قديم
    const dead = {};
    res.responses.forEach((r, i) => {
      const code = r.error?.code;
      if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token") {
        (dead[targets[i].uid] ||= []).push(targets[i].token);
      }
    });
    await Promise.all(Object.entries(dead).map(([u, toks]) =>
      db.doc(`users/${u}`).update({ tokens: FieldValue.arrayRemove(...toks) })));
  }
);
