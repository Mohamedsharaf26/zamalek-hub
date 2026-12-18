#!/usr/bin/env python3
"""يسحب آخر فيديوهات القنوات من RSS بتاع يوتيوب (مجاني، بدون مفتاح) ويصنفها ويكتب data/videos.json"""
import html as htmllib, json, os, re, sys, urllib.parse, urllib.request, xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NS = {"a": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015",
      "m": "http://search.yahoo.com/mrss/"}
UA = {"User-Agent": "Mozilla/5.0 (compatible; ZamalekHub/1.0)", "Accept-Language": "ar,en;q=0.8"}

HIGHLIGHT_WORDS = ["ملخص", "أهداف", "اهداف", "هدف", "highlights", "goals", "حصاد المباراة"]
NEWS_WORDS = ["عاجل", "أخبار", "اخبار", "صفقة", "رسميا", "رسمياً", "تقرير", "مؤتمر", "قرار", "تعاقد", "إصابة", "اصابة"]
ANALYSIS_WORDS = ["تحليل", "رأي", "راي", "ستوديو", "نقاش", "كواليس", "هجوم", "ينتقد", "يحلل", "حوار"]


def get(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def resolve_channel_id(ref):
    if ref.startswith("UC") and len(ref) >= 20:
        return ref
    if ref.startswith("@"):
        html = get(f"https://www.youtube.com/{urllib.parse.quote(ref)}").decode("utf-8", "ignore")
        m = re.search(r'"(?:channelId|externalId)":"(UC[\w-]{20,})"', html) or \
            re.search(r'channel_id=(UC[\w-]{20,})', html)
        if m:
            return m.group(1)
    if ref.startswith("search:"):
        # بحث باسم القناة في يوتيوب (فلتر قنوات) وأخذ أول نتيجة
        q = urllib.parse.quote(ref[7:].strip())
        html = get(f"https://www.youtube.com/results?search_query={q}&sp=EgIQAg%253D%253D").decode("utf-8", "ignore")
        m = re.search(r'"channelRenderer":\{"channelId":"(UC[\w-]{20,})"', html) or \
            re.search(r'"browseId":"(UC[\w-]{20,})"', html)
        if m:
            return m.group(1)
    raise ValueError(f"مش قادر أحدد channel_id لـ {ref}")


def classify(title, ch_type):
    t = title.lower()
    if any(w in t for w in (w.lower() for w in HIGHLIGHT_WORDS)):
        return "highlights"
    if ch_type == "analyst" or any(w in t for w in ANALYSIS_WORDS):
        return "analysis"
    if any(w in t for w in NEWS_WORDS) or ch_type in ("news", "official"):
        return "news"
    return "news"


def fetch_channel(ch, keywords, limit):
    cid = resolve_channel_id(ch["channel"])
    root = ET.fromstring(get(f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}"))
    out = []
    print(f"   ← {ch['name']} = قناة يوتيوب \"{root.findtext('a:title', '', NS)}\" ({cid})")
    for e in root.findall("a:entry", NS)[:limit]:
        title = e.findtext("a:title", "", NS)
        if not ch.get("zamalek_only", True):
            if not any(k.lower() in title.lower() for k in keywords):
                continue
        vid = e.findtext("yt:videoId", "", NS)
        out.append({
            "id": vid,
            "title": title,
            "channel": ch["name"],
            "published": e.findtext("a:published", "", NS),
            "thumb": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
            "url": f"https://www.youtube.com/watch?v={vid}",
            "category": classify(title, ch.get("type", "news")),
        })
    return out


CAT_ICON = {"news": "📰 أخبار", "highlights": "⚽ ملخص", "analysis": "🎙 تحليل"}


def notify_telegram(new_videos):
    """يبعت الفيديوهات الجديدة على تليجرام (لو TELEGRAM_BOT_TOKEN و TELEGRAM_CHAT_ID متظبطين)."""
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if not (token and chat) or not new_videos:
        return
    now = datetime.now(timezone.utc)
    fresh = []
    for v in new_videos:  # تجاهل الفيديوهات القديمة (أكتر من 24 ساعة) عشان ما نغرقش القناة
        try:
            age = now - datetime.fromisoformat(v["published"])
        except Exception:
            continue
        if age.total_seconds() < 86400:
            fresh.append(v)
    for v in sorted(fresh, key=lambda x: x["published"])[:8]:
        text = (f"{CAT_ICON.get(v['category'], '')}\n<b>{htmllib.escape(v['title'])}</b>\n"
                f"{htmllib.escape(v['channel'])}\n{v['url']}")
        data = urllib.parse.urlencode({"chat_id": chat, "text": text, "parse_mode": "HTML"}).encode()
        try:
            urllib.request.urlopen(urllib.request.Request(
                f"https://api.telegram.org/bot{token}/sendMessage", data=data), timeout=30).read()
            print(f"TG  أُرسل: {v['title'][:50]}")
        except Exception as ex:
            print(f"TG ERR: {type(ex).__name__}", file=sys.stderr)


def main():
    cfg = json.loads((ROOT / "channels.json").read_text(encoding="utf-8"))
    out_path = ROOT / "data" / "videos.json"
    old = {}
    if out_path.exists():
        try:
            old = {v["id"]: v for v in json.loads(out_path.read_text(encoding="utf-8")).get("videos", [])}
        except Exception:
            pass
    videos = dict(old)
    errors = []
    for ch in cfg["channels"]:
        if "ضيف_هنا" in ch["channel"]:
            continue
        try:
            for v in fetch_channel(ch, cfg["keywords"], cfg.get("max_per_channel", 15)):
                videos[v["id"]] = v
            print(f"OK  {ch['name']}")
        except Exception as ex:
            errors.append(f"{ch['name']}: {ex}")
            print(f"ERR {ch['name']}: {ex}", file=sys.stderr)
    items = sorted(videos.values(), key=lambda v: v["published"], reverse=True)[: cfg.get("max_total", 300)]
    out_path.write_text(json.dumps({
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "videos": items,
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(items)} فيديو | أخطاء: {len(errors)}")
    if old:  # أول تشغيل (قاعدة فاضية) ما نبعتش إشعارات
        notify_telegram([v for v in items if v["id"] not in old])


if __name__ == "__main__":
    main()
