"""Offline source indexes. Python 3.10+, pdfplumber 0.11.11. Never publish guide text."""
from pathlib import Path
import re, json, hashlib, sys
import pdfplumber
root = Path(__file__).resolve().parent / 'sources'

def load(key, file, digest):
    path = root / file
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(file)
    pages = (root / ('extract-'+key) / 'content.txt').read_text(encoding='utf8').split('\f')
    return pdfplumber.open(path), pages, dict(source=file, sha256=digest, previewOnly=True, pages=[], rows=[], groups={})

def save(key, data):
    path = root / ('extract-'+key) / 'index.json'
    raw=json.dumps(data,ensure_ascii=False,indent=1).encode()
    print(key,len(data['pages']),len(data['rows']),hashlib.sha256(raw).hexdigest())
    path.write_bytes(raw)

def clean(s): return ' '.join((s or '').split())
def box(b): return [round(x,2) for x in b]

def fda():
    pdf,text,data=load('FDA','guide-FDA-202401.pdf','4d196e126b61e947b64517fdcd22590727e3a67faca87ecd4f64308cc4701f0e')
    names=dict(re.findall(r'Food Group ([A-P]): ([^\n]+)', '\n'.join(text[479:481])))
    starts=[502,508,513,519,522,526,528,529,533,535,537,539,540,543,545,547,551,552,553,554,555,556,557,558,559,560,562,563,564,565,566,567]
    groups=data['groups']
    for idx,start in enumerate(starts):
        letter=chr(65+idx%16); code=str(1+idx//16)+letter
        assert re.search(r'(Table|Food Group) '+code+r'\b',clean(text[start-1]))
        groups[code]=dict(food=names[letter].strip(),first=start,last=(starts+[568])[idx+1]-1,mode='ingredients' if code in ['2A','2F','2M','2N'] else 'matrix',notes=[])
        if code=='1P': groups[code]['last']=548
    for n in range(472,569):
        raw=text[n-1]; assert re.search(r'Page\s+'+str(n-471)+r'\b',raw[:220]),n
        code=next((k for k,g in groups.items() if g['first']<=n<=g['last']),None)
        rec=dict(pdf=n,printed=n-471,group=code,text=raw,sections=re.findall(r'^A1\.\d+(?:\.\d+)*\b.*',raw,re.M))
        data['pages'].append(rec)
        if not code: continue
        g=groups[code]; page=pdf.pages[n-1]
        tables=[t for t in page.find_tables() if len(t.rows[0].cells)>3]
        if not tables:
            assert n in [507,525,532,544,551,556,561,564,565], n
            g['notes'].append(dict(pdf=n,text=re.split(r'Page\s+\d+',raw,maxsplit=1)[-1].strip()));continue
        assert len(tables)==1
        t=tables[0]; rows=t.extract(); header=[clean(v) for v in rows[0] if v]
        hazards=[v[::-1] for v in header[4:-1]]
        if code.startswith('2'):
            hazards=[x.replace('cadmium','Cadmium') for x in hazards if x!='Natural toxins']
            hazards=['Mycotoxins/Natural toxins' if x=='Mycotoxins/' else x for x in hazards]
        assert g.setdefault('columns',hazards)==hazards,(n,hazards)
        notes=page.filter(lambda z:z['object_type']=='char' and (z['top']+z['bottom'])/2>t.bbox[3]).extract_text().split('Appendix 1 (Known')[0]
        if notes.strip(): g['notes'].append(dict(pdf=n,text=notes.strip()))
        nr=0; count=0
        for r,layout in zip(rows[1:],t.rows[1:]):
            if not r[1]: continue
            nr+=1; y1,y2=layout.cells[1][1::2]
            fields=[]
            for j in [0,1,2,rows[0].index('Storage\nConditions'),rows[0].index('Comments')]:
                c=t.rows[0].cells[j]; b=(c[0],y1,c[2],y2)
                fields.append(clean(page.filter(lambda z: z['object_type']=='char' and b[0] <= (z['x0']+z['x1'])/2 < b[2] and y1 <= (z['top']+z['bottom'])/2 < y2).extract_text()))
            marks={}; cells=[]
            for c,v in zip(layout.cells,r):
                if c and c[0]>=t.rows[0].cells[rows[0].index('Storage\nConditions')][2]-.1 and c[2]<=t.rows[0].cells[rows[0].index('Comments')][0]+.1:
                    cells.append((c,clean(v)))
            if len(cells)!=len(hazards):
                centers=[(c[0]+c[2])/2 for c,v in zip(t.rows[0].cells,rows[0]) if v][4:-1]
                cells=[next((c,v) for c,v in cells if c[0]<=x<c[2]) for x in centers]
            assert len(cells)==len(hazards),(n,fields,hazards)
            for hazard,(c,val) in zip(hazards,cells):
                if val:
                    assert re.fullmatch(r'X\d*',val),(n,val)
                    marks[hazard]=dict(mark=val,bbox=box(c));count+=1
            assert all(fields[:4]),(n,fields)
            data['rows'].append(dict(id=f'FDA-{code}-{n}-{nr}',group=code,pdf=n,bbox=box((t.bbox[0],y1,t.bbox[2],y2)),category=fields[0],number=fields[1],subcategory=fields[2],storage=fields[3],comments=fields[4],marks=marks))
        assert count==len([c for c in page.chars if c['text']=='X' and t.rows[0].cells[rows[0].index('Storage\nConditions')][2]<c['x0']<t.rows[0].cells[rows[0].index('Comments')][0] and t.rows[0].cells[1][3]<c['top']<t.bbox[3]]),n
    for k,g in groups.items():
        notes='\n'.join(x['text'] for x in g['notes']);g['footnotes']={}
        if k=='1E': notes=notes.replace('. 2 The SMEs','.\n2 The SMEs').replace('. 4 We recommend','.\n4 We recommend')
        for m in re.finditer(r'(?ms)^([1-9]) *([A-Za-z(].*?)(?=^[1-9] *[A-Za-z(]|\Z)',notes):
            assert m[1] not in g['footnotes']
            g['footnotes'][m[1]]=clean(m[2])
        links={v['mark'][1:] for r in data['rows'] if r['group']==k for v in r['marks'].values() if len(v['mark'])>1}
        print(k,','.join(g['footnotes']),links-set(g['footnotes']),g.get('columns') if k in ['1A','2B','2P'] else '')
    print('marks',sum(len(r['marks']) for r in data['rows']))
    save('FDA',data)

def fsis():
    pdf,text,data=load('FS18','guide-FSIS-201803.pdf','5e043aad76b162a8a4da4f19f840dbd364c4ad3af8398c38b659d7b36c4a3e39')
    sections={1:'cover',2:'contents',3:'introduction',4:'slaughterIndex',5:'processingIndex',6:'general',7:'beef',15:'swine',25:'poultry',34:'processing',59:'glossary',63:'references'}
    def body(n):return re.split(r'\n\s*\d+\s*\nGuidance documents',pdf.pages[n-1].extract_text())[0]
    for n in range(1,67):
        section=sections[max(i for i in sections if i<=n)]
        data['pages'].append(dict(pdf=n,printed=n-2 if n>=3 else None,group=section,text=text[n-1]))
    data['general']=[clean(q) for q in body(6).split('•')[1:]]
    categories=['Raw Intact','Raw Non-Intact','Fully Cooked, Not Shelf-Stable','Heat Treated, Not Fully Cooked','Heat Treated Shelf-Stable','Not Heat Treated Shelf-Stable','Secondary Inhibitors','Thermally Processed, Commercially Stable']
    quick=pdf.pages[4].extract_words(); xs=[228,261,299,340,379,418,462,515]
    index=[]
    for w in quick:
        if not re.fullmatch(r'p\.\d+',w['text']):continue
        n=int(w['text'][2:])+2
        flags=[categories[j] for j,x in enumerate(xs) if any(v['text']=='•' and abs(v['top']-w['top'])<5 and abs(v['x0']-x)<4 for v in quick)]
        label={6:'Mixing/grinding/boning/fabrication/preblending/injection/tumbling/needle tenderizing',7:'Patty formation',8:'Stuffing'}.get(len(index)) if n==41 else None
        index.append(dict(pdf=n,scope=label,categories=flags))
    assert len(index)==26 and sum(len(r['categories']) for r in index)==sum(w['text']=='•' for w in quick)
    data['processingIndex']=index
    for n in range(7,59):
        if n in [8,19,26,31,35]:continue
        last=n+int(n in [7,18,25,30,34]); key='FS-'+str(n); group=data['pages'][n-1]['group']
        content='\n'.join(body(i) for i in range(n,last+1))
        q=re.split(r'Suggested verification questions\s*:',content,flags=re.I)[-1]
        questions=re.split(r'(?m)^\s*(\d+)\.\s+',q)
        numbers=list(map(int,questions[1::2]));assert numbers and numbers==list(range(1,len(numbers)+1)),(n,numbers)
        g=data['groups'][key]=dict(section=group,first=n,last=last,questions=list(map(clean,questions[2::2])),scope=[r for r in index if r['pdf']==n])
        assert bool(g['scope'])==(n>=34)
        for i in ([34,35] if n==34 else [n]):
            a=pdf.pages[i-1]; edges=[e for e in a.edges if e['width']>90 and e['height']<4]; x1,x2=[min(e['x0'] for e in edges if lo<e['x0']<hi) for lo,hi in [(150,230),(310,400)]]
            ys=sorted(set(round(e['top'],1) for e in edges if e['x0']>300)); lines=[]
            for y in ys:
                if not lines or y-lines[-1]>3:lines.append(y)
            def column(left,right,y1,y2):
                return a.filter(lambda z:z['object_type']=='char' and left<=(z['x0']+z['x1'])/2<right and y1<=(z['top']+z['bottom'])/2<y2).extract_text().strip()
            if i!=35:
                lines=lines[1:];g['step']=column(65,x1,lines[0],lines[-1]);assert g['step'],i
            control_lines=lines.copy()
            for edge in edges:
                y=edge['top']
                if 150<edge['x0']<300 and lines[0]<y<lines[-1] and min(abs(y-z) for z in lines)>3:lines.append(y);lines.sort()
            for j,(y1,y2) in enumerate(zip(lines,lines[1:])):
                c1,c2=next((lo,hi) for lo,hi in zip(control_lines,control_lines[1:]) if lo<=(y1+y2)/2<hi)
                hazard=column(x1,x2,y1,y2);controls=column(x2,570,c1,c2)
                assert hazard.startswith(('Biological','Physical','Chemical')),(i,hazard)
                data['rows'].append(dict(id=f'{key}-{i}-{j+1}',group=key,pdf=i,bbox=box((x1,y1,570,y2)),split=round(x2,2),hazard=hazard,controls=controls,controlBox=box((x2,c1,570,c2)),shared=(c1,c2)!=(y1,y2),noCommon=bool(re.search('no common hazard',clean(hazard),re.I))))
            tail=column(65,570,lines[-1],730).split('Suggested')[0].strip()
            if tail:g.setdefault('notes',[]).append(dict(pdf=i,text=tail))
    print(len(data['groups']),len(data['general']),sum(len(g['questions']) for g in data['groups'].values()))
    save('FS18',data)

if __name__=='__main__':
    if 'FDA' in sys.argv: fda()
    if 'FSIS' in sys.argv: fsis()
