"""Haalt de knopteksten uit de taalbestanden van Klaro en tarteaucitron.

Alleen als DATA gelezen (YAML via safe_load, JS via een regex op "sleutel": "tekst"),
nooit als code uitgevoerd: het zijn gedownloade pakketten.
Gebruik: python3 -I extract_vendor.py <map met uitgepakte npm-pakketten> <uitvoer.json>
De pakketmappen heten klaro-<versie> en tarteaucitronjs-<versie>.
"""
import sys, os, re, json, yaml
src=sys.argv[1]; outp=sys.argv[2]
out={}
def add(lang,b,t,s):
    if not isinstance(t,str): return
    t=re.sub(r'<[^>]+>','',t).strip()
    if not t or len(t)>60: return
    out.setdefault(lang,{}).setdefault(b,[]).append({'t':t,'src':s})
import glob
tdir=glob.glob(os.path.join(src,'tarteaucitronjs-*/package/lang'))[0]
tmap={'se':'sv','cn':'zh','no':'nb'}
for f in sorted(os.listdir(tdir)):
    m=re.match(r'^tarteaucitron\.(\w+)\.js$',f)
    if not m: continue
    lang=tmap.get(m.group(1),m.group(1)); txt=open(os.path.join(tdir,f),encoding='utf-8').read()
    def g(k):
        mm=re.search(r'"%s"\s*:\s*"((?:[^"\\]|\\.)*)"'%k,txt)
        return json.loads('"'+mm.group(1)+'"') if mm else None
    for k in ['deny','denyAll']: add(lang,'reject',g(k),'tarteaucitron.'+k)
    add(lang,'ambiguous',g('save'),'tarteaucitron.save')
    add(lang,'stepInto',g('personalize'),'tarteaucitron.personalize')
    for k in ['allow','allowAll','acceptAll','close','closeBanner']: add(lang,'accept',g(k),'tarteaucitron.'+k)
kdir=glob.glob(os.path.join(src,'klaro-*/package/src/translations'))[0]
kmap={'no':'nb','sr_cyrl':'sr-Cyrl'}
for f in sorted(os.listdir(kdir)):
    if not f.endswith('.yml') or 'ref' in f: continue
    lang=kmap.get(f[:-4],f[:-4]); L=yaml.safe_load(open(os.path.join(kdir,f),encoding='utf-8')) or {}
    add(lang,'reject',L.get('decline'),'klaro.decline')
    add(lang,'ambiguous',L.get('save'),'klaro.save')
    add(lang,'stepInto',(L.get('consentNotice') or {}).get('learnMore'),'klaro.learnMore')
    for k in ['acceptAll','acceptSelected','ok','close']: add(lang,'accept',L.get(k),'klaro.'+k)
json.dump(out,open(outp,'w'),ensure_ascii=False,indent=1)
print(len(out),' '.join(sorted(out)))

