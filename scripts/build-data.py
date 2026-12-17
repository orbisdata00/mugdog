import csv, json, re, sys, html
src, dest = sys.argv[1], sys.argv[2]
rows = list(csv.DictReader(open(src, encoding='utf-8-sig')))
P = {}
for x in rows: P.setdefault(x['Handle'], []).append(x)
def plain(h):
    h = re.sub(r'<(br|/p|/li|/h\d)[^>]*>', '\n', h or '')
    h = re.sub(r'<[^>]+>', '', h)
    return re.sub(r'\n\s*\n+', '\n', html.unescape(h)).strip()
def num(s):
    try: return float(s)
    except: return None
out = []
excluded_brand = re.compile(r'stranger\s*things|hawkins|upside\s*down|be an eleven|steve harrington', re.I)
for handle, rs in P.items():
    f = rs[0]
    if f['Status'] != 'active': continue
    if excluded_brand.search(' '.join((handle, f['Title'], f['Body (HTML)'], f['Tags']))): continue
    imgs = sorted({(int(r['Image Position'] or 0), r['Image Src']) for r in rs if r['Image Src']})
    images = [u for _, u in imgs]
    if not images: continue
    variants = []
    for r in rs:
        if r['Variant Price']:
            variants.append({'name': r['Option1 Value'] or 'Default Title', 'sku': r['Variant SKU'],
                'price': num(r['Variant Price']), 'compare': num(r['Variant Compare At Price']),
                'qty': int(float(r['Variant Inventory Qty'] or 0)), 'policy': r['Variant Inventory Policy'], 'track': bool(r['Variant Inventory Tracker'])})
    if not variants: continue
    prices = [v['price'] for v in variants if v['price'] is not None]
    v0 = variants[0]
    soldout = all(v['track'] and v['policy'] == 'deny' and v['qty'] <= 0 for v in variants)
    out.append({'h': handle, 't': f['Title'].strip(), 'd': plain(f['Body (HTML)'])[:1200],
        'type': f['Type'], 'cat': f['Product Category'].split('>')[-1].strip(),
        'tags': [t.strip() for t in f['Tags'].split(',') if t.strip()],
        'img': images[:6], 'price': min(prices), 'compare': v0['compare'] if (v0['compare'] or 0) > min(prices) else None,
        'v': variants if len(variants) > 1 or variants[0]['name'] != 'Default Title' else [],
        'sold': soldout, 'mat': f.get('Drinkware material (product.metafields.shopify.drinkware-material)') or f.get('Bag/Case material (product.metafields.shopify.bag-case-material)', '')})
json.dump(out, open(dest, 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(out), 'products', sum(p['sold'] for p in out), 'sold out')
