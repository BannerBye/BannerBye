#!/usr/bin/env python3
"""
v0.4.21 — oogst knopteksten (weigeren / instellingen / opslaan / accepteren) uit de
vertaalbestanden van open-source cookiesoftware, zodat nieuwe talen uit de bron komen
in plaats van uit meldingen. Gebruik:
  git clone --depth 1 https://github.com/kiprotect/klaro.git        $SRC/klaro
  git clone --depth 1 https://github.com/AmauriC/tarteaucitron.js.git $SRC/tarteaucitron.js
  git clone --depth 1 https://github.com/orestbida/cookieconsent.git $SRC/cookieconsent
  SRC=... OUT=cand.json python3 scripts/keywords/harvest-cmp.py
  node --experimental-strip-types scripts/keywords/compare.mjs cand.json
De vergelijking toont alleen teksten die keywords.ts nog niet kent, met een vlag als
ze op accepteren lijken. Handmatig filteren blijft nodig (zie de v0.4.21-blokken).
"""
import json, re, glob, os, sys, yaml
S=os.environ.get('SRC','/tmp/cmpsrc')
def norm(t):
    t=t.lower().replace('‘',"'").replace('’',"'").replace('ʼ',"'")
    t=re.sub(r'\s+',' ',t).strip()
    return t
cand={'reject':{},'step':{},'save':{},'accept':{}}
def add(cat,txt,src):
    if not isinstance(txt,str): return
    t=norm(txt)
    if len(t)<2 or len(t)>45 or '{' in t or '<' in t: return
    cand[cat].setdefault(t,set()).add(src)
# klaro
for f in glob.glob(S+'/klaro/src/translations/*.y*ml'):
    lang=os.path.basename(f).split('.')[0]
    if lang=='en' and 'ref' in f: continue
    try: d=yaml.safe_load(open(f,encoding='utf-8'))
    except Exception as e: continue
    if not isinstance(d,dict): continue
    add('reject',d.get('decline'),'klaro:'+lang)
    add('step',(d.get('consentNotice') or {}).get('learnMore'),'klaro:'+lang)
    add('accept',d.get('acceptAll'),'klaro:'+lang); add('accept',d.get('ok'),'klaro:'+lang); add('accept',d.get('acceptSelected'),'klaro:'+lang)
# tarteaucitron
for f in glob.glob(S+'/tarteaucitron.js/lang/tarteaucitron.*.js'):
    if f.endswith('.min.js'): continue
    lang=f.split('.')[-2]
    s=open(f,encoding='utf-8').read()
    def g(k):
        m=re.search(r'"%s"\s*:\s*"((?:[^"\\]|\\.)*)"'%k,s); return json.loads('"'+m.group(1)+'"') if m else None
    add('reject',g('denyAll'),'tac:'+lang); add('step',g('personalize'),'tac:'+lang); add('save',g('save'),'tac:'+lang)
    add('accept',g('allowAll'),'tac:'+lang); add('accept',g('acceptAll'),'tac:'+lang); add('accept',g('allow'),'tac:'+lang)
# orestbida
for f in glob.glob(S+'/cookieconsent/playground/src/translations/*.json'):
    lang=os.path.basename(f)[:-5]; d=json.load(open(f,encoding='utf-8'))
    def walk(o):
        if isinstance(o,dict):
            for k,v in o.items():
                if k=='acceptNecessaryBtn': add('reject',v,'cc:'+lang)
                elif k=='showPreferencesBtn': add('step',v,'cc:'+lang)
                elif k=='savePreferencesBtn': add('save',v,'cc:'+lang)
                elif k=='acceptAllBtn': add('accept',v,'cc:'+lang)
                else: walk(v)
    walk(d)
json.dump({k:{t:sorted(v) for t,v in d.items()} for k,d in cand.items()}, open(os.environ.get('OUT','cand.json'),'w'), ensure_ascii=False, indent=1)
print({k:len(v) for k,v in cand.items()})
