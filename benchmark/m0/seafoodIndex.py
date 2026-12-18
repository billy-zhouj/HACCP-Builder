"""Local June 2022 edition only; pdfplumber 0.11.11. No professional decisions."""
import re, hashlib, json, collections
from pathlib import Path
import pdfplumber
from pdfplumber.utils import extract_text
base=Path(__file__).parent/'sources'
source=base/'guide-Seafood-202206.pdf'
out=base/'extract-Seafood'/'index.json'
sha=lambda b:hashlib.sha256(b).hexdigest()
digest=sha(source.read_bytes())
if digest!='28d166877548f821004ef76cdc5dcd139402c4ced9f9f1bd4407ba3dc301765c': raise ValueError('edition')
def check(v,*args):
    if not v: raise ValueError(args)
def box(b): return [round(x,2) for x in b] if b else None
def normal(s): return ' '.join((s or '').split())
def rotate(chars,h):
    return [dict(c,x0=h-c['bottom'],x1=h-c['top'],top=c['x0'],bottom=c['x1'],doctop=c['x0'],upright=True,width=c['height'],height=c['width']) for c in chars]
def cells(a,t):
    raw=t.extract()
    for j,r in enumerate(t.rows):
        for k,b in enumerate(r.cells):
            if not b: continue
            if any(not c['upright'] for c in a.chars) and raw[j][k]:
                cs=[c for c in a.chars if b[0]<=(c['x0']+c['x1'])/2<b[2] and b[1]<=(c['top']+c['bottom'])/2<b[3]]
                if cs and all(not c['upright'] and c['matrix'][1]>0 for c in cs):raw[j][k]=extract_text(rotate(cs,a.width))
    return raw
chapters={'3-2':[5,6,7,9,11],'3-3':[4,5,6,9,11],'3-4':list(range(12,22))}
notes={};pages=[];matrix=[];flags=[]
heading=re.compile(r'^(?:[A-Z][A-Z /,()\d:–.\-]{4,}|(?:•\s*)?(?:CONTROL STRATEGY|TABLE |STEP |Control Strategy|§\s*\d).*)$')
def blocks(a):
    result=[]
    lines=a.extract_text_lines(return_chars=False)
    if a.width==612 and not (33<=a.page_number<=86):
        words=a.extract_words(); mid=306
        # Separate body columns only after repeated aligned right-column starts.
        starts=[w['top'] for w in words if 311<=w['x0']<=331 and w['top']<710]
        if len(starts)>=5:
            y=min(starts)-2
            cross=[w for w in words if y<=w['top']<710 and w['x0']<mid+4 and w['x1']>mid-4]
            if cross:
                boundary=max(w['bottom'] for w in cross)
                after=[t for t in starts if t>boundary]
                if len(after)>=4:y=boundary+1
            if all(w['top']<y for w in cross):
                lines=[]
                for col in ('header','left','right','footer'):
                    def belongs(c):
                        if c['object_type']!='char':return False
                        center=(c['top']+c['bottom'])/2
                        return col==('header' if center<y else 'footer' if center>=710 else 'left' if (c['x0']+c['x1'])/2<mid else 'right')
                    lines.extend(dict(l,col=col) for l in a.filter(belongs).extract_text_lines(return_chars=False))
    for ln in lines:
        s=normal(ln['text']); y=ln['top']
        col=ln.get('col','page')
        if not result or col!=result[-1]['col'] or heading.match(s) or y-result[-1]['end']>6 or s.startswith(('•','▪')):
            result.append(dict(col=col,top=round(y,2),end=0,lines=[]))
        result[-1]['lines'].append(s); result[-1]['end']=round(ln['bottom'],2)
    return result
