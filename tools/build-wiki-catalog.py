# Construit pop-catalog-wiki.json à partir du wiki Funko de Fandom
# (https://funko.fandom.com), dont le contenu est publié sous licence CC BY-SA.
#
# Le wiki tient, pour chaque gamme (Pop! Disney, Pop! Games, Pop! Marvel…), un
# tableau des Pop par numéro : nom, image, année, variantes (floquée, Chase,
# exclusivités…) et licence. Ce script lit ces pages par l'API MediaWiki
# publique du wiki, une page à la fois et sans se presser, puis écrit un
# fichier au même format que pop-catalog.json :
#   {"version":2, "source", "license", "imageBase", "items":[[nom, licence, image, numéro, année, note], …]}
# Les images restent hébergées par Fandom : on ne garde que le nom du fichier,
# l'app y ajoute imageBase (Special:FilePath redirige vers l'image).
#
# Une variante décrite dans la colonne « variantes » (« # Original # Flocked -
# Amazon # Soft Color - GameStop ») devient une Pop à part quand le wiki donne
# une image par variante : « Espeon (Soft Color) », avec sa photo et sa boutique.
#
# Usage : python3 tools/build-wiki-catalog.py pop-catalog-wiki.json
# Le fichier produit est sous licence CC BY-SA, comme sa source : voir
# licenses/pop-catalog-sources.txt.
import json, re, sys, time, urllib.parse, urllib.request

API = 'https://funko.fandom.com/api.php'
IMAGE_BASE = 'https://funko.fandom.com/wiki/Special:FilePath/'
AGENT = 'GrandLivreCatalog/1.0 (personal collection tracker; one request at a time)'
MAX_YEAR = 2027


def api(params):
    params = dict(params, format='json', formatversion='2')
    url = API + '?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={'User-Agent': AGENT})
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.load(res)


def list_pages():
    """Les pages « Pop! … » du wiki (les listes par gamme et quelques fiches isolées)."""
    titles, cont = [], {}
    while True:
        d = api(dict(action='query', list='allpages', apprefix='Pop!', aplimit='500', **cont))
        titles += [p['title'] for p in d['query']['allpages']]
        if 'continue' not in d:
            return titles
        cont = {'apcontinue': d['continue']['apcontinue']}


def wikitext(title):
    d = api(dict(action='parse', page=title, prop='wikitext'))
    return d.get('parse', {}).get('wikitext', '')


def clean(t):
    t = re.sub(r'\[\[File:[^\]]*\]\]', '', t)
    t = re.sub(r'\[\[(?:[^\]|]*\|)?([^\]]*)\]\]', r'\1', t)
    t = re.sub(r'<[^>]+>', ' ', t).replace("'''", '').replace("''", '')
    t = re.sub(r'\{\{[^}]*\}\}', '', t)
    return re.sub(r'\s+', ' ', t).strip(' |')


def parse_table(text):
    """Les lignes « !#884 / !Espeon / |images / |années / |variantes / |licence »."""
    rows = []
    for row in re.split(r'\n\|-+[^\n]*\n', text):
        m = re.match(r'\s*!\s*#\s*(\d{1,4})\s*\n!\s*(.*?)\n(?=\|)(.*)', row, re.S)
        if not m:
            continue
        number, name, rest = m.group(1), clean(m.group(2)), m.group(3)
        if not name:
            continue
        cells = re.split(r'\n\|(?!\|)', '\n' + rest)[1:]
        images = [i.strip() for i in re.findall(r'\[\[File:([^\]|]+)', rest)]
        years = [int(y) for y in re.findall(r'\b(20[0-3]\d)\b', rest) if 2010 <= int(y) <= MAX_YEAR]
        rows.append({'number': number, 'name': name, 'images': images, 'years': years,
                     'variants': clean(cells[2]) if len(cells) > 2 else '',
                     'licence': clean(cells[-1]) if cells else ''})
    return rows


def image_name(f):
    # Une adresse sans espace ni caractère réservé : MediaWiki lit « _ » comme une espace.
    return urllib.parse.quote(f.strip().replace(' ', '_'), safe="_-.()!") if f else ''


def to_items(rows):
    items, seen = [], set()
    for e in rows:
        year = str(min(e['years'])) if e['years'] else ''
        lic = e['licence'][:60]
        variants = [v.strip() for v in re.split(r'\s*#\s*', e['variants']) if v.strip()]
        out = [[e['name'][:80], lic, image_name(e['images'][0]) if e['images'] else '', e['number'], year, '']]
        if len(variants) > 1 and len(variants) == len(e['images']):
            out = []
            for i, v in enumerate(variants):
                label, _, shop = v.partition(' - ')
                label, shop = label.strip(), shop.strip()
                plain = label.lower() in ('original', 'regular', 'standard', 'common')
                name = e['name'] if plain else '%s (%s)' % (e['name'], label)
                y = str(e['years'][i]) if i < len(e['years']) else year
                out.append([name[:80], lic, image_name(e['images'][i]), e['number'], y, ('Exclusivité ' + shop)[:120] if shop else ''])
        for item in out:
            key = (item[0].lower(), item[3])
            if key in seen:
                continue
            seen.add(key)
            while item and item[-1] == '':
                item.pop()
            items.append(item)
    return items


def main(out_path):
    titles = list_pages()
    rows = []
    for t in titles:
        try:
            found = parse_table(wikitext(t))
        except Exception as err:   # une page qui refuse : on continue avec les autres
            print('  ! %s : %s' % (t, err))
            found = []
        if found:
            print('  %-32s %5d' % (t, len(found)))
        rows += found
        time.sleep(0.4)
    items = to_items(rows)
    items.sort(key=lambda r: (r[0].lower(), r[3] if len(r) > 3 else ''))
    out = {'version': 2,
           'source': 'Funko Wiki (https://funko.fandom.com), contenu sous licence CC BY-SA. Construit le '
                     + time.strftime('%Y-%m-%d') + '.',
           'license': 'CC BY-SA 3.0',
           'imageBase': IMAGE_BASE,
           'items': items}
    json.dump(out, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('%d Pop (%d pages lues) · %d avec image' % (len(items), len(titles), sum(1 for r in items if len(r) > 2 and r[2])))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('usage : python3 tools/build-wiki-catalog.py pop-catalog-wiki.json')
    main(sys.argv[1])
