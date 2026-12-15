#!/usr/bin/env python3
"""Lista páginas da Funko Pop Wiki (MediaWiki API) e salva em CSV.

  python funko_wiki.py --list-categories
  python funko_wiki.py --out funkos.csv [--category NOME]
  python funko_wiki.py --complete --out funkos_completo.csv [--limit N]
"""
import argparse, csv, re, sys, time
import requests

API = "https://funko.fandom.com/api.php"
DELAY = 0.5
S = requests.Session()
S.headers["User-Agent"] = "funko-wiki-script/1.0 (educational; contact: none)"
_last = 0.0


def api(**params):
    global _last
    wait = DELAY - (time.time() - _last)
    if wait > 0:
        time.sleep(wait)
    params.update(format="json", formatversion="2")
    for i in range(4):
        try:
            r = S.get(API, params=params, timeout=30)
            _last = time.time()
            r.raise_for_status()
            return r.json()
        except requests.RequestException as e:
            if i == 3:
                raise
            time.sleep(2 ** i)


def paginate(**params):
    cont = {}
    while True:
        d = api(**params, **cont)
        yield d
        if "continue" not in d:
            return
        cont = d["continue"]


def list_categories(limit=50):
    out = []
    for d in paginate(action="query", list="allcategories", aclimit=500,
                      acprop="size", acmin=50):
        out += [(c["category"], c["pages"]) for c in d["query"]["allcategories"]]
    out.sort(key=lambda x: -x[1])
    return out[:limit]


def list_pages(category=None):
    if category:
        it = paginate(action="query", list="categorymembers",
                      cmtitle="Category:" + category, cmnamespace=0,
                      cmlimit=500, cmtype="page")
        key = lambda d: d["query"]["categorymembers"]
    else:
        it = paginate(action="query", list="allpages", apnamespace=0,
                      aplimit=500, apfilterredir="nonredirects")
        key = lambda d: d["query"]["allpages"]
    for d in it:
        for p in key(d):
            yield p["pageid"], p["title"]


def save_basic(path, category):
    n = 0
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["pageid", "title", "url"])
        for pid, t in list_pages(category):
            w.writerow([pid, t, "https://funko.fandom.com/wiki/" + t.replace(" ", "_")])
            n += 1
    return n


# ---------- extração detalhada ----------
def template_params(text):
    """Parâmetros do primeiro template {{...}} (ItemBox/PopInfo), chaves em minúsculas."""
    m = re.search(r"\{\{\s*(?:Pop!?\s*ItemBox|PopInfo)[^|}]*\|(.*?)\n?\}\}", text, re.S | re.I)
    body = m.group(1) if m else ""
    body = re.sub(r"\[\[([^\]|]*\|)?([^\]]*)\]\]", lambda x: x.group(2), body)
    out = {}
    for part in re.split(r"\|", body):
        if "=" in part:
            k, v = part.split("=", 1)
            out[k.strip().lower()] = re.sub(r"'{2,3}|<[^>]+>", "", v).strip()
    return out


def clean(v):
    return "" if v in ("", "?", "??", "???") else v


VARIANT_WORDS = ["Chase", "Exclusive", "Glow in the Dark", "GITD", "Metallic", "Flocked",
                 "Diamond", "Convention", "Vaulted", "Signed", "Black Light", "Glitter",
                 "Translucent", "Glow", "Chrome", "Pearlescent", "Holographic"]


def variant(title, text, cats):
    paren = " ".join(re.findall(r"\(([^)]*)\)", title))
    first = re.sub(r"\{\{.*?\}\}", "", text, flags=re.S)[:600]
    blob = " ".join([title, paren, first, " ".join(cats)])
    found = [w for w in VARIANT_WORDS if re.search(r"\b%s\b" % re.escape(w), blob, re.I)]
    return "; ".join(dict.fromkeys(found))


def parse(title, wikitext, cats):
    p = template_params(wikitext)
    first = re.sub(r"\{\{.*?\}\}", "", wikitext, flags=re.S)[:800]
    pop = clean(p.get("number in line") or p.get("item") or p.get("number") or "")
    if not pop:
        m = (re.search(r"number\s+#?(\d+)", first, re.I)
             or re.search(r"\b(\d+)(?:st|nd|rd|th)\s+Funko Pop", first, re.I)
             or re.search(r"Pop!?\s*#\s*(\d+)", first))
        pop = m.group(1) if m else ""
    if not pop:
        m = re.match(r"(\d{1,4}) [A-Za-z]", title)
        pop = m.group(1).lstrip("0") if m and len(m.group(1)) < 3 else ""
    pm = re.search(r"\d+", pop)
    fr = clean(p.get("series") or p.get("franchise") or p.get("universe") or "")
    if not fr:
        m = re.search(r"from the (?:[\w\-]+ )?(?:franchise|series|movie|film|TV[- ]series|game)\s+'{0,2}([^'.,]+)", first)
        fr = m.group(1).strip() if m else ""
    year = clean(p.get("year released") or p.get("release date") or p.get("year") or "")
    ym = re.search(r"\b(?:19|20)\d{2}\b", year) or re.search(
        r"released in (?:\w+ )?((?:19|20)\d{2})", first)
    ytxt = (ym.group(1) if ym and ym.lastindex else ym.group(0)) if ym else ""
    return {
        "title": title,
        "pop_number": pm.group(0) if pm else "",
        "pop_line": p.get("pop! line") or p.get("line") or "",
        "franchise": fr,
        "year": ytxt,
        "variant": variant(title, wikitext, cats),
        "categories": "; ".join(cats[:8]),
        "url": "https://funko.fandom.com/wiki/" + title.replace(" ", "_"),
    }


def fetch_page(title):
    d = api(action="query", prop="revisions|categories", titles=title,
            rvprop="content", rvslots="main", cllimit=100)
    p = d["query"]["pages"][0]
    if p.get("missing") or "revisions" not in p:
        return "", []
    txt = p["revisions"][0]["slots"]["main"]["content"]
    cats = [c["title"].replace("Category:", "") for c in p.get("categories", [])]
    return txt, cats


def save_complete(path, category, limit):
    cols = ["title", "pop_number", "pop_line", "franchise", "year", "variant", "categories", "url"]
    pages = [t for _, t in list_pages(category)]
    if limit:
        pages = pages[:limit]
    n = 0
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        for i, t in enumerate(pages, 1):
            try:
                txt, cats = fetch_page(t)
                w.writerow(parse(t, txt, cats))
                n += 1
            except Exception as e:
                print(f"erro em {t!r}: {e}", file=sys.stderr)
            if i % 50 == 0:
                f.flush()
                print(f"{i}/{len(pages)}", file=sys.stderr)
    return n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list-categories", action="store_true")
    ap.add_argument("--out", default="funkos.csv")
    ap.add_argument("--category")
    ap.add_argument("--complete", action="store_true",
                    help="lê cada página e extrai pop/franquia/ano/variante")
    ap.add_argument("--limit", type=int, help="máx. de páginas")
    a = ap.parse_args()
    if a.list_categories:
        for c, n in list_categories():
            print(f"{n:7d}  {c}")
        return
    if a.complete:
        n = save_complete(a.out, a.category, a.limit)
    else:
        n = save_basic(a.out, a.category)
    print(f"{n} páginas salvas em {a.out}")


if __name__ == "__main__":
    main()