with pdfplumber.open(source) as doc:
    check(len(doc.pages)==553)
    for n,orig in enumerate(doc.pages,1):
        a=orig.dedupe_chars();ts=a.find_tables();tab=[]
        code='3-1' if n==33 else '3-2' if 34<=n<=70 else '3-3' if 71<=n<=82 else '3-4' if 83<=n<=86 else None
        if code and n!=70:check(len(ts)==1,n)
        for idx,t in enumerate(ts):
            raw=cells(a,t); bounds=[[box(c) for c in r.cells] for r in t.rows]
            tab.append(dict(id=f'P{n}-{idx+1}',bbox=box(t.bbox),cells=raw,bounds=bounds))
            if not code:continue
            if code in chapters:
                for title,ch in zip(raw[0][2:],chapters[code]):check(re.search(r'CHP\s*:?\s*'+str(ch)+r'\b',normal(title)),n,title,ch)
            checks={}
            for im in a.images:
                mask=sha(im['stream'].attrs['SMask'].resolve().get_data())[:12]
                check(mask in {'fb116509a4dc','269b1cb6b470','3c7850aeff80'},n,mask)
                x=(im['x0']+im['x1'])/2;y=(im['top']+im['bottom'])/2
                hits=[(j,k) for j,r in enumerate(t.rows) for k,b in enumerate(r.cells) if b and b[0]<=x<b[2] and b[1]<=y<b[3]]
                check(len(hits)==1 and hits[0] not in checks and hits[0][0]>0 and hits[0][1]>=2,n,hits,x,y)
                checks[hits[0]]=dict(mask=mask,bbox=box((im['x0'],im['top'],im['x1'],im['bottom'])))
            for j,row in enumerate(raw[1:],1):
                record=dict(id=f'{code}:{n}:{j}',table=code,pdf=n,row=j,fields=list(map(normal,row[:2])),marks=[])
                if code=='3-1':record['comparison']=row
                else:
                    check(len(row)==len(chapters[code])+2 and all(record['fields']),n,j,row)
                    for k,ch in enumerate(chapters[code],2):
                        text=normal(row[k]);tick=checks.get((j,k));letters=re.sub(r'[\d\s]','',text)
                        if not text and not tick:continue
                        check(letters in ('','ASP','CFP','GFP','PSP','PFP','IHT'),n,text)
                        record['marks'].append(dict(column=k+1,chapter=f'C{ch}',glyph=tick,raw=text,token=letters,notes=re.findall(r'\d+',text),bbox=bounds[j][k],needsReview=not (tick or letters)))
                matrix.append(record)
        if n in (70,82,86):
            s=a.extract_text().split('FOOTNOTES:')[-1].split('Chapter 3:')[0];matches=list(re.finditer(r'(?m)^(\d+)\.\s*',s))
            ns={m[1]:normal(s[m.end():matches[i+1].start() if i+1<len(matches) else None]) for i,m in enumerate(matches)}
            check(list(ns)==list(map(str,range(1,{70:18,82:6,86:7}[n]))),n,list(ns));notes[code]=dict(pdf=n,items=ns)
        chunks=blocks(a);txt=' '.join(' '.join(b['lines']) for b in chunks)
        if not tab and re.search(r'\bTABLE (?:A-?)?\d+-\d+\.',txt):flags.append(n)
        topics={}
        for j,b in enumerate(chunks):
            s=' '.join(b['lines']).upper()
            for key,pat in [('hazard','UNDERSTAND THE POTENTIAL'),('evaluation','DETERMINE WHETHER'),('ccp','IDENTIFY CRITICAL CONTROL'),('strategy','CONTROL STRATEGY|CONTROL STRATEGIES'),('limit','CRITICAL LIMIT'),('monitor','MONITORING'),('correction','CORRECTIVE ACTION'),('verification','VERIFICATION'),('record','RECORDKEEPING|RECORDS'),('reference','BIBLIOGRAPHY')]:
                if re.search(pat,s):topics.setdefault(key,[]).append(j)
        pages.append(dict(pdf=n,blocks=chunks,topics=topics,tables=tab,images=len(a.images)))
        orig.close()
for r in matrix:
    for m in r['marks']:check(all(k in notes[r['table']]['items'] for k in m['notes']),r['id'],m)
for code in ['3-1',*chapters]:
    rows=[r for r in matrix if r['table']==code];marks=[m for r in rows for m in r['marks']];print(code,len(rows),len(marks),sum(bool(m['glyph']) for m in marks),sum(m['needsReview'] for m in marks))
check(sum(bool(m['glyph']) for r in matrix for m in r['marks'])==1296)
print('tables',sum(len(p['tables']) for p in pages),'check pages',flags)
data=json.dumps(dict(source=digest,pages=pages,matrix=matrix,notes=notes,checkPages=flags),ensure_ascii=False,separators=(',',':')).encode()
print(len(data),sha(data));tmp=out.with_suffix('.tmp');tmp.write_bytes(data);tmp.replace(out)
